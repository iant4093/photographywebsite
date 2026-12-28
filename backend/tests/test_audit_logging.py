import json
import logging
import os
from pathlib import Path
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from test_support import claims, gateway_event

import audit_helpers
import auth_helpers
import login


class AuditContractTests(unittest.TestCase):
    def _record(self, **overrides):
        values = {
            "event_name": "auth.login",
            "outcome": "success",
            "action": "authentication.login",
            "resource_type": "authentication",
            "reason_code": "authenticated",
            "event": {"requestContext": {"requestId": "gateway-request"}},
            "context": SimpleNamespace(aws_request_id="lambda-request"),
        }
        values.update(overrides)
        return audit_helpers.build_audit_event(**values)

    def test_schema_is_stable_correlated_and_identifier_free(self):
        with patch.dict(
            os.environ,
            {
                "APPLICATION_STAGE": "prod",
                "RELEASE_SHA": "0123456789abcdef",
                "_X_AMZN_TRACE_ID": "Root=1-abcdef12-0123456789abcdef01234567;Parent=0123456789abcdef",
            },
        ):
            record = self._record(details={"challenge_type": "software_token_mfa"})
        self.assertEqual(record["schema_version"], 1)
        self.assertEqual(record["record_type"], "security_audit")
        self.assertEqual(record["request_id"], "lambda-request")
        self.assertEqual(record["environment"], "prod")
        self.assertEqual(record["release_sha"], "0123456789abcdef")
        self.assertEqual(record["details"], {"challenge_type": "software_token_mfa"})
        serialized = json.dumps(record).lower()
        for forbidden in (
            "person@example.com",
            "plain-text-password",
            "cognito-session-value",
            "turnstile-secret-value",
            "albums/private/image.jpg",
            "share-code-value",
        ):
            self.assertNotIn(forbidden, serialized)

    def test_arbitrary_or_sensitive_details_are_rejected(self):
        malicious_values = (
            {"email": "person@example.com"},
            {"token": "secret"},
            {"object_key": "albums/private/image.jpg"},
            {"media_count": -1},
            {"visibility": "surprise"},
        )
        for details in malicious_values:
            with self.subTest(details=details), self.assertRaises(ValueError):
                self._record(details=details)

    def test_invalid_schema_never_breaks_the_business_operation_or_logs_input(self):
        with self.assertLogs("photography_api.audit", level=logging.INFO) as captured:
            self.assertTrue(audit_helpers.emit_audit_event(**{
                "event_name": "auth.login",
                "outcome": "denied",
                "action": "authentication.login",
                "resource_type": "authentication",
                "reason_code": "invalid_credentials",
            }))
        line = captured.output[0]
        self.assertIn('"record_type":"security_audit"', line)
        self.assertNotIn("person@example.com", line)
        with self.assertLogs("photography_api.audit", level=logging.WARNING) as warnings:
            self.assertFalse(audit_helpers.emit_audit_event(**{
                "event_name": "auth.login",
                "outcome": "denied",
                "action": "authentication.login",
                "resource_type": "authentication",
                "reason_code": "invalid_credentials",
                "details": {"email": "person@example.com"},
            }))
        joined = "\n".join(warnings.output)
        self.assertIn("security_audit_event_invalid", joined)
        self.assertNotIn("person@example.com", joined)
        self.assertNotIn("email", joined)

    def test_actor_classification_requires_exact_admin_group_and_enabled_mfa(self):
        self.assertEqual(audit_helpers.actor_context({}), ("anonymous", "none"))
        self.assertEqual(audit_helpers.actor_context(gateway_event(claims(groups=["Admins"]))), ("admin", "jwt"))
        self.assertEqual(audit_helpers.actor_context(gateway_event(claims(groups="SuperAdmins"))), ("user", "jwt"))
        for status in (None, "missing", "unverified", "ENABLED"):
            with self.subTest(admin_mfa=status):
                self.assertEqual(
                    audit_helpers.actor_context(gateway_event(claims(groups=["Admins"], admin_mfa=status))),
                    ("user", "jwt"),
                )
        forged_non_admin = {**claims(groups=["Editors"]), "admin_mfa": "enabled"}
        self.assertEqual(audit_helpers.actor_context(gateway_event(forged_non_admin)), ("user", "jwt"))

    def test_analytics_report_gallery_order_and_webauthn_audit_events_emit_successfully(self):
        import datetime as dt
        from unittest.mock import MagicMock
        import get_analytics_report
        import update_gallery_order

        # Direct schema check for passkey challenge audit details.
        self.assertTrue(audit_helpers.emit_audit_event(
            event_name="auth.login",
            outcome="success",
            action="authentication.login",
            resource_type="authentication",
            reason_code="challenge_required",
            details={"challenge_type": "web_authn"},
        ))

        admin_event = gateway_event(claims(groups=["Admins"]), queryStringParameters={"range": "7"})
        results = []

        def record_emit(**kwargs):
            emitted = audit_helpers.emit_audit_event(**kwargs)
            results.append(emitted)
            return emitted

        with patch.object(get_analytics_report, "verify_front_door_request", return_value=None), patch.object(
            get_analytics_report, "require_admin", return_value=None
        ), patch.object(get_analytics_report, "analytics_table", MagicMock(**{"query.return_value": {"Items": []}})), patch.object(
            get_analytics_report, "_today", return_value=dt.date(2026, 8, 13)
        ), patch.object(get_analytics_report, "emit_audit_event", side_effect=record_emit), self.assertLogs(
            "photography_api.audit", level=logging.INFO
        ) as captured:
            response = get_analytics_report.handler(admin_event, SimpleNamespace(aws_request_id="req-analytics"))
        self.assertEqual(response["statusCode"], 200)
        self.assertEqual(results, [True])
        self.assertTrue(any('"event_name":"analytics.report"' in line for line in captured.output))
        self.assertFalse(any("security_audit_event_invalid" in line for line in captured.output))

        results.clear()
        album_id = "11111111-1111-4111-8111-111111111111"
        order_event = gateway_event(
            claims(groups=["Admins"]),
            body=json.dumps({"albumType": "video", "albumIds": [album_id], "categoryNames": ["Films"]}),
        )
        with patch.object(update_gallery_order, "verify_front_door_request", return_value=None), patch.object(
            update_gallery_order, "require_admin", return_value=None
        ), patch.object(
            update_gallery_order,
            "_load_albums",
            return_value=[{"albumId": album_id, "status": "active", "visibility": "public", "type": "video"}],
        ), patch.object(update_gallery_order.settings_table, "update_item"), patch.object(
            update_gallery_order, "request_public_api_invalidation", return_value=True
        ), patch.object(update_gallery_order, "emit_audit_event", side_effect=record_emit), self.assertLogs(
            "photography_api.audit", level=logging.INFO
        ) as captured:
            response = update_gallery_order.handler(order_event, SimpleNamespace(aws_request_id="req-order"))
        self.assertEqual(response["statusCode"], 200)
        self.assertEqual(results, [True])
        self.assertTrue(any('"event_name":"admin.gallery_order_updated"' in line for line in captured.output))
        self.assertTrue(any('"album_type":"video"' in line and '"category_count":1' in line for line in captured.output))
        self.assertFalse(any("security_audit_event_invalid" in line for line in captured.output))


