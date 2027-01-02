"""Daily per-album storage and media CDN bandwidth for the AWS costs page.

Storage is the size of each album's current objects under ``albums/<id>/``.
Bandwidth comes from CloudFront standard access logs for the legacy media
distribution and the frontend's public media route. The daily aggregates keep
only bytes by album. Redirects and the signed-cookie private media route are
excluded.
"""

import datetime
import gzip
import json
import logging
import os
import re

import boto3


logger = logging.getLogger("photography_api.album_usage")

SUMMARY_KEY = "album-usage-v1"
DAY_KEY = "album-bandwidth-v1#{day}"
STATE_KEY = "album-usage-state-v1"
WINDOW_DAYS = 30
# CloudFront delivers standard logs within hours, rarely up to a day.
LOG_LAG_DAYS = 2
TOP_ALBUMS = 25
ALBUM_PATH = re.compile(r"^/(?:albums|public-previews)/([^/]+)/")
ALBUM_KEY = re.compile(r"^albums/([^/]+)/")
LEGACY_PREFIX = re.compile(r"^albums/([a-z0-9][a-z0-9._-]*)/$")
OTHER = "other"
ALBUM_ID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")

_s3 = None
_dynamodb = None


def _client():
    global _s3
    if _s3 is None:
        _s3 = boto3.client("s3")
    return _s3


def _resource():
    global _dynamodb
    if _dynamodb is None:
        _dynamodb = boto3.resource("dynamodb")
    return _dynamodb


def _cache():
    return _resource().Table(os.environ["COST_REPORT_CACHE_TABLE"])


def _album_for(match, folders):
    """The album a folder belongs to; the oldest albums use a name, not an ID."""
    folder = match.group(1) if match else ""
    return folder if ALBUM_ID.match(folder) else folders.get(folder, OTHER)


def album_storage(folders):
    """Bytes and object counts per album, from the current object listing."""
    sizes, counts = {}, {}
    paginator = _client().get_paginator("list_objects_v2")
    for page in paginator.paginate(Bucket=os.environ["IMAGES_BUCKET"], Prefix="albums/"):
        for item in page.get("Contents", []):
            album_id = _album_for(ALBUM_KEY.match(item.get("Key", "")), folders)
            sizes[album_id] = sizes.get(album_id, 0) + int(item.get("Size", 0))
            counts[album_id] = counts.get(album_id, 0) + 1
    return sizes, counts


def parse_log(lines, totals, folders, *, viewer_prefix="/"):
    """Add one CloudFront standard log's bytes per album to ``totals``."""
    fields = None
    for line in lines:
        if line.startswith("#Fields:"):
            fields = line[len("#Fields:"):].split()
            continue
        if not line or line.startswith("#") or not fields:
            continue
        values = line.rstrip("\n").split("\t")
        record = dict(zip(fields, values))
        path = record.get("cs-uri-stem", "")
        if not path.startswith(viewer_prefix) or record.get("sc-status") == "307":
            continue
        try:
            sent = int(record.get("sc-bytes", "0"))
        except ValueError:
            continue
        album_id = _album_for(ALBUM_PATH.match(path[len(viewer_prefix) - 1:]), folders)
        totals[album_id] = totals.get(album_id, 0) + sent
    return totals


def day_bandwidth(day, folders):
    """Bytes served per album on one UTC day, from that day's log files."""
    bucket = os.environ["MEDIA_LOGS_BUCKET"]
    # Album media is served only under the site's /media path.
    frontend = os.environ.get("PUBLIC_MEDIA_DISTRIBUTION_ID", "")
    sources = [(f"frontend/{frontend}", "/media/")] if frontend else []
    totals = {}
    paginator = _client().get_paginator("list_objects_v2")
    for log_prefix, viewer_prefix in sources:
        prefix = f"{log_prefix}.{day.isoformat()}-"
        for page in paginator.paginate(Bucket=bucket, Prefix=prefix):
            for item in page.get("Contents", []):
                body = _client().get_object(Bucket=bucket, Key=item["Key"])["Body"].read()
                text = gzip.decompress(body).decode("utf-8", errors="replace")
                parse_log(text.splitlines(), totals, folders, viewer_prefix=viewer_prefix)
    return totals


def _ingest_days(today, remaining, folders):
    """Reduce every unprocessed complete log day in the window to a cache item."""
    table = _cache()
    state = table.get_item(Key={"cacheKey": STATE_KEY}, ConsistentRead=True).get("Item") or {}
    last_ready = today - datetime.timedelta(days=LOG_LAG_DAYS)
    first = last_ready - datetime.timedelta(days=WINDOW_DAYS - 1)
    done = state.get("lastDay")
    day = max(first, datetime.date.fromisoformat(done) + datetime.timedelta(days=1)) if done else first
    processed = 0
    while day <= last_ready:
        if callable(remaining) and remaining() < 60000:
            break
        totals = day_bandwidth(day, folders)
        table.put_item(Item={"cacheKey": DAY_KEY.format(day=day.isoformat()), "bytes": totals})
        table.put_item(Item={"cacheKey": STATE_KEY, "lastDay": day.isoformat()})
        old = day - datetime.timedelta(days=WINDOW_DAYS + 5)
        table.delete_item(Key={"cacheKey": DAY_KEY.format(day=old.isoformat())})
        processed += 1
        day += datetime.timedelta(days=1)
    return first, min(last_ready, day - datetime.timedelta(days=1)), processed


