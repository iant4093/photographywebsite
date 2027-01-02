"""Active-share-only album retrieval with protected media URLs."""

import os
import re

import boto3
from boto3.dynamodb.conditions import Key

from audit_helpers import emit_audit_event
from album_access import authorize_album
from auth_helpers import AuthError, auth_error_response
from media_access import serialize_album_detail, serialize_images
from media_signing import private_media_delivery
from response_helpers import error_response, gzip_response, internal_error, json_response
from security_helpers import check_rate_limit, client_ip, verify_turnstile
from validation_helpers import ValidationError, validate_uuid


SHARE_CODE_PATTERN = re.compile(r"^[A-Za-z0-9_-]{8,128}$")
dynamodb = boto3.resource("dynamodb")
table = dynamodb.Table(os.environ["ALBUMS_TABLE"])


def _audit(event, context, outcome, reason_code):
    emit_audit_event(
        event_name="share.album_access",
        outcome=outcome,
        action="album.share.access",
        resource_type="album",
        reason_code=reason_code,
        event=event,
        context=context,
        actor_type="anonymous",
        auth_method="share_grant",
    )


from front_door import verify_front_door_request


def handler(event, context):
    denied = verify_front_door_request(event, context)
    if denied:
        return denied
    try:
        ip = client_ip(event)
        share_code = (((event or {}).get("pathParameters") or {}).get("shareCode") or "").strip()
        if not SHARE_CODE_PATTERN.fullmatch(share_code):
            _audit(event, context, "denied", "invalid_share_grant")
            return error_response(404, "Shared album not found", code="not_found")
        headers = {str(key).lower(): value for key, value in ((event or {}).get("headers") or {}).items()}
        turnstile_token = headers.get("x-turnstile-token", "")
        # The quota is a cheap table write; spend it before the Cloudflare
        # round-trip so floods are rejected without verification.
        if not check_rate_limit(ip, "shared_album", max_requests=30, window_seconds=300, fail_closed=True):
            _audit(event, context, "denied", "rate_limited")
            return error_response(429, "Too many requests. Please try again later.", code="rate_limited")
        if not verify_turnstile(turnstile_token, ip, expected_action="shared_album"):
            _audit(event, context, "denied", "captcha_failed")
            return error_response(403, "Security verification failed", code="captcha_failed")

        response = table.query(
            IndexName=os.environ.get("SHARE_CODE_INDEX", "ShareCodeIndex"),
            KeyConditionExpression=Key("shareCode").eq(share_code),
            Limit=2,
        )
        items = response.get("Items", [])
        if len(items) != 1:
            _audit(event, context, "denied", "share_not_found")
            return error_response(404, "Shared album not found", code="not_found")
        # The index is eventually consistent: use it only to locate the album,
        # then authorize against its current sharing state and media manifest.
        album_id = validate_uuid(items[0].get("albumId"))
        album = table.get_item(Key={"albumId": album_id}, ConsistentRead=True).get("Item")
        if not isinstance(album, dict) or album.get("isShared") is not True or album.get("shareCode") != share_code:
            _audit(event, context, "denied", "share_access_denied")
            return error_response(404, "Shared album not found", code="not_found")
        authorize_album(album, share_code=share_code)

        # Compatibility shape: current shared frontend expects album fields and
        # images at the top level.
        body = serialize_album_detail(album)
        # Cookies are minted only after the share grant has been re-authorized
        # against the consistent album read above.
        delivery = private_media_delivery(album, operation="get_shared_album")
        body["images"] = serialize_images(album, private_media_base=delivery.base_url)
        _audit(event, context, "success", "share_access_granted")
        return gzip_response(event, json_response(
            200, body, cache_control="private, no-store", cookies=delivery.cookies,
        ))
    except AuthError as error:
        _audit(event, context, "denied", "share_access_denied")
        # Do not distinguish revoked/forbidden share codes from missing codes.
        if error.status_code in {401, 403, 404}:
            return error_response(404, "Shared album not found", code="not_found")
        return auth_error_response(error)
    except ValidationError:
        _audit(event, context, "denied", "invalid_request")
        return error_response(404, "Shared album not found", code="not_found")
    except Exception as error:
        _audit(event, context, "failure", "unexpected_error")
        return internal_error(context, error, "get_shared_album")
