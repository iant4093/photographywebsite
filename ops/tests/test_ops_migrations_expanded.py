import io
import json
from pathlib import Path
import sys
import threading
import unittest
from unittest.mock import Mock, patch


ROOT = Path(__file__).resolve().parents[2]
OPS = ROOT / "ops"
if str(OPS) not in sys.path:
    sys.path.insert(0, str(OPS))

import backfill_preview_v3 as preview_backfill
import tag_existing_media


ALBUM_ID = "11111111-1111-4111-8111-111111111111"
SECOND_ID = "22222222-2222-4222-8222-222222222222"
SUBJECT = "33333333-3333-4333-8333-333333333333"


def string(value):
    return {"S": value}


def dynamo(value):
    if value is None:
        return {"NULL": True}
    if isinstance(value, bool):
        return {"BOOL": value}
    if isinstance(value, str):
        return {"S": value}
    if isinstance(value, (int, float)):
        return {"N": str(value)}
    if isinstance(value, list):
        return {"L": [dynamo(item) for item in value]}
    if isinstance(value, dict):
        return {"M": {key: dynamo(item) for key, item in value.items()}}
    raise TypeError(value)


def record(**values):
    return {key: dynamo(value) for key, value in values.items()}


def json_documents(output):
    decoder = json.JSONDecoder()
    documents = []
    position = 0
    while position < len(output):
        start = output.find("{", position)
        if start < 0:
            break
        value, position = decoder.raw_decode(output, start)
        documents.append(value)
    return documents


class MainMixin:
    def invoke(self, module, *arguments):
        with patch.object(sys, "argv", [module.__file__, *arguments]), patch(
            "sys.stdout", new_callable=io.StringIO
        ) as output:
            result = module.main()
        return result, output.getvalue()


