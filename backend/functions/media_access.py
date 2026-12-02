"""Protected media URL, DTO, key-validation, and S3 visibility-tag helpers."""

import hashlib
import datetime
import os
import posixpath
import re
import urllib.parse
import logging
from concurrent.futures import ThreadPoolExecutor

import boto3
from aws_request_config import request_config
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from validation_helpers import ALLOWED_VISIBILITIES, ValidationError, validate_uuid
from original_comparison_access import original_comparison_hint


VISIBILITY_TAG_KEY = "visibility"
PENDING_VISIBILITY = "pending"
ALLOWED_TAG_VALUES = ALLOWED_VISIBILITIES | {PENDING_VISIBILITY}
PROTECTED_VISIBILITIES = {"private", "unlisted", PENDING_VISIBILITY}
LEGACY_PREFIX_SEGMENT = re.compile(r"^[a-z0-9](?:[a-z0-9._-]{0,198}[a-z0-9])?$")
PREVIEW_VERSION = 3
PREVIEW_WIDTHS = (640, 960, 1440, 1920)
# Screen-sized JPEGs the preview worker cuts for public photos (Photo API).
WALLPAPER_VERSION = 1
WALLPAPER_WIDTHS = (2560, 3840, 5120)
WALLPAPER_KEY_FIELDS = ("wallpaperKeys", "wallpaperPendingKeys")
PUBLIC_PREVIEW_PREFIX = "public-previews"
HOVER_PREVIEW_MANIFEST_VERSION = 1
HOVER_PREVIEW_MANIFEST_PATTERN = re.compile(r"^hover-([a-f0-9]{24})\.json$")
ALBUM_QR_KEY_PATTERN = re.compile(r"^albums/([0-9a-f-]{36})/qr/v1/[a-f0-9]{24}\.svg$")

_s3 = None
_dynamodb = None
logger = logging.getLogger("photography_api.media_access")


def get_s3_client():
    global _s3
    if _s3 is None:
        _s3 = boto3.client(
            "s3",
            config=Config(
                signature_version="s3v4",
                connect_timeout=3,
                read_timeout=10,
                max_pool_connections=16,
                retries={"mode": "standard", "max_attempts": 3},
            ),
        )
    return _s3


def get_dynamodb_resource():
    global _dynamodb
    if _dynamodb is None:
        _dynamodb = boto3.resource("dynamodb", config=request_config())
    return _dynamodb


def bucket_name():
    bucket = os.environ.get("IMAGES_BUCKET", "").strip()
    if not bucket:
        raise RuntimeError("Media bucket is not configured")
    return bucket


def cdn_domain():
    return os.environ.get("CLOUDFRONT_DOMAIN", "").strip().removeprefix("https://").rstrip("/")


def _ttl_seconds():
    try:
        return max(60, min(int(os.environ.get("MEDIA_URL_TTL_SECONDS", "600")), 3600))
    except ValueError:
        return 600


def url_expiry_metadata(expiration=None):
    ttl = expiration or _ttl_seconds()
    expires = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(seconds=ttl)
    return {"expiresIn": ttl, "expiresAt": expires.isoformat().replace("+00:00", "Z")}


def normalize_object_key(key):
    if not isinstance(key, str):
        raise ValidationError("Invalid media key")
    key = key.strip().lstrip("/")
    if not key or len(key) > 1024 or "\x00" in key or "\\" in key:
        raise ValidationError("Invalid media key")
    normalized = posixpath.normpath(key)
    if normalized in {".", ".."} or normalized.startswith("../"):
        raise ValidationError("Invalid media key")
    return normalized


def canonical_album_prefix(album_id):
    return f"albums/{validate_uuid(album_id)}/"


def approved_legacy_prefix(album):
    """Return an immutable, migration-approved legacy prefix or None.

    The mutable historical `s3Prefix` field is intentionally ignored. Approval
    requires a separate backfilled field and a normalized, single safe segment.
    """
    if not isinstance(album, dict):
        return None
    raw = album.get("legacyS3Prefix")
    if not isinstance(raw, str) or len(raw) > 220 or raw != raw.strip():
        return None
    parts = raw.split("/")
    if len(parts) != 3 or parts[0] != "albums" or parts[2] != "":
        return None
    segment = parts[1]
    if not LEGACY_PREFIX_SEGMENT.fullmatch(segment) or segment in {".", ".."}:
        return None
    # The album ID still has to be a valid record key. This binds approval to
    # the exact fetched record even though historic prefixes did not encode it.
    canonical_album_prefix(album.get("albumId"))
    return raw


