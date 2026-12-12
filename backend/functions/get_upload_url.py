"""Issue short-lived, server-namespaced, pending-tagged S3 upload URLs."""

import math
import os
import posixpath
import re
import uuid

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

from audit_helpers import actor_context, emit_audit_event
from auth_helpers import require_admin
from media_access import PENDING_VISIBILITY, bucket_name
from response_helpers import error_response, internal_error, json_response
from validation_helpers import ValidationError, parse_json_body, require_string, validate_uuid


s3 = boto3.client("s3")
_part_client = None


def _part_signer():
    # SigV4 on the regional endpoint signs each part's Content-Length, so S3
    # itself refuses a part of the wrong size. (The default client signs the
    # older single-file URLs with SigV2, which cannot do that.)
    global _part_client
    if _part_client is None:
        region = os.environ.get("AWS_REGION") or os.environ.get("AWS_DEFAULT_REGION") or "us-west-2"
        _part_client = boto3.client(
            "s3", region_name=region, endpoint_url=f"https://s3.{region}.amazonaws.com",
            config=Config(signature_version="s3v4", s3={"addressing_style": "virtual"}),
        )
    return _part_client

TYPE_POLICY = {
    "image/jpeg": ({".jpg", ".jpeg"}, 100 * 1024 * 1024),
    "image/png": ({".png"}, 100 * 1024 * 1024),
    "image/webp": ({".webp"}, 100 * 1024 * 1024),
    "image/heic": ({".heic"}, 100 * 1024 * 1024),
    "image/heif": ({".heif"}, 100 * 1024 * 1024),
    "video/mp4": ({".mp4"}, 5 * 1024 * 1024 * 1024),
    "video/quicktime": ({".mov"}, 5 * 1024 * 1024 * 1024),
    "video/webm": ({".webm"}, 5 * 1024 * 1024 * 1024),
    "video/x-m4v": ({".m4v"}, 5 * 1024 * 1024 * 1024),
}

# Large videos go up in parts so a dropped connection only repeats one part,
# not the whole file. Only clients that ask for it get a multipart upload, so
# a page loaded before this change keeps using single signed PUTs.
MULTIPART_THRESHOLD_BYTES = 100 * 1024 * 1024
MULTIPART_MIN_PART_BYTES = 16 * 1024 * 1024
MULTIPART_MAX_PARTS = 10_000
MULTIPART_SIGN_BATCH = 20
_VIDEO_EXTENSIONS = {extension for content_type, (extensions, _) in TYPE_POLICY.items()
                     if content_type.startswith("video/") for extension in extensions}
_MULTIPART_KEY = re.compile(r"^albums/([^/]+)/original/[0-9a-f]{32}(\.[a-z0-9]+)$")
_UPLOAD_ID = re.compile(r"^[A-Za-z0-9._\-]{1,1024}$")


def _audit(event, context, outcome, reason_code):
    actor_type, auth_method = actor_context(event)
    emit_audit_event(
        event_name="admin.upload_authorized",
        outcome=outcome,
        action="media.upload.authorize",
        resource_type="media",
        reason_code=reason_code,
        event=event,
        context=context,
        actor_type=actor_type,
        auth_method=auth_method,
    )


def _validate_upload_intent(body):
    album_id = validate_uuid(body.get("albumId"))
    filename_hint = require_string(body.get("filename"), "filename", maximum=1024)
    # Compatibility: older backends expect the frontend to pass the complete
    # desired key. The secure backend treats it only as an extension hint and
    # ignores every caller-controlled directory/name component.
    filename = posixpath.basename(filename_hint.replace("\\", "/"))
    if not filename or filename in {".", ".."} or "\x00" in filename:
        raise ValidationError("filename is invalid")
    content_type = require_string(body.get("contentType"), "contentType", maximum=100).lower()
    kind = require_string(body.get("kind", "original"), "kind", maximum=20).lower()
    if kind not in {"original", "thumbnail"}:
        raise ValidationError("kind must be original or thumbnail")
    try:
        size = int(body.get("size"))
    except (TypeError, ValueError):
        raise ValidationError("size must be an integer") from None
    if size < 1:
        raise ValidationError("size must be positive")

    extension = posixpath.splitext(filename)[1].lower()
    if kind == "thumbnail":
        if content_type != "image/jpeg":
            raise ValidationError("thumbnails must use image/jpeg")
        extension = ".jpg"
        max_bytes = 10 * 1024 * 1024
    else:
        policy = TYPE_POLICY.get(content_type)
        if not policy or extension not in policy[0]:
            raise ValidationError("Unsupported file type or extension")
        max_bytes = policy[1]
    if size > max_bytes:
        raise ValidationError("File exceeds the allowed size")
    return album_id, content_type, kind, extension, size, max_bytes


