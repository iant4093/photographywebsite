"""Proof that a Cognito sign-in came through this site's login proxy.

Passkey sign-in needs the app client's ALLOW_USER_AUTH flow, and Cognito
cannot enable that flow for its IAM-only Admin* APIs without also enabling it
on the public, unauthenticated InitiateAuth API. Left alone, that would let
anyone try passwords directly against Cognito and skip Turnstile and the
login rate limits.

The login proxy therefore sends a marker in ``ClientMetadata`` on every
Admin* sign-in call, and the pre-authentication trigger rejects any password
sign-in without it. Cognito hands ``ClientMetadata`` to that trigger as
``request.validationData``. The marker is an HMAC of a fixed label under the
existing rate-limit hash secret, so it needs no new secret, never leaves AWS,
and changes whenever that secret is rotated.

Cognito does not run the trigger for passkey sign-in, so a passkey can be
used against the public API. That is acceptable: a passkey cannot be guessed,
and the pool requires user verification (Face ID, Touch ID or a device PIN).
"""

import hashlib
import hmac

from secret_helpers import resolve_secret


METADATA_KEY = "siteGate"
_LABEL = b"cognito-pre-authentication-gate:v1"


def _marker():
    secret = resolve_secret(
        direct_env="RATE_LIMIT_HASH_SECRET",
        parameter_env="RATE_LIMIT_HASH_PARAMETER",
        json_keys=("secret", "hashSecret", "RATE_LIMIT_HASH_SECRET"),
    )
    return hmac.new(secret.encode("utf-8"), _LABEL, hashlib.sha256).hexdigest()


def site_client_metadata():
    """ClientMetadata for every Admin* sign-in call made by the login proxy."""
    return {METADATA_KEY: _marker()}


def is_site_request(validation_data):
    """True only when the trigger input carries this site's exact marker."""
    if not isinstance(validation_data, dict):
        return False
    presented = validation_data.get(METADATA_KEY)
    if not isinstance(presented, str) or not presented:
        return False
    return hmac.compare_digest(presented.encode("utf-8"), _marker().encode("utf-8"))