def album_media_prefixes(album):
    canonical = canonical_album_prefix((album or {}).get("albumId"))
    legacy = approved_legacy_prefix(album)
    return tuple(dict.fromkeys(prefix for prefix in (canonical, legacy) if prefix))


def validate_album_media_key(key, album_id=None, album=None):
    key = normalize_object_key(key)
    if album is not None:
        allowed_prefixes = album_media_prefixes(album)
    elif album_id:
        allowed_prefixes = (canonical_album_prefix(album_id),)
    else:
        allowed_prefixes = ()
    if not allowed_prefixes or not any(key.startswith(item) for item in allowed_prefixes):
        raise ValidationError("Media key is outside the album namespace")
    return key


def validate_media_key_under_prefix(key, trusted_prefix):
    """Validate internal worker input against a code-controlled broad prefix."""
    key = normalize_object_key(key)
    prefix = normalize_object_key(trusted_prefix).rstrip("/") + "/"
    if not key.startswith(prefix):
        raise ValidationError("Media key is outside the trusted namespace")
    return key


def public_url(key):
    key = normalize_object_key(key)
    domain = cdn_domain()
    if not domain:
        raise RuntimeError("Media CDN is not configured")
    encoded = urllib.parse.quote(key, safe="/~")
    return f"https://{domain}/{encoded}"


def presigned_get_url(key, *, download_filename=None, expiration=None):
    key = normalize_object_key(key)
    params = {"Bucket": bucket_name(), "Key": key}
    if download_filename:
        safe_name = posixpath.basename(str(download_filename)).replace("\r", "").replace("\n", "")[:180]
        encoded = urllib.parse.quote(safe_name or "download", safe="")
        params["ResponseContentDisposition"] = f"attachment; filename*=UTF-8''{encoded}"
    return get_s3_client().generate_presigned_url(
        "get_object",
        Params=params,
        ExpiresIn=expiration or _ttl_seconds(),
    )


def private_cdn_url(key, base_url):
    """Map an album object to the signed-cookie namespace on the site origin.

    The edge function and the bucket grant cover only ``albums/``; refusing
    anything else here keeps a stored key from producing a dead or broader URL.
    """
    key = normalize_object_key(key)
    if not key.startswith("albums/"):
        raise ValidationError("Media key is outside the private media namespace")
    base = str(base_url or "").strip().rstrip("/")
    if not base.startswith("https://"):
        raise RuntimeError("Private media CDN is not configured")
    return f"{base}/{urllib.parse.quote(key, safe='/~')}"


def media_url(key, visibility, *, download_filename=None, private_media_base=None):
    """Return the viewer URL for one object.

    ``private_media_base`` is supplied only by handlers that have authorized
    the album and attached its signed cookies to the same response (see
    ``media_signing.private_media_delivery``). Every other caller, and every
    download, keeps a presigned URL for protected media.
    """
    if not key:
        return ""
    if visibility == "public" and download_filename is None:
        return public_url(key)
    if private_media_base and visibility in PROTECTED_VISIBILITIES and download_filename is None:
        return private_cdn_url(key, private_media_base)
    return presigned_get_url(key, download_filename=download_filename)


def media_id_for_key(key):
    return hashlib.sha256(normalize_object_key(key).encode("utf-8")).hexdigest()[:24]


def expected_preview_keys(album_id, raw_key):
    media_id = media_id_for_key(raw_key)
    prefix = f"{canonical_album_prefix(album_id)}preview/v{PREVIEW_VERSION}/"
    return {str(width): f"{prefix}{media_id}-w{width}.webp" for width in PREVIEW_WIDTHS}


def expected_wallpaper_keys(album_id, raw_key):
    """Every deterministic wallpaper key for one source, keyed by width string."""
    media_id = media_id_for_key(raw_key)
    prefix = f"{canonical_album_prefix(album_id)}wallpaper/v{WALLPAPER_VERSION}/"
    return {str(width): f"{prefix}{media_id}-w{width}.jpg" for width in WALLPAPER_WIDTHS}