class UploadExpired(Exception):
    """The part upload is gone (finished elsewhere or cleaned up after a day)."""


def multipart_part_size(size):
    """Server-chosen part size: 16 MiB, larger only to stay under 10,000 parts."""
    mebibyte = 1024 * 1024
    needed = math.ceil(size / MULTIPART_MAX_PARTS / mebibyte) * mebibyte
    return max(MULTIPART_MIN_PART_BYTES, needed)


def _expected_part_lengths(size):
    part_size = multipart_part_size(size)
    count = math.ceil(size / part_size)
    return part_size, [min(part_size, size - index * part_size) for index in range(count)]


def _expires_in():
    return max(60, min(int(os.environ.get("UPLOAD_URL_TTL_SECONDS", "300")), 900))


def _sign_upload(intent, *, allow_multipart=False):
    album_id, content_type, kind, extension, size, max_bytes = intent
    key = f"albums/{album_id}/{kind}/{uuid.uuid4().hex}{extension}"
    tagging = f"visibility={PENDING_VISIBILITY}"
    expires_in = _expires_in()
    if allow_multipart and kind == "original" and extension in _VIDEO_EXTENSIONS and size > MULTIPART_THRESHOLD_BYTES:
        # The pending tag is set when the upload starts and S3 applies it to
        # the finished object, exactly like the single-PUT path.
        created = s3.create_multipart_upload(
            Bucket=bucket_name(), Key=key, ContentType=content_type, Tagging=tagging,
        )
        part_size, lengths = _expected_part_lengths(size)
        return {
            "key": key,
            "multipart": {"uploadId": created["UploadId"], "partSize": part_size, "partCount": len(lengths)},
            "expiresIn": expires_in,
            "maxBytes": max_bytes,
        }
    upload_url = s3.generate_presigned_url(
        "put_object",
        Params={
            "Bucket": bucket_name(),
            "Key": key,
            "ContentType": content_type,
            "ContentLength": size,
            "Tagging": tagging,
        },
        ExpiresIn=expires_in,
    )
    return {
        "uploadUrl": upload_url,
        "key": key,
        "requiredHeaders": {
            "Content-Type": content_type,
            "x-amz-tagging": tagging,
        },
        "expiresIn": expires_in,
        "maxBytes": max_bytes,
    }


def _validate_multipart_reference(body):
    album_id = validate_uuid(body.get("albumId"))
    key = require_string(body.get("key"), "key", maximum=200)
    match = _MULTIPART_KEY.fullmatch(key)
    if not match or match.group(1) != album_id or match.group(2) not in _VIDEO_EXTENSIONS:
        raise ValidationError("key is not a video upload in this album")
    upload_id = require_string(body.get("uploadId"), "uploadId", maximum=1024)
    if not _UPLOAD_ID.fullmatch(upload_id):
        raise ValidationError("uploadId is invalid")
    try:
        size = int(body.get("size"))
    except (TypeError, ValueError):
        raise ValidationError("size must be an integer") from None
    max_bytes = max(policy[1] for content_type, policy in TYPE_POLICY.items()
                    if match.group(2) in policy[0])
    if not MULTIPART_THRESHOLD_BYTES < size <= max_bytes:
        raise ValidationError("size is outside the multipart upload range")
    return key, upload_id, size


def _sign_parts(body):
    key, upload_id, size = _validate_multipart_reference(body)
    _, lengths = _expected_part_lengths(size)
    numbers = body.get("partNumbers")
    if (not isinstance(numbers, list) or not 1 <= len(numbers) <= MULTIPART_SIGN_BATCH
            or any(type(number) is not int or not 1 <= number <= len(lengths) for number in numbers)
            or len(set(numbers)) != len(numbers)):
        raise ValidationError(f"partNumbers must list 1 to {MULTIPART_SIGN_BATCH} parts of this upload")
    expires_in = _expires_in()
    parts = [{
        "partNumber": number,
        # Content-Length is signed, so every part must be exactly the size the
        # server planned. Completion re-checks every stored part's size too.
        "uploadUrl": _part_signer().generate_presigned_url(
            "upload_part",
            Params={"Bucket": bucket_name(), "Key": key, "UploadId": upload_id,
                    "PartNumber": number, "ContentLength": lengths[number - 1]},
            ExpiresIn=expires_in,
        ),
    } for number in numbers]
    return {"parts": parts, "expiresIn": expires_in}


