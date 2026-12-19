"""Drain the shared public refresh queue.

One batch becomes at most one CloudFront invalidation, one asynchronous
random-photo pool rebuild, and one asynchronous hover-preview rebuild for the
batch's distinct albums. Sharing one queue keeps idle Lambda polling (billed
per receive) to a single queue.
"""

import json
import logging
import os

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from cache_invalidation import invalidate_public_api_batch
from hover_preview_refresh import HOVER_PREVIEW_REFRESH_KIND
from random_pool_refresh import RANDOM_PHOTO_REFRESH_KIND
from validation_helpers import ValidationError, validate_uuid
from continuation_dispatch import WORKERS, continue_album_work as _continue_album_work
from continuation_batch import resume_batch


logger = logging.getLogger("photography_api.cache_invalidation_worker")
_lambda = None


def _lambda_client():
    global _lambda
    if _lambda is None:
        _lambda = boto3.client(
            "lambda",
            config=Config(
                connect_timeout=2,
                read_timeout=5,
                retries={"mode": "standard", "max_attempts": 3},
            ),
        )
    return _lambda


def reset_cache_invalidation_worker_client_for_tests():
    global _lambda
    _lambda = None


def _invoke_async(environment_name, payload, message_ids):
    """Start one builder run; on failure SQS redelivers every message it covers."""
    function_name = os.environ.get(environment_name, "").strip()
    try:
        if not function_name:
            raise RuntimeError("refresh builder is not configured")
        response = _lambda_client().invoke(
            FunctionName=function_name,
            InvocationType="Event",
            Payload=json.dumps(payload, separators=(",", ":")).encode("utf-8"),
        )
        if response.get("StatusCode") != 202:
            raise RuntimeError("refresh builder did not accept the request")
        return []
    except (BotoCoreError, ClientError, RuntimeError) as error:
        logger.error(
            "public_refresh_dispatch_failed builder=%s error_type=%s",
            environment_name, type(error).__name__,
        )
        return [{"itemIdentifier": value} for value in message_ids if value]


def handler(event, _context):
    album_ids = set()
    catalog = False
    random_photos = False
    featured_photos = False
    reasons = []
    failures = []
    invalidation_records = []
    work_records = []
    random_refresh_records = []
    hover_refresh_records = {}
    for record in (event or {}).get("Records", []):
        try:
            body = json.loads(record.get("body", ""))
            if not isinstance(body, dict) or body.get("version") != 1:
                raise ValueError("unsupported message")
            if body.get("kind") == RANDOM_PHOTO_REFRESH_KIND:
                random_refresh_records.append(record.get("messageId"))
                continue
            if body.get("kind") == HOVER_PREVIEW_REFRESH_KIND:
                album_id = validate_uuid(body.get("albumId"))
                hover_refresh_records.setdefault(album_id, []).append(record.get("messageId"))
                continue
            if body.get("kind") in WORKERS:
                body["albumId"] = validate_uuid(body.get("albumId"))
                work_records.append((record.get("messageId"), body))
                continue
            if body.get("kind"):
                raise ValueError("unsupported message kind")
            invalidation_records.append(record.get("messageId"))
            if body.get("albumId"):
                album_ids.add(validate_uuid(body["albumId"]))
            catalog = catalog or body.get("catalog") is True
            random_photos = random_photos or body.get("randomPhotos") is True
            featured_photos = featured_photos or body.get("featuredPhotos") is True
            reason = body.get("reason")
            if isinstance(reason, str) and reason:
                reasons.append(reason)
        except (TypeError, ValueError, json.JSONDecodeError, ValidationError):
            # Malformed internal messages contain no authority and are safe to
            # discard instead of poisoning the queue indefinitely.
            logger.warning("cache_invalidation_message_discarded")

    invalidated = bool(album_ids or catalog or random_photos or featured_photos)
    if invalidated:
        try:
            invalidate_public_api_batch(
                album_ids=album_ids, catalog=catalog, random_photos=random_photos,
                featured_photos=featured_photos,
                reason=(reasons[0] if len(reasons) == 1 else "batched-public-mutation"), strict=True,
            )
        except Exception:
            if not all(invalidation_records):
                raise  # Preserve direct/legacy invocation error semantics.
            failures.extend({"itemIdentifier": value} for value in invalidation_records)
            invalidated = False
    if random_refresh_records:
        # The builder rebuilds every pool from current data, so one run covers
        # the whole batch. Its reserved concurrency of one queues overlaps.
        failures.extend(_invoke_async(
            "RANDOM_PHOTO_POOL_BUILDER_FUNCTION_NAME",
            {"source": "public-refresh-queue"},
            random_refresh_records,
        ))
    if hover_refresh_records:
        failures.extend(_invoke_async(
            "HOVER_PREVIEW_MANIFEST_BUILDER_FUNCTION_NAME",
            {"source": "public-refresh-queue", "albumIds": sorted(hover_refresh_records)},
            [value for values in hover_refresh_records.values() for value in values],
        ))
    failures.extend(resume_batch(work_records, _context, _continue_album_work))
    result = {"invalidated": invalidated, "albumCount": len(album_ids), "catalog": catalog}
    if random_refresh_records:
        result["randomPhotoRefresh"] = True
    if hover_refresh_records:
        result["hoverPreviewAlbumCount"] = len(hover_refresh_records)
    if work_records or random_refresh_records or hover_refresh_records or failures:
        result["batchItemFailures"] = failures
    return result
