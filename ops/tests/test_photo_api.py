"""Regression checks for the exporter's public-only and fallback contracts."""

import base64
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
import hashlib
import io
import json
import os
import re
import sys
from pathlib import Path
import unittest
from unittest.mock import Mock, patch
from urllib.parse import urlsplit

from boto3.dynamodb.types import TypeSerializer
from botocore.exceptions import ClientError

from ops import photo_api_publisher as publisher


class PhotoApiTest(unittest.TestCase):
    def test_only_public_active_photo_albums_and_approved_keys_are_eligible(self):
        album_id = "bf4c8aae-c8d1-43ad-8b3d-a163fc06b4c8"
        album = {"albumId": album_id, "visibility": "public", "legacyS3Prefix": "albums/approved/"}
        self.assertTrue(publisher.public_album(album))
        self.assertFalse(publisher.public_album({**album, "visibility": "unlisted"}))
        self.assertFalse(publisher.public_album({**album, "pendingVisibilityChange": {"to": "private"}}))
        self.assertFalse(publisher.public_album({**album, "status": "trashed"}))
        self.assertFalse(publisher.public_album({**album, "type": "video"}))
        rows = publisher.eligible_images(album, [
            {"rawKey": f"albums/{album_id}/original/photo.jpg", "width": Decimal(6000), "height": 4000},
            {"rawKey": "albums/approved/old.jpg", "isFavorite": True},
            {"rawKey": "albums/approved/../private.jpg"},
            {"rawKey": "albums/unknown/private.jpg"},
            {"rawKey": f"albums/{album_id}/archive.zip"},
        ])
        self.assertEqual(rows, [
            ["albums/approved/old.jpg", True, None, None],
            [f"albums/{album_id}/original/photo.jpg", False, 6000, 4000],
        ])

    def test_catalog_objects_live_under_tier_prefixes(self):
        album_id = "bf4c8aae-c8d1-43ad-8b3d-a163fc06b4c8"
        key = f"albums/{album_id}/wallpaper/v1/{'a' * 24}-w3840.jpg"
        photo = {**publisher.base_photo("approved", [f"albums/{album_id}/photo.jpg", False, 6000, 4000]),
                 "imageUrl": publisher.image_url("photos.example.com", b"key", key),
                 "width": 3840, "height": 2560, "bytes": 4_000_000}
        self.assertEqual(photo["id"], publisher.photo_id(f"albums/{album_id}/photo.jpg"))
        self.assertEqual(photo["albumUrl"], "https://iantruongphotography.com/album/approved")
        objects = {key: json.loads(body) for key, body in publisher.catalog_objects("version", [photo], prefix="jpeg/3840/")}
        self.assertFalse(objects["catalog/version/jpeg/3840/all/0.json"]["fallbackUsed"])
        self.assertTrue(objects["catalog/version/jpeg/3840/fallback/0.json"]["fallbackUsed"])
        with_favorite = list(publisher.catalog_objects("version", [photo, {**photo, "featured": True}], prefix="jpeg/3840/"))
        self.assertEqual([key for key, _ in with_favorite], [
            "catalog/version/jpeg/3840/all/0.json", "catalog/version/jpeg/3840/all/1.json",
            "catalog/version/jpeg/3840/featured/0.json",
        ])

    def test_original_files_can_never_be_signed(self):
        album_id = "bf4c8aae-c8d1-43ad-8b3d-a163fc06b4c8"
        media_id = "a" * 24
        for key in (f"albums/{album_id}/photo.jpg", "albums/approved/original/photo.jpg",
                    f"albums/{album_id}/wallpaper/v1/{media_id}-w1920.jpg",
                    f"albums/{album_id}/preview/v3/{media_id}-w960.jpg",
                    f"albums/{album_id}/wallpaper/v1/{media_id}-w3840.jpg.png"):
            with self.assertRaises(ValueError, msg=key):
                publisher.image_url("photos.example.com", b"key", key)
        for key in (f"albums/{album_id}/wallpaper/v1/{media_id}-w5120.jpg",
                    f"albums/{album_id}/preview/v3/{media_id}-w640.webp"):
            self.assertTrue(publisher.image_url("photos.example.com", b"key", key).startswith(
                "https://photos.example.com/v1/images/"))

    def test_derivative_objects_must_match_the_wallpaper_and_preview_contracts(self):
        album_id = "bf4c8aae-c8d1-43ad-8b3d-a163fc06b4c8"
        jpeg_key = f"albums/{album_id}/wallpaper/v1/{'a' * 24}-w2560.jpg"
        webp_key = f"albums/{album_id}/preview/v3/{'a' * 24}-w960.webp"
        source_hash = "b" * 64
        base = publisher.base_photo("approved", [f"albums/{album_id}/photo.jpg", True, 6000, 4000])
        valid = {"ContentType": "image/jpeg", "ContentLength": 3_000_000,
                 "Metadata": {"source-sha256": source_hash, "wallpaper-version": "1"}}
        s3 = Mock()

        def build(head, tier="jpeg/2560", key=jpeg_key):
            s3.head_object.side_effect = None
            s3.head_object.return_value = head
            return publisher.build_derivative(s3, "media", "photos.example.com", b"key", base, tier,
                                              [key, 1707, source_hash])

        photo, retry = build(valid)
        self.assertFalse(retry)
        self.assertEqual(photo, {**base, "imageUrl": publisher.image_url("photos.example.com", b"key", jpeg_key),
                                 "width": 2560, "height": 1707, "bytes": 3_000_000})
        for head in (
            {**valid, "ContentType": "image/webp"},
            {**valid, "ContentType": "binary/octet-stream"},
            {**valid, "ContentLength": 0},
            {**valid, "Metadata": {"source-sha256": "c" * 64, "wallpaper-version": "1"}},
            {**valid, "Metadata": {"source-sha256": source_hash, "wallpaper-version": "2"}},
            {**valid, "Metadata": {"source-sha256": source_hash}},
            {},
        ):
            self.assertEqual(build(head), (None, True), head)
        webp = {"ContentType": "image/webp", "ContentLength": 300_000, "Metadata": {"source-sha256": source_hash}}
        self.assertEqual(build(webp, "webp/960", webp_key)[0]["width"], 960)
        self.assertEqual(build({**webp, "ContentType": "image/jpeg"}, "webp/960", webp_key), (None, True))
        for code in ("403", "503"):
            s3.head_object.side_effect = ClientError({"Error": {"Code": code}}, "HeadObject")
            self.assertEqual(publisher.build_derivative(s3, "media", "photos.example.com", b"key", base, "jpeg/2560",
                                                        [jpeg_key, 1707, source_hash]), (None, True))

    def test_preview_rows_select_validated_tiers_and_photos_that_need_wallpapers(self):
        album_id = "bf4c8aae-c8d1-43ad-8b3d-a163fc06b4c8"
        source_hash = "b" * 64
        names = ["complete", "stale", "small", "partial", "pending", "unrequested", "wrong-size", "no-row", "no-exif"]
        images = [[f"albums/{album_id}/{name}.jpg", False, 6960, 4640] for name in names]
        ids = {name: publisher.photo_id(f"albums/{album_id}/{name}.jpg") for name in names}

        def row(name, **overrides):
            media_id = ids[name]
            return {
                "mediaId": media_id, "status": "ready", "previewVersion": 3, "sourceSha256": source_hash,
                "previewKeys": {w: f"albums/{album_id}/preview/v3/{media_id}-w{w}.webp" for w in publisher.PREVIEW_WIDTHS},
                "dimensions": {w: {"width": int(w), "height": int(w) * 2 // 3} for w in publisher.PREVIEW_WIDTHS},
                "wallpaperVersion": 1, "wallpaperSourceSha256": source_hash, "wallpaperExifVersion": 1,
                "wallpaperKeys": {w: f"albums/{album_id}/wallpaper/v1/{media_id}-w{w}.jpg" for w in publisher.WALLPAPER_WIDTHS},
                "wallpaperDimensions": {w: {"width": int(w), "height": int(w) * 2 // 3} for w in publisher.WALLPAPER_WIDTHS},
                **overrides,
            }

        partial = row("partial")
        partial["wallpaperKeys"] = {"2560": partial["wallpaperKeys"]["2560"].replace(".jpg", ".jpeg"),
                                    "3840": partial["wallpaperKeys"]["3840"]}
        wrong_size = row("wrong-size")
        wrong_size["wallpaperDimensions"] = {**wrong_size["wallpaperDimensions"], "3840": {"width": 3000, "height": 2000}}
        rows = [
            row("complete"), row("stale", wallpaperSourceSha256="c" * 64),
            row("small", wallpaperKeys={}, wallpaperDimensions={}), partial, row("pending", status="pending"),
            {key: value for key, value in row("unrequested").items() if not key.startswith("wallpaper")},
            wrong_size,
            # Generated before wallpapers kept camera EXIF: still served, but regenerated.
            {key: value for key, value in row("no-exif").items() if key != "wallpaperExifVersion"},
        ]
        serializer = TypeSerializer()
        ddb = Mock()
        ddb.query.return_value = {"Items": [{k: serializer.serialize(v) for k, v in item.items()} for item in rows]}
        descriptors, jobs = publisher.preview_descriptors(ddb, "previews", album_id, images)
        webp = {f"webp/{w}" for w in publisher.PREVIEW_WIDTHS}
        self.assertEqual(set(descriptors[ids["complete"]]), set(publisher.TIERS))
        self.assertEqual(descriptors[ids["complete"]]["jpeg/5120"], [
            f"albums/{album_id}/wallpaper/v1/{ids['complete']}-w5120.jpg", 3413, source_hash, 1,
        ])
        self.assertEqual(set(descriptors[ids["no-exif"]]), set(publisher.TIERS))
        self.assertEqual(descriptors[ids["no-exif"]]["jpeg/5120"][-1], 0)
        self.assertEqual(set(descriptors[ids["stale"]]), webp)
        self.assertEqual(set(descriptors[ids["small"]]), webp)
        self.assertEqual(set(descriptors[ids["partial"]]), webp | {"jpeg/3840"})
        self.assertEqual(set(descriptors[ids["unrequested"]]), webp)
        self.assertEqual(set(descriptors[ids["wrong-size"]]), set(publisher.TIERS) - {"jpeg/3840"})
        self.assertNotIn(ids["pending"], descriptors)
        self.assertNotIn(ids["no-row"], descriptors)
        self.assertEqual(jobs, [f"albums/{album_id}/stale.jpg", f"albums/{album_id}/unrequested.jpg",
                                f"albums/{album_id}/no-exif.jpg"])

        ddb.query.side_effect = ClientError({"Error": {"Code": "ThrottlingException"}}, "Query")
        self.assertEqual(publisher.preview_descriptors(ddb, "previews", album_id, images), ({}, []))

    def test_pool_entries_encode_tiers_relative_to_the_default_tier(self):
        def tiers(**counts):
            result = {}
            for tier in publisher.TIERS:
                total, featured = counts.get(tier.replace("/", "_"), counts.get("default", (0, 0)))
                result[tier] = [{"featured": index < featured} for index in range(total)]
            return result

        self.assertEqual(publisher.pool_entry("v", tiers(default=(3, 1))), "v,3,1")
        self.assertEqual(publisher.pool_entry("v", tiers(default=(3, 1), jpeg_5120=(2, 1))), "v,3,1,,2:1")
        self.assertEqual(publisher.pool_entry("v", tiers(default=(3, 1), webp_1920=(2, 0))), "v,3,1,,,,,,2")
        self.assertEqual(publisher.pool_entry("v", tiers(default=(3, 1), jpeg_3840=(0, 0))), "v,0,0,3:1,3:1,3:1,3:1,3:1,3:1")
        self.assertEqual(publisher.pool_entry("v", tiers()), "v,0,0")

    def test_album_pools_use_short_slug_hashes_and_reject_collisions(self):
        pools = publisher.album_pools({"dunes": "v2,1,0", "cliffs": "v1,2,1,,0"})
        self.assertEqual(pools, " ".join([
            hashlib.sha256(b"cliffs").hexdigest()[:8] + "v1,2,1,,0",
            hashlib.sha256(b"dunes").hexdigest()[:8] + "v2,1,0",
        ]))
        self.assertEqual(publisher.album_pools({}), "")
        with patch.object(publisher, "ALBUM_KEY_CHARS", 0), self.assertRaisesRegex(RuntimeError, "colliding"):
            publisher.album_pools({"dunes": "v2,1,0", "cliffs": "v1,2,1"})

    def test_selector_code_enforces_aws_size_limit_before_publishing(self):
        code = publisher.selector_code("abcdef01v,1,0", b"test-key", 10, global_pool="g,1,0")
        self.assertIn(b'"expires":10000', code)
        self.assertIn(b'"global":"g,1,0"', code)
        self.assertIn(b'"albums":"abcdef01v,1,0"', code)
        self.assertNotIn(b"const snapshot = null;", code)
        with self.assertRaisesRegex(RuntimeError, "code limit"):
            publisher.selector_code("x" * 12000, b"test-key", 10)

    def test_hourly_schedule_always_republishes_well_before_the_selector_expires(self):
        template = (Path(publisher.__file__).parent / "photo_api_template.yaml").read_text()
        self.assertTrue("ScheduleExpression: rate(1 hour)" in template)
        # EventBridge start times drift by seconds, so a heartbeat under an hour republishes on every run.
        self.assertLessEqual(publisher.HEARTBEAT_SECONDS, 3600 - 300)
        # Two missed hourly runs plus a delayed retry still republish before the selector closes.
        self.assertGreaterEqual(publisher.EXPIRY_SECONDS, 3 * 3600 + 900)
        self.assertGreater(publisher.WALLPAPER_REQUEST_SECONDS, 3600)

    def test_wallpaper_requests_are_batched_throttled_and_capped(self):
        album_id = "bf4c8aae-c8d1-43ad-8b3d-a163fc06b4c8"
        now = 1_800_000_000
        candidates = [(album_id, f"albums/{album_id}/{index:04d}.jpg") for index in range(700)]
        recent_id = publisher.photo_id(candidates[0][1])
        stale_id = publisher.photo_id(candidates[1][1])
        sqs = Mock()
        sqs.send_message_batch.side_effect = lambda QueueUrl, Entries: {
            "Successful": [{"Id": entry["Id"]} for entry in Entries],
        }
        requested, sent = publisher.request_wallpapers(sqs, "queue-url", candidates + candidates[:5], {
            recent_id: now - 3600, stale_id: now - publisher.WALLPAPER_REQUEST_SECONDS, "bad": "x",
        }, now)
        self.assertEqual(sent, publisher.MAX_WALLPAPER_REQUESTS)
        self.assertEqual(sqs.send_message_batch.call_count, 60)
        self.assertEqual(requested[recent_id], now - 3600)
        self.assertEqual(requested[stale_id], now)
        self.assertNotIn("bad", requested)
        first = sqs.send_message_batch.call_args_list[0].kwargs
        self.assertEqual(first["QueueUrl"], "queue-url")
        self.assertEqual(len(first["Entries"]), 10)
        self.assertEqual(first["Entries"][0]["MessageBody"], json.dumps(
            {"albumId": album_id, "previewVersion": 3, "rawKey": candidates[1][1]}, separators=(",", ":")))

        # The next run sends only photos that were not requested in the last six hours.
        sqs.send_message_batch.reset_mock()
        requested, sent = publisher.request_wallpapers(sqs, "queue-url", candidates, requested, now + 3600)
        self.assertEqual(sent, 99)
        self.assertEqual(len(requested), 700)
        requested, sent = publisher.request_wallpapers(sqs, "queue-url", candidates, requested, now + 7200)
        self.assertEqual(sent, 0)

        # Rejected entries are retried on the next run and an unavailable queue does not fail the publisher.
        sqs.send_message_batch.side_effect = lambda QueueUrl, Entries: {
            "Successful": [{"Id": "1"}], "Failed": [{"Id": "0", "Code": "InternalError"}],
        }
        requested, sent = publisher.request_wallpapers(sqs, "queue-url", candidates[:2], {}, now)
        self.assertEqual((sent, set(requested)), (1, {publisher.photo_id(candidates[1][1])}))
        sqs.send_message_batch.side_effect = ClientError({"Error": {"Code": "AccessDenied"}}, "SendMessageBatch")
        self.assertEqual(publisher.request_wallpapers(sqs, "queue-url", candidates, {}, now), ({}, 0))

    def test_retries_write_only_missing_objects_in_an_immutable_catalog(self):
        s3 = Mock()
        paginator = s3.get_paginator.return_value
        paginator.paginate.return_value = [
            {"Contents": [{"Key": "catalog/version/jpeg/3840/all/0.json"}]},
            {"Contents": [{"Key": "catalog/version/webp/640/all/0.json"}]},
        ]
        with ThreadPoolExecutor(max_workers=1) as pool:
            publisher.write_catalog(s3, "catalog", pool, "version", [
                ("catalog/version/jpeg/3840/all/0.json", b"{}"),
                ("catalog/version/webp/640/all/0.json", b"{}"),
                ("catalog/version/webp/960/all/0.json", b"{}"),
            ])
        paginator.paginate.assert_called_once_with(Bucket="catalog", Prefix="catalog/version/")
        s3.put_object.assert_called_once_with(
            Bucket="catalog", Key="catalog/version/webp/960/all/0.json", Body=b"{}",
            ContentType="application/json", CacheControl=publisher.CACHE_CONTROL,
        )

    def test_handler_publishes_derivative_tiers_requests_wallpapers_and_reuses_unchanged_state(self):
        album_id = "bf4c8aae-c8d1-43ad-8b3d-a163fc06b4c8"
        stored = {publisher.SIGNING_KEY: (b"a" * 64)}
        written_keys = []
        source_hash = "b" * 64
        first_key, second_key = f"albums/{album_id}/a.jpg", f"albums/{album_id}/b.jpg"
        first_id, second_id = publisher.photo_id(first_key), publisher.photo_id(second_key)

        def derivative_keys(media_id):
            keys = {f"webp/{w}": f"albums/{album_id}/preview/v3/{media_id}-w{w}.webp" for w in publisher.PREVIEW_WIDTHS}
            keys.update({f"jpeg/{w}": f"albums/{album_id}/wallpaper/v1/{media_id}-w{w}.jpg"
                         for w in publisher.WALLPAPER_WIDTHS})
            return keys

        objects = {}
        for media_id in (first_id, second_id):
            for tier, key in derivative_keys(media_id).items():
                kind, width = tier.split("/")
                objects[key] = {"ContentType": f"image/{kind}", "ContentLength": int(width) * 1000,
                                "Metadata": {"source-sha256": source_hash, "wallpaper-version": "1"}}
        # A corrupt 5120 wallpaper keeps the first photo out of that tier only.
        objects[derivative_keys(first_id)["jpeg/5120"]]["Metadata"]["wallpaper-version"] = "2"

        s3 = Mock()
        def get_object(Bucket, Key):
            if Key not in stored:
                raise ClientError({"Error": {"Code": "NoSuchKey"}}, "GetObject")
            return {"Body": io.BytesIO(stored[Key])}
        def put_object(Bucket, Key, Body, **_kwargs):
            stored[Key] = Body
            written_keys.append(Key)
        s3.get_object.side_effect = get_object
        s3.put_object.side_effect = put_object
        s3.get_paginator.return_value.paginate.side_effect = lambda Bucket, Prefix: [
            {"Contents": [{"Key": key} for key in stored if key.startswith(Prefix)]}
        ]

        image_s3 = Mock()
        def head_object(Bucket, Key):
            if Key not in objects:
                raise ClientError({"Error": {"Code": "404"}}, "HeadObject")
            return objects[Key]
        image_s3.head_object.side_effect = head_object

        def preview_row(media_id, wallpapers):
            keys = derivative_keys(media_id)
            row = {
                "mediaId": media_id, "status": "ready", "previewVersion": 3, "sourceSha256": source_hash,
                "previewKeys": {w: keys[f"webp/{w}"] for w in publisher.PREVIEW_WIDTHS},
                "dimensions": {w: {"width": int(w), "height": int(w) * 3 // 4} for w in publisher.PREVIEW_WIDTHS},
            }
            if wallpapers:
                row.update({
                    "wallpaperVersion": 1, "wallpaperSourceSha256": source_hash, "wallpaperExifVersion": 1,
                    "wallpaperKeys": {w: keys[f"jpeg/{w}"] for w in publisher.WALLPAPER_WIDTHS},
                    "wallpaperDimensions": {w: {"width": int(w), "height": int(w) * 3 // 4}
                                            for w in publisher.WALLPAPER_WIDTHS},
                })
            return row

        serializer = TypeSerializer()
        rows = [preview_row(first_id, True), preview_row(second_id, False)]
        ddb = Mock()
        def query(TableName, **_kwargs):
            if TableName == "previews":
                return {"Items": [{key: serializer.serialize(value) for key, value in row.items()} for row in rows]}
            return {"Items": [{"albumId": {"S": album_id}}]}
        ddb.query.side_effect = query
        ddb.get_item.return_value = {
            "Item": {
                "albumId": {"S": album_id},
                "visibility": {"S": "public"},
                "status": {"S": "active"},
                "type": {"S": "photo"},
                "slug": {"S": "cliffs"},
                "images": {"L": [
                    {"M": {"rawKey": {"S": first_key}, "isFavorite": {"BOOL": True}, "width": {"N": "6960"}, "height": {"N": "4640"}}},
                    {"M": {"rawKey": {"S": second_key}, "isFavorite": {"BOOL": False}, "width": {"N": "6960"}, "height": {"N": "4640"}}},
                ]},
            }
        }

        cloudfront = Mock()
        cloudfront.describe_function.return_value = {
            "ETag": "e1",
            "FunctionSummary": {"FunctionConfig": {"Comment": "test", "Runtime": "cloudfront-js-2.0"}},
        }
        cloudfront.update_function.return_value = {"ETag": "e2"}
        sqs = Mock()
        sqs.send_message_batch.side_effect = lambda QueueUrl, Entries: {
            "Successful": [{"Id": entry["Id"]} for entry in Entries],
        }

        def client_factory(service, **kwargs):
            if service == "s3":
                return image_s3 if kwargs.get("region_name") else s3
            if service == "dynamodb":
                return ddb
            if service == "cloudfront":
                return cloudfront
            if service == "sqs":
                self.assertEqual(kwargs["region_name"], "us-west-2")
                return sqs
            raise AssertionError(service)

        env = {
            "IMAGES_REGION": "us-west-2",
            "ALBUMS_TABLE": "albums",
            "ALBUM_MEDIA_TABLE": "media",
            "PREVIEW_METADATA_TABLE": "previews",
            "CATALOG_BUCKET": "catalog",
            "IMAGES_BUCKET": "images",
            "PHOTO_API_DOMAIN": "photos.example.com",
            "SELECTOR_NAME": "selector",
            "PREVIEW_QUEUE_URL": "https://sqs.us-west-2.amazonaws.com/123456789012/previews",
        }
        now = 1_800_000_000
        with (patch.dict(os.environ, env), patch.object(publisher.boto3, "client", side_effect=client_factory),
              patch.object(publisher.time, "time", return_value=now) as clock):
            first = publisher.handler({}, None)
            self.assertEqual(first["albums"], 1)
            self.assertEqual(first["photos"], 1)
            self.assertEqual(first["featured"], 1)
            self.assertEqual(first["wallpapersMissing"], 1)
            self.assertEqual(first["wallpaperRequests"], 1)
            self.assertTrue(first["published"])
            sqs.send_message_batch.assert_called_once_with(QueueUrl=env["PREVIEW_QUEUE_URL"], Entries=[{
                "Id": "0",
                "MessageBody": json.dumps({"albumId": album_id, "previewVersion": 3, "rawKey": second_key},
                                          separators=(",", ":")),
            }])

            state = json.loads(stored[publisher.STATE_KEY])
            self.assertEqual(state["wallpaperRequests"], {second_id: now})
            album_version, *album_counts = state["albums"]["cliffs"]["pool"].split(",")
            global_version, *global_counts = state["global"].split(",")
            # Default 3840 tier 1:1, 2560 the same, 5120 empty, WebP tiers 2:1.
            self.assertEqual(album_counts, ["1", "1", "", "0", "2:1", "2:1", "2:1", "2:1"])
            self.assertEqual(global_counts, album_counts)
            self.assertEqual(len(album_version), publisher.VERSION_CHARS)
            code = cloudfront.update_function.call_args.kwargs["FunctionCode"]
            album_entry = publisher.album_key("cliffs") + state["albums"]["cliffs"]["pool"]
            self.assertIn(f'"albums":"{album_entry}"'.encode(), code)
            self.assertIn(f'"expires":{(now + publisher.EXPIRY_SECONDS) * 1000}'.encode(), code)

            featured = json.loads(stored[f"catalog/{album_version}/jpeg/3840/featured/0.json"])
            self.assertEqual(featured, {
                "id": first_id, "albumSlug": "cliffs", "albumUrl": "https://iantruongphotography.com/album/cliffs",
                "imageUrl": publisher.image_url("photos.example.com", b"a" * 64, derivative_keys(first_id)["jpeg/3840"]),
                "width": 3840, "height": 2880, "bytes": 3_840_000, "featured": True, "fallbackUsed": False,
            })
            self.assertIn(f"catalog/{album_version}/jpeg/2560/featured/0.json", stored)
            self.assertNotIn(f"catalog/{album_version}/jpeg/3840/all/1.json", stored)
            self.assertFalse(any(key.startswith(f"catalog/{album_version}/jpeg/5120/") for key in stored))
            for width in publisher.PREVIEW_WIDTHS:
                preview = json.loads(stored[f"catalog/{album_version}/webp/{width}/all/1.json"])
                self.assertEqual((preview["id"], preview["width"], preview["bytes"]), (second_id, int(width), int(width) * 1000))
                for version in (album_version, global_version):
                    page = json.loads(stored[f"catalog/{version}/webp/{width}/featured/page-0.json"])
                    self.assertEqual([item["id"] for item in page["items"]], [first_id])

            # Every catalog object lives under a tier, and every image URL decodes to a derivative key.
            catalog_keys = [key for key in stored if key.startswith("catalog/")]
            self.assertTrue(all(key.split("/")[2] in {"jpeg", "webp"} for key in catalog_keys))
            for key in catalog_keys:
                body = json.loads(stored[key])
                for photo in body.get("items", [body]):
                    token = photo["imageUrl"].rsplit("/", 1)[1]
                    decoded = base64.urlsafe_b64decode(token + "=" * (-len(token) % 4)).decode()
                    self.assertRegex(decoded, publisher.DERIVATIVE_KEY)
                    self.assertNotIn(decoded, (first_key, second_key))
                    self.assertEqual(urlsplit(photo["imageUrl"]).hostname, "photos.example.com")

            # Another run within retryAfter and the request window skips HEADs, SQS and writes.
            written_keys.clear()
            image_s3.head_object.reset_mock()
            sqs.send_message_batch.reset_mock()
            clock.return_value = now + 60
            second = publisher.handler({}, None)
            self.assertFalse(second["published"])
            self.assertEqual(second["catalogObjectsWritten"], 0)
            self.assertEqual(second["wallpaperRequests"], 0)
            self.assertEqual(written_keys, [])
            image_s3.head_object.assert_not_called()
            sqs.send_message_batch.assert_not_called()

            # The next hourly run republishes and the missing wallpaper is requested again after six hours.
            clock.return_value = now + 3600
            self.assertTrue(publisher.handler({}, None)["published"])
            sqs.send_message_batch.assert_not_called()
            clock.return_value = now + publisher.WALLPAPER_REQUEST_SECONDS
            self.assertEqual(publisher.handler({}, None)["wallpaperRequests"], 1)

            # A finished wallpaper adds the second photo to the JPEG tiers without another request.
            rows[1] = preview_row(second_id, True)
            sqs.send_message_batch.reset_mock()
            clock.return_value = now + publisher.WALLPAPER_REQUEST_SECONDS + 3600
            third = publisher.handler({}, None)
            self.assertEqual((third["photos"], third["wallpapersMissing"]), (2, 0))
            sqs.send_message_batch.assert_not_called()
            state = json.loads(stored[publisher.STATE_KEY])
            self.assertEqual(state["albums"]["cliffs"]["pool"].split(",")[1:], ["2", "1", "", "1"])


class WallpaperBackfillTest(unittest.TestCase):
    def setUp(self):
        ops_dir = str(Path(publisher.__file__).parent)
        if ops_dir not in sys.path:
            sys.path.insert(0, ops_dir)
        import backfill_photo_api_wallpapers
        self.backfill = backfill_photo_api_wallpapers

    def test_plan_matches_the_publisher_and_covers_only_public_photos_missing_wallpapers(self):
        album_id = "bf4c8aae-c8d1-43ad-8b3d-a163fc06b4c8"
        source_hash = "b" * 64
        album = {"albumId": album_id, "visibility": "public", "legacyS3Prefix": "albums/approved/"}
        images = [{"rawKey": f"albums/{album_id}/{name}.jpg"} for name in ("current", "stale", "missing", "pending", "norow", "noexif")]
        images += [{"rawKey": "albums/approved/legacy.jpg"}, {"rawKey": "albums/unknown/private.jpg"},
                   {"rawKey": f"albums/{album_id}/current.jpg"}]

        def row(name, **overrides):
            return {"mediaId": self.backfill.photo_id(name), "status": "ready", "previewVersion": 3,
                    "sourceSha256": source_hash, "wallpaperVersion": 1, "wallpaperSourceSha256": source_hash,
                    "wallpaperExifVersion": 1, **overrides}

        rows = [
            row(f"albums/{album_id}/current.jpg"),
            row(f"albums/{album_id}/stale.jpg", wallpaperSourceSha256="c" * 64),
            row(f"albums/{album_id}/missing.jpg", wallpaperVersion=None, wallpaperSourceSha256=None),
            row(f"albums/{album_id}/pending.jpg", status="pending"),
            row("albums/approved/legacy.jpg", wallpaperVersion=0),
            row(f"albums/{album_id}/noexif.jpg", wallpaperExifVersion=None),
        ]
        private = {**album, "albumId": "00000000-0000-4000-8000-000000000000", "visibility": "private"}
        jobs, counts = self.backfill.build_plan([(album, images, rows), (private, images, rows)])
        self.assertEqual(jobs, [
            {"albumId": album_id, "previewVersion": 3, "rawKey": key}
            for key in ("albums/approved/legacy.jpg", f"albums/{album_id}/missing.jpg",
                        f"albums/{album_id}/noexif.jpg", f"albums/{album_id}/stale.jpg")
        ])
        self.assertEqual(counts, {"publicAlbumCount": 1, "publicPhotoCount": 7, "wallpaperCurrentCount": 1,
                                  "previewNotReadyCount": 2, "plannedJobCount": 4})
        # The publisher requests exactly the same photos.
        ddb = Mock()
        serializer = TypeSerializer()
        ddb.query.return_value = {"Items": [
            {k: serializer.serialize(v) for k, v in item.items() if v is not None} for item in rows
        ]}
        eligible = publisher.eligible_images(album, images)
        _, publisher_jobs = publisher.preview_descriptors(ddb, "previews", album_id, eligible)
        self.assertEqual(sorted(publisher_jobs), [job["rawKey"] for job in jobs])


class CatalogRotationTests(unittest.TestCase):
    def test_rotation_leaves_margin_before_catalog_objects_expire(self):
        template = (Path(__file__).resolve().parents[1] / "photo_api_template.yaml").read_text(encoding="utf-8")
        expiration_days = int(re.search(r"ExpirationInDays: (\d+)", template).group(1))
        self.assertLessEqual(publisher.ROTATION_SECONDS + 3 * 86400, expiration_days * 86400)

    def test_photo_api_bucket_enforces_tls_and_response_function_sets_hardening_headers(self):
        import shutil
        import subprocess
        from cfnlint.decode import decode

        template_path = Path(__file__).resolve().parents[1] / "photo_api_template.yaml"
        template, errors = decode(str(template_path))
        self.assertFalse(errors)
        statements = template["Resources"]["CatalogBucketPolicy"]["Properties"]["PolicyDocument"]["Statement"]
        deny_tls = [s for s in statements if s.get("Sid") == "DenyInsecureTransport"]
        self.assertEqual(len(deny_tls), 1)
        self.assertEqual(deny_tls[0]["Effect"], "Deny")
        self.assertEqual(deny_tls[0]["Principal"], "*")
        self.assertEqual(deny_tls[0]["Action"], "s3:*")
        self.assertEqual(deny_tls[0]["Condition"], {"Bool": {"aws:SecureTransport": False}})

        fn_code = template["Resources"]["ResponseFunction"]["Properties"]["FunctionCode"]
        node = shutil.which("node")
        self.assertIsNotNone(node)
        event = {
            "response": {
                "statusCode": 200,
                "headers": {
                    "content-type": {"value": "application/json"},
                    "etag": {"value": '"abc123"'},
                },
            }
        }
        runner = fn_code + "\nprocess.stdout.write(JSON.stringify(handler(JSON.parse(process.argv[1]))));"
        out = json.loads(
            subprocess.check_output([node, "-e", runner, json.dumps(event)], text=True)
        )
        headers = out["headers"]
        self.assertEqual(headers["content-type"], {"value": "application/json"})
        self.assertEqual(headers["etag"], {"value": '"abc123"'})
        self.assertEqual(headers["cache-control"], {"value": "no-store"})
        self.assertEqual(headers["access-control-allow-origin"], {"value": "*"})
        self.assertEqual(headers["x-content-type-options"], {"value": "nosniff"})
        self.assertEqual(
            headers["strict-transport-security"],
            {"value": "max-age=31536000; includeSubDomains; preload"},
        )
        self.assertEqual(headers["x-frame-options"], {"value": "DENY"})
        self.assertEqual(headers["referrer-policy"], {"value": "no-referrer"})
        self.assertEqual(
            headers["content-security-policy"],
            {"value": "default-src 'none'; frame-ancestors 'none'"},
        )


class BackfillOrderTests(unittest.TestCase):
    def test_backfill_interleaves_albums_so_jobs_do_not_contend_for_one_lease(self):
        sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
        import backfill_photo_api_wallpapers as backfill
        jobs = [{"albumId": album, "rawKey": f"albums/{album}/{index}.jpg", "previewVersion": 3}
                for album, count in (("a", 3), ("b", 1), ("c", 2)) for index in range(count)]
        ordered = backfill.interleave_albums(jobs)
        self.assertEqual([job["albumId"] for job in ordered], ["a", "b", "c", "a", "c", "a"])
        self.assertEqual(sorted(map(str, ordered)), sorted(map(str, jobs)))
        self.assertEqual(backfill.interleave_albums([]), [])
