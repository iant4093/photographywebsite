"""Single-object CloudFront signed URLs for original and album ZIP downloads."""

import base64
import json
import os
import unittest
import urllib.parse
from unittest.mock import Mock, patch

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa

from test_support import response_body

import create_zip
import get_download_url
import media_access
import media_signing
import secret_helpers
import zip_helpers


ALBUM_ID = "11111111-1111-4111-8111-111111111111"
RAW_KEY = f"albums/{ALBUM_ID}/original/photo.jpg"
MEDIA_ID = media_access.media_id_for_key(RAW_KEY)
BASE_URL = "https://iantruongphotography.com/private-media"
KEY_PAIR_ID = "K2TESTPUBLICKEY"
NOW = 1_800_000_000
# A throwaway key generated per test run: never a deployed signing key.
TEST_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
TEST_KEY_PEM = TEST_KEY.private_bytes(
    serialization.Encoding.PEM,
    serialization.PrivateFormat.PKCS8,
    serialization.NoEncryption(),
).decode("ascii")
SIGNING_ENV = {
    "SIGNED_DOWNLOAD_DELIVERY": "true",
    "PRIVATE_MEDIA_BASE_URL": BASE_URL + "/",
    "PRIVATE_MEDIA_KEY_PAIR_ID": KEY_PAIR_ID,
    "PRIVATE_MEDIA_SIGNING_KEY": TEST_KEY_PEM,
}


def safe_b64decode(value):
    return base64.b64decode(value.replace("-", "+").replace("_", "=").replace("~", "/"))


def parse_signed_url(url):
    resource, query = url.split("?", 1)
    params = urllib.parse.parse_qs(query, strict_parsing=True)
    if any(len(values) != 1 for values in params.values()):
        raise AssertionError("signed URL repeats a parameter")
    return resource, {name: values[0] for name, values in params.items()}


def assert_valid_signature(params):
    policy = safe_b64decode(params["Policy"])
    TEST_KEY.public_key().verify(
        safe_b64decode(params["Signature"]), policy, padding.PKCS1v15(), hashes.SHA1(),
    )
    return json.loads(policy)


class SignedDownloadCase(unittest.TestCase):
    def setUp(self):
        secret_helpers.clear_secret_cache()
        media_signing._loaded_key = None
        self.addCleanup(secret_helpers.clear_secret_cache)
        self.addCleanup(setattr, media_signing, "_loaded_key", None)
        cleared = {name: "" for name in (*SIGNING_ENV, "PRIVATE_MEDIA_SIGNING_KEY_PARAMETER", "SIGNED_DOWNLOAD_TTL_SECONDS")}
        self.enterContext(patch.dict(os.environ, cleared))
        for name in cleared:
            os.environ.pop(name)

    def enable(self, **overrides):
        self.enterContext(patch.dict(os.environ, {**SIGNING_ENV, **overrides}))


