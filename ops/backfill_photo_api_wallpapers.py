#!/usr/bin/env python3
"""Plan or dispatch the one-off Photo API wallpaper backfill.

Dry-run is the default. The plan covers every photo in a public photo album
whose preview metadata is ready at version 3 but has no current version 1
wallpaper set. The script prints aggregate counts and a deterministic plan
digest, never album IDs or object keys. Apply sends that exact plan to the main
stack's PreviewQueue as ordinary preview jobs; the worker re-reads the album
and only adds wallpapers for public photo albums. Nothing else is changed.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
from typing import Any

from aws_stack import aws_json, stack_resource
from backfill_preview_v3 import decoded_item, dispatch_jobs, normalized_uuid, plan_digest

PREVIEW_VERSION = 3
WALLPAPER_VERSION = 1
WALLPAPER_EXIF_VERSION = 1
MAX_PAGES = 1000
# Mirrors photo_api_publisher.eligible_images.
LEGACY_PREFIX = re.compile(r"albums/[a-z0-9](?:[a-z0-9._-]{0,198}[a-z0-9])?/")
IMAGE_TYPE = re.compile(r"\.(?:jpe?g|png|webp)$", re.IGNORECASE)
UNSAFE_SEGMENT = re.compile(r"[\\\x00-\x1f\x7f]")
SHA256 = re.compile(r"[a-f0-9]{64}")


def photo_id(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()[:24]


def query_all(arguments: list[str], profile: str | None, region: str | None) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    start_key = None
    for _ in range(MAX_PAGES):
        page_arguments = ["dynamodb", "query", "--no-paginate", *arguments]
        if start_key:
            page_arguments += ["--exclusive-start-key", json.dumps(start_key, separators=(",", ":"))]
        page = aws_json(page_arguments, profile, region)
        items.extend(page.get("Items", []))
        start_key = page.get("LastEvaluatedKey")
        if not start_key:
            return items
    raise RuntimeError("DynamoDB query exceeds its page limit")


def public_album(album: dict[str, Any]) -> bool:
    return (
        normalized_uuid(album.get("albumId")) is not None
        and album.get("visibility") == "public"
        and album.get("status", "active") == "active"
        and album.get("type", "photo") == "photo"
        and not album.get("pendingVisibilityChange")
    )


def eligible_keys(album: dict[str, Any], images: list[Any]) -> list[str]:
    prefixes = [f"albums/{album['albumId']}/"]
    legacy = album.get("legacyS3Prefix")
    if isinstance(legacy, str) and LEGACY_PREFIX.fullmatch(legacy):
        prefixes.append(legacy)
    keys = set()
    for image in images:
        if not isinstance(image, dict):
            continue
        key = image.get("rawKey") or image.get("key")
        if (isinstance(key, str) and key.startswith(tuple(prefixes)) and len(key.encode()) <= 1024 and
                IMAGE_TYPE.search(key) and
                not any(part in {"", ".", ".."} or UNSAFE_SEGMENT.search(part) for part in key.split("/"))):
            keys.add(key)
    return sorted(keys)


def needs_wallpaper(row: dict[str, Any] | None) -> bool | None:
    """True when a ready preview row lacks current wallpapers; None when previews are not ready."""
    if not row or row.get("status") != "ready" or row.get("previewVersion") != PREVIEW_VERSION:
        return None
    source_hash = row.get("sourceSha256")
    if not isinstance(source_hash, str) or not SHA256.fullmatch(source_hash):
        return None
    return (row.get("wallpaperVersion") != WALLPAPER_VERSION
            or row.get("wallpaperSourceSha256") != source_hash
            or row.get("wallpaperExifVersion") != WALLPAPER_EXIF_VERSION)


def build_plan(albums: list[tuple[dict[str, Any], list[Any], list[dict[str, Any]]]]) -> tuple[list[dict[str, Any]], dict[str, int]]:
    """Return sorted jobs and aggregate counts from (album, images, preview rows) triples."""
    counts = {"publicAlbumCount": 0, "publicPhotoCount": 0, "wallpaperCurrentCount": 0,
              "previewNotReadyCount": 0, "plannedJobCount": 0}
    jobs = []
    for album, images, rows in albums:
        if not public_album(album):
            continue
        counts["publicAlbumCount"] += 1
        by_media = {row.get("mediaId"): row for row in rows}
        for key in eligible_keys(album, images):
            counts["publicPhotoCount"] += 1
            state = needs_wallpaper(by_media.get(photo_id(key)))
            if state is None:
                counts["previewNotReadyCount"] += 1
            elif state:
                jobs.append({"albumId": album["albumId"], "rawKey": key, "previewVersion": PREVIEW_VERSION})
            else:
                counts["wallpaperCurrentCount"] += 1
    jobs.sort(key=lambda job: (job["albumId"], job["rawKey"]))
    counts["plannedJobCount"] = len(jobs)
    return interleave_albums(jobs), counts


def interleave_albums(jobs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Order sorted jobs round-robin across albums.

    Each job takes its album's media lease, and every committed wallpaper set
    triggers that album's hover-manifest rebuild, which takes the same lease.
    Consecutive jobs for one album therefore contend and fall back to the
    queue's long retry delay; spreading albums apart avoids that.
    """
    by_album: dict[str, list[dict[str, Any]]] = {}
    for job in jobs:
        by_album.setdefault(job["albumId"], []).append(job)
    queues = [by_album[album_id] for album_id in sorted(by_album)]
    ordered = []
    for index in range(max((len(queue) for queue in queues), default=0)):
        ordered.extend(queue[index] for queue in queues if index < len(queue))
    return ordered


