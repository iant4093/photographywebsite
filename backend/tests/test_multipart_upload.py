import json
import unittest
from unittest.mock import Mock, patch

from botocore.exceptions import ClientError

from test_support import response_body

import get_upload_url


ALBUM_ID = "11111111-1111-4111-8111-111111111111"
MIB = 1024 * 1024
GIB = 1024 * MIB
KEY = f"albums/{ALBUM_ID}/original/{'a' * 32}.mp4"


def call(body, s3=None):
    s3 = s3 or Mock()
    with patch.object(get_upload_url, "require_admin", return_value=None), \
            patch.object(get_upload_url, "s3", s3), patch.object(get_upload_url, "_part_signer", return_value=s3):
        return get_upload_url.handler({"body": json.dumps(body)}, None)


def video_intent(size, **extra):
    return {"filename": "render.mp4", "contentType": "video/mp4", "size": size, "kind": "original", **extra}


class MultipartPlanTests(unittest.TestCase):
    def test_part_size_is_16_mib_until_the_part_limit_needs_more(self):
        self.assertEqual(get_upload_url.multipart_part_size(5 * GIB), 16 * MIB)
        self.assertEqual(get_upload_url.multipart_part_size(500 * GIB), 52 * MIB)
        part_size, lengths = get_upload_url._expected_part_lengths(5 * GIB)
        self.assertEqual(len(lengths), 320)
        self.assertEqual(sum(lengths), 5 * GIB)
        part_size, lengths = get_upload_url._expected_part_lengths(100 * MIB + 1)
        self.assertEqual(lengths, [16 * MIB] * 6 + [4 * MIB + 1])


class MultipartStartTests(unittest.TestCase):
    def test_big_video_starts_a_pending_tagged_multipart_upload_when_asked(self):
        s3 = Mock()
        s3.create_multipart_upload.return_value = {"UploadId": "upload-1"}
        s3.generate_presigned_url.return_value = "https://thumb.example"
        response = call({"albumId": ALBUM_ID, "multipart": True, "files": [
            video_intent(2 * GIB),
            {"filename": "thumb.jpg", "contentType": "image/jpeg", "size": 1000, "kind": "thumbnail"},
        ]}, s3)
        self.assertEqual(response["statusCode"], 200)
        video, thumbnail = response_body(response)["uploads"]
        self.assertRegex(video["key"], rf"^albums/{ALBUM_ID}/original/[a-f0-9]{{32}}\.mp4$")
        self.assertNotIn("uploadUrl", video)
        self.assertEqual(video["multipart"], {"uploadId": "upload-1", "partSize": 16 * MIB, "partCount": 128})
        created = s3.create_multipart_upload.call_args.kwargs
        self.assertEqual(created["Tagging"], "visibility=pending")
        self.assertEqual(created["ContentType"], "video/mp4")
        self.assertEqual(created["Key"], video["key"])
        self.assertEqual(thumbnail["uploadUrl"], "https://thumb.example")

    def test_old_clients_small_videos_and_photos_keep_single_signed_puts(self):
        for body in (
            {"albumId": ALBUM_ID, "files": [video_intent(2 * GIB)]},
            {"albumId": ALBUM_ID, "multipart": True, "files": [video_intent(100 * MIB)]},
            {"albumId": ALBUM_ID, "multipart": True, "files": [
                {"filename": "a.jpg", "contentType": "image/jpeg", "size": 100 * MIB, "kind": "original"}]},
        ):
            with self.subTest(body=body):
                s3 = Mock()
                s3.generate_presigned_url.return_value = "https://upload.example"
                upload = response_body(call(body, s3))["uploads"][0]
                self.assertEqual(upload["uploadUrl"], "https://upload.example")
                s3.create_multipart_upload.assert_not_called()

    def test_size_cap_still_applies(self):
        s3 = Mock()
        response = call({"albumId": ALBUM_ID, "multipart": True, "files": [video_intent(5 * GIB + 1)]}, s3)
        self.assertEqual(response["statusCode"], 400)
        s3.create_multipart_upload.assert_not_called()


class SignPartsTests(unittest.TestCase):
    def base(self, **extra):
        return {"action": "signParts", "albumId": ALBUM_ID, "key": KEY, "uploadId": "upload-1",
                "size": 100 * MIB + 1, **extra}

    def test_each_part_url_is_signed_for_its_exact_length(self):
        s3 = Mock()
        s3.generate_presigned_url.side_effect = lambda method, Params, ExpiresIn: f"https://part/{Params['PartNumber']}"
        response = call(self.base(partNumbers=[1, 7]), s3)
        self.assertEqual(response["statusCode"], 200)
        self.assertEqual(response_body(response)["parts"], [
            {"partNumber": 1, "uploadUrl": "https://part/1"},
            {"partNumber": 7, "uploadUrl": "https://part/7"},
        ])
        first, last = [entry.args + (entry.kwargs["Params"],) for entry in s3.generate_presigned_url.call_args_list]
        self.assertEqual(first[0], "upload_part")
        self.assertEqual(first[1]["ContentLength"], 16 * MIB)
        self.assertEqual(last[1]["ContentLength"], 4 * MIB + 1)
        self.assertEqual(last[1]["UploadId"], "upload-1")
        self.assertEqual(last[1]["Key"], KEY)

    def test_rejects_other_albums_non_video_keys_and_bad_part_lists(self):
        other_album = "22222222-2222-4222-8222-222222222222"
        for mutation in (
            {"albumId": other_album},
            {"key": f"albums/{ALBUM_ID}/original/{'a' * 32}.jpg"},
            {"key": f"albums/{ALBUM_ID}/thumbnail/{'a' * 32}.mp4"},
            {"key": f"albums/{ALBUM_ID}/original/../{'a' * 32}.mp4"},
            {"uploadId": "bad id/with slash"},
            {"size": 100 * MIB},
            {"size": 5 * GIB + 1},
            {"partNumbers": []},
            {"partNumbers": [0]},
            {"partNumbers": [8]},
            {"partNumbers": [1, 1]},
            {"partNumbers": [True]},
            {"partNumbers": list(range(1, 8)) * 3},
        ):
            with self.subTest(mutation=mutation):
                s3 = Mock()
                body = self.base(partNumbers=[1])
                body.update(mutation)
                self.assertEqual(call(body, s3)["statusCode"], 400)
                s3.generate_presigned_url.assert_not_called()