class SignedUrlForKeyTests(SignedDownloadCase):
    def test_url_grants_exactly_one_object_until_expiry(self):
        self.enable()
        url = media_signing.signed_url_for_key(RAW_KEY, 120, now=NOW)
        resource, params = parse_signed_url(url)
        self.assertEqual(resource, f"{BASE_URL}/{RAW_KEY}")
        self.assertEqual(set(params), {"Policy", "Signature", "Key-Pair-Id"})
        self.assertEqual(params["Key-Pair-Id"], KEY_PAIR_ID)
        # Every query value stays in CloudFront's URL-safe alphabet, unencoded.
        self.assertNotIn("%", url.split("?", 1)[1])
        policy = assert_valid_signature(params)
        self.assertEqual(policy, {"Statement": [{
            "Resource": resource,
            "Condition": {"DateLessThan": {"AWS:EpochTime": NOW + 120}},
        }]})
        self.assertNotIn("*", params["Policy"] + safe_b64decode(params["Policy"]).decode())
        # The signed policy bytes are exactly what CloudFront verifies.
        self.assertEqual(
            safe_b64decode(params["Policy"]),
            media_signing.build_policy(resource, NOW + 120),
        )

    def test_album_zip_is_signed_on_its_own_path(self):
        self.enable()
        zip_key = f"album-zips/{ALBUM_ID}/0123456789abcdef0123.zip"
        resource, params = parse_signed_url(media_signing.signed_url_for_key(zip_key, 300, now=NOW))
        self.assertEqual(resource, f"{BASE_URL}/{zip_key}")
        policy = assert_valid_signature(params)
        self.assertEqual(policy["Statement"][0]["Condition"]["DateLessThan"]["AWS:EpochTime"], NOW + 300)

    def test_unusual_keys_are_percent_encoded_once_and_match_the_policy(self):
        self.enable()
        for key, expected_path in (
            (f"albums/{ALBUM_ID}/original/photo one.jpg", f"albums/{ALBUM_ID}/original/photo%20one.jpg"),
            (f"albums/{ALBUM_ID}/original/a+b&c=d?#.jpg", f"albums/{ALBUM_ID}/original/a%2Bb%26c%3Dd%3F%23.jpg"),
            (f"albums/{ALBUM_ID}/original/café 100%.jpg", f"albums/{ALBUM_ID}/original/caf%C3%A9%20100%25.jpg"),
            (f"albums/{ALBUM_ID}/original/~tilde_x-y.JPG", f"albums/{ALBUM_ID}/original/~tilde_x-y.JPG"),
            (f"/albums/{ALBUM_ID}//original/./photo.jpg", f"albums/{ALBUM_ID}/original/photo.jpg"),
            ("albums/legacy.album_2019/clip.mp4", "albums/legacy.album_2019/clip.mp4"),
        ):
            with self.subTest(key=key):
                resource, params = parse_signed_url(media_signing.signed_url_for_key(key, 60, now=NOW))
                self.assertEqual(resource, f"{BASE_URL}/{expected_path}")
                self.assertEqual(assert_valid_signature(params)["Statement"][0]["Resource"], resource)
                # The edge function refuses these encodings; a signed URL must never contain them.
                path = urllib.parse.urlsplit(resource).path
                self.assertNotRegex(path.lower(), r"%2e|%2f|%5c")

    def test_keys_outside_the_edge_mapping_are_refused(self):
        self.enable()
        for key in (
            "temp-zips/11111111-1111-4111-8111-111111111111/abc.zip",
            f"temp-zips/{ALBUM_ID}/0123.failed.json",
            "site/hero/current.jpg",
            "public-previews/x.webp",
            f"albums/{ALBUM_ID}",
            "albums/UPPER/photo.jpg",
            "albums/-bad/photo.jpg",
            f"album-zips/{ALBUM_ID}/archive.zip",
            f"album-zips/{ALBUM_ID}/0123.ZIP",
            f"album-zips/{ALBUM_ID}/nested/0123.zip",
            "album-zips/legacy.album_2019/0123.zip",
            "album-zips/ABCDEF01-1111-4111-8111-111111111111/0123.zip",
            f"albums/{ALBUM_ID}/../../temp-zips/x.zip",
        ):
            with self.subTest(key=key), self.assertRaises(ValueError):
                media_signing.signed_url_for_key(key, 60, now=NOW)
        for key in ("", None, "../albums/x.jpg", f"albums/{ALBUM_ID}/a\\b.jpg"):
            with self.subTest(key=key), self.assertRaises(media_access.ValidationError):
                media_signing.signed_url_for_key(key, 60, now=NOW)
        with self.assertRaises(ValueError):
            media_signing.signed_url_for_key(RAW_KEY, 0, now=NOW)

    def test_missing_configuration_refuses_to_sign(self):
        for missing in ("PRIVATE_MEDIA_BASE_URL", "PRIVATE_MEDIA_KEY_PAIR_ID"):
            with self.subTest(missing=missing), patch.dict(os.environ, SIGNING_ENV):
                os.environ.pop(missing)
                with self.assertRaises(RuntimeError):
                    media_signing.signed_url_for_key(RAW_KEY, 60, now=NOW)

    def test_switch_and_failures_fall_back_without_logging_details(self):
        self.assertFalse(media_signing.signed_downloads_enabled())
        self.assertIsNone(media_signing.signed_download_url(RAW_KEY, ttl_seconds=60, operation="download"))
        self.enable()
        self.assertTrue(media_signing.signed_downloads_enabled())
        self.assertTrue(media_signing.signed_download_url(RAW_KEY, ttl_seconds=60, operation="download").startswith(BASE_URL))
        with patch.object(media_signing, "resolve_secret", side_effect=RuntimeError("ssm said secret-detail")), \
                self.assertLogs("photography_api.media_signing", "WARNING") as logs:
            media_signing._loaded_key = None
            self.assertIsNone(media_signing.signed_download_url(RAW_KEY, ttl_seconds=60, operation="zip"))
        self.assertEqual(
            logs.output,
            ["WARNING:photography_api.media_signing:signed_download_url_failed operation=zip error_type=RuntimeError"],
        )


