import io
import json
import os
import unittest
from unittest.mock import Mock, patch

from botocore.exceptions import ClientError

from test_support import claims, response_body

import contact
import get_download_url
import get_shared_album
import get_upload_url
import media_access
import security_helpers


ALBUM_ID = "11111111-1111-4111-8111-111111111111"
RAW_KEY = f"albums/{ALBUM_ID}/original/photo.jpg"
MEDIA_ID = media_access.media_id_for_key(RAW_KEY)


class UploadTests(unittest.TestCase):
    def test_upload_intent_enforces_mime_extension_and_size(self):
        valid = {
            "albumId": ALBUM_ID,
            "filename": "photo.jpg",
            "contentType": "image/jpeg",
            "size": 1024,
            "kind": "original",
        }
        self.assertEqual(get_upload_url._validate_upload_intent(valid)[0], ALBUM_ID)
        for mutation in (
            {"filename": "photo.exe"},
            {"contentType": "text/html"},
            {"size": 101 * 1024 * 1024},
            {"size": 0},
            {"kind": "arbitrary"},
        ):
            with self.subTest(mutation=mutation), self.assertRaises(Exception):
                get_upload_url._validate_upload_intent({**valid, **mutation})

    def test_server_controls_key_and_pending_tag(self):
        event = {
            "body": json.dumps(
                {
                    "albumId": ALBUM_ID,
                    "filename": "../../chosen-name.jpg",
                    "contentType": "image/jpeg",
                    "size": 1234,
                    "kind": "original",
                }
            )
        }
        with patch.object(get_upload_url, "require_admin", return_value=None), patch.object(
            get_upload_url.s3, "generate_presigned_url", return_value="https://upload.example"
        ) as generate:
            response = get_upload_url.handler(event, None)
        body = response_body(response)
        self.assertRegex(body["key"], rf"^albums/{ALBUM_ID}/original/[a-f0-9]{{32}}\.jpg$")
        self.assertNotIn("chosen-name", body["key"])
        self.assertEqual(body["requiredHeaders"]["x-amz-tagging"], "visibility=pending")
        params = generate.call_args.kwargs["Params"]
        self.assertEqual(params["ContentLength"], 1234)
        self.assertEqual(params["Tagging"], "visibility=pending")