def validated_wallpaper_keys(image, album, metadata=None):
    """Return every exact wallpaper key a preview-metadata row tracks.

    This is the lifecycle view (retag and delete): it includes committed keys
    (``wallpaperKeys``) and keys the worker registered before writing them
    (``wallpaperPendingKeys``), whatever the row status. Each entry must equal
    the canonical ``albums/{albumId}/wallpaper/v1/{mediaId}-w{width}.jpg`` key
    for this image; anything else is ignored, never followed.
    """
    if not isinstance(image, dict) or not isinstance(album, dict) or not isinstance(metadata, dict):
        return []
    try:
        raw_key = validate_album_media_key(_raw_key(image), album=album)
        expected = expected_wallpaper_keys(album.get("albumId"), raw_key)
    except ValidationError:
        return []
    if metadata.get("albumId") != album.get("albumId") or metadata.get("mediaId") != media_id_for_key(raw_key):
        return []
    keys = []
    for field in WALLPAPER_KEY_FIELDS:
        tracked = metadata.get(field)
        if not isinstance(tracked, dict):
            continue
        for width, key in tracked.items():
            if not isinstance(width, str) or expected.get(width) != key or key in keys:
                continue
            try:
                keys.append(validate_album_media_key(key, album=album))
            except ValidationError:
                continue
    return keys


def public_preview_key(album_id, preview_key):
    """Map a validated canonical preview to the cacheable public namespace.

    CloudFront rewrites this viewer path to the canonical, visibility-tagged
    S3 object. Protected serializers never call this helper, so private and
    link-only previews retain the origin-authorized delivery path.
    """
    album_id = validate_uuid(album_id)
    preview_key = normalize_object_key(preview_key)
    canonical_prefix = f"{canonical_album_prefix(album_id)}preview/v{PREVIEW_VERSION}/"
    if not preview_key.startswith(canonical_prefix):
        raise ValidationError("Preview key is outside the public preview namespace")
    filename = preview_key.removeprefix(canonical_prefix)
    if not re.fullmatch(r"[a-f0-9]{24}-w(?:640|960|1440|1920)\.webp", filename):
        raise ValidationError("Preview key does not match the public preview contract")
    return f"{PUBLIC_PREVIEW_PREFIX}/{album_id}/v{PREVIEW_VERSION}/{filename}"


def hover_preview_manifest_key(album_id, version):
    """Return the canonical immutable object key for one hover manifest."""
    album_id = validate_uuid(album_id)
    if not isinstance(version, str) or not re.fullmatch(r"[a-f0-9]{24}", version):
        raise ValidationError("Hover preview manifest version is invalid")
    return f"{canonical_album_prefix(album_id)}preview/v{PREVIEW_VERSION}/hover-{version}.json"


def public_hover_preview_manifest_key(album_id, manifest_key):
    """Map a canonical hover manifest to the guarded public preview alias."""
    album_id = validate_uuid(album_id)
    manifest_key = normalize_object_key(manifest_key)
    canonical_prefix = f"{canonical_album_prefix(album_id)}preview/v{PREVIEW_VERSION}/"
    if not manifest_key.startswith(canonical_prefix):
        raise ValidationError("Hover preview manifest is outside the album namespace")
    filename = manifest_key.removeprefix(canonical_prefix)
    if not HOVER_PREVIEW_MANIFEST_PATTERN.fullmatch(filename):
        raise ValidationError("Hover preview manifest does not match the public contract")
    return f"{PUBLIC_PREVIEW_PREFIX}/{album_id}/v{PREVIEW_VERSION}/{filename}"


def validated_hover_preview_manifest_key(album):
    """Return only an exact, version-matched canonical manifest pointer."""
    if not isinstance(album, dict):
        return ""
    key = album.get("hoverPreviewManifestKey")
    version = album.get("hoverPreviewVersion")
    if not isinstance(key, str) or not isinstance(version, str):
        return ""
    try:
        expected = hover_preview_manifest_key(album.get("albumId"), version)
        validated = validate_album_media_key(key, album=album)
    except ValidationError:
        return ""
    return validated if validated == expected else ""


