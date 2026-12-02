"""Build immutable public catalog objects before advancing the edge selector."""

import base64
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
import hashlib
import hmac
import json
import logging
import os
from pathlib import Path
import re
import secrets
import time
from urllib.parse import quote

import boto3
from boto3.dynamodb.types import TypeDeserializer
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

SELECTOR = Path(__file__).with_name("photo_api_selector.js")
STATE_KEY = "state/catalog.json"
SIGNING_KEY = "state/signing-key"
CACHE_CONTROL = "public, max-age=0, s-maxage=86400"
MAX_FUNCTION_BYTES = 10 * 1024
MAX_ALBUMS = 250
MAX_PHOTOS = 10_000
MAX_PAGES = 20
LIST_PAGE_SIZE = 200
CATALOG_FORMAT_VERSION = "derivatives-v1"
PREVIEW_VERSION = 3
PREVIEW_WIDTHS = ("640", "960", "1440", "1920")
WALLPAPER_VERSION = 1
# Wallpaper JPEGs carry a camera-settings EXIF subset from this revision on.
WALLPAPER_EXIF_VERSION = 1
WALLPAPER_WIDTHS = ("2560", "3840", "5120")
# The selector's TIERS list uses this order. The first tier is the default and supplies the base counts.
TIERS = ("jpeg/3840", "jpeg/2560", "jpeg/5120", "webp/640", "webp/960", "webp/1440", "webp/1920")
# Hourly runs always republish, so a selector survives two missed runs before it closes.
HEARTBEAT_SECONDS = 50 * 60
EXPIRY_SECONDS = 4 * 3600
# Must stay below the 30-day catalog lifecycle expiry with margin; each
# rotation rewrites every catalog object, so a longer window means fewer PUTs.
ROTATION_SECONDS = 25 * 86400
ALBUM_KEY_CHARS = 8
VERSION_CHARS = 10
WALLPAPER_REQUEST_SECONDS = 6 * 3600
MAX_WALLPAPER_REQUESTS = 600
SLUG = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
ALBUM_ID = re.compile(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}")
LEGACY_PREFIX = re.compile(r"albums/[a-z0-9](?:[a-z0-9._-]{0,198}[a-z0-9])?/")
IMAGE_TYPE = re.compile(r"\.(?:jpe?g|png|webp)$", re.IGNORECASE)
UNSAFE_SEGMENT = re.compile(r"[\\\x00-\x1f\x7f]")
SHA256 = re.compile(r"[a-f0-9]{64}")
# Mirrors the selector's IMAGE_KEY. Original files never match, so they can never be signed.
DERIVATIVE_KEY = re.compile(
    r"albums/[a-z0-9](?:[a-z0-9._-]{0,198}[a-z0-9])?/(?:preview/v3/[a-f0-9]{24}-w(?:640|960|1440|1920)\.webp"
    r"|wallpaper/v1/[a-f0-9]{24}-w(?:2560|3840|5120)\.jpg)"
)
MISSING = {"403", "404", "AccessDenied", "NoSuchKey", "NotFound"}
CLIENT_CONFIG = Config(connect_timeout=3, read_timeout=12, max_pool_connections=32,
                       retries={"mode": "standard", "total_max_attempts": 3})
logger = logging.getLogger(__name__)


def encoded(data):
    return json.dumps(data, ensure_ascii=True, separators=(",", ":"), sort_keys=True).encode()


def digest(data):
    return base64.urlsafe_b64encode(hashlib.sha256(encoded(data)).digest()[:12]).decode()


def version_id(data):
    # Catalog versions are embedded once per album in the size-limited selector.
    return digest(data)[:VERSION_CHARS]


def deserialize(row):
    deserializer = TypeDeserializer()
    return {key: deserializer.deserialize(value) for key, value in row.items()}


def query_items(ddb, **query):
    for _ in range(MAX_PAGES):
        result = ddb.query(**query)
        yield from map(deserialize, result["Items"])
        cursor = result.get("LastEvaluatedKey")
        if not cursor:
            return
        query["ExclusiveStartKey"] = cursor
    raise RuntimeError("Catalog query exceeds its page limit")


