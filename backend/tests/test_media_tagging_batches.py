"""Batched media tagging: one album lease per album per queue batch."""
import json
import os
import unittest
from unittest.mock import patch

import test_support  # noqa: F401
import test_publication_recovery as fixture
from test_publication_recovery import ALBUM, RAW, THUMB, NEW, RECORD, CONTEXT
import media_mutation
import tag_media_object

OTHER = "33333333-3333-4333-8333-333333333333"


def message(key, message_id, *, bucket="images-test", received=1):
    body = {"Records": [{"s3": {"bucket": {"name": bucket}, "object": {"key": key}}}]}
    return {"messageId": message_id, "receiptHandle": f"receipt-{message_id}", "eventSource": "aws:sqs",
            "attributes": {"ApproximateReceiveCount": str(received)}, "body": json.dumps(body)}


class MediaTaggingBatchTests(unittest.TestCase):
    setUp = fixture.PublicationRecoveryTests.setUp
    put = fixture.PublicationRecoveryTests.put
    object = fixture.PublicationRecoveryTests.object
    tag = fixture.PublicationRecoveryTests.tag

    def run_batch(self, *records):
        with patch.dict(os.environ, {"MEDIA_TAGGING_QUEUE_URL": "media-tagging"}), \
                patch.object(tag_media_object, "album_lease", wraps=media_mutation.album_lease) as lease:
            result = tag_media_object.handler({"Records": list(records)}, CONTEXT)
        return result, lease

    def test_one_lease_tags_every_object_of_an_album_in_the_batch(self):
        for key in (RAW, THUMB, NEW):
            self.object(key)
        self.put(RECORD)
        result, lease = self.run_batch(message(RAW, "a"), message(THUMB, "b"), message(NEW, "c"))
        self.assertEqual(result["batchItemFailures"], [])
        self.assertEqual(lease.call_count, 1)
        # Committed sources take the album's visibility; an unknown derivative stays pending.
        self.assertEqual((self.tag(RAW), self.tag(THUMB), self.tag(NEW)), ("public", "public", "pending"))
        self.assertIsNone(self.table.get_item(Key={"albumId": ALBUM}, ConsistentRead=True)["Item"].get("mediaLeaseOwner"))

    def test_s3_test_event_is_acknowledged_without_work(self):
        test_event = {"messageId": "t", "receiptHandle": "r", "eventSource": "aws:sqs", "attributes": {},
                      "body": json.dumps({"Service": "Amazon S3", "Event": "s3:TestEvent", "Bucket": "images-test"})}
        result, lease = self.run_batch(test_event)
        self.assertEqual(result, {"tagged": 0, "batchItemFailures": []})
        lease.assert_not_called()

    def test_busy_album_returns_its_messages_with_backoff(self):
        self.object(RAW); self.object(THUMB)
        self.put({**RECORD, "status": "updating"})
        result, _ = self.run_batch(message(RAW, "a", received=1), message(THUMB, "b", received=4))
        self.assertEqual(result["batchItemFailures"], [{"itemIdentifier": "a"}, {"itemIdentifier": "b"}])
        delays = [call.kwargs["VisibilityTimeout"] for call in self.queue.return_value.change_message_visibility.call_args_list]
        self.assertEqual(delays, [30, 240])
        self.assertEqual(self.queue.return_value.change_message_visibility.call_args_list[0].kwargs["QueueUrl"], "media-tagging")
        self.assertEqual(self.tag(RAW), "pending")
        self.queue.return_value.send_message.assert_not_called()

    def test_backoff_is_capped_at_five_minutes(self):
        self.object(RAW)
        self.put({**RECORD, "status": "updating"})
        self.run_batch(message(RAW, "a", received=20))
        self.assertEqual(self.queue.return_value.change_message_visibility.call_args.kwargs["VisibilityTimeout"], 300)

    def test_missing_or_deleting_album_is_acknowledged_without_tagging(self):
        self.object(RAW)
        self.table.delete_item(Key={"albumId": ALBUM})
        result, _ = self.run_batch(message(RAW, "missing"))
        self.assertEqual(result["batchItemFailures"], [])
        self.assertEqual(self.tag(RAW), "pending")
        self.put({**RECORD, "status": "deleting"})
        result, _ = self.run_batch(message(RAW, "deleting"))
        self.assertEqual(result["batchItemFailures"], [])
        self.assertEqual(self.tag(RAW), "pending")

    def test_bad_message_fails_alone_and_other_albums_still_tag(self):
        self.object(RAW)
        self.put(RECORD)
        result, _ = self.run_batch(message(RAW, "good"), message(RAW, "wrong-bucket", bucket="other-bucket"),
                                   {**message(RAW, "garbled"), "body": "not json"})
        self.assertEqual(result["batchItemFailures"], [{"itemIdentifier": "wrong-bucket"}, {"itemIdentifier": "garbled"}])
        self.assertEqual(self.tag(RAW), "public")

    def test_unexpected_error_fails_only_that_albums_messages(self):
        other_key = f"albums/{OTHER}/original/photo.jpg"
        self.object(RAW); self.object(other_key)
        self.put(RECORD)
        self.put({**RECORD, "albumId": OTHER, "images": [{"rawKey": other_key}], "coverImageUrl": other_key, "coverThumbKey": ""})
        real = tag_media_object.tag_keys_visibility

        def flaky(keys, visibility):
            if any(ALBUM in key for key in keys):
                raise RuntimeError("s3 outage")
            return real(keys, visibility)

        with patch.object(tag_media_object, "tag_keys_visibility", side_effect=flaky):
            result, _ = self.run_batch(message(RAW, "first"), message(other_key, "second"))
        self.assertEqual(result["batchItemFailures"], [{"itemIdentifier": "first"}])
        self.assertEqual(self.tag(other_key), "public")

    def test_keys_outside_albums_are_ignored(self):
        result, lease = self.run_batch(message("site/hero/original.jpg", "site"))
        self.assertEqual(result, {"tagged": 0, "batchItemFailures": []})
        lease.assert_not_called()


if __name__ == "__main__":
    unittest.main()