def validated_preview_keys(image, album, metadata=None, *, allow_pending=False):
    """Return only a complete deterministic v2 derivative set.

    Stored preview metadata is optional. Any partial, cross-album, or
    non-deterministic value is ignored so callers retain the legacy thumbnail
    instead of leaking or selecting an untrusted object.
    """
    if not isinstance(image, dict) or not isinstance(album, dict) or not isinstance(metadata, dict):
        return {}
    valid_statuses = {"ready", "pending"} if allow_pending else {"ready"}
    if metadata.get("status") not in valid_statuses or metadata.get("previewVersion") != PREVIEW_VERSION:
        return {}
    raw_key = _raw_key(image)
    media_id = media_id_for_key(raw_key) if raw_key else ""
    if metadata.get("albumId") != album.get("albumId") or metadata.get("mediaId") != media_id:
        return {}
    preview_keys = metadata.get("previewKeys")
    if not isinstance(preview_keys, dict) or set(preview_keys) != {str(width) for width in PREVIEW_WIDTHS}:
        return {}
    try:
        raw_key = validate_album_media_key(_raw_key(image), album=album)
        expected = expected_preview_keys(album.get("albumId"), raw_key)
        validated = {
            str(width): validate_album_media_key(preview_keys[str(width)], album=album)
            for width in PREVIEW_WIDTHS
        }
    except (KeyError, ValidationError):
        return {}
    return validated if validated == expected else {}


def load_preview_metadata_for_albums(album_images, *, strict=False):
    """Load edited previews; original comparisons are fetched on demand."""
    return _load_derivative_metadata_for_albums(album_images, strict=strict)


def _load_derivative_metadata_for_albums(album_images, *, strict=False):
    """Batch-read derivative state for media sampled from multiple albums.

    DynamoDB accepts up to 100 keys per batch. Grouping the keys here avoids a
    separate network round trip for every album in whole-site views such as the
    random-photo explorer.
    """
    table_name = os.environ.get("PREVIEW_METADATA_TABLE", "").strip()
    if not table_name:
        return {}
    keys = []
    seen_keys = set()
    for album, images in album_images:
        if not isinstance(album, dict):
            continue
        sources = images if images is not None else album.get("images", [])
        for image in sources if isinstance(sources, list) else []:
            try:
                raw_key = validate_album_media_key(_raw_key(image), album=album)
                key = (album.get("albumId"), media_id_for_key(raw_key))
                if key not in seen_keys:
                    seen_keys.add(key)
                    keys.append({"albumId": key[0], "mediaId": key[1]})
            except ValidationError:
                continue
    if not keys:
        return {}

    results = {}
    resource = get_dynamodb_resource()
    try:
        for offset in range(0, len(keys), 100):
            request = {
                table_name: {
                    "Keys": keys[offset:offset + 100],
                    "ConsistentRead": False,
                }
            }
            for _attempt in range(3):
                response = resource.batch_get_item(RequestItems=request)
                for item in response.get("Responses", {}).get(table_name, []):
                    album_id = item.get("albumId") if isinstance(item, dict) else None
                    media_id = item.get("mediaId") if isinstance(item, dict) else None
                    if isinstance(album_id, str) and isinstance(media_id, str):
                        results.setdefault(album_id, {})[media_id] = item
                unprocessed = response.get("UnprocessedKeys", {}).get(table_name, {}).get("Keys", [])
                if not unprocessed:
                    break
                request = {table_name: {"Keys": unprocessed, "ConsistentRead": False}}
            else:
                if strict:
                    raise RuntimeError("Preview metadata read remained unprocessed")
    except (BotoCoreError, ClientError) as error:
        # V1 thumbnails are the availability-safe fallback during rollout.
        if strict:
            raise
        logger.error("preview_metadata_read_failed error_type=%s", type(error).__name__)
        return {}
    return results


def load_preview_metadata(album, images=None, *, strict=False):
    """Batch-read external derivative state for one album."""
    if not isinstance(album, dict):
        return {}
    by_album = load_preview_metadata_for_albums([(album, images)], strict=strict)
    return by_album.get(album.get("albumId"), {})


def delete_preview_metadata(album_id, media_ids, related_keys_by_media=None):
    table_name = os.environ.get("PREVIEW_METADATA_TABLE", "").strip()
    if not table_name:
        return 0
    unique_ids = sorted(set(media_ids))
    table = get_dynamodb_resource().Table(table_name)
    related_keys_by_media = related_keys_by_media if isinstance(related_keys_by_media, dict) else {}
    with table.batch_writer(overwrite_by_pkeys=["albumId", "mediaId"]) as batch:
        for media_id in unique_ids:
            for key in related_keys_by_media.get(media_id, []):
                if (
                    isinstance(key, dict)
                    and isinstance(key.get("albumId"), str)
                    and isinstance(key.get("mediaId"), str)
                ):
                    batch.delete_item(Key={"albumId": key["albumId"], "mediaId": key["mediaId"]})
            batch.delete_item(Key={"albumId": album_id, "mediaId": media_id})
    return len(unique_ids)