class CompleteTests(unittest.TestCase):
    size = 100 * MIB + 1

    def base(self):
        return {"action": "completeMultipart", "albumId": ALBUM_ID, "key": KEY, "uploadId": "upload-1", "size": self.size}

    def parts(self, lengths):
        return [{"PartNumber": number, "Size": length, "ETag": f'"etag-{number}"'}
                for number, length in enumerate(lengths, start=1)]

    def test_joins_parts_using_what_s3_holds(self):
        s3 = Mock()
        s3.list_parts.return_value = {"Parts": self.parts([16 * MIB] * 6 + [4 * MIB + 1]), "IsTruncated": False}
        response = call(self.base(), s3)
        self.assertEqual(response["statusCode"], 200)
        self.assertEqual(response_body(response), {"key": KEY})
        parts = s3.complete_multipart_upload.call_args.kwargs["MultipartUpload"]["Parts"]
        self.assertEqual([part["PartNumber"] for part in parts], list(range(1, 8)))
        self.assertEqual(parts[6]["ETag"], '"etag-7"')

    def test_reads_every_page_of_parts(self):
        s3 = Mock()
        parts = self.parts([16 * MIB] * 6 + [4 * MIB + 1])
        s3.list_parts.side_effect = [
            {"Parts": parts[:4], "IsTruncated": True, "NextPartNumberMarker": 4},
            {"Parts": parts[4:], "IsTruncated": False},
        ]
        self.assertEqual(call(self.base(), s3)["statusCode"], 200)
        self.assertEqual(s3.list_parts.call_args_list[1].kwargs["PartNumberMarker"], 4)

    def test_refuses_missing_or_wrong_sized_parts(self):
        for lengths in ([16 * MIB] * 6, [16 * MIB] * 6 + [4 * MIB], [16 * MIB] * 7 + [1]):
            with self.subTest(parts=len(lengths)):
                s3 = Mock()
                s3.list_parts.return_value = {"Parts": self.parts(lengths), "IsTruncated": False}
                self.assertEqual(call(self.base(), s3)["statusCode"], 400)
                s3.complete_multipart_upload.assert_not_called()

    def test_retry_after_lost_response_confirms_the_finished_file(self):
        missing = ClientError({"Error": {"Code": "NoSuchUpload"}}, "ListParts")
        s3 = Mock()
        s3.list_parts.side_effect = missing
        s3.get_object_attributes.return_value = {"ObjectSize": self.size}
        self.assertEqual(call(self.base(), s3)["statusCode"], 200)
        s3.complete_multipart_upload.assert_not_called()

        s3.get_object_attributes.return_value = {"ObjectSize": self.size - 1}
        self.assertEqual(call(self.base(), s3)["statusCode"], 400)
        s3.get_object_attributes.side_effect = ClientError({"Error": {"Code": "NoSuchKey"}}, "GetObjectAttributes")
        response = call(self.base(), s3)
        self.assertEqual(response["statusCode"], 404)
        self.assertEqual(response_body(response)["code"], "upload_expired")

    def test_unknown_action_is_rejected(self):
        self.assertEqual(call({"action": "abortEverything"})["statusCode"], 400)


if __name__ == "__main__":
    unittest.main()


class PartSignerTests(unittest.TestCase):
    def test_part_links_use_sigv4_and_sign_the_part_length(self):
        with patch.dict("os.environ", {"AWS_ACCESS_KEY_ID": "AKIAEXAMPLE", "AWS_SECRET_ACCESS_KEY": "secret",
                                       "AWS_DEFAULT_REGION": "us-west-2", "AWS_REGION": "us-west-2"}), \
                patch.object(get_upload_url, "_part_client", None):
            url = get_upload_url._part_signer().generate_presigned_url(
                "upload_part", Params={"Bucket": "bucket-name", "Key": KEY, "UploadId": "u", "PartNumber": 1,
                                       "ContentLength": 5}, ExpiresIn=60)
        self.assertTrue(url.startswith("https://bucket-name.s3.us-west-2.amazonaws.com/albums/"), url)
        self.assertIn("X-Amz-Algorithm=AWS4-HMAC-SHA256", url)
        self.assertIn("X-Amz-SignedHeaders=content-length%3Bhost", url)

