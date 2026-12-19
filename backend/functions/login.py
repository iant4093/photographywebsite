"""CAPTCHA/rate-limited Cognito sign-in proxy (password or passkey) with minimal responses."""

import base64
import json
import os
import secrets

import boto3
from aws_request_config import request_config

from audit_helpers import emit_audit_event
from cognito_gate import site_client_metadata
from response_helpers import error_response, internal_error, json_response
from security_helpers import check_rate_limit, verify_turnstile
from validation_helpers import ValidationError, parse_json_body, require_string, validate_email


cognito = boto3.client("cognito-idp", config=request_config(attempts=1))
USER_POOL_ID = os.environ["COGNITO_USER_POOL_ID"]
CLIENT_ID = os.environ["COGNITO_CLIENT_ID"]
WEBAUTHN_RP_ID = os.environ.get("WEBAUTHN_RP_ID", "")


def _audit(event, context, outcome, reason_code, *, challenge_type=None):
    details = {"challenge_type": challenge_type} if challenge_type else None
    emit_audit_event(
        event_name="auth.login",
        outcome=outcome,
        action="authentication.login",
        resource_type="authentication",
        reason_code=reason_code,
        event=event,
        context=context,
        actor_type="anonymous",
        auth_method="none",
        details=details,
    )


def _challenge_type(value):
    return {
        "NEW_PASSWORD_REQUIRED": "new_password_required",
        "SOFTWARE_TOKEN_MFA": "software_token_mfa",
        "WEB_AUTHN": "web_authn",
    }.get(value, "other")


def _b64url(size):
    return base64.urlsafe_b64encode(secrets.token_bytes(size)).rstrip(b"=").decode("ascii")


def _decoy_passkey_challenge():
    """A passkey prompt that no authenticator can answer.

    Cognito already answers an unknown email with a decoy WEB_AUTHN challenge.
    A real account with no passkey instead gets SELECT_CHALLENGE, which would
    reveal that the account exists. Returning a decoy of the same shape keeps
    both cases alike; completing it fails like any wrong passkey.
    """
    return {
        "ChallengeName": "WEB_AUTHN",
        "Session": _b64url(700),
        "CredentialRequestOptions": {
            "challenge": _b64url(16),
            "timeout": 180000,
            "rpId": WEBAUTHN_RP_ID,
            "allowCredentials": [
                {"type": "public-key", "id": _b64url(20), "transports": ["hybrid", "internal"]},
                {"type": "public-key", "id": _b64url(32), "transports": ["internal"]},
            ],
            "userVerification": "required",
        },
    }


def _passkey_challenge(response):
    """The browser-ready passkey challenge, or None when Cognito offered none."""
    if response.get("ChallengeName") != "WEB_AUTHN":
        return None
    raw = (response.get("ChallengeParameters") or {}).get("CREDENTIAL_REQUEST_OPTIONS")
    options = json.loads(raw) if isinstance(raw, str) else None
    if not isinstance(options, dict) or not options.get("challenge"):
        raise RuntimeError("Cognito returned an incomplete passkey challenge")
    return {
        "ChallengeName": "WEB_AUTHN",
        "Session": response.get("Session", ""),
        "CredentialRequestOptions": options,
    }


from front_door import verify_front_door_request


def handler(event, context):
    denied = verify_front_door_request(event, context)
    if denied:
        return denied
    try:
        body = parse_json_body(event, max_bytes=32 * 1024)
        email = validate_email(body.get("email"))
        method = body.get("method", "password")
        if method not in ("password", "passkey"):
            raise ValidationError("method must be password or passkey")
        password = None
        if method == "password":
            password = require_string(body.get("password"), "password", minimum=1, maximum=128, strip=False)
        turnstile_token = require_string(body.get("turnstileToken"), "turnstileToken", maximum=4096)
        ip = ((event or {}).get("requestContext", {}).get("http", {}).get("sourceIp") or "unknown")

        # The source quota is a cheap table write; spend it before the
        # Cloudflare round-trip so floods are rejected without verification.
        if not check_rate_limit(ip, "login_ip", max_requests=15, window_seconds=600, fail_closed=True):
            _audit(event, context, "denied", "rate_limited_ip")
            return error_response(429, "Too many login attempts. Please try again later.", code="rate_limited")
        if not verify_turnstile(turnstile_token, ip, expected_action="login"):
            _audit(event, context, "denied", "captcha_failed")
            return error_response(403, "Security verification failed", code="captcha_failed")
        # Account quota stays behind Turnstile: unverified traffic must not be
        # able to lock a known email out of sign-in or probe its block state.
        if not check_rate_limit(email, "login_user", max_requests=8, window_seconds=600, fail_closed=True):
            _audit(event, context, "denied", "rate_limited_user")
            return error_response(429, "Too many login attempts. Please try again later.", code="rate_limited")

        if method == "passkey":
            response = cognito.admin_initiate_auth(
                UserPoolId=USER_POOL_ID,
                ClientId=CLIENT_ID,
                AuthFlow="USER_AUTH",
                AuthParameters={"USERNAME": email, "PREFERRED_CHALLENGE": "WEB_AUTHN"},
                ClientMetadata=site_client_metadata(),
            )
            challenge = _passkey_challenge(response)
            if challenge is None:
                _audit(event, context, "denied", "passkey_unavailable", challenge_type="web_authn")
                return json_response(200, _decoy_passkey_challenge())
            _audit(event, context, "success", "challenge_required", challenge_type="web_authn")
            return json_response(200, challenge)

        response = cognito.admin_initiate_auth(
            UserPoolId=USER_POOL_ID,
            ClientId=CLIENT_ID,
            AuthFlow="ADMIN_USER_PASSWORD_AUTH",
            AuthParameters={"USERNAME": email, "PASSWORD": password},
            ClientMetadata=site_client_metadata(),
        )
        if response.get("ChallengeName"):
            _audit(
                event,
                context,
                "success",
                "challenge_required",
                challenge_type=_challenge_type(response["ChallengeName"]),
            )
            return json_response(
                200,
                {"ChallengeName": response["ChallengeName"], "Session": response.get("Session", "")},
            )
        auth_result = response.get("AuthenticationResult")
        if not auth_result:
            _audit(event, context, "failure", "missing_authentication_result")
            return internal_error(context, operation="login")
        _audit(event, context, "success", "authenticated")
        return json_response(200, {"AuthenticationResult": auth_result})
    except ValidationError as error:
        _audit(event, context, "denied", "invalid_request")
        return error_response(400, str(error), code="invalid_request")
    except (cognito.exceptions.NotAuthorizedException, cognito.exceptions.UserNotFoundException):
        _audit(event, context, "denied", "invalid_credentials")
        return error_response(401, "Incorrect email or password", code="invalid_credentials")
    except Exception as error:
        _audit(event, context, "failure", "unexpected_error")
        return internal_error(context, error, "login")