def preview_known_keys(album, *, strict=True):
    """Every worker-owned derivative of the album's images: v3 previews
    (pending or ready) and tracked wallpaper JPEGs. Visibility retags and
    image deletion both rely on this set."""
    metadata_by_id = load_preview_metadata(album, strict=strict)
    keys = []
    for image in album.get("images", []) if isinstance(album.get("images", []), list) else []:
        try:
            raw_key = validate_album_media_key(_raw_key(image), album=album)
            media_id = media_id_for_key(raw_key)
        except ValidationError:
            continue
        metadata = metadata_by_id.get(media_id, {})
        keys.extend(validated_preview_keys(image, album, metadata, allow_pending=True).values())
        keys.extend(validated_wallpaper_keys(image, album, metadata))
    return keys


def _raw_key(image):
    if isinstance(image, str):
        return image
    if not isinstance(image, dict):
        return ""
    return image.get("rawKey") or image.get("key") or ""


def find_image_by_media_id(album, media_id):
    if not isinstance(media_id, str) or len(media_id) != 24:
        return None
    for image in album.get("images", []):
        key = _raw_key(image)
        if key and media_id_for_key(key) == media_id:
            return image
    return None


# Mirrors hls_ladder's timeline frame naming (kept dependency-free here; a
# test holds the two together).
SCRUB_FRAMES_VERSION = 1
SCRUB_FRAME_INTERVAL = 2


def scrub_frame_base_key(raw_key):
    stem = raw_key.rsplit(".", 1)[0]
    return f"{stem}_hls/frames/v{SCRUB_FRAMES_VERSION}/{stem.rsplit('/', 1)[-1]}."


def serialize_image(
    image, visibility, *, include_internal=False, album=None, preview_metadata=None, private_media_base=None,
):
    key = normalize_object_key(_raw_key(image))
    source = image if isinstance(image, dict) else {}
    thumb_key = source.get("thumbKey") or ""
    hls_key = source.get("hlsUrl") or ""
    private_base = private_media_base if visibility in PROTECTED_VISIBILITIES else None
    result = {
        "id": media_id_for_key(key),
        "url": media_url(key, visibility, private_media_base=private_base),
        "thumbnailUrl": media_url(thumb_key or key, visibility, private_media_base=private_base),
    }
    if isinstance(source.get("isFavorite"), bool):
        result["isFavorite"] = source["isFavorite"]
    preview_keys = validated_preview_keys(source, album, preview_metadata) if album else {}
    if preview_keys:
        result["previewSrcSet"] = [
            {
                "width": width,
                "url": (
                    public_url(public_preview_key(album.get("albumId"), preview_keys[str(width)]))
                    if visibility == "public"
                    else media_url(preview_keys[str(width)], visibility, private_media_base=private_base)
                ),
            }
            for width in PREVIEW_WIDTHS
        ]
    before = original_comparison_hint(album)
    if before is not None:
        result["before"] = before
    if visibility == "public":
        result["downloadUrl"] = public_url(key)
    else:
        # The signed-cookie policy uses the same TTL, so this expiry also
        # tells the viewer when to refetch the album for fresh cookies.
        result.update(url_expiry_metadata())
        result["freshDownloadRequired"] = True
    for field in ("width", "height", "blurhash", "exif", "thumbnailTime", "altText", "captionVtt", "captionLanguage", "transcript"):
        if field in source:
            if field == "exif" and visibility == "public" and not include_internal:
                # Upload metadata also contains internal calendar fields. Public
                # album responses expose only the documented camera settings.
                stored_exif = source[field] if isinstance(source[field], dict) else {}
                result[field] = {
                    name: str(stored_exif[name])[:160]
                    for name in ("model", "lens", "focalLength", "focalRatio", "shutterSpeed", "iso")
                    if isinstance(stored_exif.get(name), (str, int, float))
                }
            else:
                result[field] = source[field]

    # Relative HLS manifests cannot propagate an S3 signature to segment requests.
    # Protected videos therefore use the signed raw URL unless this response
    # carries album-scoped CloudFront cookies, which the browser also sends
    # for every relative segment under the same album prefix.
    if hls_key and (visibility == "public" or private_base):
        result["hlsUrl"] = media_url(hls_key, visibility, private_media_base=private_base)
        frames = source.get("scrubFrames")
        if isinstance(frames, dict) and frames.get("v") == SCRUB_FRAMES_VERSION:
            # Frame N is this URL plus a 7-digit index and ".jpg".
            result["scrubFrames"] = {
                "url": media_url(scrub_frame_base_key(key), visibility, private_media_base=private_base),
                "interval": SCRUB_FRAME_INTERVAL,
            }
    if include_internal:
        result.update({"rawKey": key, "thumbKey": thumb_key, "hlsKey": hls_key})
        if "originalFilename" in source:
            result["originalFilename"] = source["originalFilename"]
        if preview_keys:
            result.update({"previewVersion": PREVIEW_VERSION, "previewKeys": preview_keys})
        if "mediaConvertJobId" in source:
            result["mediaConvertJobId"] = source["mediaConvertJobId"]
    return result