class DownloadHandlerTests(SignedDownloadCase):
    def setUp(self):
        super().setUp()
        self.album = {
            "albumId": ALBUM_ID,
            "status": "active",
            "visibility": "public",
            "type": "photo",
            "images": [{"rawKey": RAW_KEY}],
        }
        self.enterContext(patch.object(get_download_url, "get_album_record", side_effect=lambda **_: self.album))
        self.enterContext(patch.object(get_download_url, "get_verified_claims", return_value=None))
        self.enterContext(patch.object(get_download_url, "check_rate_limit", return_value=True))
        self.enterContext(patch.object(get_download_url, "is_rate_limit_denied", return_value=False))
        self.presign = self.enterContext(patch.object(
            get_download_url, "presigned_get_url", return_value="https://bucket.s3.example/presigned",
        ))

    def call(self, body=None):
        event = {
            "pathParameters": {"albumId": ALBUM_ID},
            "body": json.dumps(body or {"mediaId": MEDIA_ID}),
            "requestContext": {"http": {"sourceIp": "192.0.2.10"}},
        }
        return get_download_url.handler(event, None)

    def test_download_returns_a_short_cloudfront_signed_url(self):
        self.enable()
        response = self.call()
        self.assertEqual(response["statusCode"], 200)
        body = response_body(response)
        resource, params = parse_signed_url(body["downloadUrl"])
        self.assertEqual(resource, f"{BASE_URL}/{RAW_KEY}")
        expiry = assert_valid_signature(params)["Statement"][0]["Condition"]["DateLessThan"]["AWS:EpochTime"]
        self.assertEqual(body["expiresIn"], 120)
        self.assertIn("expiresAt", body)
        self.assertAlmostEqual(expiry, media_signing.time.time() + 120, delta=5)
        self.presign.assert_not_called()

    def test_signed_ttl_comes_from_the_environment_and_is_clamped(self):
        for value, expected in (("45", 45), ("5", 30), ("99999", 600), ("not-a-number", 120), ("", 120)):
            with self.subTest(value=value), patch.dict(os.environ, {**SIGNING_ENV, "SIGNED_DOWNLOAD_TTL_SECONDS": value}):
                self.assertEqual(get_download_url.signed_download_ttl_seconds(), expected)
                self.assertEqual(response_body(self.call())["expiresIn"], expected)

    def test_signing_failure_falls_back_to_a_one_minute_presigned_url(self):
        self.enable()
        os.environ.pop("PRIVATE_MEDIA_SIGNING_KEY")
        os.environ["PRIVATE_MEDIA_SIGNING_KEY_PARAMETER"] = "/ian-website/test/private-media-signing-key"
        with patch.object(
            media_signing, "resolve_secret", side_effect=RuntimeError("AccessDenied for arn:aws:ssm:secret"),
        ), self.assertLogs("photography_api.media_signing", "WARNING") as logs:
            response = self.call()
        body = response_body(response)
        self.assertEqual(body["downloadUrl"], "https://bucket.s3.example/presigned")
        self.assertEqual(body["expiresIn"], 60)
        self.presign.assert_called_once_with(RAW_KEY, download_filename="photo.jpg", expiration=60)
        self.assertNotIn("AccessDenied", "\n".join(logs.output))
        self.assertIn("operation=download error_type=RuntimeError", logs.output[0])

    def test_unconfigured_or_switched_off_signing_presigns(self):
        # Switched off: an intentional rollback, so no warning.
        response = self.call()
        self.assertEqual(response_body(response)["expiresIn"], 60)
        self.presign.assert_called_once_with(RAW_KEY, download_filename="photo.jpg", expiration=60)
        self.presign.reset_mock()
        # Switched on but not configured: fall back and say so.
        with patch.dict(os.environ, {"SIGNED_DOWNLOAD_DELIVERY": "true"}), \
                self.assertLogs("photography_api.media_signing", "WARNING"):
            response = self.call()
        self.assertEqual(response_body(response)["downloadUrl"], "https://bucket.s3.example/presigned")
        self.presign.assert_called_once_with(RAW_KEY, download_filename="photo.jpg", expiration=60)

    def test_print_handoff_keeps_its_presigned_s3_source(self):
        self.enable()
        self.album = {**self.album, "visibility": "private", "ownerSub": "owner"}
        with patch.object(get_download_url, "authorize_album", return_value="owner"), patch.object(
            media_signing, "signed_url_for_key",
        ) as sign:
            response = self.call({"mediaId": MEDIA_ID, "purpose": "print"})
        self.assertEqual(response_body(response), {"printSourceUrl": "https://bucket.s3.example/presigned"})
        self.presign.assert_called_once_with(RAW_KEY, expiration=get_download_url.PRINT_SOURCE_TTL_SECONDS)
        sign.assert_not_called()


