"""Narrow, privacy-safe CloudFront invalidation helpers for public mutations."""

import json
import logging
import os
import time
import uuid

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from media_access import album_media_prefixes
from validation_helpers import validate_uuid


logger = logging.getLogger("photography_api.cache_invalidation")
DEFAULT_FRONTEND_DISTRIBUTION_ID = "EIOCCNR8XGQ1B"
PUBLIC_DOCUMENT_WILDCARDS = ("/api/public/*", "/album/*", "/video/*")
_cloudfront = None
_sqs = None


def _client():
    global _cloudfront
    if _cloudfront is None:
        _cloudfront = boto3.client(
            "cloudfront",
            config=Config(
                connect_timeout=3,
                read_timeout=8,
                retries={"mode": "standard", "max_attempts": 3},
            ),
        )
    return _cloudfront


def _queue_client():
    global _sqs
    if _sqs is None:
        _sqs = boto3.client(
            "sqs",
            config=Config(
                connect_timeout=2,
                read_timeout=4,
                retries={"mode": "standard", "max_attempts": 2},
            ),
        )
    return _sqs


def _create_invalidation(distribution_id, paths, reason, *, strict):
    normalized = sorted({path for path in paths if isinstance(path, str) and path.startswith("/")})
    if not distribution_id or not normalized:
        return False
    caller_reference = f"{reason[:48]}-{time.time_ns()}-{uuid.uuid4().hex[:12]}"
    try:
        _client().create_invalidation(
            DistributionId=distribution_id,
            InvalidationBatch={
                "CallerReference": caller_reference,
                "Paths": {"Quantity": len(normalized), "Items": normalized},
            },
        )
        return True
    except (BotoCoreError, ClientError) as error:
        logger.error(
            "cloudfront_invalidation_failed distribution_kind=%s error_type=%s",
            "media" if distribution_id == os.environ.get("PUBLIC_MEDIA_DISTRIBUTION_ID") else "frontend",
            type(error).__name__,
        )
        if strict:
            raise
        return False


def invalidate_public_api_batch(*, album_ids=None, catalog=False, random_photos=False, featured_photos=False, reason="public-album", strict=False):
    """Invalidate anonymous representations in one bounded provider request."""
    # Validate even when the catalog wildcard already covers these albums.
    validated_albums = sorted({validate_uuid(value) for value in album_ids or []})
    if catalog or validated_albums:
        # CloudFront bills each path, and a wildcard costs the same as an exact
        # path. One album needs five exact paths (its document, both viewer
        # paths the social router rewrites, and both social documents), so
        # these three wildcards are always cheaper. Together they cover every
        # anonymous representation: albums, explore, social, random and
        # featured photos, and stats.
        paths = list(PUBLIC_DOCUMENT_WILDCARDS)
    else:
        paths = []
        if random_photos:
            paths.append("/api/public/random-photos*")
        if featured_photos:
            paths.append("/api/public/featured-photos*")
    distribution_id = os.environ.get(
        "FRONTEND_DISTRIBUTION_ID",
        DEFAULT_FRONTEND_DISTRIBUTION_ID,
    ).strip()
    return _create_invalidation(distribution_id, paths, reason, strict=strict)


def invalidate_public_api(*, album_id=None, catalog=False, random_photos=False, featured_photos=False, reason="public-album", strict=False):
    """Synchronously invalidate only anonymous API representations."""
    return invalidate_public_api_batch(
        album_ids=[album_id] if album_id else [],
        catalog=catalog,
        random_photos=random_photos,
        featured_photos=featured_photos,
        reason=reason,
        strict=strict,
    )


def request_public_api_invalidation(*, album_id=None, catalog=False, random_photos=False, featured_photos=False, reason="public-album"):
    """Queue non-security cache work so an admin write returns immediately.

    Deployments without the queue retain the former synchronous behavior,
    which makes this safe across CloudFormation roll-forward and rollback.
    """
    validated_album_id = validate_uuid(album_id) if album_id else None
    queue_url = os.environ.get("CACHE_INVALIDATION_QUEUE_URL", "").strip()
    if not queue_url:
        return invalidate_public_api(
            album_id=validated_album_id,
            catalog=catalog,
            random_photos=random_photos,
            featured_photos=featured_photos,
            reason=reason,
        )
    try:
        _queue_client().send_message(
            QueueUrl=queue_url,
            MessageBody=json.dumps({
                "version": 1,
                "albumId": validated_album_id,
                "catalog": bool(catalog),
                "randomPhotos": bool(random_photos),
                "featuredPhotos": bool(featured_photos),
                "reason": str(reason)[:64],
            }, separators=(",", ":")),
        )
        return True
    except (BotoCoreError, ClientError) as error:
        # Cache invalidation is an availability optimization. A short TTL still
        # bounds staleness, so queue failure must not make a committed edit look
        # unsuccessful and invite a duplicate retry.
        logger.error("cache_invalidation_dispatch_failed error_type=%s", type(error).__name__)
        return False


