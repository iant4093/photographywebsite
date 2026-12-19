"""Cognito pre-authentication trigger: password sign-in must come through the site.

Cognito invokes this function before it checks a password, for both the
IAM-only Admin* APIs the login proxy uses and the public InitiateAuth API
that ALLOW_USER_AUTH (needed for passkeys) also exposes. Requests without the
proxy's marker (see ``cognito_gate``) are rejected before Cognito evaluates
the password, so a direct caller learns nothing about it and cannot bypass
Turnstile or the login rate limits.

This trigger fails closed. If the marker secret cannot be read, sign-in fails,
which matches the login proxy: it cannot rate-limit without the same secret
and already refuses to sign anyone in when it is unavailable.
"""

import logging

import boto3
from botocore.config import Config

import secret_helpers
from cognito_gate import is_site_request


logger = logging.getLogger("photography_api.pre_authentication")

# Cognito abandons a synchronous trigger after five seconds and then fails the
# sign-in. Bound the one secret read (cached afterwards) well inside that,
# including a cold start.
secret_helpers._client = boto3.client(
    "ssm",
    config=Config(
        connect_timeout=1,
        read_timeout=2,
        retries={"mode": "standard", "total_max_attempts": 1},
    ),
)


class SignInDenied(Exception):
    """Cognito returns this message to the caller as UserLambdaValidationException."""


def handler(event, _context):
    request = (event or {}).get("request") or {}
    try:
        allowed = is_site_request(request.get("validationData"))
    except Exception as error:
        # Never log the event: it holds the username and user attributes.
        logger.warning("pre_authentication_check_failed error_type=%s", type(error).__name__)
        raise SignInDenied("Sign in is temporarily unavailable.") from None
    if not allowed:
        logger.warning("pre_authentication_denied reason=missing_site_marker")
        raise SignInDenied("Sign in through the website.")
    return event