def window_bandwidth(first, last):
    """Bytes per album summed over the stored days in [first, last]."""
    keys, day = [], first
    while day <= last:
        keys.append({"cacheKey": DAY_KEY.format(day=day.isoformat())})
        day += datetime.timedelta(days=1)
    totals, days = {}, 0
    name = os.environ["COST_REPORT_CACHE_TABLE"]
    for offset in range(0, len(keys), 100):
        request = {name: {"Keys": keys[offset:offset + 100]}}
        for _attempt in range(3):
            response = _resource().batch_get_item(RequestItems=request)
            for item in response.get("Responses", {}).get(name, []):
                days += 1
                for album_id, sent in (item.get("bytes") or {}).items():
                    totals[album_id] = totals.get(album_id, 0) + int(sent)
            unprocessed = response.get("UnprocessedKeys", {}).get(name)
            if not unprocessed:
                break
            request = {name: unprocessed}
    return totals, days


def album_labels():
    """Title, type, visibility and bin state for each album, and the oldest albums' folder names."""
    labels, folders = {}, {}
    scan = {"ProjectionExpression": "albumId, title, #type, visibility, trashedAt, legacyS3Prefix", "ExpressionAttributeNames": {"#type": "type"}}
    table = _resource().Table(os.environ["ALBUMS_TABLE"])
    while True:
        page = table.scan(**scan)
        for item in page.get("Items", []):
            if not ALBUM_ID.match(str(item.get("albumId", ""))):
                continue  # Internal rows (deletion receipts, markers) share the table.
            labels[item["albumId"]] = {
                "title": str(item.get("title") or "Untitled")[:200],
                "type": "video" if item.get("type") == "video" else "photo",
                "visibility": item.get("visibility") if item.get("visibility") in {"public", "private", "unlisted"} else "unlisted",
                "deleted": bool(item.get("trashedAt")),
            }
            legacy = LEGACY_PREFIX.match(str(item.get("legacyS3Prefix") or ""))
            if legacy:
                folders[legacy.group(1)] = item["albumId"]
        if not page.get("LastEvaluatedKey"):
            return labels, folders
        scan["ExclusiveStartKey"] = page["LastEvaluatedKey"]


def build_summary(storage, objects, bandwidth, labels, *, first, last, days, now):
    def row(album_id):
        label = labels.get(album_id, {"title": "Removed album", "type": "photo", "visibility": "unlisted", "deleted": True})
        return {
            "albumId": album_id, **label,
            "storageBytes": storage.get(album_id, 0), "objectCount": objects.get(album_id, 0),
            "bandwidthBytes": bandwidth.get(album_id, 0),
        }
    album_ids = (set(storage) | set(bandwidth)) - {OTHER}
    by_storage = sorted(album_ids, key=lambda album_id: (-storage.get(album_id, 0), album_id))[:TOP_ALBUMS]
    by_bandwidth = sorted(
        (album_id for album_id in album_ids if bandwidth.get(album_id, 0) > 0),
        key=lambda album_id: (-bandwidth.get(album_id, 0), album_id),
    )[:TOP_ALBUMS]
    return {
        "kind": "album-usage",
        "schemaVersion": 1,
        "generatedAt": now.isoformat(timespec="seconds").replace("+00:00", "Z"),
        "storageBytes": sum(storage.values()),
        "albumCount": len(album_ids),
        "bandwidthBytes": sum(bandwidth.values()),
        "otherBandwidthBytes": bandwidth.get(OTHER, 0),
        "bandwidthWindow": {"from": first.isoformat(), "to": last.isoformat(), "days": days},
        "byStorage": [row(album_id) for album_id in by_storage],
        "byBandwidth": [row(album_id) for album_id in by_bandwidth],
    }


def handler(_event, context):
    now = datetime.datetime.now(datetime.timezone.utc)
    remaining = getattr(context, "get_remaining_time_in_millis", None)
    labels, folders = album_labels()
    storage, objects = album_storage(folders)
    first, last, processed = _ingest_days(now.date(), remaining, folders)
    bandwidth, days = window_bandwidth(first, last)
    summary = build_summary(storage, objects, bandwidth, labels, first=first, last=last, days=days, now=now)
    _cache().put_item(Item={"cacheKey": SUMMARY_KEY, "payload": json.dumps(summary, separators=(",", ":"))})
    logger.info("album_usage_run albums=%d log_days=%d processed=%d", summary["albumCount"], days, processed)
    return {"albums": summary["albumCount"], "logDays": days, "processed": processed}


def load_summary(table):
    """The latest summary for the cost report, or None."""
    item = table.get_item(Key={"cacheKey": SUMMARY_KEY}).get("Item") or {}
    try:
        summary = json.loads(item.get("payload") or "null")
    except (TypeError, ValueError):
        return None
    valid = isinstance(summary, dict) and summary.get("kind") == "album-usage" and summary.get("schemaVersion") == 1
    return summary if valid else None