def serialize_images(album, *, include_internal=False, preview_metadata_by_id=None, private_media_base=None):
    """Serialize album media; ``private_media_base`` must come from
    ``media_signing.private_media_delivery`` for this same album and response.
    """
    visibility = album.get("visibility")
    if visibility not in ALLOWED_VISIBILITIES:
        raise ValidationError("Album has an invalid visibility")
    results = []
    validated_images = []
    for image in album.get("images", []):
        try:
            source = image if isinstance(image, dict) else {"rawKey": image}
            validated = dict(source)
            raw_key = validate_album_media_key(
                _raw_key(source),
                album=album,
            )
            validated["rawKey"] = raw_key
            validated.pop("key", None)
            for field in ("thumbKey", "hlsUrl"):
                if source.get(field):
                    validated[field] = validate_album_media_key(
                        source[field],
                        album=album,
                    )
            validated_images.append(validated)
        except ValidationError:
            # A malformed stored key must not cause an out-of-namespace URL leak.
            continue
    metadata_by_id = (
        load_preview_metadata(album, validated_images)
        if preview_metadata_by_id is None
        else preview_metadata_by_id
    )
    for validated in validated_images:
        media_id = media_id_for_key(validated["rawKey"])
        results.append(serialize_image(
            validated,
            visibility,
            include_internal=include_internal,
            album=album,
            preview_metadata=metadata_by_id.get(media_id),
            private_media_base=private_media_base,
        ))
    return results


PUBLIC_SLUG_PATTERN = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")