class PreviewBackfillHelperTests(unittest.TestCase):
    def test_decode_normalization_scan_and_metadata_index(self):
        values = (
            ({"S": "value"}, "value"),
            ({"S": 1}, None),
            ({"N": "2"}, 2),
            ({"N": "2.5"}, 2.5),
            ({"N": "bad"}, None),
            ({"L": [{"S": "value"}]}, ["value"]),
            ({"M": {"key": {"S": "value"}}}, {"key": "value"}),
            ({"BOOL": True}, True),
            ({"BOOL": "true"}, None),
            ({"NULL": True}, None),
            ({"X": "value"}, None),
            ({"S": "a", "N": "1"}, None),
            ("value", None),
        )
        for encoded, expected in values:
            with self.subTest(encoded=encoded):
                self.assertEqual(preview_backfill.decode(encoded), expected)
        self.assertEqual(preview_backfill.decoded_item({"a": string("b")}), {"a": "b"})

        self.assertEqual(preview_backfill.normalized_uuid(ALBUM_ID), ALBUM_ID)
        for value in (None, "bad", "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"):
            self.assertIsNone(preview_backfill.normalized_uuid(value))
        valid_key = f"albums/{ALBUM_ID}/original/a.jpg"
        self.assertEqual(preview_backfill.normalized_key(valid_key), valid_key)
        for value in (
            None,
            "",
            "a" * 1025,
            " a.jpg",
            "/a.jpg",
            "a\\b.jpg",
            "a.jpg\x00",
            "a/../b.jpg",
            "a/",
            "../a.jpg",
        ):
            with self.subTest(key=value):
                self.assertIsNone(preview_backfill.normalized_key(value))

        token = {"albumId": string(ALBUM_ID)}
        pages = [{"Items": [{"a": string("1")}], "LastEvaluatedKey": token}, {"Items": [{}]}]
        with patch.object(preview_backfill, "aws_json", side_effect=pages) as aws:
            self.assertEqual(
                len(preview_backfill.scan_all("table", "#status", "profile", "region", {"#status": "status"})),
                2,
            )
        first_call = aws.call_args_list[0].args[0]
        self.assertIn("--expression-attribute-names", first_call)
        self.assertIn("--exclusive-start-key", aws.call_args_list[1].args[0])
        for pages in (
            [{"Items": "malformed"}],
            [{"Items": [], "LastEvaluatedKey": token}, {"Items": [], "LastEvaluatedKey": token}],
        ):
            with self.subTest(pages=pages), patch.object(preview_backfill, "aws_json", side_effect=pages), self.assertRaises(
                RuntimeError
            ):
                preview_backfill.scan_all("table", "albumId", None, None)

        valid = record(albumId=ALBUM_ID, mediaId="media")
        index, duplicates = preview_backfill.metadata_index([valid, valid, record(albumId="", mediaId="media")])
        self.assertEqual(index[(ALBUM_ID, "media")]["albumId"], ALBUM_ID)
        self.assertEqual(duplicates, 2)

    def test_plan_exercises_all_eligibility_and_metadata_states(self):
        canonical = f"albums/{ALBUM_ID}/original/"
        legacy = "albums/legacy/"
        ready_key = canonical + "ready.jpg"
        pending_key = canonical + "pending.jpg"
        conflict_key = canonical + "conflict.jpg"
        new_key = canonical + "new.jpg"
        width_bad_key = canonical + "width-bad.jpg"
        legacy_key = legacy + "old.jpg"
        images = [
            {"rawKey": ready_key, "width": 3000},
            {"rawKey": pending_key, "width": 3000},
            {"rawKey": conflict_key, "width": 3000},
            {"rawKey": new_key, "width": 3000},
            {"rawKey": new_key, "width": 3000},
            {"key": width_bad_key, "width": "not-a-number"},
            {"rawKey": canonical + "small.jpg", "width": 100},
            {"rawKey": canonical + "unsupported.gif", "width": 3000},
            {"rawKey": "albums/other/cross.jpg", "width": 3000},
            {"rawKey": legacy_key, "width": 3000},
            "not-a-manifest",
        ]
        active = record(
            albumId=ALBUM_ID,
            type="photo",
            status="active",
            visibility="private",
            legacyS3Prefix=legacy,
            images=images,
        )
        inactive = record(albumId=SECOND_ID, status="disabled", visibility="public", images=[])
        non_photo = record(albumId=SUBJECT, type="video", visibility="unlisted", images=[])
        malformed = record(albumId="bad", visibility="public", images=[])

        def metadata(raw_key, status, *, version=preview_backfill.PREVIEW_VERSION, keys=None):
            return record(
                albumId=ALBUM_ID,
                mediaId=preview_backfill.media_id_for_key(raw_key),
                status=status,
                previewVersion=version,
                previewKeys=keys or preview_backfill.expected_preview_keys(ALBUM_ID, raw_key),
            )

        metadata_records = [
            metadata(ready_key, "ready"),
            metadata(pending_key, "pending"),
            metadata(conflict_key, "ready", version=1),
        ]
        jobs, counts = preview_backfill.build_backfill_plan(
            [active, inactive, non_photo, malformed], metadata_records
        )
        self.assertEqual(counts["plannedJobCount"], 4)
        self.assertEqual({job["rawKey"] for job in jobs}, {pending_key, new_key, width_bad_key, legacy_key})
        for key in (
            "alreadyCompleteCount",
            "pendingRetryCount",
            "smallSourceSkippedCount",
            "unsupportedSourceSkippedCount",
            "inactiveAlbumSkippedCount",
            "nonPhotoAlbumSkippedCount",
            "malformedAlbumCount",
            "malformedMediaCount",
            "duplicateManifestMediaCount",
            "conflictingMetadataCount",
        ):
            with self.subTest(key=key):
                self.assertGreaterEqual(counts[key], 1)
        self.assertEqual(
            preview_backfill.plan_digest(jobs),
            preview_backfill.plan_digest(list(jobs)),
        )

    def test_source_head_validation_and_dispatch_fail_closed(self):
        keys = ("valid.jpg", "large.jpg", "wrong.jpg", "bad-length.jpg", "error.jpg")
        jobs = [{"albumId": ALBUM_ID, "rawKey": key, "previewVersion": preview_backfill.PREVIEW_VERSION} for key in keys]

        def head(arguments, profile, region):
            key = arguments[-1]
            if key == "valid.jpg":
                return {"ContentLength": 10, "ContentType": "IMAGE/JPEG"}
            if key == "large.jpg":
                return {"ContentLength": 101, "ContentType": "image/jpeg"}
            if key == "wrong.jpg":
                return {"ContentLength": 10, "ContentType": "application/octet-stream"}
            if key == "bad-length.jpg":
                return {"ContentLength": "invalid", "ContentType": "image/jpeg"}
            raise RuntimeError("head failed")

        with patch.object(preview_backfill, "aws_json", side_effect=head):
            valid, failures = preview_backfill.validate_source_heads(jobs, "bucket", None, "region", 100)
        self.assertEqual(valid, [jobs[0]])
        self.assertEqual(failures, 4)
        with patch.object(preview_backfill, "aws_json") as aws:
            self.assertEqual(preview_backfill.validate_source_heads([], "bucket", None, None, 100), ([], 0))
        aws.assert_not_called()

        job = jobs[0]
        for response in (
            {"Failed": "malformed"},
            {"Failed": ["bad", {"Code": "Denied"}]},
            {"Failed": [], "Successful": "malformed"},
            {"Failed": [], "Successful": []},
        ):
            with self.subTest(response=response), patch.object(preview_backfill, "aws_json", return_value=response), self.assertRaises(
                RuntimeError
            ):
                preview_backfill.dispatch_jobs([job], "queue", None, None)