class DownloadTests(unittest.TestCase):
    def setUp(self):
        self.album = {
            "albumId": ALBUM_ID,
            "status": "active",
            "visibility": "public",
            "images": [{"rawKey": RAW_KEY}],
        }

    def _event(self, media_id=MEDIA_ID):
        return {
            "pathParameters": {"albumId": ALBUM_ID},
            "body": json.dumps({"mediaId": media_id}),
            "requestContext": {"http": {"sourceIp": "192.0.2.10"}},
        }

    def test_manifest_media_id_gets_short_lived_attachment_url(self):
        with patch.object(get_download_url, "get_album_record", return_value=self.album), patch.object(
            get_download_url, "get_verified_claims", return_value=None
        ), patch.object(get_download_url, "check_rate_limit", return_value=True), patch.object(
            get_download_url, "presigned_get_url", return_value="https://signed.example"
        ) as presign:
            response = get_download_url.handler(self._event(), None)
        self.assertEqual(response_body(response)["downloadUrl"], "https://signed.example")
        self.assertEqual(presign.call_args.args[0], RAW_KEY)

    def test_origin_denial_still_precedes_validation_and_database_access(self):
        denial = {"statusCode": 403, "body": "Forbidden"}
        with patch.object(get_download_url, "verify_front_door_request", return_value=denial), patch.object(
            get_download_url, "parse_json_body"
        ) as parse, patch.object(get_download_url, "get_album_record") as lookup:
            self.assertEqual(get_download_url.handler(self._event(), None), denial)
        parse.assert_not_called()
        lookup.assert_not_called()

    def test_arbitrary_or_unknown_media_id_is_not_signed(self):
        with patch.object(get_download_url, "get_album_record", return_value=self.album), patch.object(
            get_download_url, "get_verified_claims", return_value=None
        ), patch.object(get_download_url, "presigned_get_url") as presign:
            response = get_download_url.handler(self._event("0" * 24), None)
        self.assertEqual(response["statusCode"], 404)
        presign.assert_not_called()

    def test_malformed_download_and_comparison_requests_never_read_album_or_identity(self):
        for path in ({"albumId": ALBUM_ID}, {"shareCode": "share-code-123"}):
            for route in ("download-url", "original-comparison"):
                for body in ("not-json", "[]", "{}", '{"mediaId":123}',
                             json.dumps({"mediaId": "not-a-media-id"}),
                             json.dumps({"mediaId": MEDIA_ID, "padding": "x" * 8192})):
                    with self.subTest(path=path, route=route, body_length=len(body)), patch.object(
                        get_download_url, "get_album_record"
                    ) as lookup, patch.object(get_download_url, "get_verified_claims") as identity, patch.object(
                        get_download_url, "check_rate_limit"
                    ) as rate, patch.object(get_download_url, "presigned_get_url") as sign:
                        event = {**self._event(), "pathParameters": path, "body": body, "rawPath": f"/test/{route}"}
                        response = get_download_url.handler(event, None)
                    self.assertEqual(response["statusCode"], 404)
                    lookup.assert_not_called()
                    identity.assert_not_called()
                    rate.assert_not_called()
                    sign.assert_not_called()

    def test_private_non_owner_is_denied(self):
        private = {**self.album, "visibility": "private", "ownerSub": "owner"}
        with patch.object(get_download_url, "get_album_record", return_value=private), patch.object(
            get_download_url, "get_verified_claims", return_value=claims(subject="attacker")
        ):
            response = get_download_url.handler(self._event(), None)
        self.assertEqual(response["statusCode"], 403)

    def test_revoked_share_is_indistinguishable_from_missing(self):
        unlisted = {
            **self.album,
            "visibility": "unlisted",
            "isShared": False,
            "shareCode": "share-code-123",
        }
        event = {**self._event(), "pathParameters": {"shareCode": "share-code-123"}}
        with patch.object(get_download_url, "check_rate_limit", return_value=True), patch.object(
            get_download_url, "get_album_record", return_value=unlisted
        ):
            response = get_download_url.handler(event, None)
        self.assertEqual(response["statusCode"], 404)

    def test_protected_print_signs_only_the_selected_full_resolution_file(self):
        code = "share-code-123"
        for album, identity, path in (
            ({"visibility": "private", "ownerSub": "owner"}, claims(subject="owner"), {"albumId": ALBUM_ID}),
            ({"visibility": "unlisted", "isShared": True, "shareCode": code}, None, {"shareCode": code}),
        ):
            record = {**self.album, **album, "images": [{
                "rawKey": RAW_KEY,
                "thumbKey": f"albums/{ALBUM_ID}/thumbs/photo.webp",
            }]}
            event = {**self._event(), "pathParameters": path, "body": json.dumps({
                "mediaId": MEDIA_ID, "purpose": "print", "key": "ignored",
            })}
            with self.subTest(path=path), patch.object(
                get_download_url, "get_album_record", return_value=record
            ), patch.object(get_download_url, "get_verified_claims", return_value=identity), patch.object(
                get_download_url, "check_rate_limit", return_value=True
            ), patch.object(get_download_url, "presigned_get_url", return_value="https://signed.example") as sign:
                response = get_download_url.handler(event, None)
                self.assertEqual(response["statusCode"], 200)
                self.assertEqual(response["headers"]["Cache-Control"], "no-store")
                self.assertEqual(response_body(response), {"printSourceUrl": "https://signed.example"})
                sign.assert_called_once_with(RAW_KEY, expiration=300)

    def test_print_never_signs_for_revoked_access_or_ineligible_media(self):
        code = "share-code-123"
        private = {**self.album, "visibility": "private", "ownerSub": "owner"}
        video_key = f"albums/{ALBUM_ID}/original/movie.mp4"
        for record, identity, path, media_id, expected in (
            (private, None, {"albumId": ALBUM_ID}, MEDIA_ID, 401),
            (private, claims(subject="other"), {"albumId": ALBUM_ID}, MEDIA_ID, 403),
            ({**private, "visibility": "unlisted", "isShared": False, "shareCode": code}, None, {"shareCode": code}, MEDIA_ID, 404),
            ({**private, "visibility": "unlisted", "isShared": True, "shareCode": "new-code-123"}, None, {"shareCode": code}, MEDIA_ID, 404),
            (self.album, None, {"shareCode": code}, MEDIA_ID, 404),
            (private, claims(subject="owner"), {"albumId": ALBUM_ID}, "0" * 24, 404),
            ({**private, "type": "video", "images": [{"rawKey": video_key}]}, claims(subject="owner"),
             {"albumId": ALBUM_ID}, media_access.media_id_for_key(video_key), 404),
        ):
            event = {**self._event(), "pathParameters": path, "body": json.dumps({
                "mediaId": media_id, "purpose": "print",
            })}
            with self.subTest(path=path, status=expected), patch.object(
                get_download_url, "get_album_record", return_value=record
            ), patch.object(get_download_url, "get_verified_claims", return_value=identity), patch.object(
                get_download_url, "check_rate_limit", return_value=True
            ), patch.object(get_download_url, "presigned_get_url") as sign:
                self.assertEqual(get_download_url.handler(event, None)["statusCode"], expected)
                sign.assert_not_called()


