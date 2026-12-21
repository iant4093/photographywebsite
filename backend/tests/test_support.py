import json
import os
import pathlib
import sys


FUNCTIONS_DIR = pathlib.Path(__file__).resolve().parents[1] / "functions"
if str(FUNCTIONS_DIR) not in sys.path:
    sys.path.insert(0, str(FUNCTIONS_DIR))

DEFAULT_ENV = {
    # Legacy handler unit cases isolate their pre-existing operation contracts.
    # Protocol integration tests explicitly enable the deployed lease workflow.
    "MEDIA_MUTATION_PROTOCOL": "0",
    "AWS_ACCESS_KEY_ID": "testing",
    "AWS_SECRET_ACCESS_KEY": "testing",
    "AWS_SESSION_TOKEN": "testing",
    "AWS_EC2_METADATA_DISABLED": "true",
    "AWS_DEFAULT_REGION": "us-west-2",
    "AWS_REGION": "us-west-2",
    "ALBUMS_TABLE": "albums-test",
    "GALLERY_SETTINGS_TABLE": "gallery-settings-test",
    "RATE_LIMIT_TABLE": "rate-test",
    "COST_REPORT_CACHE_TABLE": "cost-report-test",
    "ANALYTICS_TABLE": "analytics-test",
    "ANALYTICS_TIMEZONE": "America/Los_Angeles",
    "FRONTEND_URL": "https://iantruongphotography.com",
    "DRIVE_USAGE_CACHE_TABLE": "drive-usage-test",
    "GITHUB_ANALYTICS_CACHE_TABLE": "github-analytics-test",
    "APPLICATION_LOG_GROUP": "/ian-photography/application/test",
    "STACK_NAME": "ian-website-test",
    "GOOGLE_DRIVE_FOLDER_ID": "drive-root-test",
    "GOOGLE_OAUTH_PARAMETER": "/ian-website/prod/google-drive-credentials",
    "RATE_LIMIT_HASH_SECRET": "unit-test-rate-hash-secret",
    "IMAGES_BUCKET": "images-test",
    "CLOUDFRONT_DOMAIN": "media.example.test",
    "COGNITO_USER_POOL_ID": "us-west-2_testpool",
    "COGNITO_CLIENT_ID": "test-client-id",
    "SHARE_CODE_INDEX": "ShareCodeIndex",
    "WORKER_FUNCTION_NAME": "zip-worker-test",
}
for key, value in DEFAULT_ENV.items():
    os.environ.setdefault(key, value)

import front_door  # noqa: E402 - needs the test environment above

# Handler unit cases call handlers directly, as if CloudFront had already
# vouched for the request. Production has no such switch: test_front_door
# exercises the real check and proves every HTTP handler runs it first.
real_front_door_check = front_door.verify_front_door_request
front_door.verify_front_door_request = lambda _event, _context=None: None


def response_body(response):
    return json.loads(response["body"])


def _has_exact_admin_group(groups):
    if isinstance(groups, str):
        groups = groups.strip("[]").replace('"', "").split(",")
    if not isinstance(groups, (list, tuple, set)):
        return False
    return "Admins" in {str(group).strip() for group in groups}


def claims(
    *,
    subject="user-sub",
    email="user@example.com",
    groups=None,
    expires=4_102_444_800,
    admin_mfa="enabled",
):
    """Build verified ID-token claims shaped like Cognito's.

    Mirrors production: the pre-token-generation trigger stamps ``admin_mfa``
    only for exact Admins-group members, so non-admin claims never carry it.
    Pass ``admin_mfa=None`` (or another status) to model an admin who has not
    enrolled TOTP or whose status could not be verified.
    """
    result = {
        "iss": "https://cognito-idp.us-west-2.amazonaws.com/us-west-2_testpool",
        "aud": "test-client-id",
        "token_use": "id",
        "exp": expires,
        "sub": subject,
        "email": email,
    }
    if groups is not None:
        result["cognito:groups"] = groups
        if admin_mfa is not None and _has_exact_admin_group(groups):
            result["admin_mfa"] = admin_mfa
    return result


def gateway_event(token_claims, **extra):
    event = {
        "requestContext": {
            "authorizer": {"jwt": {"claims": token_claims}},
            "http": {"sourceIp": "192.0.2.8"},
        }
    }
    event.update(extra)
    return event
