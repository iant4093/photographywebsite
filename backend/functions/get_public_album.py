"""Anonymous public album JSON plus safe server-rendered social metadata."""

import html
import hashlib
import logging
import os
import re
import secrets
import threading
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import boto3

import album_slugs
from aws_request_config import request_config
from boto3.dynamodb.conditions import Attr, Key

from explore_budget import ExploreBudget, ExploreUnavailable, current_budget, read as budgeted_read

from cursor_helpers import decode_cursor, encode_cursor
from explore_index import (
    EXPOSURE_DEFINITIONS,
    EXPOSURE_READY_SORT_KEY,
    FACETS_PARTITION,
    FACET_RECORD_TYPE,
    INDEX_PREFIX,
    INDEX_RECORD_TYPE,
    INDEX_VERSION,
    READY_RECORD_TYPE,
    READY_SORT_KEY,
    SYSTEM_PARTITION,
    TEMPORAL_VERSION,
    TEMPORAL_READY_SORT_KEY,
    TIME_OF_DAY_DEFINITIONS,
    SEASON_DEFINITIONS,
    exposure_bucket,
    facet_partition,
)
from media_access import (
    album_media_prefixes,
    bucket_name,
    find_image_by_media_id,
    media_id_for_key,
    load_preview_metadata_for_albums,
    public_preview_key,
    public_url,
    serialize_album_detail,
    serialize_images,
    validate_album_media_key,
    validated_preview_keys,
)
from featured_photo_pools import featured_images, load_featured_references
from random_photo_pools import compact_reference, load_pool_references, normalized_category
from original_comparison_access import (
    original_comparison_hint,
    original_comparisons_enabled,
)
from response_helpers import error_response, internal_error, json_response
from validation_helpers import ValidationError, require_string, validate_uuid


dynamodb = boto3.resource("dynamodb", config=request_config())
dynamodb_client = boto3.client("dynamodb", config=request_config())
table = dynamodb.Table(os.environ["ALBUMS_TABLE"])
s3 = boto3.client("s3", config=request_config())

logger = logging.getLogger("photography_api.public_album")
SITE_ORIGIN = "https://iantruongphotography.com"
SITE_TITLE = "Ian Truong Photography"
SITE_DESCRIPTION = (
    "Ian Truong Photography — a portfolio of wildlife, portraits, sports, travel, and landscapes."
)
HERO_IMAGE_URL = "https://{}/site/hero/current/hero.jpg"
MAX_SHELL_BYTES = 512 * 1024
# The rendered document is cached at the edge for an hour, so renders are rare;
# each one should read the current shell so a frontend deploy is not pinned to
# a stale shell. This only coalesces bursts of concurrent cold renders.
SHELL_CACHE_SECONDS = 5
_shell_cache = {"html": None, "expires_at": 0.0}
_shell_lock = threading.Lock()
_SOCIAL_META_PATTERN = re.compile(
    r"\s*<meta\s+(?:property|name)=[\"'](?:og:[^\"']+|twitter:[^\"']+)[\"'][^>]*?/?>",
    re.IGNORECASE,
)
_CANONICAL_PATTERN = re.compile(
    r"<link\s+rel=[\"']canonical[\"']\s+href=[\"'][^\"']*[\"']\s*/?>",
    re.IGNORECASE,
)
_TITLE_PATTERN = re.compile(r"<title>.*?</title>", re.IGNORECASE | re.DOTALL)
_DESCRIPTION_PATTERN = re.compile(
    r"<meta\s+name=[\"']description[\"']\s+content=[\"'][^\"']*[\"']\s*/?>",
    re.IGNORECASE,
)
RANDOM_PHOTO_LIMIT = 80
FALLBACK_MAX_PAGES = 8
FALLBACK_PAGE_SIZE = 50
FALLBACK_SECONDS = 5


class PhotoFeedUnavailable(Exception):
    """Do not amplify a provider outage or return a misleading partial feed."""

EXPLORE_VERSION = 2
EXPLORE_DEFAULT_LIMIT = 24
EXPLORE_MAX_LIMIT = 48
# DynamoDB still caps every Scan response at 1 MiB. A larger evaluated-item
# limit removes dozens of sequential network round trips on a cold filter while
# retaining that service-side response bound.
EXPLORE_SCAN_LIMIT = 1000
EXPLORE_MAX_SCAN_PAGES = 40
EXPLORE_COLOR_ORDER = (
    "blue", "cyan", "green", "yellow", "orange", "red", "pink", "purple", "monochrome",
)
EXPLORE_COLORS = frozenset(EXPLORE_COLOR_ORDER)
EXPLORE_TIME_ORDER = TIME_OF_DAY_DEFINITIONS
EXPLORE_SEASON_ORDER = SEASON_DEFINITIONS
EXPLORE_PROJECTION = (
    "albumId,mediaId,previewVersion,previewKeys,#status,dimensions,exploreVersion,"
    "palette,colorFamilies,lens,lensKey,exposureBuckets,temporalVersion,"
    "timeOfDayBucket,seasonBucket"
)
EXPLORE_INDEX_CURSOR_PATTERN = re.compile(
    r"^[a-f0-9]{16}#[0-9a-f-]{36}#[a-f0-9]{24}$"
)
EXPLORE_INDEX_MAX_EVALUATED = 5000
EXPLORE_INDEX_SPARE = 8
EXPLORE_INDEX_MAX_ROUNDS = 3
_index_readiness = {"ready": False, "expires_at": 0.0}
_index_readiness_lock = threading.Lock()
_exposure_index_readiness = {"ready": False, "expires_at": 0.0}
_exposure_index_readiness_lock = threading.Lock()
_temporal_index_readiness = {"ready": False, "expires_at": 0.0}
_temporal_index_readiness_lock = threading.Lock()
_exposure_items_cache = {"items": None, "expires_at": 0.0}
_exposure_items_lock = threading.Lock()


def _preview_table():
    return dynamodb.Table(os.environ["PREVIEW_METADATA_TABLE"])


def _explore_index_ready():
    now = time.monotonic()
    with _index_readiness_lock:
        if now < _index_readiness["expires_at"]:
            return _index_readiness["ready"]
        item = budgeted_read(_preview_table().get_item,
            Key={"albumId": SYSTEM_PARTITION, "mediaId": READY_SORT_KEY},
            ConsistentRead=False,
            ProjectionExpression="recordType,indexVersion",
        ).get("Item")
        ready = bool(
            isinstance(item, dict)
            and item.get("recordType") == READY_RECORD_TYPE
            and item.get("indexVersion") == INDEX_VERSION
        )
        # A not-ready result is short-lived so a completed guarded backfill can
        # activate quickly without requiring a Lambda recycle.
        _index_readiness.update(ready=ready, expires_at=now + (30 if ready else 5))
        return ready


def _exposure_index_ready():
    now = time.monotonic()
    with _exposure_index_readiness_lock:
        if now < _exposure_index_readiness["expires_at"]:
            return _exposure_index_readiness["ready"]
        item = budgeted_read(_preview_table().get_item,
            Key={"albumId": SYSTEM_PARTITION, "mediaId": EXPOSURE_READY_SORT_KEY},
            ConsistentRead=False,
            ProjectionExpression="recordType,indexVersion",
        ).get("Item")
        ready = bool(
            isinstance(item, dict)
            and item.get("recordType") == READY_RECORD_TYPE
            and item.get("indexVersion") == INDEX_VERSION
        )
        _exposure_index_readiness.update(ready=ready, expires_at=now + (30 if ready else 5))
        return ready


def _temporal_index_ready():
    now = time.monotonic()
    with _temporal_index_readiness_lock:
        if now < _temporal_index_readiness["expires_at"]:
            return _temporal_index_readiness["ready"]
        item = budgeted_read(_preview_table().get_item,
            Key={"albumId": SYSTEM_PARTITION, "mediaId": TEMPORAL_READY_SORT_KEY},
            ConsistentRead=False,
            ProjectionExpression="recordType,indexVersion,temporalVersion",
        ).get("Item")
        ready = bool(
            isinstance(item, dict)
            and item.get("recordType") == READY_RECORD_TYPE
            and item.get("indexVersion") == INDEX_VERSION
            and item.get("temporalVersion") == TEMPORAL_VERSION
        )
        _temporal_index_readiness.update(ready=ready, expires_at=now + (30 if ready else 5))
        return ready