class AbuseProtectionTests(unittest.TestCase):
    def setUp(self):
        security_helpers._rate_table = None

    def test_rate_limit_resets_then_atomically_increments(self):
        table = Mock()
        table.update_item.side_effect = [
            ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem"),
            {"Attributes": {"count": 1}},
            {"Attributes": {"count": 2}},
        ]
        with patch.object(security_helpers, "_get_rate_table", return_value=table):
            self.assertTrue(security_helpers.check_rate_limit("person@example.com", "login", 2, 60, now=100))
            self.assertTrue(security_helpers.check_rate_limit("person@example.com", "login", 2, 60, now=101))
        first_key = table.update_item.call_args_list[0].kwargs["Key"]["identifier"]
        self.assertNotIn("person@example.com", first_key)

    def test_backend_failure_fails_closed_by_default(self):
        with patch.object(security_helpers, "_get_rate_table", side_effect=RuntimeError("down")):
            self.assertFalse(security_helpers.check_rate_limit("ip", "login", 2, 60, fail_closed=True))
            self.assertTrue(security_helpers.check_rate_limit("ip", "login", 2, 60, fail_closed=False))

    def test_turnstile_checks_hostname_and_action(self):
        payload = json.dumps({"success": True, "hostname": "iantruongphotography.com", "action": "login"}).encode()
        response = Mock()
        response.read.return_value = payload
        response.__enter__ = Mock(return_value=response)
        response.__exit__ = Mock(return_value=False)
        with patch.dict(
            os.environ,
            {
                "TURNSTILE_SECRET_KEY": "secret",
                "TURNSTILE_EXPECTED_HOSTNAMES": "iantruongphotography.com",
                "TURNSTILE_LOGIN_ACTION": "login",
            },
        ), patch("urllib.request.urlopen", return_value=response):
            self.assertTrue(security_helpers.verify_turnstile("token", "192.0.2.1", expected_action="login"))
            self.assertFalse(security_helpers.verify_turnstile("token", "192.0.2.1", expected_action="contact"))

    def test_contact_html_escapes_untrusted_fields(self):
        event = {
            "body": json.dumps(
                {
                    "name": "<img src=x onerror=alert(1)>",
                    "email": "user@example.com",
                    "message": "<script>alert(1)</script>",
                    "turnstileToken": "token",
                }
            ),
            "requestContext": {"http": {"sourceIp": "192.0.2.1"}},
        }
        with patch.object(contact, "verify_turnstile", return_value=True), patch.object(
            contact, "check_rate_limit", return_value=True
        ), patch.object(contact, "send_email") as send:
            response = contact.handler(event, None)
        self.assertEqual(response["statusCode"], 200)
        html_body = send.call_args.args[2]
        self.assertNotIn("<script>", html_body)
        self.assertIn("&lt;script&gt;", html_body)
        self.assertEqual(send.call_args.kwargs["reply_to"], "user@example.com")

    def test_shared_album_requires_turnstile_before_database_lookup(self):
        event = {
            "pathParameters": {"shareCode": "share-code-123"},
            "headers": {"X-Turnstile-Token": "bad"},
            "requestContext": {"http": {"sourceIp": "192.0.2.1"}},
        }
        with patch.object(get_shared_album, "check_rate_limit", return_value=True), patch.object(
            get_shared_album, "verify_turnstile", return_value=False
        ), patch.object(get_shared_album.table, "query") as query:
            response = get_shared_album.handler(event, None)
        self.assertEqual(response["statusCode"], 403)
        query.assert_not_called()


