"""Propagate album visibility to new album objects.

S3 ObjectCreated notifications for albums/ arrive on MediaTaggingQueue in
batches. Each album in a batch is tagged under one lease with one consistent
read: the lease writes the whole album row, so taking it once per object made a
large upload rewrite that row tens of thousands of times. Busy albums return
their messages to the queue with backoff for up to a day. Direct S3 events and
single-key continuations from the album work queue are still accepted.
"""

import logging
import os
from work_queue import queue_url as work_queue_url
import urllib.parse
import uuid
import time
import json

import boto3

from media_access import PENDING_VISIBILITY, tag_keys_visibility, validate_album_media_key
from media_mutation import album_lease, object_is_committed, MediaAlbumMissing, MediaMutationBusy, enabled
from cache_invalidation import _queue_client
from response_helpers import json_response
from validation_helpers import ALLOWED_VISIBILITIES


logger = logging.getLogger("photography_api.tag_media_object")
dynamodb = boto3.resource("dynamodb")
table = dynamodb.Table(os.environ["ALBUMS_TABLE"])


def _album_id_from_key(key):
    parts = key.split("/", 2)
    if len(parts) < 3 or parts[0] != "albums":
        return None
    try:
        return str(uuid.UUID(parts[1]))
    except ValueError:
        return None


# Busy albums come back after 30 s, doubling to at most 5 minutes; the queue's
# redrive limit and retention keep retrying for about a day, matching the
# continuation window below.
RETRY_BASE_SECONDS = 30
RETRY_MAX_SECONDS = 300


def _visibility_for(album, key):
    if (album and album.get("status", "active") == "active"
            and album.get("visibility") in ALLOWED_VISIBILITIES
            and (not enabled() or object_is_committed(album, key))):
        return album["visibility"]
    return PENDING_VISIBILITY


def _tag_album(album_id, keys, context):
    """Tag every key of one album under a single lease and one consistent read."""
    with album_lease(table, album_id, context):
        album = table.get_item(Key={"albumId": album_id}, ConsistentRead=True).get("Item")
        groups = {}
        for key in keys:
            groups.setdefault(_visibility_for(album, key), []).append(key)
        return sum(tag_keys_visibility(group, visibility) for visibility, group in groups.items())


def _queue_keys(record, expected_bucket):
    """Album object keys in one SQS-delivered S3 notification; [] for S3 test events."""
    body = json.loads(record.get("body") or "")
    if not isinstance(body, dict):
        raise ValueError("Unexpected tagging message")
    if body.get("Event") == "s3:TestEvent":
        return []
    keys = []
    for notification in body.get("Records", []):
        s3 = notification.get("s3", {}) if isinstance(notification, dict) else {}
        if s3.get("bucket", {}).get("name", "") != expected_bucket:
            raise ValueError("Unexpected S3 event bucket")
        key = urllib.parse.unquote_plus(s3.get("object", {}).get("key", ""))
        album_id = _album_id_from_key(key)
        if album_id:
            keys.append((album_id, validate_album_media_key(key, album={"albumId": album_id})))
    return keys


def _retry_later(records):
    """Return busy messages to the queue with exponential backoff."""
    queue = os.environ.get("MEDIA_TAGGING_QUEUE_URL", "").strip()
    for record in records:
        if queue:
            try:
                received = int(record.get("attributes", {}).get("ApproximateReceiveCount", "1"))
                delay = min(RETRY_MAX_SECONDS, RETRY_BASE_SECONDS * 2 ** max(0, received - 1))
                _queue_client().change_message_visibility(
                    QueueUrl=queue, ReceiptHandle=record["receiptHandle"], VisibilityTimeout=delay)
            except Exception as error:  # The queue's own visibility timeout still retries it.
                logger.warning("media_tagging_backoff_failed error_type=%s", type(error).__name__)
    return [{"itemIdentifier": record["messageId"]} for record in records]