def public_album(album):
    return (
        album.get("visibility") == "public"
        and album.get("status", "active") == "active"
        and album.get("type", "photo") == "photo"
        and not album.get("pendingVisibilityChange")
    )


def dimensions(image, field):
    value = image.get(field)
    if value is None or isinstance(value, bool) or not isinstance(value, (int, float, Decimal)):
        return None
    return int(value) if 0 < value <= 100_000 and int(value) == value else None


def eligible_images(album, images):
    prefix = f"albums/{album['albumId']}/"
    legacy = album.get("legacyS3Prefix")
    prefixes = (prefix, legacy) if isinstance(legacy, str) and LEGACY_PREFIX.fullmatch(legacy) else (prefix,)
    result = {}
    for image in images:
        if not isinstance(image, dict):
            continue
        key = image.get("rawKey") or image.get("key")
        if (not isinstance(key, str) or not key.startswith(prefixes) or
                len(key.encode()) > 1024 or not IMAGE_TYPE.search(key) or
                any(part in {"", ".", ".."} or UNSAFE_SEGMENT.search(part) for part in key.split("/"))):
            continue
        result[key] = [key, image.get("isFavorite") is True, dimensions(image, "width"), dimensions(image, "height")]
    return [result[key] for key in sorted(result)]


def integer(value):
    return value if isinstance(value, (int, Decimal)) and not isinstance(value, bool) else None


def tier_descriptors(album_id, media_id, row, source_hash):
    """Return validated derivative descriptors from a ready preview metadata row."""
    tiers = [("webp", width, f"albums/{album_id}/preview/v{PREVIEW_VERSION}/{media_id}-w{width}.webp",
              row.get("previewKeys"), row.get("dimensions")) for width in PREVIEW_WIDTHS]
    if (integer(row.get("wallpaperVersion")) == WALLPAPER_VERSION and
            row.get("wallpaperSourceSha256") == source_hash):
        tiers += [("jpeg", width, f"albums/{album_id}/wallpaper/v{WALLPAPER_VERSION}/{media_id}-w{width}.jpg",
                   row.get("wallpaperKeys"), row.get("wallpaperDimensions")) for width in WALLPAPER_WIDTHS]
    exif_version = integer(row.get("wallpaperExifVersion"))
    result = {}
    for kind, width, expected, keys, sizes in tiers:
        if not isinstance(keys, dict) or not isinstance(sizes, dict) or keys.get(width) != expected:
            continue
        size = sizes.get(width)
        if not isinstance(size, dict) or dimensions(size, "width") != int(width):
            continue
        height = dimensions(size, "height")
        if height:
            # A regenerated JPEG changes the album digest, so its catalog bytes refresh.
            result[f"{kind}/{width}"] = [expected, height, source_hash] + (
                [int(exif_version or 0)] if kind == "jpeg" else [])
    return result


def preview_descriptors(ddb, table, album_id, images):
    """Return derivative descriptors by media ID and the raw keys that still need wallpapers."""
    if not images:
        return {}, []
    try:
        rows = {
            row["mediaId"]: row for row in query_items(
                ddb, TableName=table, KeyConditionExpression="albumId = :album",
                ExpressionAttributeValues={":album": {"S": album_id}},
                ProjectionExpression=("mediaId,#status,previewVersion,previewKeys,dimensions,sourceSha256,"
                                      "wallpaperVersion,wallpaperKeys,wallpaperDimensions,wallpaperSourceSha256,"
                                      "wallpaperExifVersion"),
                ExpressionAttributeNames={"#status": "status"},
            )
        }
    except (BotoCoreError, ClientError, RuntimeError) as error:
        logger.warning("photo_api_preview_metadata_unavailable error_type=%s", type(error).__name__)
        return {}, []

    descriptors = {}
    wallpaper_jobs = []
    for key, *_ in images:
        media_id = photo_id(key)
        row = rows.get(media_id)
        if not row or row.get("status") != "ready" or row.get("previewVersion") != PREVIEW_VERSION:
            continue
        source_hash = row.get("sourceSha256")
        if not isinstance(source_hash, str) or not SHA256.fullmatch(source_hash):
            continue
        if (integer(row.get("wallpaperVersion")) != WALLPAPER_VERSION or
                row.get("wallpaperSourceSha256") != source_hash or
                integer(row.get("wallpaperExifVersion")) != WALLPAPER_EXIF_VERSION):
            wallpaper_jobs.append(key)
        tiers = tier_descriptors(album_id, media_id, row, source_hash)
        if tiers:
            descriptors[media_id] = tiers
    return descriptors, wallpaper_jobs