class ClientIpResolutionTests(unittest.TestCase):
    def test_extracts_viewer_ip_from_cloudfront_header_formats(self):
        cases = (
            ({"CloudFront-Viewer-Address": "198.51.100.10:46532"}, "198.51.100.10"),
            ({"cloudfront-viewer-address": "203.0.113.7:1"}, "203.0.113.7"),
            ({"CLOUDFRONT-VIEWER-ADDRESS": "203.0.113.7:65535"}, "203.0.113.7"),
            ({"CloudFront-Viewer-Address": "2001:db8::1:12345"}, "2001:db8::1"),
            ({"CloudFront-Viewer-Address": "2001:db8::1:8080"}, "2001:db8::1"),
            (
                {"CloudFront-Viewer-Address": "2001:0db8:85a3:0000:0000:8a2e:0370:7334:46532"},
                "2001:db8:85a3::8a2e:370:7334",
            ),
            ({"CloudFront-Viewer-Address": "[2001:db8::1]:12345"}, "2001:db8::1"),
            ({"CloudFront-Viewer-Address": "[2001:0db8::0001]:443"}, "2001:db8::1"),
            ({"CloudFront-Viewer-Address": "  198.51.100.42:8080  "}, "198.51.100.42"),
            ({"CloudFront-Viewer-Address": "198.51.100.42"}, "198.51.100.42"),
            ({"CloudFront-Viewer-Address": "2001:db8::1"}, "2001:db8::1"),
            ({"CloudFront-Viewer-Address": "::1:443"}, "::1"),
        )
        for headers, expected in cases:
            with self.subTest(headers=headers):
                event = {
                    "headers": headers,
                    "requestContext": {"http": {"sourceIp": "192.0.2.99"}},
                }
                self.assertEqual(security_helpers.client_ip(event), expected)

    def test_malformed_or_missing_viewer_address_falls_back_to_source_ip_or_unknown(self):
        malformed = (
            "",
            "not-an-ip",
            "198.51.100.10:0",
            "198.51.100.10:65536",
            "198.51.100.10:abc",
            "198.51.100.10:80:80",
            "[2001:db8::1]:0",
            "[2001:db8::1]:99999",
            "[2001:db8::1]:abc",
            "[198.51.100.10]:443",
            "[2001:db8::1",
            "2001:db8::1:99999",
            "2001:db8::1:0",
            "fe80::1%eth0:1234",
            "198.51.100.10:1234, 203.0.113.1:1234",
            "198.51.100.10:1234\r\nX-Injected: 1",
            None,
            12345,
        )
        for bad in malformed:
            with self.subTest(bad=bad):
                event = {
                    "headers": {"CloudFront-Viewer-Address": bad},
                    "requestContext": {"http": {"sourceIp": "192.0.2.50"}},
                }
                self.assertEqual(security_helpers.client_ip(event), "192.0.2.50")

        self.assertEqual(
            security_helpers.client_ip({"requestContext": {"http": {"sourceIp": "192.0.2.55"}}}),
            "192.0.2.55",
        )
        self.assertEqual(security_helpers.client_ip({}), "unknown")
        self.assertEqual(security_helpers.client_ip(None), "unknown")

    def test_all_ip_rate_limited_handlers_use_cloudfront_viewer_address(self):
        import analytics
        import complete_challenge
        import create_zip
        import login

        viewer_headers = {"CloudFront-Viewer-Address": "198.51.100.77:54321"}
        proxy_context = {"http": {"sourceIp": "192.0.2.250"}}

        with patch.object(login, "check_rate_limit", return_value=True) as rate, patch.object(
            login, "verify_turnstile", return_value=False
        ) as turnstile:
            login.handler({
                "headers": viewer_headers,
                "requestContext": proxy_context,
                "body": json.dumps({
                    "email": "user@example.com",
                    "password": "Password123!",
                    "turnstileToken": "token",
                }),
            }, None)
        self.assertEqual(rate.call_args.args[0], "198.51.100.77")
        self.assertEqual(turnstile.call_args.args[1], "198.51.100.77")

        with patch.object(complete_challenge, "check_rate_limit", return_value=True) as rate, patch.object(
            complete_challenge, "verify_turnstile", return_value=False
        ) as turnstile:
            complete_challenge.handler({
                "headers": viewer_headers,
                "requestContext": proxy_context,
                "body": json.dumps({
                    "email": "user@example.com",
                    "session": "opaque-session-value",
                    "challengeName": "SOFTWARE_TOKEN_MFA",
                    "code": "123456",
                    "turnstileToken": "token",
                }),
            }, None)
        self.assertEqual(rate.call_args.args[0], "198.51.100.77")
        self.assertEqual(turnstile.call_args.args[1], "198.51.100.77")

        with patch.object(contact, "check_rate_limit", return_value=True) as rate, patch.object(
            contact, "verify_turnstile", return_value=False
        ) as turnstile:
            contact.handler({
                "headers": viewer_headers,
                "requestContext": proxy_context,
                "body": json.dumps({
                    "name": "Visitor",
                    "email": "user@example.com",
                    "message": "Hello",
                    "turnstileToken": "token",
                }),
            }, None)
        self.assertEqual(rate.call_args.args[0], "198.51.100.77")
        self.assertEqual(turnstile.call_args.args[1], "198.51.100.77")

        with patch.object(get_shared_album, "check_rate_limit", return_value=True) as rate, patch.object(
            get_shared_album, "verify_turnstile", return_value=False
        ) as turnstile:
            get_shared_album.handler({
                "headers": {**viewer_headers, "X-Turnstile-Token": "token"},
                "pathParameters": {"shareCode": "share-code-123"},
                "requestContext": proxy_context,
            }, None)
        self.assertEqual(rate.call_args.args[0], "198.51.100.77")
        self.assertEqual(turnstile.call_args.args[1], "198.51.100.77")

        album = {
            "albumId": ALBUM_ID,
            "status": "active",
            "visibility": "public",
            "type": "photo",
            "images": [{"rawKey": RAW_KEY}],
        }
        with patch.object(get_download_url, "get_album_record", return_value=album), patch.object(
            get_download_url, "get_verified_claims", return_value=None
        ), patch.object(get_download_url, "check_rate_limit", return_value=False) as rate:
            get_download_url.handler({
                "headers": viewer_headers,
                "pathParameters": {"albumId": ALBUM_ID},
                "body": json.dumps({"mediaId": MEDIA_ID}),
                "requestContext": proxy_context,
            }, None)
        self.assertEqual(rate.call_args.args[0], f"198.51.100.77:{ALBUM_ID}")

        with patch.object(create_zip, "get_album_record", return_value=album), patch.object(
            create_zip, "get_verified_claims", return_value=None
        ), patch.object(create_zip, "check_rate_limit", return_value=False) as rate:
            create_zip.handler({
                "headers": viewer_headers,
                "pathParameters": {"albumId": ALBUM_ID},
                "requestContext": proxy_context,
            }, None)
        self.assertEqual(rate.call_args.args[0], f"198.51.100.77:{ALBUM_ID}")

        with patch.object(analytics, "check_rate_limit", return_value=False) as rate:
            analytics.handler({
                "headers": {**viewer_headers, "origin": os.environ["FRONTEND_URL"]},
                "body": json.dumps({"events": [{"name": "page_view"}]}),
                "requestContext": proxy_context,
            }, None)
        self.assertEqual(rate.call_args.args[0], "198.51.100.77")