def _reset_explore_index_cache_for_tests():
    with _index_readiness_lock:
        _index_readiness.update(ready=False, expires_at=0.0)
    with _exposure_index_readiness_lock:
        _exposure_index_readiness.update(ready=False, expires_at=0.0)
    with _temporal_index_readiness_lock:
        _temporal_index_readiness.update(ready=False, expires_at=0.0)
    with _exposure_items_lock:
        _exposure_items_cache.update(items=None, expires_at=0.0)


def _positive_limit(value, default=EXPLORE_DEFAULT_LIMIT, maximum=EXPLORE_MAX_LIMIT):
    if value in (None, ""):
        return default
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        raise ValidationError("limit must be an integer") from None
    if parsed < 1 or parsed > maximum:
        raise ValidationError(f"limit must be between 1 and {maximum}")
    return parsed


def _explore_seed(value=None):
    if value in (None, ""):
        return secrets.token_hex(8)
    if not isinstance(value, str) or not re.fullmatch(r"[0-9a-f]{16}", value):
        raise ValidationError("seed must be 16 lowercase hexadecimal characters")
    return value


def _validate_shuffle_params(params):
    seed = params.get("seed")
    if seed not in (None, ""):
        _explore_seed(seed)
        if params.get("cursor"):
            raise ValidationError("seed cannot be combined with a cursor")


def _normalized_lens(value):
    if not isinstance(value, str):
        raise ValidationError("lens is required")
    normalized = " ".join(value.strip().split())[:160]
    if not normalized:
        raise ValidationError("lens is required")
    return normalized


def _batch_albums(album_ids):
    identifiers = sorted({value for value in album_ids if isinstance(value, str) and value})
    if not identifiers:
        return {}
    records = {}
    for offset in range(0, len(identifiers), 100):
        keys = [{"albumId": album_id} for album_id in identifiers[offset:offset + 100]]
        request = {
            table.name: {
                "Keys": keys,
                "ConsistentRead": False,
                "ProjectionExpression": (
                    "albumId,#status,#visibility,#type,title,category,createdAt,images,legacyS3Prefix"
                ),
                "ExpressionAttributeNames": {
                    "#status": "status",
                    "#visibility": "visibility",
                    "#type": "type",
                },
            }
        }
        for _attempt in range(3):
            response = budgeted_read(dynamodb.batch_get_item, RequestItems=request)
            for item in response.get("Responses", {}).get(table.name, []):
                if isinstance(item, dict) and isinstance(item.get("albumId"), str):
                    records[item["albumId"]] = item
            unprocessed = response.get("UnprocessedKeys", {}).get(table.name, {}).get("Keys", [])
            if not unprocessed:
                break
            request[table.name]["Keys"] = unprocessed
        else:
            raise RuntimeError("Album visibility verification remained unprocessed")
    return records


def _batch_preview_metadata(references):
    identities = sorted({
        (item.get("sourceAlbumId"), item.get("sourceMediaId"))
        for item in references
        if isinstance(item, dict)
        and isinstance(item.get("sourceAlbumId"), str)
        and isinstance(item.get("sourceMediaId"), str)
    })
    records = {}
    for offset in range(0, len(identities), 100):
        request = {
            _preview_table().name: {
                "Keys": [
                    {"albumId": album_id, "mediaId": media_id}
                    for album_id, media_id in identities[offset:offset + 100]
                ],
                "ConsistentRead": False,
                "ProjectionExpression": EXPLORE_PROJECTION,
                "ExpressionAttributeNames": {"#status": "status"},
            }
        }
        for _attempt in range(3):
            response = budgeted_read(dynamodb.batch_get_item, RequestItems=request)
            for item in response.get("Responses", {}).get(_preview_table().name, []):
                if isinstance(item, dict):
                    identity = (item.get("albumId"), item.get("mediaId"))
                    if all(isinstance(value, str) for value in identity):
                        records[identity] = item
            unprocessed = response.get("UnprocessedKeys", {}).get(
                _preview_table().name, {}
            ).get("Keys", [])
            if not unprocessed:
                break
            request[_preview_table().name]["Keys"] = unprocessed
        else:
            raise RuntimeError("Explore preview verification remained unprocessed")
    return records


def _active_public_photo_album(album):
    return bool(
        isinstance(album, dict)
        and album.get("visibility") == "public"
        and album.get("status", "active") == "active"
        and album.get("type", "photo") == "photo"
        and isinstance(album.get("images"), list)
    )


def _explore_json_response(status_code, body, *, albums=None, **kwargs):
    """Add a lightweight comparison hint after checking current public access.

    `albums` holds records this request already read, so they aren't read twice.
    Never pass records kept from an earlier request: access could have changed.

    The comparison endpoint resolves availability and signs a single photo only
    when requested. Cached edited DTOs never contain original URLs.
    """
    if not original_comparisons_enabled():
        return json_response(status_code, body, **kwargs)
    initial = body.get("initialPage") if isinstance(body.get("initialPage"), dict) else {}
    lists = [body.get("items", []), initial.get("items", [])]
    candidates = [
        item for items in lists if isinstance(items, list) for item in items
        if isinstance(item, dict) and isinstance(item.get("albumId"), str)
        and isinstance(item.get("mediaId"), str)
    ]
    if not candidates:
        return json_response(status_code, body, **kwargs)
    before_by_identity = {}
    try:
        albums = dict(albums or {})
        unread = {item["albumId"] for item in candidates} - set(albums)
        if unread:
            albums.update(_batch_albums(unread))
        verified = {}
        for item in candidates:
            album = albums.get(item["albumId"])
            if not _active_public_photo_album(album):
                continue
            image = find_image_by_media_id(album, item["mediaId"])
            if image is None:
                continue
            identity = (item["albumId"], item["mediaId"])
            verified[identity] = (album, image)
        for identity, (album, _image) in verified.items():
            before_by_identity[identity] = original_comparison_hint(album)
    except ExploreUnavailable:
        raise
    except Exception as error:
        logger.error("explore_original_read_failed error_type=%s", type(error).__name__)
        before_by_identity = {
            (item["albumId"], item["mediaId"]): {"status": "failed"} for item in candidates
        }

    def enrich(items):
        output = []
        for item in items:
            if not isinstance(item, dict) or "albumId" not in item or "mediaId" not in item:
                output.append(item)
                continue
            before = before_by_identity.get((item["albumId"], item["mediaId"]))
            if before is not None:
                output.append({**item, "before": before})
        return output

    body = {**body, "items": enrich(lists[0])}
    if initial:
        body["initialPage"] = {**initial, "items": enrich(lists[1])}
    return json_response(status_code, body, **kwargs)


def _explore_item(metadata, album):
    if not isinstance(metadata, dict) or not _active_public_photo_album(album):
        return None
    media_id = metadata.get("mediaId")
    image = find_image_by_media_id(album, media_id)
    if image is None:
        return None
    preview_keys = validated_preview_keys(image, album, metadata)
    if not preview_keys:
        return None
    try:
        image_index = album["images"].index(image)
        photo_key = validate_album_media_key(image.get("rawKey") or image.get("key"), album=album)
        previews = [
            {
                "width": width,
                "url": public_url(public_preview_key(album["albumId"], preview_keys[str(width)])),
            }
            for width in (640, 960, 1440, 1920)
        ]
    except (StopIteration, ValidationError):
        return None
    dimensions = metadata.get("dimensions") if isinstance(metadata.get("dimensions"), dict) else {}
    largest = dimensions.get("1920") if isinstance(dimensions.get("1920"), dict) else {}
    palette = metadata.get("palette") if isinstance(metadata.get("palette"), list) else []
    stored_exif = image.get("exif") if isinstance(image, dict) and isinstance(image.get("exif"), dict) else {}
    safe_exif = {
        field: str(stored_exif.get(field) or "")[:160]
        for field in ("model", "lens", "focalLength", "focalRatio", "shutterSpeed", "iso")
        if stored_exif.get(field)
    }
    if not safe_exif.get("lens") and metadata.get("lens"):
        safe_exif["lens"] = str(metadata.get("lens"))[:160]
    result = {
        "albumId": album["albumId"],
        "albumTitle": str(album.get("title") or "Untitled Album")[:200],
        "albumCategory": str(album.get("category") or "Uncategorized")[:100],
        "albumCreatedAt": str(album.get("createdAt") or "")[:64],
        "mediaId": media_id,
        "imageIndex": image_index,
        "id": media_id,
        "url": previews[-1]["url"],
        "downloadUrl": public_url(photo_key),
        "thumbnailUrl": previews[0]["url"],
        "previewSrcSet": previews,
        "width": int(largest.get("width") or image.get("width") or 0),
        "height": int(largest.get("height") or image.get("height") or 0),
        "blurhash": str(image.get("blurhash") or "")[:200],
        "palette": [value for value in palette[:5] if isinstance(value, str)],
        "lens": str(metadata.get("lens") or "")[:160],
        "exif": safe_exif,
    }
    time_of_day = metadata.get("timeOfDayBucket")
    season = metadata.get("seasonBucket")
    if time_of_day in EXPLORE_TIME_ORDER:
        result["timeOfDay"] = time_of_day
    if season in EXPLORE_SEASON_ORDER:
        result["season"] = season
    return result