class ZipHandlerTests(SignedDownloadCase):
    def setUp(self):
        super().setUp()
        self.album = {
            "albumId": ALBUM_ID,
            "title": "Summer Trip",
            "status": "active",
            "visibility": "private",
            "ownerSub": "owner",
            "type": "photo",
            "images": [{"rawKey": RAW_KEY}],
        }
        self.zip_key = zip_helpers.zip_keys(self.album)[0]
        for name, value in (
            ("get_album_record", Mock(return_value=self.album)),
            ("get_verified_claims", Mock(return_value=None)),
            ("authorize_album", Mock(return_value="owner")),
            ("check_rate_limit", Mock(return_value=True)),
            ("is_rate_limit_denied", Mock(return_value=False)),
            ("_audit", Mock()),
            ("_object_metadata", Mock(return_value={"Key": self.zip_key})),
        ):
            self.enterContext(patch.object(create_zip, name, value))
        self.presign = self.enterContext(patch.object(
            create_zip, "presigned_get_url", return_value="https://bucket.s3.example/zip",
        ))

    def call(self):
        return create_zip.handler({"pathParameters": {"albumId": ALBUM_ID}}, None)

    def test_ready_archive_is_served_through_a_signed_cdn_url(self):
        self.enable()
        response = self.call()
        body = response_body(response)
        self.assertEqual(body["status"], "ready")
        resource, params = parse_signed_url(body["url"])
        self.assertEqual(resource, f"{BASE_URL}/{self.zip_key}")
        self.assertRegex(self.zip_key, rf"^album-zips/{ALBUM_ID}/[0-9a-f]{{20}}\.zip$")
        expiry = assert_valid_signature(params)["Statement"][0]["Condition"]["DateLessThan"]["AWS:EpochTime"]
        self.assertAlmostEqual(expiry, media_signing.time.time() + zip_helpers.ZIP_SIGNED_LINK_SECONDS, delta=5)
        self.presign.assert_not_called()

    def test_signing_failure_presigns_the_archive_briefly(self):
        self.enable(PRIVATE_MEDIA_KEY_PAIR_ID="")
        with self.assertLogs("photography_api.media_signing", "WARNING") as logs:
            body = response_body(self.call())
        self.assertEqual(body["url"], "https://bucket.s3.example/zip")
        self.presign.assert_called_once_with(
            self.zip_key, download_filename="Summer Trip.zip", expiration=zip_helpers.ZIP_FALLBACK_LINK_SECONDS,
        )
        self.assertIn("operation=zip error_type=RuntimeError", logs.output[0])

    def test_link_lifetimes_stay_within_the_archive_cleanup_grace(self):
        self.assertEqual(zip_helpers.ZIP_SIGNED_LINK_SECONDS, 300)
        self.assertEqual(zip_helpers.ZIP_FALLBACK_LINK_SECONDS, 60)
        self.assertLessEqual(zip_helpers.ZIP_SIGNED_LINK_SECONDS, zip_helpers.ZIP_LINK_SECONDS)
        self.assertLessEqual(zip_helpers.ZIP_FALLBACK_LINK_SECONDS, zip_helpers.ZIP_LINK_SECONDS)


if __name__ == "__main__":
    unittest.main()