def load_album(ddb, albums, media, previews, album_id):
    album = deserialize(ddb.get_item(TableName=albums, Key={"albumId": {"S": album_id}},
                                     ConsistentRead=True).get("Item", {}))
    slug = album.get("slug")
    if not public_album(album) or not isinstance(slug, str) or len(slug) > 60 or not SLUG.fullmatch(slug):
        return None
    images = album.get("images") or []
    if album.get("mediaStoreVersion") == 1:
        images = query_items(ddb, TableName=media, KeyConditionExpression="albumId = :album",
                             ExpressionAttributeValues={":album": {"S": album_id}}, ConsistentRead=True)
    eligible = eligible_images(album, images)
    descriptors, wallpaper_jobs = preview_descriptors(ddb, previews, album_id, eligible)
    return slug, eligible, descriptors, [(album_id, key) for key in wallpaper_jobs]


def read_private(s3, bucket, key):
    try:
        with s3.get_object(Bucket=bucket, Key=key)["Body"] as body:
            return body.read()
    except ClientError as error:
        # The publisher can list the exact state key prefix, so absence is a 404.
        if error.response["Error"]["Code"] in {"NoSuchKey", "404", "NotFound"}:
            return None
        raise


def signing_key(s3, bucket):
    current = read_private(s3, bucket, SIGNING_KEY)
    if current is None:
        current = secrets.token_hex(32).encode()
        s3.put_object(Bucket=bucket, Key=SIGNING_KEY, Body=current, IfNoneMatch="*")
    if not re.fullmatch(rb"[a-f0-9]{64}", current):
        raise RuntimeError("Photo API signing key is invalid")
    return current


def photo_id(key):
    return hashlib.sha256(key.encode()).hexdigest()[:24]


def image_url(domain, secret, key):
    if not DERIVATIVE_KEY.fullmatch(key):
        raise ValueError("Only versioned public derivatives can be signed")
    key_token = base64.urlsafe_b64encode(key.encode()).rstrip(b"=")
    signature = hmac.new(secret, key_token, hashlib.sha256).hexdigest()
    return f"https://{domain}/v1/images/{signature}/{key_token.decode()}"


def head_image(s3, bucket, key):
    try:
        return s3.head_object(Bucket=bucket, Key=key)
    except ClientError as error:
        if error.response["Error"]["Code"] in MISSING:
            return {}
        raise


def base_photo(slug, image):
    key, featured, *_ = image
    return {
        "id": photo_id(key),
        "albumSlug": slug,
        "albumUrl": "https://iantruongphotography.com/album/" + quote(slug),
        "featured": featured,
        "fallbackUsed": False,
    }


def build_derivative(s3, bucket, domain, secret, photo, tier, descriptor):
    """HEAD one derivative and return (catalog photo or None, whether the album should be retried)."""
    key, height, source_hash = descriptor[:3]
    kind, width = tier.split("/")
    try:
        metadata = head_image(s3, bucket, key)
    except (BotoCoreError, ClientError) as error:
        logger.warning("photo_api_derivative_object_unavailable error_type=%s", type(error).__name__)
        return None, True
    length = metadata.get("ContentLength", 0)
    user_metadata = metadata.get("Metadata", {})
    if (metadata.get("ContentType", "").split(";", 1)[0] != f"image/{kind}" or length <= 0 or
            user_metadata.get("source-sha256") != source_hash or
            (kind == "jpeg" and user_metadata.get("wallpaper-version") != str(WALLPAPER_VERSION))):
        return None, True
    return {**photo, "imageUrl": image_url(domain, secret, key),
            "width": int(width), "height": height, "bytes": length}, False