def _explore_filter(mode, value):
    base = Attr("status").eq("ready") & Attr("exploreVersion").eq(EXPLORE_VERSION)
    if mode == "color":
        return base & Attr("colorFamilies").contains(value)
    return base & Attr("lensKey").eq(value.casefold())


def _exposure_bucket(item, group):
    exif = item.get("exif") if isinstance(item, dict) else None
    return exposure_bucket(exif, group)


def _normalized_exposure_value(value):
    normalized = str(value or "").strip().lower()
    parts = normalized.split(":", 1)
    if len(parts) != 2 or parts[0] not in EXPOSURE_DEFINITIONS:
        raise ValidationError("Unsupported exposure filter")
    group, option = parts
    if option not in EXPOSURE_DEFINITIONS[group]:
        raise ValidationError("Unsupported exposure filter")
    return group, option, f"{group}:{option}"


def _normalized_temporal_value(mode, value):
    normalized = str(value or "").strip().lower()
    definitions = EXPLORE_TIME_ORDER if mode == "time" else EXPLORE_SEASON_ORDER
    if mode not in {"time", "season"} or normalized not in definitions:
        raise ValidationError("Unsupported temporal filter")
    return normalized


def _all_public_explore_items():
    now = time.monotonic()
    with _exposure_items_lock:
        if (
            _exposure_items_cache["items"] is not None
            and now < _exposure_items_cache["expires_at"]
        ):
            return _exposure_items_cache["items"]

        candidates = []
        cursor = None
        for _page in range(EXPLORE_MAX_SCAN_PAGES):
            arguments = {
                "Limit": EXPLORE_SCAN_LIMIT,
                "ProjectionExpression": EXPLORE_PROJECTION,
                "ExpressionAttributeNames": {"#status": "status"},
                "FilterExpression": (
                    Attr("status").eq("ready")
                    & Attr("exploreVersion").eq(EXPLORE_VERSION)
                ),
            }
            if cursor:
                arguments["ExclusiveStartKey"] = cursor
            response = budgeted_read(_preview_table().scan, _scan=True, **arguments)
            candidates.extend(
                item for item in response.get("Items", []) if isinstance(item, dict)
            )
            cursor = response.get("LastEvaluatedKey")
            if not cursor:
                break
        else:
            raise RuntimeError("Exposure index pagination exceeded safe limit")

        albums = _batch_albums(item.get("albumId") for item in candidates)
        output = []
        for metadata in candidates:
            item = _explore_item(metadata, albums.get(metadata.get("albumId")))
            if item:
                output.append(item)
        cached = tuple(output)
        _exposure_items_cache.update(items=cached, expires_at=now + 300)
        return cached


def _exposure_page_payload(items, value, limit, cursor_value=None, seed_value=None):
    group, option, normalized = _normalized_exposure_value(value)
    scope = f"explore:exposure:{normalized}"
    cursor = decode_cursor(cursor_value, scope)
    if cursor:
        if seed_value:
            raise ValidationError("seed cannot be combined with a cursor")
        seed = cursor.get("seed", "")
        offset_text = cursor.get("offset", "")
        if not re.fullmatch(r"[0-9a-f]{16}", seed) or not offset_text.isdigit():
            raise ValidationError("Invalid cursor")
        offset = int(offset_text)
        if offset < 1 or offset > 100000:
            raise ValidationError("Invalid cursor")
    else:
        seed = _explore_seed(seed_value)
        offset = 0

    matches = [item for item in items if _exposure_bucket(item, group) == option]
    matches.sort(key=lambda item: hashlib.sha256(
        f'{seed}:{item["albumId"]}:{item["mediaId"]}'.encode("utf-8")
    ).digest())
    output = matches[offset:offset + limit]
    next_offset = offset + len(output)
    next_key = (
        {"seed": seed, "offset": str(next_offset)}
        if output and next_offset < len(matches)
        else None
    )
    return {
        "items": output,
        "total": len(matches),
        "nextCursor": encode_cursor(next_key, scope),
    }


def _exposure_options_response(params):
    if any(name != "mode" for name in params):
        raise ValidationError("Exposure options do not accept additional parameters")
    items = _all_public_explore_items()
    groups = []
    first_value = None
    for group, options in EXPOSURE_DEFINITIONS.items():
        option_rows = []
        for option in options:
            count = sum(_exposure_bucket(item, group) == option for item in items)
            option_rows.append({"id": option, "photos": count})
            if first_value is None and count:
                first_value = f"{group}:{option}"
        groups.append({"id": group, "options": option_rows})
    initial_page = (
        _exposure_page_payload(items, first_value, EXPLORE_DEFAULT_LIMIT)
        if first_value
        else {"items": [], "total": 0, "nextCursor": None}
    )
    return _explore_json_response(
        200,
        {
            "items": groups,
            "initialPage": {"value": first_value, **initial_page},
        },
        cache_control="public, max-age=300, s-maxage=3600, stale-while-revalidate=600",
    )


def _exposure_media_response(params):
    if any(name not in {"mode", "value", "limit", "cursor", "seed"} for name in params):
        raise ValidationError("Unsupported explore parameter")
    _normalized_exposure_value(params.get("value"))
    limit = _positive_limit(params.get("limit"))
    payload = _exposure_page_payload(
        _all_public_explore_items(),
        params.get("value"),
        limit,
        params.get("cursor"),
        params.get("seed"),
    )
    return _explore_json_response(
        200,
        payload,
        cache_control="public, max-age=60, s-maxage=3600, stale-while-revalidate=600",
    )


def _index_partition_count(partition):
    count = 0
    cursor = None
    for _page in range(EXPLORE_MAX_SCAN_PAGES):
        arguments = {
            "TableName": os.environ["PREVIEW_METADATA_TABLE"],
            "KeyConditionExpression": "albumId = :partition",
            "ExpressionAttributeValues": {":partition": {"S": partition}},
            "Select": "COUNT",
            "Limit": EXPLORE_SCAN_LIMIT,
        }
        if cursor:
            arguments["ExclusiveStartKey"] = cursor
        # The low-level client is thread-safe; boto3 Resource objects are not
        # shared across the parallel count workers.
        response = budgeted_read(dynamodb_client.query, **arguments)
        count += int(response.get("Count") or 0)
        cursor = response.get("LastEvaluatedKey")
        if not cursor:
            return count
    raise RuntimeError("Explore index count pagination exceeded safe limit")


def _index_lens_definitions():
    definitions = {}
    cursor = None
    for _page in range(EXPLORE_MAX_SCAN_PAGES):
        arguments = {
            "KeyConditionExpression": Key("albumId").eq(FACETS_PARTITION),
            "Limit": EXPLORE_SCAN_LIMIT,
            "ProjectionExpression": "mediaId,recordType,indexVersion,facetPartition,#name",
            "ExpressionAttributeNames": {"#name": "name"},
        }
        if cursor:
            arguments["ExclusiveStartKey"] = cursor
        response = budgeted_read(_preview_table().query, **arguments)
        for item in response.get("Items", []):
            if not isinstance(item, dict):
                continue
            partition = item.get("facetPartition") if isinstance(item, dict) else None
            name = item.get("name") if isinstance(item, dict) else None
            if (
                item.get("recordType") == FACET_RECORD_TYPE
                and item.get("indexVersion") == INDEX_VERSION
                and isinstance(partition, str)
                and partition.startswith(f"{INDEX_PREFIX}#LENS#")
                and isinstance(name, str)
                and name.strip()
                and len(name) <= 160
            ):
                definitions[partition] = " ".join(name.strip().split())
        cursor = response.get("LastEvaluatedKey")
        if not cursor:
            return definitions
    raise RuntimeError("Explore lens definition pagination exceeded safe limit")


def _parallel_partition_counts(partitions):
    unique = sorted(set(partitions))
    if not unique:
        return {}
    budget = current_budget.get()
    def count(partition):
        token = current_budget.set(budget)
        try:
            return _index_partition_count(partition)
        finally:
            current_budget.reset(token)
    workers = min(8, len(unique))
    with ThreadPoolExecutor(max_workers=workers, thread_name_prefix="explore-count") as executor:
        return dict(zip(unique, executor.map(count, unique), strict=True))