def serialize_album_summary(album, *, include_admin=False):
    # Covers stay presigned for protected albums: list views render many
    # albums without holding any album's signed cookies.
    visibility = album.get("visibility")
    if visibility not in ALLOWED_VISIBILITIES:
        raise ValidationError("Album has an invalid visibility")
    cover_key = album.get("coverImageUrl", "")
    cover_url = ""
    if isinstance(cover_key, str) and cover_key.startswith("https://"):
        parsed = urllib.parse.urlsplit(cover_key)
        # Retain only legacy absolute URLs served by this configured CDN.
        if visibility == "public" and cdn_domain() and cover_key.startswith(f"https://{cdn_domain()}/"):
            cover_url = cover_key
    elif cover_key:
        cover_key = validate_album_media_key(cover_key, album=album)
        cover_url = media_url(cover_key, visibility)
    thumb_key = album.get("coverThumbKey", "")
    if thumb_key:
        thumb_key = validate_album_media_key(thumb_key, album=album)
    summary = {
        "albumId": album.get("albumId", ""),
        "type": album.get("type", "photo"),
        "title": album.get("title", ""),
        "description": album.get("description", ""),
        "category": album.get("category", "Uncategorized"),
        "createdAt": album.get("createdAt", ""),
        "uploadedAt": album.get("uploadedAt", ""),
        "visibility": visibility,
        "imageCount": len(album.get("images", [])),
        "coverImageUrl": cover_url,
        "coverThumbnailUrl": media_url(thumb_key, visibility) if thumb_key else cover_url,
        "coverBlurhash": album.get("coverBlurhash", ""),
    }
    # Readable URL (/album/<slug>); only public albums are reachable by one.
    slug = album.get("slug")
    if visibility == "public" and isinstance(slug, str) and PUBLIC_SLUG_PATTERN.fullmatch(slug):
        summary["slug"] = slug
    if visibility == "public" and album.get("type", "photo") == "photo":
        hover_status = album.get("hoverPreviewStatus")
        if hover_status in {"ready", "unavailable"}:
            summary["hoverPreviewStatus"] = hover_status
        manifest_key = validated_hover_preview_manifest_key(album)
        if hover_status == "ready" and manifest_key:
            summary["hoverPreviewManifestUrl"] = public_url(
                public_hover_preview_manifest_key(album.get("albumId"), manifest_key)
            )
            summary["hoverPreviewVersion"] = album.get("hoverPreviewVersion")
    if visibility == "public" and album.get("type") == "video":
        cover_candidates = {value for value in (cover_key, thumb_key) if value}
        cover_video = None
        for image in album.get("images", []):
            if not isinstance(image, dict):
                continue
            image_candidates = {value for value in (_raw_key(image), image.get("thumbKey", "")) if value}
            if cover_candidates.intersection(image_candidates):
                cover_video = image
                break
        if cover_video:
            hls_key = cover_video.get("hlsUrl", "")
            if hls_key:
                try:
                    hls_key = validate_album_media_key(hls_key, album=album)
                except ValidationError:
                    hls_key = ""
                if hls_key:
                    summary["coverHlsUrl"] = media_url(hls_key, visibility)
                    thumbnail_time = cover_video.get("thumbnailTime", 0)
                    try:
                        summary["coverThumbnailTime"] = max(0, min(float(thumbnail_time), 86400))
                    except (TypeError, ValueError):
                        summary["coverThumbnailTime"] = 0
    if visibility in PROTECTED_VISIBILITIES:
        summary.update(url_expiry_metadata())
    if include_admin:
        summary.update(
            {
                "ownerEmail": album.get("ownerEmail", ""),
                "ownerSub": album.get("ownerSub", ""),
                "isShared": bool(album.get("isShared", False)),
                "shareCode": album.get("shareCode", ""),
                "s3Prefix": approved_legacy_prefix(album) or canonical_album_prefix(album.get("albumId")),
                "legacyS3Prefix": approved_legacy_prefix(album) or "",
            }
        )
        if visibility == "unlisted" and isinstance(album.get("publishAt"), str):
            summary["publishAt"] = album["publishAt"]
        former = album.get("trashedFrom")
        if visibility == "unlisted" and isinstance(album.get("trashedAt"), str) and isinstance(former, dict):
            summary["trashedAt"] = album["trashedAt"]
            summary["trashedFrom"] = {
                "visibility": former.get("visibility") if former.get("visibility") in ALLOWED_VISIBILITIES else "unlisted",
                "ownerEmail": former.get("ownerEmail", "") if former.get("visibility") == "private" else "",
                "isShared": former.get("isShared") is True,
            }
    return summary


def serialize_album_detail(album, *, include_admin=False):
    summary = serialize_album_summary(album, include_admin=include_admin)
    summary.pop("imageCount", None)
    qr_key = validated_album_qr_key(album)
    if qr_key and album.get("status", "active") == "active" and (
        album.get("visibility") == "public"
        or (
            album.get("visibility") == "unlisted"
            and bool(album.get("isShared"))
            and isinstance(album.get("shareCode"), str)
            and re.fullmatch(r"[A-Za-z0-9_-]{8,128}", album["shareCode"])
        )
    ):
        # The QR image is shared and embedded outside the album viewer, so it
        # stays presigned rather than depending on the viewer's cookies.
        summary["qrCodeUrl"] = media_url(qr_key, album["visibility"])
    if include_admin:
        summary["backupToGoogleDrive"] = bool(album.get("backupToGoogleDrive", False))
    return summary


def validated_album_qr_key(album):
    if not isinstance(album, dict):
        return ""
    value = album.get("qrCodeKey")
    if not isinstance(value, str):
        return ""
    match = ALBUM_QR_KEY_PATTERN.fullmatch(value)
    if not match or match.group(1) != album.get("albumId"):
        return ""
    try:
        return validate_album_media_key(value, album=album)
    except ValidationError:
        return ""