class SharedPreLookupThrottlingTests(unittest.TestCase):
    def setUp(self):
        from test_rate_limit_denial_cache import RateTable

        security_helpers._denied_requests.clear()
        self.addCleanup(security_helpers._denied_requests.clear)
        self.table = RateTable()
        self.now = 1000
        self.enterContext(patch.object(security_helpers, "_get_rate_table", return_value=self.table))
        self.enterContext(patch.object(security_helpers.time, "time", side_effect=lambda: self.now))
        self.shared_album = {
            "albumId": ALBUM_ID,
            "status": "active",
            "visibility": "unlisted",
            "isShared": True,
            "shareCode": "valid-share-code-123",
            "type": "photo",
            "title": "Shared Gallery",
            "images": [{"rawKey": RAW_KEY}],
        }

    def test_legitimate_shared_downloads_succeed_repeatedly_while_invalid_probes_throttle_pre_lookup(self):
        valid_event = {
            "pathParameters": {"shareCode": "valid-share-code-123"},
            "body": json.dumps({"mediaId": MEDIA_ID}),
            "headers": {"CloudFront-Viewer-Address": "198.51.100.20:11111"},
        }
        with patch.object(get_download_url, "get_album_record", return_value=self.shared_album), patch.object(
            get_download_url, "presigned_get_url", return_value="https://signed.example"
        ):
            for _ in range(25):
                response = get_download_url.handler(valid_event, None)
                self.assertEqual(response["statusCode"], 200)

        probe_event = {
            "pathParameters": {"shareCode": "missing-share-code-999"},
            "body": json.dumps({"mediaId": MEDIA_ID}),
            "headers": {"CloudFront-Viewer-Address": "198.51.100.21:22222"},
        }
        with patch.object(get_download_url, "get_album_record", return_value=None) as lookup:
            statuses = [get_download_url.handler(probe_event, None)["statusCode"] for _ in range(25)]
        self.assertEqual(statuses[:20], [404] * 20)
        self.assertEqual(statuses[20:], [429] * 5)
        # Once blocked at probe #21, subsequent probes never query DynamoDB.
        self.assertEqual(lookup.call_count, 21)

    def test_legitimate_shared_zip_polls_succeed_while_invalid_zip_probes_throttle_pre_lookup(self):
        import create_zip

        valid_event = {
            "pathParameters": {"shareCode": "valid-share-code-123"},
            "headers": {"CloudFront-Viewer-Address": "198.51.100.30:33333"},
        }
        zip_key, _ = create_zip.zip_keys(self.shared_album)
        with patch.object(create_zip, "get_album_record", return_value=self.shared_album), patch.object(
            create_zip, "_object_metadata", return_value={"Key": zip_key}
        ), patch.object(create_zip, "presigned_get_url", return_value="https://signed.example/zip"):
            for _ in range(30):
                response = create_zip.handler(valid_event, None)
                self.assertEqual(response["statusCode"], 200)

        probe_event = {
            "pathParameters": {"shareCode": "missing-share-code-888"},
            "headers": {"CloudFront-Viewer-Address": "198.51.100.31:44444"},
        }
        with patch.object(create_zip, "get_album_record", return_value=None) as lookup:
            statuses = [create_zip.handler(probe_event, None)["statusCode"] for _ in range(25)]
        self.assertEqual(statuses[:20], [404] * 20)
        self.assertEqual(statuses[20:], [429] * 5)
        self.assertEqual(lookup.call_count, 21)


if __name__ == "__main__":
    unittest.main()