def _index_query_page(partition, *, seed, phase, after, limit):
    condition = Key("albumId").eq(partition)
    if phase == 0:
        condition &= Key("mediaId").gt(after) if after else Key("mediaId").gte(seed)
    elif after:
        condition &= Key("mediaId").between(after + "\x00", seed)
    else:
        condition &= Key("mediaId").lt(seed)
    return budgeted_read(_preview_table().query,
        KeyConditionExpression=condition,
        ProjectionExpression="mediaId,recordType,indexVersion,sourceAlbumId,sourceMediaId",
        Limit=limit,
        ConsistentRead=False,
    )


def _indexed_media_payload(mode, value, limit, cursor_value=None, seed_value=None, total=None, seen_albums=None):
    """One page of results. Album records it reads are added to `seen_albums`."""
    scope = f"explore:{mode}:{value.casefold()}"
    cursor = decode_cursor(cursor_value, scope)
    if cursor and "offset" in cursor:
        return None
    if cursor:
        if seed_value:
            raise ValidationError("seed cannot be combined with a cursor")
        if cursor.get("version") != str(INDEX_VERSION):
            raise ValidationError("Invalid cursor")
        seed = cursor.get("seed", "")
        after = cursor.get("after") or None
        phase_text = cursor.get("phase", "")
        total_text = cursor.get("total")
        if (
            not re.fullmatch(r"[0-9a-f]{16}", seed)
            or phase_text not in {"0", "1"}
            or (after is not None and not EXPLORE_INDEX_CURSOR_PATTERN.fullmatch(after))
        ):
            raise ValidationError("Invalid cursor")
        if mode == "exposure":
            if (
                not isinstance(total_text, str)
                or not total_text.isdigit()
                or len(total_text) > 7
            ):
                raise ValidationError("Invalid cursor")
            total = int(total_text)
            if total > 1_000_000:
                raise ValidationError("Invalid cursor")
        phase = int(phase_text)
    else:
        seed = _explore_seed(seed_value)
        phase = 0
        after = None

    partition = facet_partition(mode, value)
    if mode == "exposure" and total is None:
        total = _index_partition_count(partition)
    output = []
    evaluated = 0
    next_key = None
    # Nearly every index entry is current, so a few spare ones fill a page.
    # Another round makes up for more stale entries than that.
    fetch_limit = min(limit + EXPLORE_INDEX_SPARE, 144)
    rounds = 0

    while len(output) < limit and evaluated < EXPLORE_INDEX_MAX_EVALUATED:
        rounds += 1
        response = _index_query_page(
            partition,
            seed=seed,
            phase=phase,
            after=after,
            limit=fetch_limit,
        )
        raw_items = [item for item in response.get("Items", []) if isinstance(item, dict)]
        references = [
            item for item in response.get("Items", [])
            if isinstance(item, dict)
            and item.get("recordType") == INDEX_RECORD_TYPE
            and item.get("indexVersion") == INDEX_VERSION
        ]
        evaluated += len(response.get("Items", []))
        metadata = _batch_preview_metadata(references)
        albums = _batch_albums(item.get("sourceAlbumId") for item in references)
        if seen_albums is not None:
            seen_albums.update(albums)
        last_processed = raw_items[-1].get("mediaId") if raw_items else after
        stopped_early = False
        for reference in references:
            last_processed = reference.get("mediaId")
            identity = (reference.get("sourceAlbumId"), reference.get("sourceMediaId"))
            item = _explore_item(metadata.get(identity), albums.get(identity[0]))
            if item:
                output.append(item)
            if len(output) >= limit:
                stopped_early = True
                break

        has_provider_more = bool(response.get("LastEvaluatedKey"))
        if (
            has_provider_more and not stopped_early
            and rounds < EXPLORE_INDEX_MAX_ROUNDS and last_processed != after
        ):
            after = last_processed
            continue
        if stopped_early or has_provider_more:
            next_key = {
                "version": str(INDEX_VERSION),
                "seed": seed,
                "phase": str(phase),
            }
            if last_processed:
                next_key["after"] = last_processed
            if mode == "exposure":
                next_key["total"] = str(total)
            break
        if phase == 0:
            phase = 1
            after = None
            continue
        else:
            next_key = None
            break

    if evaluated >= EXPLORE_INDEX_MAX_EVALUATED and len(output) < limit:
        raise RuntimeError("Explore index validation exceeded safe limit")
    payload = {
        "items": output,
        "nextCursor": encode_cursor(next_key, scope),
        "seed": seed,
    }
    if mode == "exposure":
        payload["total"] = total
    return payload


def _indexed_media_response(params):
    allowed = {"mode", "value", "limit", "cursor", "seed"}
    if any(name not in allowed for name in params):
        raise ValidationError("Unsupported explore parameter")
    mode = params.get("mode")
    if mode not in {"color", "lens", "exposure", "time", "season"}:
        raise ValidationError("Unsupported Explore mode")
    value = params.get("value")
    if mode == "color":
        value = str(value or "").strip().lower()
        if value not in EXPLORE_COLORS:
            raise ValidationError("Unsupported color family")
    elif mode == "lens":
        value = _normalized_lens(value)
    elif mode == "exposure":
        _group, _option, value = _normalized_exposure_value(value)
    else:
        value = _normalized_temporal_value(mode, value)
    limit = _positive_limit(params.get("limit"))
    albums = {}
    payload = _indexed_media_payload(
        mode,
        value,
        limit,
        params.get("cursor"),
        params.get("seed"),
        seen_albums=albums,
    )
    if payload is None:
        if mode == "exposure":
            return _exposure_media_response(params)
        if mode in {"time", "season"}:
            raise ValidationError("Invalid cursor")
        return _scan_explore_media_response(None, params)
    return _explore_json_response(
        200,
        payload,
        albums=albums,
        cache_control="public, max-age=60, s-maxage=3600, stale-while-revalidate=600",
    )


def _indexed_options_response(mode):
    if mode == "color":
        definitions = {
            facet_partition("color", family): family
            for family in EXPLORE_COLOR_ORDER
        }
    else:
        definitions = _index_lens_definitions()
    counts = _parallel_partition_counts(definitions)
    if mode == "color":
        items = [
            {"id": definitions[partition], "photos": counts[partition]}
            for partition in definitions
            if counts.get(partition)
        ]
        first_value = items[0]["id"] if items else None
    else:
        items = sorted(
            (
                {"name": name, "photos": counts[partition]}
                for partition, name in definitions.items()
                if counts.get(partition)
            ),
            key=lambda item: (-item["photos"], item["name"].casefold()),
        )
        first_value = items[0]["name"] if items else None
    albums = {}
    initial_page = (
        _indexed_media_payload(mode, first_value, EXPLORE_DEFAULT_LIMIT, seen_albums=albums)
        if first_value
        else {"items": [], "nextCursor": None}
    )
    return _explore_json_response(
        200,
        {
            "items": items,
            "initialPage": {"value": first_value, **initial_page},
        },
        albums=albums,
        cache_control="public, max-age=300, s-maxage=3600, stale-while-revalidate=600",
    )


def _indexed_exposure_options_response():
    definitions = {
        facet_partition("exposure", f"{group}:{option}"): (group, option)
        for group, options in EXPOSURE_DEFINITIONS.items()
        for option in options
    }
    counts = _parallel_partition_counts(definitions)
    groups = []
    first_value = None
    for group, options in EXPOSURE_DEFINITIONS.items():
        rows = []
        for option in options:
            value = f"{group}:{option}"
            count = counts.get(facet_partition("exposure", value), 0)
            rows.append({"id": option, "photos": count})
            if first_value is None and count:
                first_value = value
        groups.append({"id": group, "options": rows})
    albums = {}
    initial_page = (
        _indexed_media_payload(
            "exposure",
            first_value,
            EXPLORE_DEFAULT_LIMIT,
            total=counts.get(facet_partition("exposure", first_value), 0),
            seen_albums=albums,
        )
        if first_value
        else {"items": [], "total": 0, "nextCursor": None}
    )
    return _explore_json_response(
        200,
        {
            "items": groups,
            "initialPage": {"value": first_value, **initial_page},
        },
        albums=albums,
        cache_control="public, max-age=300, s-maxage=3600, stale-while-revalidate=600",
    )


