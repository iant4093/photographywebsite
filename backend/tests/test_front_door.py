"""Single-front-door verification and source-level coverage contracts."""

from __future__ import annotations

import ast
import json
import os
from pathlib import Path
import re
import secrets
import unittest
from unittest.mock import MagicMock, patch

import test_support  # noqa: F401  - establishes isolated AWS test environment

import front_door
import get_public_albums


BACKEND_ROOT = Path(__file__).resolve().parents[1]
FUNCTIONS_ROOT = BACKEND_ROOT / "functions"
TEMPLATE_TEXT = (BACKEND_ROOT / "template.yaml").read_text(encoding="utf-8")


def _resource_blocks() -> dict[str, str]:
    return {
        match.group("name"): match.group("body")
        for match in re.finditer(
            r"(?ms)^  (?P<name>[A-Za-z][A-Za-z0-9]+):\n"
            r"(?P<body>.*?)(?=^  [A-Za-z][A-Za-z0-9]+:\n|^Outputs:)",
            TEMPLATE_TEXT,
        )
    }


def _http_handlers() -> dict[str, str]:
    handlers = {}
    for logical_id, block in _resource_blocks().items():
        match = re.search(r"(?m)^      Handler: ([A-Za-z0-9_]+)\.handler$", block)
        if match and "          Type: HttpApi" in block:
            handlers[logical_id] = match.group(1)
    return handlers


class FrontDoorVerifierTests(unittest.TestCase):
    def setUp(self) -> None:
        front_door.reset_front_door_cache_for_tests()

    def tearDown(self) -> None:
        front_door.reset_front_door_cache_for_tests()

    def _contract(self) -> tuple[str, str, MagicMock]:
        current = secrets.token_urlsafe(48)
        previous = secrets.token_urlsafe(48)
        client = MagicMock()
        client.get_parameter.return_value = {
            "Parameter": {"Value": json.dumps({"current": current, "previous": previous})}
        }
        return current, previous, client

    def test_cache_reset_clears_the_parameter_cache_and_client(self) -> None:
        with front_door._CACHE_LOCK:
            front_door._CACHE.update(name="/old", current="c" * 32, previous=None, expires_at=10**12)
        front_door._ssm_client = MagicMock()
        front_door.reset_front_door_cache_for_tests()
        self.assertEqual(front_door._CACHE, {"name": None, "current": None, "previous": None, "expires_at": 0.0})
        self.assertIsNone(front_door._ssm_client)

    def test_no_environment_setting_can_turn_verification_off(self) -> None:
        for environment in ({}, {"FRONT_DOOR_ENFORCEMENT_ENABLED": "false"}, {"FRONT_DOOR_CONFIG_PARAMETER": " "}):
            with self.subTest(environment=environment), patch.dict(os.environ, environment), patch.object(
                front_door, "_client", side_effect=AssertionError("provider should not be called")
            ):
                self.assertEqual(test_support.real_front_door_check({}, None)["statusCode"], 403)

    def test_current_and_previous_values_are_accepted_from_one_cached_read(self) -> None:
        current, previous, client = self._contract()
        environment = {
            "FRONT_DOOR_CONFIG_PARAMETER": "/ian-website/prod/front-door-config",
            "FRONT_DOOR_SECRET_CACHE_TTL_SECONDS": "300",
        }
        with patch.dict(os.environ, environment), patch.object(front_door, "_ssm_client", client):
            self.assertIsNone(
                test_support.real_front_door_check(
                    {"headers": {"X-Origin-Verify": current}}, None
                )
            )
            self.assertIsNone(
                test_support.real_front_door_check(
                    {"headers": {"x-origin-verify": previous}}, None
                )
            )
        client.get_parameter.assert_called_once_with(
            Name=environment["FRONT_DOOR_CONFIG_PARAMETER"], WithDecryption=True
        )

    def test_missing_and_invalid_values_are_fixed_privacy_safe_denials(self) -> None:
        current, previous, client = self._contract()
        environment = {
            "FRONT_DOOR_CONFIG_PARAMETER": "/ian-website/prod/front-door-config",
        }
        supplied = secrets.token_urlsafe(48)
        with patch.dict(os.environ, environment), patch.object(
            front_door, "_ssm_client", client
        ), self.assertLogs("photography_api.front_door", level="WARNING") as captured:
            missing = test_support.real_front_door_check({"headers": {}}, None)
            invalid = test_support.real_front_door_check(
                {"headers": {"X-Origin-Verify": supplied}}, None
            )
            non_ascii = test_support.real_front_door_check(
                {"headers": {"X-Origin-Verify": "\N{SNOWMAN}" * 32}}, None
            )
        for response in (missing, invalid, non_ascii):
            self.assertEqual(response["statusCode"], 403)
            self.assertEqual(response["headers"]["Cache-Control"], "private, no-store")
            self.assertEqual(
                json.loads(response["body"]),
                {"error": "Forbidden", "code": "front_door_required"},
            )
        observable = "\n".join(captured.output) + missing["body"] + invalid["body"]
        for sensitive in (current, previous, supplied, environment["FRONT_DOOR_CONFIG_PARAMETER"]):
            self.assertNotIn(sensitive, observable)

    def test_provider_failure_fails_closed(self) -> None:
        client = MagicMock()
        client.get_parameter.side_effect = RuntimeError("provider details must be redacted")
        environment = {
            "FRONT_DOOR_CONFIG_PARAMETER": "/ian-website/prod/front-door-config",
        }
        with patch.dict(os.environ, environment), patch.object(
            front_door, "_ssm_client", client
        ), self.assertLogs("photography_api.front_door", level="WARNING") as captured:
            response = test_support.real_front_door_check(
                {"headers": {"X-Origin-Verify": secrets.token_urlsafe(48)}}, None
            )
        self.assertEqual(response["statusCode"], 403)
        self.assertNotIn("provider details", "\n".join(captured.output) + response["body"])

    def test_handler_denies_before_business_logic(self) -> None:
        with patch.object(get_public_albums, "verify_front_door_request", test_support.real_front_door_check), patch.object(
            get_public_albums, "_fetch_page"
        ) as fetch, patch.object(get_public_albums.settings_table, "get_item") as settings:
            denied = get_public_albums.handler({"queryStringParameters": {}}, None)
        self.assertEqual(denied["statusCode"], 403)
        fetch.assert_not_called()
        settings.assert_not_called()