def _handle_queue(records, context, expected_bucket):
    failures = []
    by_album = {}
    for record in records:
        try:
            for album_id, key in _queue_keys(record, expected_bucket):
                entry = by_album.setdefault(album_id, {"keys": [], "records": {}})
                entry["keys"].append(key)
                entry["records"][record["messageId"]] = record
        except Exception as error:
            # Keep the message visible as a failure (it redrives to the async
            # failure queue) rather than discarding an object's tagging silently.
            logger.warning("media_tagging_message_invalid error_type=%s", type(error).__name__)
            failures.append({"itemIdentifier": record["messageId"]})
    failed = {item["itemIdentifier"] for item in failures}
    tagged = 0
    for album_id, entry in by_album.items():
        pending = [record for message_id, record in entry["records"].items() if message_id not in failed]
        try:
            tagged += _tag_album(album_id, entry["keys"], context)
        except MediaAlbumMissing:
            # A missing row means the album is new or gone: initial uploads
            # already carry pending and service outputs stay denied until tagged.
            continue
        except MediaMutationBusy:
            album = table.get_item(Key={"albumId": album_id}, ConsistentRead=True).get("Item")
            if not album or album.get("status") == "deleting":
                continue
            failures.extend(_retry_later(pending))
        except Exception as error:
            logger.error("media_tagging_failed error_type=%s", type(error).__name__)
            failures.extend({"itemIdentifier": record["messageId"]} for record in pending)
        failed = {item["itemIdentifier"] for item in failures}
    # One message can name keys from several albums; report each failure once.
    unique = list({item["itemIdentifier"]: item for item in failures}.values())
    return {"tagged": tagged, "batchItemFailures": unique}


def handler(event, context):
    expected_bucket = os.environ.get("IMAGES_BUCKET", "")
    queued = (event or {}).get("Records", []) if isinstance(event, dict) else []
    if queued and all(isinstance(r, dict) and r.get("eventSource") == "aws:sqs" for r in queued):
        return _handle_queue(queued, context, expected_bucket)
    internal = isinstance(event, dict) and event.get("source") == "album-object-tagging" and set(event) == {"source", "albumId", "key", "firstAttemptAt", "attempt"}
    if internal:
        if _album_id_from_key(event["key"]) != event["albumId"]:
            raise ValueError("Invalid tagging continuation")
        records = [{"s3": {"bucket": {"name": expected_bucket}, "object": {"key": urllib.parse.quote_plus(event["key"])}}}]
    else:
        records = (event or {}).get("Records", [])
    tagged = 0
    for record in records:
        bucket = record.get("s3", {}).get("bucket", {}).get("name", "")
        key = urllib.parse.unquote_plus(record.get("s3", {}).get("object", {}).get("key", ""))
        if bucket != expected_bucket:
            raise ValueError("Unexpected S3 event bucket")
        album_id = _album_id_from_key(key)
        if not album_id:
            continue
        validate_album_media_key(key, album={"albumId": album_id})
        try:
            tagged += _tag_album(album_id, [key], context)
        except MediaAlbumMissing:
            # Initial uploads already carry pending, service outputs are denied
            # without a public tag. Do not race a new album's first publication
            # by writing a pending tag after observing a missing row.
            continue
        except MediaMutationBusy:
            album = table.get_item(Key={"albumId": album_id}, ConsistentRead=True).get("Item")
            if not album or album.get("status") == "deleting":
                continue
            now = int(time.time())
            started = int(event["firstAttemptAt"]) if internal else now
            attempt = min(4, max(0, int(event["attempt"]))) if internal else 0
            if now - started >= 86400 or started > now + 60:
                raise RuntimeError("Tagging continuation expired")
            queue = work_queue_url()
            if not queue:
                raise RuntimeError("Tagging continuation queue is unavailable")
            _queue_client().send_message(QueueUrl=queue, DelaySeconds=min(300, 30 * 2 ** attempt),
                MessageBody=json.dumps({"version": 1, "kind": "album-object-tagging", "albumId": album_id,
                    "key": key, "firstAttemptAt": started, "attempt": attempt + 1}))
    return json_response(200, {"tagged": tagged}) if internal else {"tagged": tagged}