def _indexed_temporal_options_response(mode):
    definitions = EXPLORE_TIME_ORDER if mode == "time" else EXPLORE_SEASON_ORDER
    partitions = {facet_partition(mode, value): value for value in definitions}
    counts = _parallel_partition_counts(partitions)
    items = [
        {"id": value, "photos": counts.get(facet_partition(mode, value), 0)}
        for value in definitions
    ]
    first_value = next((item["id"] for item in items if item["photos"]), None)
    albums = {}
    initial_page = (
        _indexed_media_payload(mode, first_value, EXPLORE_DEFAULT_LIMIT, seen_albums=albums)
        if first_value
        else {"items": [], "nextCursor": None}
    )
    return _explore_json_response(
        200,
        {
            "items": items,
            "initialPage": {"value": first_value, **initial_page},
        },
        albums=albums,
        cache_control="public, max-age=300, s-maxage=3600, stale-while-revalidate=600",
    )


def _scan_explore_media_response(event, params):
    del event
    allowed = {"mode", "value", "limit", "cursor", "seed"}
    if any(name not in allowed for name in params):
        raise ValidationError("Unsupported explore parameter")
    mode = params.get("mode")
    if mode not in {"color", "lens"}:
        raise ValidationError("mode must be color or lens")
    value = params.get("value")
    if mode == "color":
        value = str(value or "").strip().lower()
        if value not in EXPLORE_COLORS:
            raise ValidationError("Unsupported color family")
    else:
        value = _normalized_lens(value)
    limit = _positive_limit(params.get("limit"))
    scope = f"explore:{mode}:{value.casefold()}"
    cursor = decode_cursor(params.get("cursor"), scope)
    if cursor:
        if params.get("seed"):
            raise ValidationError("seed cannot be combined with a cursor")
        seed = cursor.get("seed", "")
        offset_text = cursor.get("offset", "")
        if not re.fullmatch(r"[0-9a-f]{16}", seed) or not offset_text.isdigit():
            raise ValidationError("Invalid cursor")
        offset = int(offset_text)
        if offset < 1 or offset > 100000:
            raise ValidationError("Invalid cursor")
    else:
        seed = _explore_seed(params.get("seed"))
        offset = 0
    candidates = []
    scan_cursor = None
    scan_pages = 0

    while scan_pages < EXPLORE_MAX_SCAN_PAGES:
        arguments = {
            "Limit": EXPLORE_SCAN_LIMIT,
            "ProjectionExpression": EXPLORE_PROJECTION,
            "ExpressionAttributeNames": {"#status": "status"},
            "FilterExpression": _explore_filter(mode, value),
        }
        if scan_cursor:
            arguments["ExclusiveStartKey"] = scan_cursor
        response = budgeted_read(_preview_table().scan, _scan=True, **arguments)
        candidates.extend(item for item in response.get("Items", []) if isinstance(item, dict))
        scan_cursor = response.get("LastEvaluatedKey")
        scan_pages += 1
        if not scan_cursor:
            break
    else:
        raise RuntimeError("Explore result pagination exceeded safe limit")

    albums = _batch_albums(item.get("albumId") for item in candidates)
    matches = []
    for metadata in candidates:
        item = _explore_item(metadata, albums.get(metadata.get("albumId")))
        if item:
            matches.append(item)
    matches.sort(key=lambda item: hashlib.sha256(
        f'{seed}:{item["albumId"]}:{item["mediaId"]}'.encode("utf-8")
    ).digest())
    output = matches[offset:offset + limit]
    next_offset = offset + len(output)
    next_key = (
        {"seed": seed, "offset": str(next_offset)}
        if output and next_offset < len(matches)
        else None
    )
    return _explore_json_response(
        200,
        {"items": output, "nextCursor": encode_cursor(next_key, scope)},
        cache_control="public, max-age=60, s-maxage=3600, stale-while-revalidate=600",
    )


def _lens_options_response(params):
    if any(name != "mode" for name in params):
        raise ValidationError("Lens options do not accept additional parameters")
    counts = {}
    cursor = None
    candidates = []
    for _page in range(EXPLORE_MAX_SCAN_PAGES):
        arguments = {
            "Limit": EXPLORE_SCAN_LIMIT,
            "ProjectionExpression": "albumId,mediaId,#status,exploreVersion,lens,lensKey",
            "ExpressionAttributeNames": {"#status": "status"},
            "FilterExpression": Attr("status").eq("ready") & Attr("exploreVersion").eq(EXPLORE_VERSION),
        }
        if cursor:
            arguments["ExclusiveStartKey"] = cursor
        response = budgeted_read(_preview_table().scan, _scan=True, **arguments)
        candidates.extend(item for item in response.get("Items", []) if isinstance(item, dict))
        cursor = response.get("LastEvaluatedKey")
        if not cursor:
            break
    else:
        raise RuntimeError("Lens option pagination exceeded safe limit")

    albums = _batch_albums(item.get("albumId") for item in candidates)
    for metadata in candidates:
        album = albums.get(metadata.get("albumId"))
        if not _active_public_photo_album(album):
            continue
        if find_image_by_media_id(album, metadata.get("mediaId")) is None:
            continue
        key = metadata.get("lensKey")
        label = metadata.get("lens")
        if isinstance(key, str) and key and isinstance(label, str) and label:
            row = counts.setdefault(key, {"name": label[:160], "photos": 0})
            row["photos"] += 1
    return _explore_json_response(
        200,
        {"items": sorted(counts.values(), key=lambda item: (-item["photos"], item["name"].casefold()))},
        cache_control="public, max-age=60, s-maxage=3600, stale-while-revalidate=600",
    )


def _color_options_response(params):
    if any(name != "mode" for name in params):
        raise ValidationError("Color options do not accept additional parameters")
    counts = {family: 0 for family in EXPLORE_COLOR_ORDER}
    cursor = None
    candidates = []
    for _page in range(EXPLORE_MAX_SCAN_PAGES):
        arguments = {
            "Limit": EXPLORE_SCAN_LIMIT,
            "ProjectionExpression": "albumId,mediaId,#status,exploreVersion,colorFamilies",
            "ExpressionAttributeNames": {"#status": "status"},
            "FilterExpression": Attr("status").eq("ready") & Attr("exploreVersion").eq(EXPLORE_VERSION),
        }
        if cursor:
            arguments["ExclusiveStartKey"] = cursor
        response = budgeted_read(_preview_table().scan, _scan=True, **arguments)
        candidates.extend(item for item in response.get("Items", []) if isinstance(item, dict))
        cursor = response.get("LastEvaluatedKey")
        if not cursor:
            break
    else:
        raise RuntimeError("Color option pagination exceeded safe limit")

    albums = _batch_albums(item.get("albumId") for item in candidates)
    for metadata in candidates:
        album = albums.get(metadata.get("albumId"))
        if not _active_public_photo_album(album):
            continue
        if find_image_by_media_id(album, metadata.get("mediaId")) is None:
            continue
        families = metadata.get("colorFamilies")
        if not isinstance(families, list):
            continue
        for family in set(families):
            if family in counts:
                counts[family] += 1
    return _explore_json_response(
        200,
        {"items": [{"id": family, "photos": counts[family]} for family in EXPLORE_COLOR_ORDER if counts[family]]},
        cache_control="public, max-age=60, s-maxage=3600, stale-while-revalidate=600",
    )


def _explore_response(event, context=None):
    budget = ExploreBudget(context)
    token = current_budget.set(budget)
    try:
        result = _explore_response_inner(event)
        budget.check()
        return result
    except ExploreUnavailable:
        return error_response(503, "Explore is temporarily unavailable. Please retry shortly.", code="explore_unavailable")
    finally:
        current_budget.reset(token)