class PreviewMainTests(MainMixin, unittest.TestCase):
    def run_preview(self, *arguments):
        counts = {
            "albumRecordCount": 1,
            "previewMetadataRecordCount": 0,
            "plannedJobCount": 1,
        }
        jobs = [{"albumId": ALBUM_ID, "mediaId": "m", "rawKey": f"albums/{ALBUM_ID}/original/a.jpg"}]
        with patch.object(
            preview_backfill, "aws_json", return_value={"Account": "123"}
        ), patch.object(
            preview_backfill,
            "stack_resource",
            side_effect=["albums", "metadata", "bucket", "queue"],
        ), patch.object(preview_backfill, "scan_all", side_effect=[[{}], []]), patch.object(
            preview_backfill, "build_backfill_plan", return_value=(jobs, dict(counts))
        ), patch.object(preview_backfill, "validate_source_heads", return_value=(jobs, 0)), patch.object(
            preview_backfill, "validate_apply_guards"
        ) as guards, patch.object(preview_backfill, "dispatch_jobs", return_value=1) as dispatch:
            result = self.invoke(preview_backfill, "--stack-name", "stack", *arguments)
        return (*result, guards, dispatch)

    def test_preview_main_dry_run_and_guarded_dispatch(self):
        result, output, guards, dispatch = self.run_preview()
        self.assertEqual(result, 0)
        guards.assert_not_called()
        dispatch.assert_not_called()
        result, output, guards, dispatch = self.run_preview("--apply")
        self.assertEqual(result, 0)
        guards.assert_called_once()
        dispatch.assert_called_once()
        self.assertIn('"dispatch": "accepted"', output)