class FrontDoorCoverageContractTests(unittest.TestCase):
    def test_all_http_handlers_verify_before_any_business_logic(self) -> None:
        handlers = _http_handlers()
        self.assertEqual(len(handlers), 34)
        self.assertEqual(
            len(re.findall(r"(?m)^          Type: HttpApi$", TEMPLATE_TEXT)),
            43,
        )
        for logical_id, module_name in handlers.items():
            with self.subTest(function=logical_id, module=module_name):
                source = (FUNCTIONS_ROOT / f"{module_name}.py").read_text(encoding="utf-8")
                tree = ast.parse(source)
                imports_verifier = any(
                    isinstance(node, ast.ImportFrom)
                    and node.module == "front_door"
                    and any(alias.name == "verify_front_door_request" for alias in node.names)
                    for node in tree.body
                )
                self.assertTrue(imports_verifier)
                handler = next(
                    node
                    for node in tree.body
                    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))
                    and node.name == "handler"
                )
                body = handler.body
                if module_name in {"update_album", "add_images", "update_image", "delete_album", "delete_images", "delete_user", "edit_user"}:
                    # These existing Lambdas also receive exact IAM-only work
                    # envelopes. HTTP wrappers must never match that branch.
                    self.assertIsInstance(body[0], ast.If)
                    condition = ast.unparse(body[0].test)
                    self.assertIn("set(event) == {'source', 'subject'}" if module_name in {"delete_user", "edit_user"} else "set(event) == {'source', 'albumId'}", condition)
                    self.assertIn("isinstance(event, dict)", condition)
                    body = body[1:]
                schedule_inputs = {"update_album": "scheduled-publish", "delete_album": "trash-purge"}
                if module_name in schedule_inputs:
                    # The schedule's exact EventBridge input.
                    condition = ast.unparse(body[0].test)
                    self.assertIn("set(event) == {'source'}", condition)
                    self.assertIn(f"'{schedule_inputs[module_name]}'", condition)
                    body = body[1:]
                first = body[0]
                self.assertIsInstance(first, ast.Assign)
                self.assertIsInstance(first.value, ast.Call)
                self.assertIsInstance(first.value.func, ast.Name)
                self.assertEqual(first.value.func.id, "verify_front_door_request")
                self.assertIsInstance(body[1], ast.If)

    def test_http_payload_cannot_forge_internal_album_work(self):
        import add_images, update_image, update_album, delete_album, delete_images, delete_user, edit_user
        for module, kind in ((edit_user, "user-email-update"), (delete_user, "user-deletion"), (delete_album, "album-deletion"), (delete_images, "album-media-deletion"), (add_images, "album-upload-followup"), (update_image, "album-thumbnail-cleanup"), (update_album, "album-visibility")):
            envelope = {"source": kind, "subject" if kind in {"user-deletion", "user-email-update"} else "albumId": "11111111-1111-4111-8111-111111111111"}
            for event in ({"body": json.dumps(envelope), "requestContext": {"http": {"method": "POST"}}},
                          {**envelope, "requestContext": {}}, {**envelope, "body": "{}"}):
                denied = {"statusCode": 403}
                with self.subTest(module=module.__name__, event=event), patch.object(module, "verify_front_door_request", return_value=denied), patch.object(module, "table") as table:
                    self.assertIs(module.handler(event, None), denied)
                    table.get_item.assert_not_called()
                    table.update_item.assert_not_called()
        for module, source, runner in ((update_album, "scheduled-publish", "_publish_due"), (delete_album, "trash-purge", "purge_expired")):
            envelope = {"source": source}
            for event in ({"body": json.dumps(envelope), "requestContext": {"http": {"method": "POST"}}},
                          {**envelope, "requestContext": {}}, {**envelope, "body": "{}"}):
                denied = {"statusCode": 403}
                with self.subTest(source=source, event=event), patch.object(module, "verify_front_door_request", return_value=denied), \
                        patch.object(module, runner) as run:
                    self.assertIs(module.handler(event, None), denied)
                    run.assert_not_called()

    def test_each_http_function_has_exact_secret_read_policy(self) -> None:
        handlers = _http_handlers()
        blocks = _resource_blocks()
        for logical_id in handlers:
            with self.subTest(function=logical_id):
                self.assertEqual(
                    blocks[logical_id].count("- !Ref FrontDoorOriginSecretReadPolicy"),
                    1,
                )

    def test_front_door_is_always_enforced_and_regional_resources_are_retained(self) -> None:
        # The rollout finished: enforcement and the closed default endpoint are
        # fixed in the template rather than switchable parameters.
        self.assertNotRegex(TEMPLATE_TEXT, r"(?m)^  (FrontDoorEnforcementEnabled|DisableExecuteApiEndpoint|ProvisionApiFrontDoor):\n    Type:")
        self.assertNotIn("FRONT_DOOR_ENFORCEMENT_ENABLED", TEMPLATE_TEXT)
        self.assertIn("FRONT_DOOR_CONFIG_PARAMETER: !Sub", TEMPLATE_TEXT)
        blocks = _resource_blocks()
        self.assertIn("DisableExecuteApiEndpoint: true", blocks["Api"])
        for logical_id in (
            "ApiFrontDoorCertificate",
            "ApiFrontDoorDomain",
            "ApiFrontDoorMapping",
            "ApiFrontDoorAlias",
        ):
            with self.subTest(resource=logical_id):
                self.assertIn("DeletionPolicy: Retain", blocks[logical_id])
                self.assertIn("UpdateReplacePolicy: Retain", blocks[logical_id])
        self.assertIn("EndpointType: REGIONAL", blocks["ApiFrontDoorDomain"])
        self.assertIn("SecurityPolicy: TLS_1_2", blocks["ApiFrontDoorDomain"])
        self.assertIn("ApiMappingKey: api", blocks["ApiFrontDoorMapping"])

    def test_media_bucket_emits_eventbridge_events_without_lambda_notifications(self) -> None:
        bucket = _resource_blocks()["ImagesBucket"]
        self.assertIn(
            "NotificationConfiguration:\n"
            "        EventBridgeConfiguration:\n"
            "          EventBridgeEnabled: true",
            bucket,
        )
        self.assertNotIn("LambdaConfigurations:", bucket)
        self.assertNotIn("TopicConfigurations:", bucket)
        # The only queue notification feeds batched media tagging for albums/.
        queues = bucket.split("QueueConfigurations:", 1)[1].split("\n      LifecycleConfiguration:", 1)[0]
        self.assertEqual(queues.count("- Event:"), 1)
        self.assertIn("Queue: !GetAtt MediaTaggingQueue.Arn", queues)
        self.assertIn("Value: albums/", queues)

    def test_privacy_safe_denials_are_metricized(self) -> None:
        blocks = _resource_blocks()
        metric_filter = blocks["FrontDoorDeniedMetricFilter"]
        self.assertIn("LogGroupName: !Ref ApplicationLogGroup", metric_filter)
        self.assertIn("FilterPattern: '\"front_door_request_denied\"'", metric_filter)
        self.assertIn("MetricName: FrontDoorDenied", metric_filter)
        self.assertIn("MetricNamespace: IanTruongPhotography/Security", metric_filter)
        self.assertNotIn("FrontDoorDeniedAlarm", blocks)

    def test_social_preview_route_allows_only_get_and_head(self) -> None:
        block = _resource_blocks()["GetPublicAlbumFunction"]
        self.assertIn("GetAlbumSocialPreviewGet:", block)
        self.assertIn("HeadAlbumSocialPreview:", block)
        self.assertNotIn("Method: ANY", block)
        self.assertEqual(block.count("Path: /public/social/{albumType}/{albumId}"), 2)
        social_section = block.split("GetAlbumSocialPreviewGet:", 1)[1]
        self.assertIn("Method: GET", social_section)
        self.assertIn("Method: HEAD", social_section)

    def test_hero_reel_album_reads_are_scoped_to_public_visibility_tag(self) -> None:
        block = _resource_blocks()["HeroReelFunction"]
        self.assertIn(
            "Action: s3:GetObject\n"
            "              Resource: !Sub '${ImagesBucket.Arn}/albums/*'\n"
            "              Condition:\n"
            "                StringEquals:\n"
            "                  s3:ExistingObjectTag/visibility: public",
            block,
        )

    def test_private_media_headers_align_hsts_and_sandbox_csp(self) -> None:
        block = _resource_blocks()["PrivateMediaResponseHeadersPolicy"]
        self.assertIn("ContentSecurityPolicy: \"sandbox; default-src 'none'\"", block)
        self.assertIn("IncludeSubdomains: true", block)
        self.assertIn("Preload: true", block)


if __name__ == "__main__":
    unittest.main()