def _explore_response_inner(event):
    params = (event or {}).get("queryStringParameters") or {}
    if not isinstance(params, dict):
        raise ValidationError("Invalid explore parameters")
    mode = params.get("mode")
    if mode in {"times", "seasons"}:
        if any(name != "mode" for name in params):
            raise ValidationError("Temporal options do not accept additional parameters")
        if not _temporal_index_ready():
            return error_response(
                503,
                "The time and season index is still being prepared.",
                code="temporal_index_not_ready",
            )
        return _indexed_temporal_options_response("time" if mode == "times" else "season")
    if mode in {"time", "season"}:
        if any(name not in {"mode", "value", "limit", "cursor", "seed"} for name in params):
            raise ValidationError("Unsupported explore parameter")
        _normalized_temporal_value(mode, params.get("value"))
        _positive_limit(params.get("limit"))
        _validate_shuffle_params(params)
        if not _temporal_index_ready():
            return error_response(
                503,
                "The time and season index is still being prepared.",
                code="temporal_index_not_ready",
            )
        return _indexed_media_response(params)
    if mode == "exposures":
        if any(name != "mode" for name in params):
            raise ValidationError("Exposure options do not accept additional parameters")
        if _exposure_index_ready():
            return _indexed_exposure_options_response()
        return _exposure_options_response(params)
    if mode == "exposure":
        if any(name not in {"mode", "value", "limit", "cursor", "seed"} for name in params):
            raise ValidationError("Unsupported explore parameter")
        _normalized_exposure_value(params.get("value"))
        _positive_limit(params.get("limit"))
        _validate_shuffle_params(params)
        if _exposure_index_ready():
            return _indexed_media_response(params)
        return _exposure_media_response(params)
    if mode in {"colors", "lenses"}:
        if any(name != "mode" for name in params):
            raise ValidationError("Explore options do not accept additional parameters")
    elif mode == "color":
        if any(name not in {"mode", "value", "limit", "cursor", "seed"} for name in params):
            raise ValidationError("Unsupported explore parameter")
        if str(params.get("value") or "").strip().lower() not in EXPLORE_COLORS:
            raise ValidationError("Unsupported color family")
        _positive_limit(params.get("limit"))
        _validate_shuffle_params(params)
    elif mode == "lens":
        if any(name not in {"mode", "value", "limit", "cursor", "seed"} for name in params):
            raise ValidationError("Unsupported explore parameter")
        _normalized_lens(params.get("value"))
        _positive_limit(params.get("limit"))
        _validate_shuffle_params(params)
    else:
        raise ValidationError("Unsupported Explore mode")
    if _explore_index_ready():
        if params.get("mode") == "lenses":
            if any(name != "mode" for name in params):
                raise ValidationError("Lens options do not accept additional parameters")
            return _indexed_options_response("lens")
        if params.get("mode") == "colors":
            if any(name != "mode" for name in params):
                raise ValidationError("Color options do not accept additional parameters")
            return _indexed_options_response("color")
        return _indexed_media_response(params)
    if params.get("mode") == "lenses":
        return _lens_options_response(params)
    if params.get("mode") == "colors":
        return _color_options_response(params)
    return _scan_explore_media_response(event, params)


def _legacy_images(album):
    if album.get("pendingMediaDeletion"):
        return []
    images = []
    seen = set()
    remaining = 1000
    paginator = s3.get_paginator("list_objects_v2")
    for prefix in album_media_prefixes(album):
        if remaining <= 0:
            break
        for page in paginator.paginate(
            Bucket=bucket_name(),
            Prefix=prefix,
            PaginationConfig={"MaxItems": remaining},
        ):
            for obj in page.get("Contents", []):
                key = obj.get("Key", "")
                basename = key.rsplit("/", 1)[-1]
                if (
                    not key
                    or key in seen
                    or key.endswith("/")
                    or "_hls/" in key
                    or "/thumbnail/" in key
                    or "/preview/" in key
                    or "/qr/" in key
                    or basename.startswith("thumb_")
                ):
                    continue
                seen.add(key)
                images.append({"rawKey": key})
            remaining = 1000 - len(images)
            if remaining <= 0:
                break
    return images


def _random_photo_albums(category=None):
    albums = []
    cursor = None
    started = time.monotonic()
    for _page in range(FALLBACK_MAX_PAGES):
        if time.monotonic() - started >= FALLBACK_SECONDS:
            raise PhotoFeedUnavailable()
        filter_expression = (
            (Attr("status").not_exists() | Attr("status").eq("active"))
            & (Attr("type").not_exists() | Attr("type").eq("photo"))
        )
        if category:
            filter_expression = filter_expression & Attr("category").eq(category)
        query = {
            "Limit": FALLBACK_PAGE_SIZE,
            "IndexName": os.environ["VISIBILITY_CREATED_AT_INDEX"],
            "KeyConditionExpression": Key("visibility").eq("public"),
            "FilterExpression": filter_expression,
            "ScanIndexForward": False,
        }
        if cursor:
            query["ExclusiveStartKey"] = cursor
        response = table.query(**query)
        albums.extend(response.get("Items", []))
        cursor = response.get("LastEvaluatedKey")
        if not cursor:
            return albums
    raise PhotoFeedUnavailable()


def _random_photo_category(event):
    params = (event or {}).get("queryStringParameters")
    if not params:
        return None
    if not isinstance(params, dict) or set(params) - {"mode", "value", "limit"}:
        raise ValidationError("Invalid random photo parameters")
    if not (set(params) & {"mode", "value"}):
        return None
    if params.get("mode") != "category":
        raise ValidationError("Unsupported random photo mode")
    return require_string(params.get("value"), "category", maximum=100)


def _scan_random_photo_sample(category, limit=RANDOM_PHOTO_LIMIT):
    sample = []
    total_photos = 0
    started = time.monotonic()
    legacy_reads = 0
    for album in _random_photo_albums(category):
        if time.monotonic() - started >= FALLBACK_SECONDS or total_photos >= 10000:
            raise PhotoFeedUnavailable()
        if not album.get("images"):
            legacy_reads += 1
            if legacy_reads > 4:
                raise PhotoFeedUnavailable()
        media = album.get("images") or _legacy_images(album)
        for image in media:
            if not isinstance(image, dict) or not isinstance(image.get("rawKey"), str):
                continue
            total_photos += 1
            candidate = (album, image)
            if len(sample) < limit:
                sample.append(candidate)
                continue
            replacement = secrets.randbelow(total_photos)
            if replacement < limit:
                sample[replacement] = candidate

    return sample, total_photos


def _materialized_random_photo_sample(category, limit=RANDOM_PHOTO_LIMIT):
    try:
        pool = load_pool_references(_preview_table(), dynamodb, category, limit=limit)
    except Exception as error:
        logger.warning(
            "random_photo_pool_read_failed error_type=%s",
            type(error).__name__,
        )
        raise PhotoFeedUnavailable() from error
    if pool is None:
        return None

    references = pool["references"]
    albums = _batch_albums(item["albumId"] for item in references)
    sample = []
    for reference in references:
        album = albums.get(reference["albumId"])
        if not _active_public_photo_album(album):
            return None
        if category and normalized_category(album.get("category")) != normalized_category(
            category
        ):
            return None
        media = album.get("images") or _legacy_images(album)
        image = find_image_by_media_id({**album, "images": media}, reference["mediaId"])
        if image is None:
            return None
        sample.append((album, image))
    return sample, pool["totalPhotos"], pool.get("previews", {})


def _random_photos_response(event):
    started = time.monotonic()
    category = _random_photo_category(event)
    params = (event or {}).get("queryStringParameters") or {}
    limit = _positive_limit(params.get("limit"), RANDOM_PHOTO_LIMIT, RANDOM_PHOTO_LIMIT)
    materialized = _materialized_random_photo_sample(category, limit)
    if materialized is None:
        sample, total_photos = _scan_random_photo_sample(category, limit)
        previews = {}
    else:
        sample, total_photos, previews = materialized
    sampled_at = time.monotonic()

    grouped = {}
    for album, image in sample:
        group = grouped.setdefault(album["albumId"], {"album": album, "images": []})
        group["images"].append(image)

    images = []
    metadata_by_album = {}
    missing = []
    precomputed_count = 0
    for group in grouped.values():
        album = group["album"]
        album_id = album["albumId"]
        metadata_by_album[album_id] = {}
        missing_images = []
        for image in group["images"]:
            media_id = media_id_for_key(image["rawKey"])
            cached = previews.get(compact_reference(album_id, media_id))
            metadata = {
                **cached, "albumId": album_id, "mediaId": media_id, "status": "ready",
            } if isinstance(cached, dict) else None
            if validated_preview_keys(image, album, metadata):
                metadata_by_album[album_id][media_id] = metadata
                precomputed_count += 1
            else:
                missing_images.append(image)
        if missing_images:
            missing.append((album, missing_images))
    if missing:
        for album_id, metadata in load_preview_metadata_for_albums(missing).items():
            metadata_by_album.setdefault(album_id, {}).update(metadata)
    for group in grouped.values():
        album = group["album"]
        serialized = serialize_images(
            {**album, "images": group["images"]},
            preview_metadata_by_id=metadata_by_album.get(album["albumId"], {}),
        )
        images.extend(
            {
                **image,
                "albumId": album.get("albumId", ""),
                "albumTitle": album.get("title", ""),
                "albumCategory": album.get("category", "Uncategorized"),
            }
            for image in serialized
        )

    secrets.SystemRandom().shuffle(images)
    body = {"images": images, "totalPhotos": total_photos}
    if category:
        body["category"] = category
    logger.info(
        "random_photos_served source=%s photos=%d precomputed=%d sample_ms=%.1f total_ms=%.1f",
        "pool" if materialized is not None else "fallback",
        len(images), precomputed_count, (sampled_at - started) * 1000,
        (time.monotonic() - started) * 1000,
    )
    return json_response(
        200,
        body,
        cache_control="public, max-age=0, s-maxage=3600, stale-while-revalidate=600",
    )


