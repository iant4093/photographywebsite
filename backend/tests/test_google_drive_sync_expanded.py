import json
import os
from unittest.mock import Mock, mock_open, patch
import unittest

import test_support  # noqa: F401

import google_drive_sync


ALBUM_ID = "11111111-1111-4111-8111-111111111111"


class GoogleCredentialTests(unittest.TestCase):
    def setUp(self):
        google_drive_sync._credentials_cache = None

    def tearDown(self):
        google_drive_sync._credentials_cache = None

    def test_secure_parameter_is_cached_and_must_be_an_object(self):
        client = Mock()
        client.get_parameter.return_value = {
            "Parameter": {"Value": json.dumps({"oauth": {"refresh_token": "token"}})}
        }
        with patch.dict(os.environ, {"GOOGLE_OAUTH_PARAMETER": "/google"}), patch.object(
            google_drive_sync, "ssm_client", client
        ):
            first = google_drive_sync._credential_payload()
            second = google_drive_sync._credential_payload()
        self.assertIs(first, second)
        client.get_parameter.assert_called_once_with(Name="/google", WithDecryption=True)

        google_drive_sync._credentials_cache = None
        client.get_parameter.return_value = {"Parameter": {"Value": "[]"}}
        with patch.dict(os.environ, {"GOOGLE_OAUTH_PARAMETER": "/google"}), patch.object(
            google_drive_sync, "ssm_client", client
        ), self.assertRaises(RuntimeError):
            google_drive_sync._credential_payload()

    def test_legacy_file_requires_explicit_opt_in(self):
        with patch.dict(
            os.environ,
            {"GOOGLE_OAUTH_PARAMETER": "", "ALLOW_LEGACY_GOOGLE_CREDENTIAL_FILE": "true"},
        ), patch("builtins.open", mock_open(read_data='{"refresh_token":"legacy"}')) as handle:
            self.assertEqual(google_drive_sync._credential_payload()["refresh_token"], "legacy")
        handle.assert_called_once_with("google_oauth_token.json", "r", encoding="utf-8")

        with patch.dict(
            os.environ,
            {"GOOGLE_OAUTH_PARAMETER": "", "ALLOW_LEGACY_GOOGLE_CREDENTIAL_FILE": "false"},
        ), self.assertRaises(RuntimeError):
            google_drive_sync._credential_payload()

    def test_all_supported_credential_shapes_and_unsupported_shape(self):
        shapes = (
            ({"oauth": {"refresh_token": "nested"}}, "oauth"),
            ({"service_account": {"type": "service_account"}}, "service"),
            ({"type": "service_account"}, "service"),
            ({"refresh_token": "flat"}, "oauth"),
        )
        for payload, kind in shapes:
            oauth_credentials = Mock(name="oauth-credentials")
            service_credentials = Mock(name="service-credentials")
            with self.subTest(kind=kind, payload=payload), patch.object(
                google_drive_sync, "_credential_payload", return_value=payload
            ), patch.object(
                google_drive_sync.Credentials,
                "from_authorized_user_info",
                return_value=oauth_credentials,
            ) as oauth, patch.object(
                google_drive_sync.service_account.Credentials,
                "from_service_account_info",
                return_value=service_credentials,
            ) as service, patch.object(
                google_drive_sync, "build", return_value="drive-service"
            ) as build:
                self.assertEqual(google_drive_sync.get_drive_service(), "drive-service")
            if kind == "oauth":
                oauth.assert_called_once()
                service.assert_not_called()
                expected = oauth_credentials
            else:
                service.assert_called_once()
                oauth.assert_not_called()
                expected = service_credentials
            self.assertIs(build.call_args.kwargs["credentials"], expected)
            self.assertFalse(build.call_args.kwargs["cache_discovery"])

        with patch.object(google_drive_sync, "_credential_payload", return_value={"client_id": "only"}):
            with self.assertRaises(RuntimeError):
                google_drive_sync.get_drive_service()


class GoogleDriveProviderHelperTests(unittest.TestCase):
    def test_drive_literal_escapes_query_metacharacters(self):
        self.assertEqual(google_drive_sync._drive_literal("a\\b'c"), "a\\\\b\\'c")

    def test_folder_lookup_existing_and_creation_with_parent(self):
        service = Mock()
        files = service.files.return_value
        files.list.return_value.execute.return_value = {"files": [{"id": "existing"}]}
        self.assertEqual(
            google_drive_sync.find_or_create_folder(service, "Owner's Photos", "parent'id"),
            "existing",
        )
        query = files.list.call_args.kwargs["q"]
        self.assertIn("Owner\\'s Photos", query)
        self.assertIn("parent\\'id", query)
        files.create.assert_not_called()

        files.list.return_value.execute.return_value = {"files": []}
        files.create.return_value.execute.return_value = {"id": "created"}
        self.assertEqual(google_drive_sync.find_or_create_folder(service, "Album"), "created")
        self.assertNotIn("parents", files.create.call_args.kwargs["body"])

        files.create.return_value.execute.return_value = {"id": "child"}
        self.assertEqual(
            google_drive_sync.find_or_create_folder(
                service,
                "Album",
                "parent",
                app_properties={google_drive_sync.APP_KIND_KEY: "category"},
            ),
            "child",
        )
        self.assertEqual(files.create.call_args.kwargs["body"]["parents"], ["parent"])
        self.assertEqual(
            files.create.call_args.kwargs["body"]["appProperties"],
            {google_drive_sync.APP_KIND_KEY: "category"},
        )
        self.assertIn("appProperties has", files.list.call_args.kwargs["q"])

    def test_album_folder_is_found_by_its_stable_identity_only(self):
        service = Mock()
        listed = service.files.return_value.list.return_value.execute
        listed.return_value = {"files": [{"id": "identified", "name": "Old title"}]}
        self.assertEqual(google_drive_sync._album_folder_by_id(service, ALBUM_ID)["id"], "identified")
        self.assertIn(ALBUM_ID, service.files.return_value.list.call_args.kwargs["q"])
        listed.return_value = {}
        self.assertIsNone(google_drive_sync._album_folder_by_id(service, ALBUM_ID))
        listed.return_value = {"files": [{"id": "one"}, {"id": "two"}]}
        with self.assertRaisesRegex(RuntimeError, "duplicate"):
            google_drive_sync._album_folder_by_id(service, ALBUM_ID)


class GoogleDriveHandlerTests(unittest.TestCase):
    def test_missing_state_table_fails_closed(self):
        with patch.dict(os.environ, {"DRIVE_BACKUP_STATE_TABLE": ""}), patch.object(
            google_drive_sync, "get_drive_service"
        ) as drive, self.assertRaisesRegex(RuntimeError, "not configured"):
            google_drive_sync.handler({"albumId": ALBUM_ID}, None)
        drive.assert_not_called()

    def test_old_invocations_queue_a_durable_retry_for_active_albums_only(self):
        import drive_backup_jobs

        for status, queued in (("active", 1), ("deleting", 0)):
            album = {"albumId": ALBUM_ID, "status": status}
            table = Mock()
            table.get_item.return_value = {"Item": album}
            with self.subTest(status=status), patch.dict(
                os.environ, {"DRIVE_BACKUP_STATE_TABLE": "drive-state-test"}
            ), patch.object(google_drive_sync, "table", table), patch.object(
                drive_backup_jobs, "enqueue_retry"
            ) as retry:
                self.assertEqual(google_drive_sync.handler({"albumId": ALBUM_ID}, None), {"status": "queued"})
            self.assertEqual(retry.call_count, queued)


if __name__ == "__main__":
    unittest.main()