def media_invalidation_targets(paths):
    """Invalidate viewer paths and the rewritten S3 keys on the site distribution.

    Album media is served only by the site (iantruongphotography.com/media); the
    old standalone media CDN was retired in December 2026.
    """
    public = os.environ.get("PUBLIC_MEDIA_DISTRIBUTION_ID", "").strip()
    if not public:
        return []
    return [(public, [*paths, *(f"/media{path}" for path in paths)])]


def invalidate_public_previews(album_id, *, reason="preview-revocation", strict=False):
    """Purge the cacheable namespace before/after a public visibility transition."""
    return invalidate_media_paths([f"/public-previews/{validate_uuid(album_id)}/*"], reason, strict=strict)


def invalidate_media_paths(paths, reason, *, strict=False):
    results = [
        _create_invalidation(distribution, viewer_paths, reason, strict=strict)
        for distribution, viewer_paths in media_invalidation_targets(paths)
    ]
    return bool(results) and all(results)


def album_media_invalidation_paths(album):
    album_id = validate_uuid((album or {}).get("albumId"))
    return sorted({f"/{prefix}*" for prefix in album_media_prefixes(album)} | {f"/public-previews/{album_id}/*"})


def invalidate_album_media(album, *, reason="media-revocation", strict=False):
    """Purge trusted album namespaces and their public-preview viewer paths."""
    return invalidate_media_paths(album_media_invalidation_paths(album), reason, strict=strict)


def reset_cache_invalidation_client_for_tests():
    global _cloudfront, _sqs
    _cloudfront = None
    _sqs = None


def prepare_media_revocation(album, operation_id):
    """Persist this receipt before submission so a lost response is idempotent."""
    targets = media_invalidation_targets(album_media_invalidation_paths(album))
    if not targets:
        raise RuntimeError("Privacy cache invalidation is not configured")
    album_id = validate_uuid(album["albumId"])
    parent, *extra = (
        {"distribution": distribution, "caller": f"media-revocation-{album_id}-{operation_id}",
         "paths": sorted(set(paths))}
        for distribution, paths in targets
    )
    if extra:
        parent["additional"] = extra
    return parent


def advance_media_revocation(receipt):
    """Poll both edges independently, preserving single-edge receipts in flight."""
    primary = _advance_invalidation(receipt)
    additional = [_advance_invalidation(item) for item in receipt.get("additional", [])]
    return primary and all(additional)


def _advance_invalidation(receipt):
    if receipt.get("complete"):
        return True
    if receipt.get("distribution") != os.environ.get("PUBLIC_MEDIA_DISTRIBUTION_ID", "").strip():
        # Receipts saved before the old media CDN was retired name it. That CDN
        # only redirected to the site, then was deleted: it holds nothing to purge.
        receipt["complete"] = True
        return True
    now = int(time.time())
    if int(receipt.get("checkAfter", 0)) > now:
        return False
    client = _client()
    if receipt.get("id"):
        response = client.get_invalidation(DistributionId=receipt["distribution"], Id=receipt["id"])
    else:
        response = client.create_invalidation(DistributionId=receipt["distribution"], InvalidationBatch={
            "CallerReference": receipt["caller"], "Paths": {"Quantity": len(receipt["paths"]), "Items": receipt["paths"]}})
    invalidation = response.get("Invalidation", {})
    if not isinstance(invalidation.get("Id"), str) or not invalidation["Id"]:
        raise RuntimeError("Invalid privacy invalidation response")
    receipt["id"] = invalidation["Id"]
    receipt["complete"] = invalidation.get("Status") == "Completed"
    receipt["checkAfter"] = now + 15
    return receipt["complete"]