def _scan_featured_photo_sample(category, limit=RANDOM_PHOTO_LIMIT):
    sample = []
    total_photos = 0
    started = time.monotonic()
    # Apply the same normalized category semantics as the materialized decks,
    # including albums without a category in the Uncategorized section.
    for album in _random_photo_albums():
        if time.monotonic() - started >= FALLBACK_SECONDS or total_photos >= 10000:
            raise PhotoFeedUnavailable()
        if not _active_public_photo_album(album):
            continue
        if category and normalized_category(album.get("category")) != normalized_category(category):
            continue
        for image in featured_images(album):
            total_photos += 1
            candidate = (album, image)
            if len(sample) < limit:
                sample.append(candidate)
                continue
            replacement = secrets.randbelow(total_photos)
            if replacement < limit:
                sample[replacement] = candidate

    return sample, total_photos


def _materialized_featured_photo_sample(category, limit=RANDOM_PHOTO_LIMIT):
    try:
        pool = load_featured_references(_preview_table(), dynamodb, category, limit=limit)
    except Exception as error:
        logger.warning(
            "featured_photo_pool_read_failed error_type=%s",
            type(error).__name__,
        )
        raise PhotoFeedUnavailable() from error
    if pool is None:
        return None

    references = pool["references"]
    albums = _batch_albums(item["albumId"] for item in references)
    sample = []
    favorites_by_album = {}
    for reference in references:
        album = albums.get(reference["albumId"])
        if not _active_public_photo_album(album):
            return None
        if category and normalized_category(album.get("category")) != normalized_category(
            category
        ):
            return None
        if reference["albumId"] not in favorites_by_album:
            favorites_by_album[reference["albumId"]] = {
                media_id_for_key(image["rawKey"]): image for image in featured_images(album)
            }
        image = favorites_by_album[reference["albumId"]].get(reference["mediaId"])
        if image is None:
            return None
        sample.append((album, image))
    return sample, pool["totalPhotos"], pool.get("previews", {})


# The TV slideshow plays every public favorite; this only bounds the response.
ALL_FAVORITES_LIMIT = 5000


def _all_featured_photos_response():
    """Every public favorite, newest album first and in album order."""
    started = time.monotonic()
    groups = []
    total = 0
    for album in _random_photo_albums():
        if not _active_public_photo_album(album):
            continue
        images = featured_images(album)[:ALL_FAVORITES_LIMIT - total]
        if not images:
            continue
        groups.append((album, images))
        total += len(images)
        if total >= ALL_FAVORITES_LIMIT:
            break
    metadata_by_album = load_preview_metadata_for_albums(groups) if groups else {}
    photos = []
    for album, images in groups:
        serialized = serialize_images(
            {**album, "images": images},
            preview_metadata_by_id=metadata_by_album.get(album["albumId"], {}),
        )
        photos.extend(
            {
                **image,
                "albumId": album.get("albumId", ""),
                "albumTitle": album.get("title", ""),
                "albumCategory": album.get("category", "Uncategorized"),
            }
            for image in serialized
        )
    logger.info("all_featured_photos_served photos=%d total_ms=%.1f", len(photos), (time.monotonic() - started) * 1000)
    return json_response(
        200,
        {"images": photos, "totalPhotos": len(photos)},
        cache_control="public, max-age=0, s-maxage=3600, stale-while-revalidate=600",
    )


def _featured_photos_response(event):
    started = time.monotonic()
    params = (event or {}).get("queryStringParameters") or {}
    if isinstance(params, dict) and params.get("mode") == "all":
        if set(params) != {"mode"}:
            raise ValidationError("Invalid featured photo parameters")
        return _all_featured_photos_response()
    category = _random_photo_category(event)
    params = (event or {}).get("queryStringParameters") or {}
    limit = _positive_limit(params.get("limit"), RANDOM_PHOTO_LIMIT, RANDOM_PHOTO_LIMIT)
    materialized = _materialized_featured_photo_sample(category, limit)
    if materialized is None:
        sample, total_photos = _scan_featured_photo_sample(category, limit)
        previews = {}
    else:
        sample, total_photos, previews = materialized
    sampled_at = time.monotonic()

    grouped = {}
    for album, image in sample:
        group = grouped.setdefault(album["albumId"], {"album": album, "images": []})
        group["images"].append(image)

    images = []
    metadata_by_album = {}
    missing = []
    precomputed_count = 0
    for group in grouped.values():
        album = group["album"]
        album_id = album["albumId"]
        metadata_by_album[album_id] = {}
        missing_images = []
        for image in group["images"]:
            media_id = media_id_for_key(image["rawKey"])
            cached = previews.get(compact_reference(album_id, media_id))
            metadata = {
                **cached, "albumId": album_id, "mediaId": media_id, "status": "ready",
            } if isinstance(cached, dict) else None
            if validated_preview_keys(image, album, metadata):
                metadata_by_album[album_id][media_id] = metadata
                precomputed_count += 1
            else:
                missing_images.append(image)
        if missing_images:
            missing.append((album, missing_images))
    if missing:
        for album_id, metadata in load_preview_metadata_for_albums(missing).items():
            metadata_by_album.setdefault(album_id, {}).update(metadata)
    for group in grouped.values():
        album = group["album"]
        serialized = serialize_images(
            {**album, "images": group["images"]},
            preview_metadata_by_id=metadata_by_album.get(album["albumId"], {}),
        )
        images.extend(
            {
                **image,
                "albumId": album.get("albumId", ""),
                "albumTitle": album.get("title", ""),
                "albumCategory": album.get("category", "Uncategorized"),
            }
            for image in serialized
        )

    secrets.SystemRandom().shuffle(images)
    body = {"images": images, "totalPhotos": total_photos}
    if category:
        body["category"] = category
    logger.info(
        "featured_photos_served source=%s photos=%d precomputed=%d sample_ms=%.1f total_ms=%.1f",
        "pool" if materialized is not None else "fallback",
        len(images), precomputed_count, (sampled_at - started) * 1000,
        (time.monotonic() - started) * 1000,
    )
    return json_response(
        200,
        body,
        cache_control="public, max-age=0, s-maxage=3600, stale-while-revalidate=600",
    )


def _base_shell():
    """Read the current deployed shell without coupling Lambda to Vite hashes."""
    now = time.monotonic()
    with _shell_lock:
        if _shell_cache["html"] and now < _shell_cache["expires_at"]:
            return _shell_cache["html"]
        try:
            request = urllib.request.Request(
                f"{SITE_ORIGIN}/index.html",
                headers={"User-Agent": "IanTruongPhotography-SocialPreview/1.0"},
            )
            with urllib.request.urlopen(request, timeout=5) as response:  # noqa: S310 - fixed HTTPS origin
                content_type = response.headers.get_content_type()
                payload = response.read(MAX_SHELL_BYTES + 1)
            if content_type != "text/html" or len(payload) > MAX_SHELL_BYTES:
                raise ValueError("Invalid frontend shell response")
            shell = payload.decode("utf-8")
            if "<head" not in shell.lower() or "</head>" not in shell.lower():
                raise ValueError("Invalid frontend shell document")
        except Exception:
            if _shell_cache["html"]:
                return _shell_cache["html"]
            raise
        _shell_cache.update(html=shell, expires_at=now + SHELL_CACHE_SECONDS)
        return shell


def _safe_text(value, fallback, maximum):
    if not isinstance(value, str):
        return fallback
    normalized = " ".join(value.split())[:maximum].strip()
    return normalized or fallback