def catalog_objects(version, photos, prefix=""):
    featured = [photo for photo in photos if photo["featured"]]
    pools = {"all": photos}
    if featured:
        pools["featured"] = featured
    else:
        pools["fallback"] = [{**photo, "fallbackUsed": True} for photo in photos]
    for name, pool in pools.items():
        for index, photo in enumerate(pool):
            yield f"catalog/{version}/{prefix}{name}/{index}.json", encoded(photo)


def list_objects(version, photos, include_fallback=True, page_size=LIST_PAGE_SIZE, prefix=""):
    featured = [photo for photo in photos if photo["featured"]]
    pools = []
    if photos:
        pools.append(("all", photos, False))
    if featured:
        pools.append(("featured", featured, False))
    elif include_fallback and photos:
        pools.append(("fallback", [{**photo, "fallbackUsed": True} for photo in photos], True))
    for name, pool, fallback_used in pools:
        total_pages = (len(pool) + page_size - 1) // page_size
        for page in range(total_pages):
            chunk = pool[page * page_size:(page + 1) * page_size]
            next_cursor = str(page + 1) if page + 1 < total_pages else None
            body = encoded({
                "items": chunk,
                "fallbackUsed": fallback_used,
                "nextCursor": next_cursor,
            })
            yield f"catalog/{version}/{prefix}{name}/page-{page}.json", body


def pool_counts(photos):
    return [len(photos), sum(photo["featured"] for photo in photos)]


def pool_entry(version, tiers):
    """Encode a pool as "version,all,featured[,tier tokens]" relative to the default tier's counts."""
    base = pool_counts(tiers[TIERS[0]])
    tokens = []
    for tier in TIERS[1:]:
        counts = pool_counts(tiers[tier])
        if counts == base:
            tokens.append("")
        else:
            tokens.append(f"{counts[0]}:{counts[1]}" if counts[1] else str(counts[0]))
    while tokens and not tokens[-1]:
        tokens.pop()
    return ",".join([version, *map(str, base), *tokens])


def album_key(slug):
    return hashlib.sha256(slug.encode()).hexdigest()[:ALBUM_KEY_CHARS]


def album_pools(published):
    """Join album pools under short slug hashes. The selector hashes the requested slug the same way."""
    keys = {slug: album_key(slug) for slug in published}
    if len(set(keys.values())) != len(keys):
        raise RuntimeError("Public catalog has colliding album keys")
    return " ".join(keys[slug] + published[slug] for slug in sorted(published))


def compact_selector(source):
    lines = []
    for raw_line in source.splitlines():
        line = raw_line.strip()
        if not line or line.startswith((b"//", b"/*")):
            continue
        lines.append(line)
    return b"\n".join(lines)


def selector_code(albums, secret, expires, global_pool=None):
    source = compact_selector(SELECTOR.read_bytes())
    marker = rb"\bsnapshot\s*=\s*null\b"
    if len(re.findall(marker, source)) != 1:
        raise RuntimeError("Edge selector snapshot marker is missing")
    payload = {"albums": albums, "signingKey": secret.decode(), "expires": expires * 1000}
    if global_pool is not None:
        payload["global"] = global_pool
    snapshot = encoded(payload)
    code = re.sub(marker, lambda _: b"snapshot=" + snapshot, source)
    if len(code) > MAX_FUNCTION_BYTES:
        raise RuntimeError("Edge selector exceeds the CloudFront Functions code limit")
    return code


def publish_selector(cloudfront, function, code):
    current = cloudfront.describe_function(Name=function, Stage="DEVELOPMENT")
    config = current["FunctionSummary"]["FunctionConfig"]
    update = cloudfront.update_function(Name=function, IfMatch=current["ETag"],
                                        FunctionConfig=config, FunctionCode=code)
    cloudfront.publish_function(Name=function, IfMatch=update["ETag"])