def _merge_visibility_tag(key, visibility, *, preserve_pending=False):
    if visibility not in ALLOWED_TAG_VALUES:
        raise ValidationError("Invalid media visibility tag")
    key = normalize_object_key(key)
    s3 = get_s3_client()
    existing = []
    try:
        existing = s3.get_object_tagging(Bucket=bucket_name(), Key=key).get("TagSet", [])
    except ClientError as error:
        code = error.response.get("Error", {}).get("Code", "")
        if code in {"NoSuchKey", "404", "NotFound"}:
            return False
        raise
    tags = {item.get("Key"): item.get("Value") for item in existing if item.get("Key")}
    if preserve_pending and tags.get(VISIBILITY_TAG_KEY) not in ALLOWED_VISIBILITIES:
        visibility = PENDING_VISIBILITY
    tags[VISIBILITY_TAG_KEY] = visibility
    tag_set = [{"Key": tag_key, "Value": value} for tag_key, value in sorted(tags.items())]
    s3.put_object_tagging(Bucket=bucket_name(), Key=key, Tagging={"TagSet": tag_set})
    return True


def tag_keys_visibility(keys, visibility):
    seen = set()
    normalized_keys = []
    for key in keys:
        if not key:
            continue
        normalized = normalize_object_key(key)
        if normalized in seen:
            continue
        seen.add(normalized)
        normalized_keys.append(normalized)
    if not normalized_keys:
        return 0

    try:
        configured_workers = int(os.environ.get("MEDIA_TAG_WORKERS", "12"))
    except ValueError:
        configured_workers = 12
    max_workers = max(1, min(configured_workers, 16, len(normalized_keys)))
    # executor.map yields in input order. Any S3 error propagates deterministically
    # and callers leave the album pending (or otherwise unavailable) for retry.
    with ThreadPoolExecutor(max_workers=max_workers, thread_name_prefix="media-tag") as executor:
        results = list(executor.map(lambda key: _merge_visibility_tag(key, visibility), normalized_keys))
    return sum(bool(result) for result in results)


def retag_album_objects(album, keys, visibility):
    """Restrict the complete namespace without publishing abandoned uploads."""
    from media_mutation import object_is_committed
    def retag(key):
        committed = object_is_committed(album, key)
        return _merge_visibility_tag(
            key, visibility if committed or visibility != "public" else PENDING_VISIBILITY,
            preserve_pending=not committed,
        )
    with ThreadPoolExecutor(max_workers=min(12, max(1, len(keys))), thread_name_prefix="privacy-tag") as executor:
        return sum(bool(result) for result in executor.map(retag, keys))


def album_known_keys(album):
    keys = [
        album.get("coverImageUrl", ""),
        album.get("coverThumbKey", ""),
        validated_album_qr_key(album),
        validated_hover_preview_manifest_key(album),
    ]
    for image in album.get("images", []):
        if isinstance(image, dict):
            keys.extend((image.get("rawKey", ""), image.get("key", ""), image.get("thumbKey", ""), image.get("hlsUrl", "")))
        elif isinstance(image, str):
            keys.append(image)
    validated = []
    for key in keys:
        if not isinstance(key, str) or not key or key.startswith("http"):
            continue
        try:
            validated.append(validate_album_media_key(key, album=album))
        except ValidationError:
            continue
    return [*validated, *preview_known_keys(album)]


def tag_preview_visibility(album, visibility):
    return tag_keys_visibility(preview_known_keys(album), visibility)


def _hls_prefixes(album):
    prefixes = []
    for image in album.get("images", []):
        raw_key = _raw_key(image)
        if not raw_key:
            continue
        try:
            raw_key = validate_album_media_key(raw_key, album=album)
        except ValidationError:
            continue
        prefixes.append(raw_key.rsplit(".", 1)[0] + "_hls/")
    return prefixes


def tag_album_visibility(album, visibility, *, include_derivatives=False, max_derivatives=5000):
    if visibility not in ALLOWED_VISIBILITIES:
        raise ValidationError("Invalid album visibility")
    tagged = tag_keys_visibility(album_known_keys(album), visibility)
    if not include_derivatives:
        return tagged

    s3 = get_s3_client()
    remaining = max_derivatives
    derivative_keys = []
    for prefix in _hls_prefixes(album):
        paginator = s3.get_paginator("list_objects_v2")
        for page in paginator.paginate(Bucket=bucket_name(), Prefix=prefix, PaginationConfig={"MaxItems": remaining + 1}):
            page_keys = [item["Key"] for item in page.get("Contents", []) if item.get("Key")]
            if len(page_keys) > remaining:
                raise RuntimeError("Album visibility requires resumable processing")
            derivative_keys.extend(page_keys)
            remaining -= len(page_keys)
    return tagged + tag_keys_visibility(derivative_keys, visibility)