def _social_metadata(album, route_kind):
    media_domain = os.environ.get("CLOUDFRONT_DOMAIN", "").strip().removeprefix("https://").rstrip("/")
    hero_url = HERO_IMAGE_URL.format(media_domain)
    generic = {
        "title": SITE_TITLE,
        "description": SITE_DESCRIPTION,
        "url": SITE_ORIGIN + "/",
        "image": hero_url,
        "image_alt": "Ian Truong Photography portfolio cover",
        "image_dimensions": (1280, 853),
    }
    if route_kind not in {"album", "video"} or not album:
        return generic
    stored_type = "video" if album.get("type") == "video" else "photo"
    expected_type = "video" if route_kind == "video" else "photo"
    if stored_type != expected_type:
        return generic
    try:
        summary = serialize_album_detail(album)
    except ValidationError:
        return generic
    album_title = _safe_text(summary.get("title"), "Untitled Album", 160)
    category = _safe_text(summary.get("category"), "Photography", 80)
    fallback_description = (
        f"{category} video album by Ian Truong."
        if stored_type == "video"
        else f"{category} photography album by Ian Truong."
    )
    route_name = "video" if stored_type == "video" else "album"
    album_id = summary.get("albumId")
    # Only the stored cover thumbnail (albums/<id>/thumbnail/... or a legacy
    # albums/<prefix>/thumb_... key), never the full-size original the summary
    # falls back to without one. og:image:type is image/jpeg.
    cover_url = summary.get("coverThumbnailUrl") or ""
    thumb_key = album.get("coverThumbKey")
    if (
        not isinstance(thumb_key, str)
        or not thumb_key.lower().endswith((".jpg", ".jpeg"))
        or not cover_url.startswith("https://")
    ):
        cover_url = hero_url
    return {
        "title": f"{album_title} — {SITE_TITLE}",
        "description": _safe_text(summary.get("description"), fallback_description, 240),
        "url": f"{SITE_ORIGIN}/{route_name}/{summary.get('slug') or album_id}",
        "image": cover_url,
        "image_alt": f"Cover photograph for {album_title}",
        "image_dimensions": None,
    }


def _meta_tag(attribute, key, value):
    return f'<meta {attribute}="{key}" content="{html.escape(str(value), quote=True)}" />'


def _render_shell(shell, metadata):
    """Replace generic social tags with one escaped, deterministic metadata set."""
    escaped_title = html.escape(metadata["title"])
    escaped_url = html.escape(metadata["url"], quote=True)
    rendered = _SOCIAL_META_PATTERN.sub("", shell)
    rendered = _TITLE_PATTERN.sub(
        lambda _match: f"<title>{escaped_title}</title>", rendered, count=1
    )
    escaped_description = html.escape(metadata["description"], quote=True)
    rendered = _DESCRIPTION_PATTERN.sub(
        lambda _match: f'<meta name="description" content="{escaped_description}" />',
        rendered,
        count=1,
    )
    rendered = _CANONICAL_PATTERN.sub(
        lambda _match: f'<link rel="canonical" href="{escaped_url}" />', rendered, count=1
    )
    tags = [
        _meta_tag("property", "og:type", "website"),
        _meta_tag("property", "og:site_name", SITE_TITLE),
        _meta_tag("property", "og:locale", "en_US"),
        _meta_tag("property", "og:title", metadata["title"]),
        _meta_tag("property", "og:description", metadata["description"]),
        _meta_tag("property", "og:url", metadata["url"]),
        _meta_tag("property", "og:image", metadata["image"]),
        _meta_tag("property", "og:image:secure_url", metadata["image"]),
        _meta_tag("property", "og:image:type", "image/jpeg"),
        _meta_tag("property", "og:image:alt", metadata["image_alt"]),
        _meta_tag("name", "twitter:card", "summary_large_image"),
        _meta_tag("name", "twitter:title", metadata["title"]),
        _meta_tag("name", "twitter:description", metadata["description"]),
        _meta_tag("name", "twitter:image", metadata["image"]),
        _meta_tag("name", "twitter:image:alt", metadata["image_alt"]),
    ]
    if metadata["image_dimensions"]:
        width, height = metadata["image_dimensions"]
        tags.extend((
            _meta_tag("property", "og:image:width", width),
            _meta_tag("property", "og:image:height", height),
        ))
    block = "\n  " + "\n  ".join(tags) + "\n"
    # Only a validated, active public album receives an early anonymous JSON
    # hint. The browser can fetch it alongside the route JS and reuse the same
    # cacheable response when the viewer initializes; private links stay generic.
    public_route = re.fullmatch(
        re.escape(SITE_ORIGIN) + r"/(?:album|video)/([0-9a-f-]{36})", metadata["url"]
    )
    if public_route:
        block += (
            '<link rel="preload" as="fetch" crossorigin="anonymous" '
            f'href="/api/public/albums/{public_route.group(1)}" />\n'
        )
    return re.sub(
        r"</head>",
        lambda _match: block + "</head>",
        rendered,
        count=1,
        flags=re.IGNORECASE,
    )


def _html_response(body):
    # The frontend distribution's response-headers policy is the single source
    # of the document's Content-Security-Policy, so none is emitted here.
    # Album/video mutations invalidate both the viewer and rewritten paths.
    return {
        "statusCode": 200,
        "headers": {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "public, max-age=0, s-maxage=3600, must-revalidate",
        },
        "body": body,
    }


def _route_album_id(value):
    """The albumId for an /album/<id-or-slug> route value."""
    if isinstance(value, str) and album_slugs.UUID_RE.match(value):
        return validate_uuid(value)
    if album_slugs.is_slug(value):
        return album_slugs.resolve(value)
    raise ValidationError("Album identifier is invalid")


def _social_album(event):
    params = (event or {}).get("pathParameters") or {}
    route_kind = params.get("albumType")
    album = None
    if route_kind in {"album", "video"}:
        try:
            album_id = _route_album_id(params.get("albumId"))
            candidate = table.get_item(Key={"albumId": album_id}).get("Item") if album_id else None
            if (
                candidate
                and candidate.get("visibility") == "public"
                and candidate.get("status", "active") == "active"
            ):
                album = candidate
        except ValidationError:
            pass
        except Exception as error:
            # Preserve direct-navigation availability without leaking provider or record details.
            logger.warning("social_preview_album_lookup_failed error_type=%s", type(error).__name__)
    return _social_metadata(album, route_kind)


def _social_preview_response(event):
    # A cold/expired frontend-shell read and the public metadata lookup are
    # independent. Do not put both origin waits on the visitor's critical path.
    with ThreadPoolExecutor(max_workers=1) as executor:
        metadata = executor.submit(_social_album, event)
        try:
            shell = _base_shell()
        except Exception as error:
            return internal_error(None, error, "load_social_preview_shell")
        return _html_response(_render_shell(shell, metadata.result()))


from front_door import verify_front_door_request


def handler(event, context):
    denied = verify_front_door_request(event, context)
    if denied:
        return denied
    path_parameters = (event or {}).get("pathParameters") or {}
    if isinstance(path_parameters, dict) and "albumType" in path_parameters:
        return _social_preview_response(event)
    route_key = ((event or {}).get("requestContext") or {}).get("routeKey", "")
    raw_path = (event or {}).get("rawPath", "")
    if route_key == "GET /public/featured-photos" or raw_path.endswith("/public/featured-photos"):
        try:
            return _featured_photos_response(event)
        except PhotoFeedUnavailable:
            return error_response(503, "Photos are temporarily unavailable. Please try again shortly.", code="feed_unavailable")
        except ValidationError as error:
            return error_response(400, str(error), code="invalid_request")
        except Exception as error:
            return internal_error(context, error, "get_featured_photos")
    if route_key == "GET /public/random-photos" or raw_path.endswith("/public/random-photos"):
        try:
            return _random_photos_response(event)
        except PhotoFeedUnavailable:
            return error_response(503, "Photos are temporarily unavailable. Please try again shortly.", code="feed_unavailable")
        except ValidationError as error:
            return error_response(400, str(error), code="invalid_request")
        except Exception as error:
            return internal_error(context, error, "get_random_photos")
    if route_key == "GET /public/explore" or raw_path.endswith("/public/explore"):
        try:
            return _explore_response(event, context)
        except ValidationError as error:
            return error_response(400, str(error), code="invalid_request")
        except Exception as error:
            return internal_error(context, error, "get_explore")
    try:
        if (event or {}).get("queryStringParameters"):
            raise ValidationError("Public album detail does not accept query parameters")
        album_id = _route_album_id(((event or {}).get("pathParameters") or {}).get("albumId"))
        album = table.get_item(Key={"albumId": album_id}).get("Item") if album_id else None
        # Hide the existence and state of every non-public or malformed record.
        if (
            not album
            or album.get("visibility") != "public"
            or album.get("status", "active") != "active"
        ):
            return error_response(404, "Album not found", code="not_found")
        if not album.get("images"):
            album = {**album, "images": _legacy_images(album)}
        body = {
            "album": serialize_album_detail(album),
            "images": serialize_images(album),
        }
        return json_response(
            200,
            body,
            cache_control="public, max-age=60, s-maxage=3600, stale-while-revalidate=60",
        )
    except ValidationError as error:
        return error_response(400, str(error), code="invalid_request")
    except Exception as error:
        return internal_error(context, error, "get_public_album")