class TagExistingMediaTests(MainMixin, unittest.TestCase):
    def setUp(self):
        self.raw_key = f"albums/{ALBUM_ID}/original/photo.jpg"
        self.orphan_key = "albums/orphan/file.jpg"
        self.album = {
            "albumId": string(ALBUM_ID),
            "visibility": string("public"),
            "images": {"L": [{"M": {"rawKey": string(self.raw_key)}}]},
        }

    def test_sdk_client_decode_keys_classification_and_digest(self):
        with patch.object(tag_existing_media, "boto3", None), patch.object(tag_existing_media, "BotoConfig", None):
            self.assertIsNone(tag_existing_media.create_s3_tag_client(None, "r", 4))
        session = Mock()
        with patch.object(tag_existing_media.boto3, "Session", return_value=session), patch.object(
            tag_existing_media, "BotoConfig", Mock(return_value="config")
        ):
            tag_existing_media.create_s3_tag_client("p", "r", 4)
        session.client.assert_called_once_with("s3", config="config")
        values = (
            ({"S": "x"}, "x"),
            ({"N": "2"}, 2),
            ({"N": "2.5"}, 2.5),
            ({"BOOL": True}, True),
            ({"NULL": True}, None),
            ({"L": [{"S": "x"}]}, ["x"]),
            ({"M": {"x": {"S": "y"}}}, {"x": "y"}),
            ({"X": "raw"}, "raw"),
            ("raw", "raw"),
        )
        for encoded, expected in values:
            self.assertEqual(tag_existing_media.decode(encoded), expected)
        self.assertIsNone(tag_existing_media.object_key(None))
        self.assertEqual(tag_existing_media.object_key("/a/b"), "a/b")
        self.assertEqual(tag_existing_media.object_key("https://bucket.example/a%20b"), "a b")
        self.assertEqual(
            tag_existing_media.approved_album_prefixes({"albumId": ALBUM_ID}),
            (f"albums/{ALBUM_ID}/",),
        )
        self.assertEqual(
            tag_existing_media.approved_album_prefixes(
                {"albumId": ALBUM_ID, "legacyS3Prefix": "albums/legacy-name/"}
            ),
            (f"albums/{ALBUM_ID}/", "albums/legacy-name/"),
        )
        self.assertIsNone(tag_existing_media.approved_album_prefixes({"albumId": "bad"}))
        self.assertIsNone(tag_existing_media.approved_album_prefixes(
            {"albumId": ALBUM_ID, "legacyS3Prefix": "albums/nested/bad/"}
        ))
        plan, orphans, missing = tag_existing_media.classify_existing_objects(
            {"assigned": "public", "missing": "private"}, {"assigned", "orphan"}
        )
        self.assertEqual(plan["orphan"], "quarantined")
        self.assertEqual(orphans, {"orphan"})
        self.assertEqual(missing, {"missing"})
        self.assertEqual(tag_existing_media.classification_digest(plan), tag_existing_media.classification_digest(dict(reversed(list(plan.items())))))

    def list_objects(self, bucket, prefix, profile, region):
        if prefix == "albums/":
            return [self.raw_key, self.orphan_key]
        return [self.raw_key]

    def test_lists_canonical_and_approved_legacy_prefixes_but_never_mutable_prefix(self):
        legacy_key = "albums/legacy-name/original/photo.jpg"
        album = {
            **self.album,
            "legacyS3Prefix": string("albums/legacy-name/"),
            "s3Prefix": string("albums/untrusted-mutable/"),
        }
        calls = []

        def listing(bucket, prefix, profile, region):
            calls.append(prefix)
            if prefix == "albums/":
                return [self.raw_key, legacy_key]
            if prefix == "albums/legacy-name/":
                return [legacy_key]
            if prefix == f"albums/{ALBUM_ID}/":
                return [self.raw_key]
            raise AssertionError(prefix)

        with patch.object(tag_existing_media, "aws_json", return_value={"Account": "123"}), patch.object(
            tag_existing_media, "stack_resource", side_effect=["table", "bucket"]
        ), patch.object(tag_existing_media, "scan_all", return_value=[album]), patch.object(
            tag_existing_media, "list_objects_all", side_effect=listing
        ):
            result, output = self.invoke(tag_existing_media, "--stack-name", "stack")
        self.assertEqual(result, 0)
        report = json.loads(output.split("\nDry run", 1)[0])
        self.assertEqual(report["orphanQuarantineCount"], 0)
        self.assertEqual(
            calls,
            [f"albums/{ALBUM_ID}/", "albums/legacy-name/", "albums/"],
        )
        self.assertNotIn("albums/untrusted-mutable/", calls)

    def run_tag(self, *arguments, albums=None, client=None, cli_tags=None):
        selected_albums = [self.album] if albums is None else albums
        calls = []

        def aws(arguments, profile, region):
            calls.append(arguments)
            if arguments[:2] == ["sts", "get-caller-identity"]:
                return {"Account": "123"}
            if arguments[:2] == ["s3api", "get-object-tagging"]:
                return {"TagSet": list((cli_tags or {}).get(arguments[-1], []))}
            if arguments[:2] == ["s3api", "put-object-tagging"]:
                return {}
            raise AssertionError(arguments)

        with patch.object(tag_existing_media, "aws_json", side_effect=aws), patch.object(
            tag_existing_media, "stack_resource", side_effect=["table", "bucket"]
        ), patch.object(tag_existing_media, "scan_all", return_value=selected_albums), patch.object(
            tag_existing_media, "list_objects_all", side_effect=self.list_objects
        ), patch.object(tag_existing_media, "create_s3_tag_client", return_value=client):
            result = self.invoke(tag_existing_media, "--stack-name", "stack", *arguments)
        return (*result, calls)

    def test_dry_run_input_conflict_and_apply_guards(self):
        result, output, calls = self.run_tag("--max-objects", "1")
        self.assertEqual(result, 0)
        report = json.loads(output.split("\nDry run", 1)[0])
        self.assertEqual(report["selectedObjectCount"], 1)
        digest = report["classificationPlanDigest"]
        for workers in ("0", "17"):
            with self.assertRaises(SystemExit):
                self.run_tag("--workers", workers)
        with self.assertRaisesRegex(SystemExit, "diagnostic"):
            self.run_tag("--apply", "--max-objects", "1")
        invalid = [{**self.album, "visibility": string("secret")}]
        with self.assertRaisesRegex(SystemExit, "invalid_visibility"):
            self.run_tag(albums=invalid)
        invalid_prefix = [{**self.album, "legacyS3Prefix": string("albums/nested/bad/")}]
        with self.assertRaisesRegex(SystemExit, "invalid_prefix_records"):
            self.run_tag(albums=invalid_prefix)
        cross_prefix = [{**self.album, "images": {"L": [{"M": {"rawKey": string("albums/other/raw.jpg")}}]}}]
        with self.assertRaisesRegex(SystemExit, "cross_prefix_references"):
            self.run_tag(albums=cross_prefix)
        conflict_album = {
            **self.album,
            "albumId": string(SECOND_ID),
            "visibility": string("private"),
        }
        with self.assertRaisesRegex(SystemExit, "conflicting_keys"):
            self.run_tag(albums=[self.album, conflict_album])

        complete = (
            "--apply",
            "--expected-account-id",
            "123",
            "--expected-record-count",
            "1",
            "--expected-bucket-object-count",
            "2",
            "--expected-plan-digest",
            digest,
            "--confirm",
            "tag-existing-media",
        )
        guard_sets = (
            ("--apply", "--expected-account-id", "wrong"),
            complete[:3] + ("--expected-record-count", "0"),
            complete[:5] + ("--expected-bucket-object-count", "0"),
            complete[:7] + ("--expected-plan-digest", "wrong"),
            complete[:-2] + ("--confirm", "wrong"),
        )
        for guards in guard_sets:
            with self.subTest(guards=guards), self.assertRaises(SystemExit):
                self.run_tag(*guards)

    def test_apply_with_sdk_updates_and_verifies_concurrently(self):
        lock = threading.Lock()
        state = {
            self.raw_key: [{"Key": "visibility", "Value": "public"}],
            self.orphan_key: [{"Key": "retention", "Value": "keep"}],
        }
        client = Mock()

        def get_tags(*, Bucket, Key):
            with lock:
                return {"TagSet": [dict(item) for item in state[Key]]}

        def put_tags(*, Bucket, Key, Tagging):
            with lock:
                state[Key] = [dict(item) for item in Tagging["TagSet"]]

        client.get_object_tagging.side_effect = get_tags
        client.put_object_tagging.side_effect = put_tags
        dry_output = self.run_tag()[1]
        digest = json.loads(dry_output.split("\nDry run", 1)[0])["classificationPlanDigest"]
        result, output, calls = self.run_tag(
            "--apply",
            "--expected-account-id",
            "123",
            "--expected-record-count",
            "1",
            "--expected-bucket-object-count",
            "2",
            "--expected-plan-digest",
            digest,
            "--confirm",
            "tag-existing-media",
            client=client,
        )
        self.assertEqual(result, 0)
        final = json_documents(output)[-1]
        self.assertEqual(final["resultCounts"], {"unchanged": 1, "updated": 1})
        self.assertEqual(final["verificationCounts"], {"classified": 2})

    def test_cli_transport_and_failed_or_too_many_tags_fail_exit(self):
        dry_output = self.run_tag()[1]
        digest = json.loads(dry_output.split("\nDry run", 1)[0])["classificationPlanDigest"]
        base = (
            "--apply",
            "--expected-account-id",
            "123",
            "--expected-record-count",
            "1",
            "--expected-bucket-object-count",
            "2",
            "--expected-plan-digest",
            digest,
            "--confirm",
            "tag-existing-media",
        )
        result, output, calls = self.run_tag(*base, client=None, cli_tags={})
        self.assertEqual(result, 1)  # CLI mock does not mutate; verification fails closed.
        self.assertTrue(any(call[:2] == ["s3api", "put-object-tagging"] for call in calls))

        too_many = Mock()
        too_many.get_object_tagging.return_value = {
            "TagSet": [{"Key": f"k{i}", "Value": "v"} for i in range(10)]
        }
        result, _, _ = self.run_tag(*base, client=too_many)
        self.assertEqual(result, 1)
        too_many.put_object_tagging.assert_not_called()

        failed = Mock()
        failed.get_object_tagging.side_effect = RuntimeError("provider")
        result, _, _ = self.run_tag(*base, client=failed)
        self.assertEqual(result, 1)


if __name__ == "__main__":
    unittest.main()