class AuditIntegrationTests(unittest.TestCase):
    def test_security_sensitive_handlers_use_the_shared_audit_contract(self):
        functions = Path(__file__).resolve().parents[1] / "functions"
        handlers = (
            "login.py",
            "complete_challenge.py",
            "contact.py",
            "create_user.py",
            "edit_user.py",
            "delete_user.py",
            "create_album.py",
            "update_album.py",
            "delete_album.py",
            "add_images.py",
            "delete_images.py",
            "update_image.py",
            "get_upload_url.py",
            "hero_cover.py",
            "get_download_url.py",
            "get_shared_album.py",
            "get_album.py",
            "create_zip.py",
        )
        for filename in handlers:
            with self.subTest(filename=filename):
                source = (functions / filename).read_text(encoding="utf-8")
                self.assertIn("from audit_helpers import", source)
                self.assertIn("emit_audit_event(", source)

    def test_login_denial_logs_outcome_without_request_secrets(self):
        event = {
            "body": json.dumps({
                "email": "sensitive@example.com",
                "password": "plain-text-password",
                "turnstileToken": "turnstile-secret-value",
            }),
            "requestContext": {"requestId": "request-123", "http": {"sourceIp": "192.0.2.8"}},
        }
        with patch.object(login, "check_rate_limit", return_value=True), patch.object(
            login, "verify_turnstile", return_value=False
        ), self.assertLogs(
            "photography_api.audit", level=logging.INFO
        ) as captured:
            response = login.handler(event, SimpleNamespace(aws_request_id="lambda-123"))
        self.assertEqual(response["statusCode"], 403)
        joined = "\n".join(captured.output)
        self.assertIn('"event_name":"auth.login"', joined)
        self.assertIn('"reason_code":"captcha_failed"', joined)
        for sensitive in (
            "sensitive@example.com",
            "plain-text-password",
            "turnstile-secret-value",
            "192.0.2.8",
        ):
            self.assertNotIn(sensitive, joined)

    def test_admin_denial_is_audited_without_claim_identifiers(self):
        event = gateway_event(
            claims(subject="private-subject", email="private@example.com", groups=["Users"])
        )
        event["requestContext"]["requestId"] = "request-456"
        with self.assertLogs("photography_api.audit", level=logging.INFO) as captured:
            response = auth_helpers.require_admin(event)
        self.assertEqual(response["statusCode"], 403)
        joined = "\n".join(captured.output)
        self.assertIn('"event_name":"authorization.admin_access"', joined)
        self.assertIn('"actor_type":"user"', joined)
        self.assertNotIn("private-subject", joined)
        self.assertNotIn("private@example.com", joined)


if __name__ == "__main__":
    unittest.main()
