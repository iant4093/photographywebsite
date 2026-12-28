"""Authorize media downloads, protected print handoffs, and camera-original comparisons."""

import logging
import os
import posixpath
import re

from audit_helpers import actor_context, emit_audit_event
from album_access import authorize_album
from auth_helpers import AuthError, auth_error_response, get_verified_claims, is_admin
from media_access import (
    find_image_by_media_id,
    presigned_get_url,
    url_expiry_metadata,
    validate_album_media_key,
)
from media_signing import signed_download_url
from original_comparison_access import load_original_comparisons_for_albums, serialize_original_comparison
from response_helpers import error_response, internal_error, json_response
from security_helpers import check_rate_limit, client_ip, is_rate_limit_denied
from validation_helpers import ValidationError, parse_json_body, require_string, validate_uuid
from zip_helpers import get_album_record


logger = logging.getLogger("photography_api.get_download_url")
MEDIA_ID_PATTERN = re.compile(r"^[a-f0-9]{24}$")
SHARE_CODE_PATTERN = re.compile(r"^[A-Za-z0-9_-]{8,128}$")
PRINT_SOURCE_TTL_SECONDS = 300
PRINT_SOURCE_EXTENSIONS = (".jpg", ".jpeg", ".png")
# Signed CloudFront download URLs only have to start a download, so they are
# short-lived; the presigned S3 fallback is shorter still because its bytes
# bypass the CDN and the web ACL.
SIGNED_DOWNLOAD_TTL_DEFAULT_SECONDS = 120
SIGNED_DOWNLOAD_TTL_BOUNDS = (30, 600)
FALLBACK_DOWNLOAD_TTL_SECONDS = 60


def signed_download_ttl_seconds():
    try:
        value = int(os.environ.get("SIGNED_DOWNLOAD_TTL_SECONDS", SIGNED_DOWNLOAD_TTL_DEFAULT_SECONDS))
    except (TypeError, ValueError):
        value = SIGNED_DOWNLOAD_TTL_DEFAULT_SECONDS
    low, high = SIGNED_DOWNLOAD_TTL_BOUNDS
    return max(low, min(value, high))


def _download_url(raw_key, filename):
    """Prefer a single-object CloudFront signed URL; otherwise presign S3 briefly."""
    expires_in = signed_download_ttl_seconds()
    url = signed_download_url(raw_key, ttl_seconds=expires_in, operation="download")
    if url:
        return url, expires_in
    expires_in = FALLBACK_DOWNLOAD_TTL_SECONDS
    return presigned_get_url(raw_key, download_filename=filename, expiration=expires_in), expires_in


def _not_found():
    return error_response(404, "Media not found", code="not_found")


def _is_original_comparison(event):
    request = event or {}
    route_key = request.get("routeKey") or (request.get("requestContext") or {}).get("routeKey") or ""
    return str(request.get("rawPath") or "").endswith("/original-comparison") or str(route_key).endswith("/original-comparison")


def _audit(event, context, outcome, reason_code, *, actor_type=None, auth_method=None, printing=False):
    classified_actor, classified_auth = actor_context(event)
    comparison = _is_original_comparison(event)
    operation = "print" if printing else "original" if comparison else "download"
    emit_audit_event(
        event_name=f"media.{operation}_authorized",
        outcome=outcome,
        action=f"media.{operation}.authorize",
        resource_type="download" if operation == "download" else "media",
        reason_code=reason_code,
        event=event,
        context=context,
        actor_type=actor_type or classified_actor,
        auth_method=auth_method or classified_auth,
    )


from front_door import prefetch_front_door_secret, verify_front_door_request


def _prepare_first_request():
    """Do the first request's one-time setup while Lambda initializes.

    Opening a Before comparison after the site has been idle otherwise waits
    for this setup inside the request. Each step is best effort and repeats on
    demand if it fails here.
    """
    from media_access import get_dynamodb_resource
    from original_comparison_access import _get_s3_client
    from security_helpers import prepare_rate_limits

    prefetch_front_door_secret()
    prepare_rate_limits()
    for create_client in (get_dynamodb_resource, _get_s3_client):
        try:
            create_client()
        except Exception as error:
            logger.warning("client_prepare_failed error_type=%s", type(error).__name__)


if os.environ.get("AWS_LAMBDA_FUNCTION_NAME"):
    _prepare_first_request()