def _uploaded_parts(key, upload_id):
    parts, marker = [], None
    while True:
        params = {"Bucket": bucket_name(), "Key": key, "UploadId": upload_id, "MaxParts": 1000}
        if marker is not None:
            params["PartNumberMarker"] = marker
        page = s3.list_parts(**params)
        parts.extend(page.get("Parts", []))
        if not page.get("IsTruncated"):
            return parts
        marker = page["NextPartNumberMarker"]


def _complete_multipart(body):
    key, upload_id, size = _validate_multipart_reference(body)
    _, lengths = _expected_part_lengths(size)
    try:
        uploaded = _uploaded_parts(key, upload_id)
    except ClientError as error:
        if error.response.get("Error", {}).get("Code") != "NoSuchUpload":
            raise
        # A retry after a lost response: the first call already finished it.
        # GetObjectAttributes reports the size without granting read access
        # to the photo bytes themselves.
        try:
            attributes = s3.get_object_attributes(Bucket=bucket_name(), Key=key, ObjectAttributes=["ObjectSize"])
        except ClientError:
            raise UploadExpired() from None
        if attributes.get("ObjectSize") != size:
            raise ValidationError("The uploaded video does not match its declared size")
        return {"key": key}
    # Build the part list from what S3 holds, not from the browser, and check
    # every planned part arrived at its exact length before joining them.
    by_number = {part["PartNumber"]: part for part in uploaded}
    missing = [number for number in range(1, len(lengths) + 1) if number not in by_number]
    if missing:
        raise ValidationError(f"{len(missing)} video parts have not finished uploading")
    if len(by_number) != len(lengths) or any(
            by_number[number]["Size"] != length for number, length in enumerate(lengths, start=1)):
        raise ValidationError("The uploaded video parts do not match the planned sizes")
    s3.complete_multipart_upload(
        Bucket=bucket_name(), Key=key, UploadId=upload_id,
        MultipartUpload={"Parts": [{"PartNumber": number, "ETag": by_number[number]["ETag"]}
                                   for number in range(1, len(lengths) + 1)]},
    )
    return {"key": key}


from front_door import verify_front_door_request


def handler(event, context):
    front_door_denied = verify_front_door_request(event, context)
    if front_door_denied:
        return front_door_denied
    denied = require_admin(event)
    if denied:
        return denied
    try:
        body = parse_json_body(event, max_bytes=16 * 1024)
        action = body.get("action")
        if action == "signParts":
            return json_response(200, _sign_parts(body))
        if action == "completeMultipart":
            result = _complete_multipart(body)
            _audit(event, context, "success", "multipart_upload_completed")
            return json_response(200, result)
        if action is not None:
            raise ValidationError("action is not supported")
        # A bounded wave uses one authorization request for both objects per
        # photo. Validate the entire batch before signing anything. The legacy
        # single-file response remains supported for older clients and editors.
        if "files" in body:
            files = body["files"]
            if not isinstance(files, list) or not 1 <= len(files) <= 8:
                raise ValidationError("files must contain between 1 and 8 upload intents")
            if any(not isinstance(entry, dict) for entry in files):
                raise ValidationError("Each upload intent must be an object")
            intents = [_validate_upload_intent({**entry, "albumId": body.get("albumId")}) for entry in files]
            allow_multipart = body.get("multipart") is True
            result = {"uploads": [_sign_upload(intent, allow_multipart=allow_multipart) for intent in intents]}
        else:
            result = _sign_upload(_validate_upload_intent(body))
        _audit(event, context, "success", "upload_authorized")
        return json_response(200, result)
    except UploadExpired:
        return error_response(404, "This video upload expired. Retry to upload it again.", code="upload_expired")
    except ValidationError as error:
        _audit(event, context, "denied", "invalid_upload")
        return error_response(400, str(error), code="invalid_upload")
    except Exception as error:
        _audit(event, context, "failure", "unexpected_error")
        return internal_error(context, error, "create_upload_url")