def write_catalog(s3, bucket, pool, version, objects):
    # A timed-out run may have written part of this immutable version before it reached the selector.
    pages = s3.get_paginator("list_objects_v2").paginate(Bucket=bucket, Prefix=f"catalog/{version}/")
    existing = {entry["Key"] for page in pages for entry in page.get("Contents", [])}

    def write_object(item):
        key, body = item
        s3.put_object(Bucket=bucket, Key=key, Body=body, ContentType="application/json",
                      CacheControl=CACHE_CONTROL)

    list(pool.map(write_object, (item for item in objects if item[0] not in existing)))


def request_wallpapers(sqs, queue_url, candidates, requested, now):
    """Ask the preview worker for missing wallpapers, at most once per photo every six hours."""
    recent = {
        media_id: at for media_id, at in requested.items()
        if isinstance(at, int) and now - WALLPAPER_REQUEST_SECONDS < at <= now
    }
    due = [job for job in sorted(set(candidates)) if photo_id(job[1]) not in recent][:MAX_WALLPAPER_REQUESTS]
    sent = 0
    for offset in range(0, len(due), 10):
        batch = due[offset:offset + 10]
        try:
            response = sqs.send_message_batch(QueueUrl=queue_url, Entries=[
                {"Id": str(index), "MessageBody": json.dumps(
                    {"albumId": album_id, "rawKey": raw_key, "previewVersion": PREVIEW_VERSION},
                    separators=(",", ":"), sort_keys=True)}
                for index, (album_id, raw_key) in enumerate(batch)
            ])
        except (BotoCoreError, ClientError) as error:
            logger.warning("photo_api_wallpaper_request_failed error_type=%s", type(error).__name__)
            break
        for entry in response.get("Successful", []):
            recent[photo_id(batch[int(entry["Id"])][1])] = now
            sent += 1
        if response.get("Failed"):
            logger.warning("photo_api_wallpaper_request_rejected count=%d", len(response["Failed"]))
    return recent, sent