def handler(event, context):
    denied = verify_front_door_request(event, context)
    if denied:
        return denied
    access_actor = access_auth = None
    comparison = _is_original_comparison(event)
    printing = False
    try:
        path = (event or {}).get("pathParameters") or {}
        album_id = path.get("albumId")
        share_code = path.get("shareCode")
        if album_id:
            album_id = validate_uuid(album_id)
        elif not isinstance(share_code, str) or not SHARE_CODE_PATTERN.fullmatch(share_code):
            return _not_found()

        # Validate the bounded request before looking up any album or identity.
        # Invalid public and shared requests keep the same opaque 404 response.
        body = parse_json_body(event, max_bytes=8 * 1024)
        printing = not comparison and body.get("purpose") == "print"
        media_id = require_string(body.get("mediaId"), "mediaId", maximum=24).lower()
        if not MEDIA_ID_PATTERN.fullmatch(media_id):
            return _not_found()

        ip = client_ip(event)
        operation = "print" if printing else "original_comparison" if comparison else "download"
        kind = {"print": "print requests", "original_comparison": "comparison requests", "download": "download requests"}[operation]
        limit = 30 if printing else 100 if album_id else 40
        if album_id:
            action = f"album_{operation}"
            if is_rate_limit_denied(f"{ip}:{album_id}", action, limit, 300):
                _audit(event, context, "denied", "rate_limited", printing=printing)
                return error_response(429, f"Too many {kind}. Please try again later.", code="rate_limited")
            album = get_album_record(album_id=album_id)
            if not album:
                return _not_found()
            claims = get_verified_claims(event, required=False)
            access_mode = authorize_album(album, claims=claims)
            access_actor = "admin" if is_admin(claims) else "user" if claims else "anonymous"
            access_auth = "jwt" if claims else "none"
        else:
            access_actor, access_auth = "anonymous", "share_grant"
            action = f"shared_{operation}"
            lookup_limit = 30 if printing else 60
            if (
                is_rate_limit_denied(ip, "shared_media_invalid", 20, 300)
                or not check_rate_limit(ip, f"{action}_lookup", lookup_limit, 300, fail_closed=True)
            ):
                _audit(event, context, "denied", "rate_limited", actor_type=access_actor, auth_method=access_auth, printing=printing)
                return error_response(429, f"Too many {kind}. Please try again later.", code="rate_limited")
            album = get_album_record(share_code=share_code)
            if not album:
                if not check_rate_limit(ip, "shared_media_invalid", 20, 300, fail_closed=False):
                    _audit(event, context, "denied", "rate_limited", actor_type=access_actor, auth_method=access_auth, printing=printing)
                    return error_response(429, f"Too many {kind}. Please try again later.", code="rate_limited")
                return _not_found()
            if comparison:
                # The share index can lag revocation. Recheck the current album
                # before issuing fresh access to private original previews.
                album = get_album_record(album_id=album["albumId"])
            access_mode = authorize_album(album, share_code=share_code)
        if printing and access_mode == "public":
            return _not_found()
        image = find_image_by_media_id(album, media_id)
        if not image:
            return _not_found()
        raw_key = image.get("rawKey") or image.get("key") if isinstance(image, dict) else image
        raw_key = validate_album_media_key(raw_key, album=album)

        if not check_rate_limit(f"{ip}:{album['albumId']}", action, limit, 300, fail_closed=True):
            _audit(event, context, "denied", "rate_limited", actor_type=access_actor, auth_method=access_auth, printing=printing)
            return error_response(429, f"Too many {kind}. Please try again later.", code="rate_limited")

        if comparison:
            metadata = load_original_comparisons_for_albums([(album, [image])])
            before = serialize_original_comparison(image, album, metadata.get(album["albumId"], {}).get(media_id))
            _audit(event, context, "success", "original_authorized", actor_type=access_actor, auth_method=access_auth)
            return json_response(200, {"before": before})

        if printing:
            if album.get("type", "photo") != "photo" or not raw_key.lower().endswith(PRINT_SOURCE_EXTENSIONS):
                return _not_found()
            # Sign the same edited source used for downloads. Omitting the
            # attachment override lets Pictorem import it as an image.
            source_url = presigned_get_url(raw_key, expiration=PRINT_SOURCE_TTL_SECONDS)
            _audit(event, context, "success", "print_authorized", actor_type=access_actor, auth_method=access_auth, printing=True)
            return json_response(200, {"printSourceUrl": source_url})

        filename = posixpath.basename(raw_key) or "download"
        download_url, expires_in = _download_url(raw_key, filename)
        _audit(event, context, "success", "download_authorized", actor_type=access_actor, auth_method=access_auth)
        return json_response(
            200,
            {
                "downloadUrl": download_url,
                **url_expiry_metadata(expires_in),
            },
        )
    except AuthError as error:
        # Share lookups never reveal whether a code exists but is inactive.
        if ((event or {}).get("pathParameters") or {}).get("shareCode"):
            if not check_rate_limit(client_ip(event), "shared_media_invalid", 20, 300, fail_closed=False):
                _audit(event, context, "denied", "rate_limited", actor_type=access_actor, auth_method=access_auth, printing=printing)
                return error_response(429, "Too many requests. Please try again later.", code="rate_limited")
            _audit(event, context, "denied", "access_denied", actor_type=access_actor, auth_method=access_auth, printing=printing)
            return _not_found()
        _audit(event, context, "denied", "access_denied", actor_type=access_actor, auth_method=access_auth, printing=printing)
        return auth_error_response(error)
    except ValidationError:
        _audit(event, context, "denied", "invalid_request", actor_type=access_actor, auth_method=access_auth, printing=printing)
        return _not_found()
    except Exception as error:
        _audit(event, context, "failure", "unexpected_error", actor_type=access_actor, auth_method=access_auth, printing=printing)
        operation = "get_print_source" if printing else "get_original_comparison" if comparison else "get_download_url"
        return internal_error(context, error, operation)