def load_public_albums(tables: dict[str, str], profile: str | None, region: str | None):
    album_ids = sorted({
        decoded_item(item).get("albumId") for item in query_all([
            "--table-name", tables["albums"], "--index-name", "VisibilityCreatedAtIndex",
            "--key-condition-expression", "visibility = :public",
            "--expression-attribute-values", '{":public":{"S":"public"}}',
            "--projection-expression", "albumId",
        ], profile, region)
    })
    for album_id in album_ids:
        if normalized_uuid(album_id) is None:
            continue
        album = decoded_item(aws_json([
            "dynamodb", "get-item", "--table-name", tables["albums"], "--consistent-read",
            "--key", json.dumps({"albumId": {"S": album_id}}),
        ], profile, region).get("Item", {}))
        if not public_album(album):
            continue
        key_arguments = [
            "--key-condition-expression", "albumId = :album",
            "--expression-attribute-values", json.dumps({":album": {"S": album_id}}),
        ]
        images = album.get("images") or []
        if album.get("mediaStoreVersion") == 1:
            images = [decoded_item(item) for item in query_all(
                ["--table-name", tables["media"], "--consistent-read", *key_arguments], profile, region)]
        rows = [decoded_item(item) for item in query_all([
            "--table-name", tables["previews"], *key_arguments,
            "--projection-expression",
            "mediaId,#status,previewVersion,sourceSha256,wallpaperVersion,wallpaperSourceSha256,wallpaperExifVersion",
            "--expression-attribute-names", '{"#status":"status"}',
        ], profile, region)]
        yield album, images, rows


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--stack-name", required=True, help="Main application stack, for example ian-website.")
    parser.add_argument("--region", default="us-west-2")
    parser.add_argument("--profile")
    parser.add_argument("--max-jobs", type=int, help="Send only the first N jobs of the sorted plan.")
    parser.add_argument("--expected-account-id")
    parser.add_argument("--expected-job-count", type=int)
    parser.add_argument("--expected-plan-digest")
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    if args.max_jobs is not None and args.max_jobs < 1:
        raise SystemExit("--max-jobs must be a positive integer")

    account = aws_json(["sts", "get-caller-identity"], args.profile, args.region)["Account"]
    tables = {
        name: stack_resource(args.stack_name, logical_id, args.profile, args.region)
        for name, logical_id in (("albums", "AlbumsTable"), ("media", "AlbumMediaTable"),
                                 ("previews", "PreviewMetadataTable"))
    }
    queue_url = stack_resource(args.stack_name, "PreviewQueue", args.profile, args.region)
    jobs, counts = build_plan(list(load_public_albums(tables, args.profile, args.region)))
    if args.max_jobs is not None:
        jobs = jobs[:args.max_jobs]
    digest = plan_digest(jobs)
    print(json.dumps({
        "mode": "apply" if args.apply else "dry-run",
        "account": account,
        "stack": args.stack_name,
        "planDigest": digest,
        "requestedMaxJobs": args.max_jobs,
        "dispatchJobCount": len(jobs),
        **counts,
    }, indent=2, sort_keys=True))
    if not args.apply:
        print("Dry run only. No queue message, object, or table item was changed.")
        return 0

    for passed, message in (
        (args.expected_account_id == account, "--expected-account-id does not match"),
        (args.expected_job_count == len(jobs), "--expected-job-count does not match"),
        (args.expected_plan_digest == digest, "--expected-plan-digest does not match"),
    ):
        if not passed:
            raise SystemExit(f"Refusing apply: {message}.")
    dispatched = dispatch_jobs(jobs, queue_url, args.profile, args.region)
    print(json.dumps({"dispatch": "accepted", "jobCount": dispatched, "planDigest": digest}, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