def handler(_event, _context):
    started = int(time.time())
    region = os.environ["IMAGES_REGION"]
    s3 = boto3.client("s3", config=CLIENT_CONFIG)
    image_s3 = boto3.client("s3", region_name=region, config=CLIENT_CONFIG)
    ddb = boto3.client("dynamodb", region_name=region, config=CLIENT_CONFIG)
    albums = os.environ["ALBUMS_TABLE"]
    media = os.environ["ALBUM_MEDIA_TABLE"]
    preview_table = os.environ["PREVIEW_METADATA_TABLE"]
    bucket = os.environ["CATALOG_BUCKET"]
    images_bucket = os.environ["IMAGES_BUCKET"]
    domain = os.environ["PHOTO_API_DOMAIN"]
    queue_url = os.environ.get("PREVIEW_QUEUE_URL", "")
    secret = signing_key(s3, bucket)
    signing_key_id = hashlib.sha256(secret).hexdigest()[:16]
    state = json.loads(read_private(s3, bucket, STATE_KEY) or "{}")
    previous = state.get("albums", {})
    index = {}
    objects_written = 0
    album_ids = sorted({
        row["albumId"] for row in query_items(
            ddb, TableName=albums, IndexName="VisibilityCreatedAtIndex",
            KeyConditionExpression="visibility = :public",
            ExpressionAttributeValues={":public": {"S": "public"}},
            ProjectionExpression="albumId",
        ) if ALBUM_ID.fullmatch(row["albumId"])
    })
    if len(album_ids) > MAX_ALBUMS:
        raise RuntimeError("Public catalog exceeds its album limit")

    with ThreadPoolExecutor(max_workers=24) as pool:
        records = [entry for entry in pool.map(
            lambda aid: load_album(ddb, albums, media, preview_table, aid), album_ids
        ) if entry]
        if sum(len(images) for _, images, _, _ in records) > MAX_PHOTOS:
            raise RuntimeError("Public catalog exceeds its photo limit")
        wallpaper_candidates = [job for *_, jobs in records for job in jobs]
        for slug, images, descriptors, _ in records:
            if slug in index:
                raise RuntimeError("Public catalog has duplicate album slugs")
            source = digest([CATALOG_FORMAT_VERSION, slug, domain, signing_key_id,
                             started // ROTATION_SECONDS, images, descriptors])
            old = previous.get(slug, {})
            if old.get("source") == source and old.get("retryAfter", 0) > started and isinstance(old.get("tiers"), dict):
                index[slug] = old
                continue

            # Photos without a validated derivative are absent from that tier. Originals are never a fallback.
            candidates = [
                (base_photo(slug, image), tier, descriptors[photo_id(image[0])][tier])
                for image in images for tier in TIERS
                if tier in descriptors.get(photo_id(image[0]), {})
            ]
            tiers = {tier: [] for tier in TIERS}
            complete = True
            for (photo, retry), (_, tier, _) in zip(pool.map(
                lambda candidate: build_derivative(image_s3, images_bucket, domain, secret, *candidate),
                candidates,
            ), candidates):
                if photo:
                    tiers[tier].append(photo)
                if retry:
                    complete = False
            version = version_id([source, tiers])
            if old.get("version") != version:
                album_objects = []
                for tier, photos in tiers.items():
                    prefix = f"{tier}/"
                    album_objects.extend(catalog_objects(version, photos, prefix=prefix))
                    album_objects.extend(list_objects(version, photos, prefix=prefix))
                write_catalog(s3, bucket, pool, version, album_objects)
                objects_written += len(album_objects)
            index[slug] = {
                "source": source,
                "version": version,
                "pool": pool_entry(version, tiers),
                "tiers": tiers,
                "retryAfter": started + (ROTATION_SECONDS if complete else HEARTBEAT_SECONDS),
            }
        all_tiers = {
            tier: [photo for slug in sorted(index) for photo in index[slug]["tiers"][tier]]
            for tier in TIERS
        }
        global_version = version_id([CATALOG_FORMAT_VERSION, started // ROTATION_SECONDS, all_tiers])
        global_pool = pool_entry(global_version, all_tiers)
        if any(all_tiers.values()) and state.get("global") != global_pool:
            global_objects = []
            for tier, photos in all_tiers.items():
                global_objects.extend(list_objects(global_version, photos, include_fallback=False, prefix=f"{tier}/"))
            write_catalog(s3, bucket, pool, global_version, global_objects)
    published = {slug: entry["pool"] for slug, entry in index.items() if any(entry["tiers"].values())}
    previous_pools = {
        slug: entry.get("pool") for slug, entry in previous.items()
        if isinstance(entry.get("tiers"), dict) and any(entry["tiers"].values())
    }
    selector_digest = hashlib.sha256(SELECTOR.read_bytes()).hexdigest()
    publish = (published != previous_pools or global_pool != state.get("global")
               or state.get("publishedAt", 0) + HEARTBEAT_SECONDS <= started
               or state.get("selectorDigest") != selector_digest)
    if publish:
        code = selector_code(album_pools(published), secret, started + EXPIRY_SECONDS, global_pool=global_pool)
        publish_selector(boto3.client("cloudfront", config=CLIENT_CONFIG), os.environ["SELECTOR_NAME"], code)

    requested = state.get("wallpaperRequests", {})
    requested = requested if isinstance(requested, dict) else {}
    wallpaper_requests = 0
    if queue_url:
        requested, wallpaper_requests = request_wallpapers(
            boto3.client("sqs", region_name=region, config=CLIENT_CONFIG),
            queue_url, wallpaper_candidates, requested, started,
        )
    if publish or index != previous or requested != state.get("wallpaperRequests", {}):
        s3.put_object(Bucket=bucket, Key=STATE_KEY, ContentType="application/json", Body=encoded({
            "albums": index,
            "global": global_pool,
            "publishedAt": started if publish else state["publishedAt"],
            "selectorDigest": selector_digest,
            "wallpaperRequests": requested,
        }))
    default_counts = [int(value) for value in global_pool.split(",")[1:3]]
    return {
        "albums": len(published),
        "photos": default_counts[0],
        "featured": default_counts[1],
        "catalogObjectsWritten": objects_written,
        "wallpapersMissing": len(wallpaper_candidates),
        "wallpaperRequests": wallpaper_requests,
        "published": publish,
    }
