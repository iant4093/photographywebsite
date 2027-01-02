"""Source-level regression tests for the infrastructure security baseline."""

from __future__ import annotations

import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import textwrap
import unittest
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "ops"))
import tag_existing_media  # noqa: E402
import backfill_album_owner_sub  # noqa: E402
import backfill_legacy_media_prefix  # noqa: E402
import cloudfront_frontend  # noqa: E402
TEMPLATE = (ROOT / "backend" / "template.yaml").read_text(encoding="utf-8")
MAKEFILE = (ROOT / "backend" / "Makefile").read_text(encoding="utf-8")
BASELINE = json.loads((ROOT / "ops" / "frontend_cloudfront_baseline.json").read_text(encoding="utf-8"))


def resource_block(logical_id: str) -> str:
    match = re.search(
        rf"(?ms)^  {re.escape(logical_id)}:\n(?P<body>.*?)(?=^  [A-Za-z][A-Za-z0-9]+:\n|^Outputs:)",
        TEMPLATE,
    )
    if not match:
        raise AssertionError(f"Missing resource {logical_id}")
    return match.group("body")


class TemplateValidationTests(unittest.TestCase):
    def test_completed_media_backfill_retains_recovery_resources_without_automatic_wakeups(self) -> None:
        function = resource_block("AlbumMediaBackfillFunction")
        self.assertIn("Handler: backfill_album_media.handler", function)
        self.assertIn("ALBUMS_TABLE: !Ref AlbumsTable", function)
        self.assertIn("ALBUM_MEDIA_TABLE: !Ref AlbumMediaTable", function)
        self.assertIn("dynamodb:BatchWriteItem", function)
        self.assertIn("ContinueAlbumMediaBackfill:", function)
        self.assertIn("Schedule: rate(15 minutes)", function)
        self.assertIn("Enabled: false", function)
        self.assertNotIn("Enabled: true", function)
        table = resource_block("AlbumMediaTable")
        self.assertIn("DeletionPolicy: Retain", table)
        self.assertIn("UpdateReplacePolicy: Retain", table)
        self.assertIn("DeletionProtectionEnabled: true", table)

    def test_only_the_shared_continuation_worker_allows_recursive_steps(self) -> None:
        worker = resource_block("CacheInvalidationWorkerFunction")
        self.assertIn("RecursiveLoop: Allow", worker)
        self.assertEqual(TEMPLATE.count("RecursiveLoop: Allow"), 2)
        self.assertIn("ReservedConcurrentExecutions: 2", worker)
        intent = json.loads((ROOT / "ops" / "ci" / "release_intent.json").read_text())
        allowed = [rule["logicalId"] for rule in intent["rules"] if "RecursiveLoop" in rule["propertyPaths"]]
        self.assertEqual(allowed, ["CacheInvalidationWorkerFunction", "AlbumWorkWorkerFunction"])

    def test_tagging_worker_can_distinguish_deleted_album_objects(self) -> None:
        policy = resource_block("TagMediaObjectFunction")
        self.assertIn("Action: s3:ListBucket", policy)
        self.assertIn(
            "Resource: !Sub 'arn:${AWS::Partition}:s3:::goldenhour-images-${AWS::AccountId}-${Stage}'",
            policy,
        )
        self.assertIn("s3:prefix: albums/*", policy)

    def test_current_brand_replaces_retired_public_and_in_place_aws_labels(self) -> None:
        public_sources = (
            (ROOT / "index.html").read_text(encoding="utf-8"),
            (ROOT / "src" / "pages" / "Home.jsx").read_text(encoding="utf-8"),
            (ROOT / "backend" / "functions" / "get_public_album.py").read_text(
                encoding="utf-8"
            ),
        )
        for source in public_sources:
            self.assertNotIn("golden hour", source.lower())
            self.assertIn("Ian Truong Photography", source)

        for retired_label in (
            "GoldenHour-PreviewV2-OriginAuth",
            "GoldenHour-PreviewV2-Headers",
            "GoldenHour-PublicPreview-Headers",
            "GoldenHour-Hero-Headers",
            "GoldenHour-Media-Headers",
            "GoldenHour Images CDN",
            "GoldenHour-Users",
            "GoldenHour-WebClient",
        ):
            self.assertNotIn(retired_label, TEMPLATE)

        # These are physical compatibility identifiers, not public branding.
        for retained_identifier in (
            "GoldenHour-Albums-${Stage}",
            "goldenhour-images-${AWS::AccountId}-${Stage}",
        ):
            self.assertIn(retained_identifier, TEMPLATE)

    def test_sam_lint(self) -> None:
        subprocess.run(
            ["sam", "validate", "--lint", "--template-file", str(ROOT / "backend" / "template.yaml")],
            cwd=ROOT,
            check=True,
            capture_output=True,
            text=True,
        )

    def test_http_api_processed_openapi_has_valid_server_contract(self) -> None:
        """Exercise SAM's real translator, not only the source YAML shape."""
        translator_assertion = r"""
import sys
from pathlib import Path

from samtranslator.parser.parser import Parser
from samtranslator.translator.translator import Translator
from samtranslator.yaml_helper import yaml_parse

template = yaml_parse(Path(sys.argv[1]).read_text(encoding="utf-8"))

# The translator expects deployable S3 locations. Artifact packaging is a
# separate concern from this OpenAPI contract test, so replace local build
# inputs in memory without changing the template under test.
for logical_id, resource in template["Resources"].items():
    if resource.get("Type") not in {
        "AWS::Serverless::Function",
        "AWS::Serverless::LayerVersion",
    }:
        continue
    properties = resource.setdefault("Properties", {})
    if "CodeUri" in properties:
        properties["CodeUri"] = f"s3://sam-contract-test/{logical_id}.zip"
    if "ContentUri" in properties:
        properties["ContentUri"] = f"s3://sam-contract-test/{logical_id}.zip"

processed = Translator({}, Parser()).translate(template, {})
share_role = processed["Resources"]["GetSharedAlbumFunctionRole"]["Properties"]
share_reads = [
    statement
    for policy in share_role["Policies"]
    for statement in policy.get("PolicyDocument", {}).get("Statement", [])
    if statement.get("Action") == "dynamodb:GetItem"
]
assert share_reads == [{
    "Effect": "Allow", "Action": "dynamodb:GetItem",
    "Resource": {"Fn::GetAtt": ["AlbumsTable", "Arn"]},
}], share_reads
api = processed["Resources"]["Api"]
assert api["Type"] == "AWS::ApiGatewayV2::Api"
assert api["Properties"]["FailOnWarnings"] is True

body = api["Properties"]["Body"]
servers = body["servers"]
assert len(servers) == 1
assert servers[0]["url"] == "/"
assert servers[0]["x-amazon-apigateway-endpoint-configuration"][
    "disableExecuteApiEndpoint"
] is True
social_route = body["paths"]["/public/social/{albumType}/{albumId}"]
assert set(social_route) == {"get", "head"}
assert social_route["get"]["security"] == [{"NONE": []}]
assert social_route["head"]["security"] == [{"NONE": []}]
actual_routes = {
    (method.upper(), path)
    for path, operations in body["paths"].items()
    for method in operations
    if method.lower() in {"delete", "get", "patch", "post", "put"}
}
expected_routes = {
    ("GET", "/public/albums"),
    ("GET", "/public/albums/{albumId}"),
    ("GET", "/public/social/{albumType}/{albumId}"),
    ("GET", "/public/explore"),
    ("GET", "/public/random-photos"),
    ("GET", "/public/featured-photos"),
    ("GET", "/public/stats"),
    ("GET", "/albums"),
    ("GET", "/albums/{albumId}"),
    ("GET", "/admin/albums/{albumId}/media"),
    ("GET", "/shared/{shareCode}"),
    ("POST", "/login"),
    ("POST", "/login/challenge"),
    ("POST", "/contact"),
    ("POST", "/albums"),
    ("PUT", "/albums/{albumId}"),
    ("DELETE", "/albums/{albumId}"),
    ("POST", "/albums/{albumId}/images"),
    ("POST", "/albums/{albumId}/zip"),
    ("POST", "/shared/{shareCode}/zip"),
    ("POST", "/albums/{albumId}/delete-images"),
    ("POST", "/albums/{albumId}/original-comparison"),
    ("POST", "/shared/{shareCode}/original-comparison"),
    ("POST", "/albums/{albumId}/download-url"),
    ("POST", "/shared/{shareCode}/download-url"),
    ("PATCH", "/albums/{albumId}/images"),
    ("POST", "/upload-url"),
    ("POST", "/admin/hero/{operation}"),
    ("POST", "/users"),
    ("GET", "/users"),
    ("GET", "/admin/costs"),
    ("POST", "/analytics/events"),
    ("GET", "/admin/analytics"),
    ("GET", "/admin/drive-usage"),
    ("GET", "/admin/raw-photos"),
    ("POST", "/admin/drive-backups"),
    ("GET", "/admin/github-analytics"),
    ("GET", "/admin/site-health"),
    ("GET", "/admin/audit-log"),
    ("POST", "/admin/gallery-order"),
    ("DELETE", "/users/{email}"),
    ("PUT", "/users/{email}"),
}
assert actual_routes == expected_routes
stage = processed["Resources"]["ApiStage"]["Properties"]
assert stage["DefaultRouteSettings"]["DetailedMetricsEnabled"] is False
throttles = stage["RouteSettings"]
expected_throttles = {
    "POST /login": (20, 40),
    "POST /login/challenge": (20, 40),
    "POST /contact": (20, 40),
    "POST /albums/{albumId}/zip": (20, 40),
    "POST /shared/{shareCode}/zip": (20, 40),
    "POST /albums/{albumId}/download-url": (20, 40),
    "POST /shared/{shareCode}/download-url": (20, 40),
    "POST /albums/{albumId}/original-comparison": (20, 40),
    "POST /shared/{shareCode}/original-comparison": (20, 40),
    "POST /analytics/events": (10, 25),
    "GET /public/explore": (5, 15),
}
assert set(throttles) == set(expected_throttles)
for route, (rate, burst) in expected_throttles.items():
    assert tuple(route.split(" ", 1)) in actual_routes
    assert throttles[route] == {"ThrottlingRateLimit": rate, "ThrottlingBurstLimit": burst}
# Eight simultaneous ZIP downloaders polling every two seconds must fit the
# configured aggregate token bucket, including their simultaneous first polls.
for route in ("POST /albums/{albumId}/zip", "POST /shared/{shareCode}/zip"):
    rate, burst = expected_throttles[route]
    tokens = burst
    for elapsed in range(0, 62, 2):
        tokens = min(burst, tokens + (rate * 2 if elapsed else 0))
        assert tokens >= 8
        tokens -= 8
"""
        candidates = [sys.executable]
        sam_executable = shutil.which("sam")
        if sam_executable:
            resolved_sam = Path(sam_executable).resolve()
            try:
                with resolved_sam.open("rb") as sam_entrypoint:
                    shebang = sam_entrypoint.readline().decode("utf-8").strip()
            except (OSError, UnicodeDecodeError):
                shebang = ""
            if shebang.startswith("#!"):
                sam_python = shebang[2:]
                if Path(sam_python).is_file() and sam_python not in candidates:
                    candidates.append(sam_python)

        import_errors = []
        for python in candidates:
            result = subprocess.run(
                [python, "-c", translator_assertion, str(ROOT / "backend" / "template.yaml")],
                cwd=ROOT,
                capture_output=True,
                text=True,
            )
            if result.returncode == 0:
                return
            if "No module named 'samtranslator'" in result.stderr:
                import_errors.append(f"{python}: {result.stderr.strip()}")
                continue
            self.fail(result.stderr or result.stdout)

        self.fail(
            "AWS SAM Translator is unavailable to verify the processed OpenAPI contract:\n"
            + "\n".join(import_errors)
        )

    def test_dnssec_template_lint(self) -> None:
        subprocess.run(
            ["sam", "validate", "--lint", "--template-file", str(ROOT / "ops" / "dnssec-key-template.yaml")],
            cwd=ROOT,
            check=True,
            capture_output=True,
            text=True,
        )

    def test_handlers_exist(self) -> None:
        handlers = re.findall(r"^\s+Handler:\s+([a-zA-Z0-9_]+)\.handler\s*$", TEMPLATE, re.MULTILINE)
        self.assertGreaterEqual(len(handlers), 20)
        missing = [
            name
            for name in handlers
            if not (
                (name == "index" and (ROOT / "backend" / "preview_worker" / "index.mjs").is_file())
                or (ROOT / "backend" / "functions" / f"{name}.py").is_file()
            )
        ]
        self.assertEqual(missing, [])

    def test_anonymous_api_functions_have_reserved_concurrency(self) -> None:
        anonymous = []
        for logical_id in re.findall(r"^  ([A-Za-z][A-Za-z0-9]+Function):$", TEMPLATE, re.MULTILINE):
            block = resource_block(logical_id)
            if "Authorizer: NONE" not in block:
                continue
            anonymous.append(logical_id)
            self.assertRegex(
                block,
                r"(?m)^      ReservedConcurrentExecutions: [1-9][0-9]*$",
                f"{logical_id} exposes an anonymous route without a concurrency cost bound",
            )
        self.assertGreaterEqual(len(anonymous), 8)


class DataProtectionTests(unittest.TestCase):
    def test_album_handler_iam_matches_runtime_data_operations(self) -> None:
        create_album = resource_block("CreateAlbumFunction")
        for action in ("dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem"):
            self.assertIn(action, create_album)

        update_album = resource_block("UpdateAlbumFunction")
        self.assertIn("dynamodb:GetItem", update_album)
        # Album replacement remains forbidden; PutItem is scoped to durable
        # backup intents in the separate state table.
        album_policy = re.search(r"- Effect: Allow\n(?:(?!- Effect: Allow).)*Resource: !GetAtt AlbumsTable.Arn", update_album, re.S).group(0)
        self.assertNotIn("dynamodb:PutItem", album_policy)
        self.assertIn("Resource: !GetAtt DriveBackupStateTable.Arn", update_album)
        self.assertIn("dynamodb:UpdateItem", update_album)
        self.assertIn("GOOGLE_DRIVE_SYNC_FUNCTION_NAME: !Ref GoogleDriveBackupFunction", update_album)
        self.assertIn("Action: lambda:InvokeFunction", update_album)
        self.assertIn("Resource: !GetAtt GoogleDriveBackupFunction.Arn", update_album)

        admin_media = resource_block("GetAdminAlbumMediaFunction")
        self.assertIn("Action: s3:GetObject", admin_media)
        self.assertIn("${ImagesBucket.Arn}/albums/*", admin_media)

        create_zip = resource_block("CreateZipFunction")
        self.assertIn("Action: s3:ListBucket", create_zip)
        self.assertIn("- temp-zips/*", create_zip)
        self.assertIn("- album-zips/*", create_zip)
        self.assertIn("${ImagesBucket.Arn}/temp-zips/*", create_zip)
        self.assertIn("sqs:SendMessage", create_zip)
        self.assertNotIn("s3:PutObject", create_zip)

    def test_new_fixed_name_log_resources_do_not_orphan_on_initial_rollback(self) -> None:
        for logical_id in ("MediaAccessLogsBucket", "ApiAccessLogGroup", "ApplicationLogGroup"):
            block = resource_block(logical_id)
            self.assertIn("DeletionPolicy: RetainExceptOnCreate", block)
            self.assertIn("UpdateReplacePolicy: Retain", block)

    def test_application_audit_logs_are_centralized_retained_and_metricized(self) -> None:
        group = resource_block("ApplicationLogGroup")
        self.assertIn("RetentionInDays: !Ref ApplicationLogRetentionDays", group)
        self.assertIn("DataClassification", group)
        globals_block = TEMPLATE.split("Globals:", 1)[1].split("Resources:", 1)[0]
        self.assertIn("LogGroup: !Ref ApplicationLogGroup", globals_block)
        self.assertIn("APPLICATION_STAGE: !Ref Stage", globals_block)
        self.assertIn("RELEASE_SHA: !Ref ReleaseSha", globals_block)
        for logical_id in (
            "AuditDeniedMetricFilter",
            "AuditFailureMetricFilter",
            "LoginDeniedMetricFilter",
            "ApiAuthorizationDeniedMetricFilter",
        ):
            self.assertIn("AWS::Logs::MetricFilter", resource_block(logical_id))
        for logical_id in ("AuditFailureAlarm", "LoginDeniedAlarm", "ApiAuthorizationDeniedAlarm"):
            self.assertNotIn(f"  {logical_id}:", TEMPLATE)

    def test_api_access_log_destination_uses_exact_log_group_arn(self) -> None:
        api = resource_block("Api")
        expected = (
            "DestinationArn: !Sub "
            "'arn:${AWS::Partition}:logs:${AWS::Region}:${AWS::AccountId}:"
            "log-group:${ApiAccessLogGroup}'"
        )
        self.assertIn(expected, api)
        self.assertNotIn("DestinationArn: !GetAtt ApiAccessLogGroup.Arn", api)
        self.assertNotRegex(api, r"DestinationArn:.*:\*['\"]?$")

    def test_album_table_is_recoverable_and_protected(self) -> None:
        block = resource_block("AlbumsTable")
        for expected in (
            "DeletionPolicy: Retain",
            "UpdateReplacePolicy: Retain",
            "DeletionProtectionEnabled: true",
            "PointInTimeRecoveryEnabled: true",
        ):
            self.assertIn(expected, block)
        self.assertNotRegex(block, r"(?m)^\s+SSESpecification:")

    def test_gallery_order_is_retained_recoverable_and_least_privilege(self) -> None:
        table = resource_block("GallerySettingsTable")
        update = resource_block("UpdateGalleryOrderFunction")
        for expected in (
            "DeletionPolicy: Retain",
            "UpdateReplacePolicy: Retain",
            "DeletionProtectionEnabled: true",
            "PointInTimeRecoveryEnabled: true",
            "DataClassification",
            "PortfolioConfiguration",
        ):
            self.assertIn(expected, table)
        self.assertNotRegex(table, r"(?m)^\s+SSESpecification:")
        self.assertIn("Path: /admin/gallery-order", update)
        self.assertIn("Method: POST", update)
        self.assertIn("Action: dynamodb:BatchGetItem", update)
        self.assertIn("Action: dynamodb:UpdateItem", update)
        for forbidden in (
            "dynamodb:Scan",
            "dynamodb:Query",
            "dynamodb:PutItem",
            "dynamodb:DeleteItem",
            "dynamodb:*",
        ):
            self.assertNotIn(forbidden, update)
        self.assertIn("Resource: !GetAtt AlbumsTable.Arn", update)
        self.assertIn("Resource: !GetAtt GallerySettingsTable.Arn", update)
        self.assertIn("SOURCES_UpdateGalleryOrderFunction :=", MAKEFILE)

        for logical_id in ("GetPublicAlbumsFunction", "GetAlbumsFunction"):
            block = resource_block(logical_id)
            self.assertIn("GALLERY_SETTINGS_TABLE: !Ref GallerySettingsTable", block)
            self.assertIn("TableName: !Ref GallerySettingsTable", block)

    def test_rate_limit_security_telemetry_has_point_in_time_recovery(self) -> None:
        block = resource_block("RateLimitTable")
        self.assertIn("DeletionPolicy: Retain", block)
        self.assertIn("UpdateReplacePolicy: Retain", block)
        self.assertIn("DeletionProtectionEnabled: true", block)
        self.assertIn("PointInTimeRecoverySpecification:", block)
        self.assertIn("PointInTimeRecoveryEnabled: true", block)
        self.assertIn("TimeToLiveSpecification:", block)
        self.assertIn("DataClassification", block)

    def test_cost_report_is_daily_cached_admin_only_and_least_privilege(self) -> None:
        table = resource_block("CostReportCacheTable")
        function = resource_block("GetCostReportFunction")
        for expected in (
            "DeletionPolicy: Retain",
            "UpdateReplacePolicy: Retain",
            "DeletionProtectionEnabled: true",
            "PointInTimeRecoveryEnabled: true",
            "DataClassification",
            "AccountBillingMetadata",
        ):
            self.assertIn(expected, table)
        self.assertIn("Path: /admin/costs", function)
        self.assertIn("Method: GET", function)
        self.assertIn("ce:GetCostAndUsage", function)
        self.assertNotIn("ce:GetCostForecast", function)
        self.assertNotIn("ce:*", function)
        for action in ("dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem"):
            self.assertIn(action, function)
        for forbidden in ("dynamodb:Scan", "dynamodb:Query", "budgets:", "aws-portal:", "billing:"):
            self.assertNotIn(forbidden, function)
        self.assertIn("Resource: !GetAtt CostReportCacheTable.Arn", function)
        self.assertIn("SOURCES_GetCostReportFunction :=", MAKEFILE)

    def test_analytics_is_aggregate_expiring_and_least_privilege(self) -> None:
        table = resource_block("AnalyticsTable")
        ingest = resource_block("AnalyticsIngestFunction")
        report = resource_block("GetAnalyticsReportFunction")
        for expected in (
            "DeletionPolicy: Retain",
            "UpdateReplacePolicy: Retain",
            "DeletionProtectionEnabled: true",
            "PointInTimeRecoveryEnabled: true",
            "TimeToLiveSpecification:",
            "AnonymousAggregateTelemetry",
        ):
            self.assertIn(expected, table)
        self.assertIn("Path: /analytics/events", ingest)
        self.assertIn("Authorizer: NONE", ingest)
        self.assertIn("Action: dynamodb:UpdateItem", ingest)
        self.assertIn("Action: dynamodb:GetItem", ingest)
        self.assertIn("RATE_LIMIT_TABLE: !Ref RateLimitTable", ingest)
        self.assertIn("RATE_LIMIT_HASH_PARAMETER:", ingest)
        self.assertNotIn("dynamodb:Scan", ingest)
        self.assertIn("Path: /admin/analytics", report)
        self.assertIn("Action: dynamodb:Query", report)
        self.assertIn("Action: dynamodb:BatchGetItem", report)
        self.assertIn("SOURCES_AnalyticsIngestFunction :=", MAKEFILE)
        self.assertIn("SOURCES_GetAnalyticsReportFunction :=", MAKEFILE)

    def test_drive_usage_is_daily_cached_admin_only_and_least_privilege(self) -> None:
        table = resource_block("DriveUsageCacheTable")
        function = resource_block("GetGoogleDriveUsageFunction")
        refresh = resource_block("RefreshGoogleDriveUsageFunction")
        for expected in (
            "DeletionPolicy: Retain",
            "UpdateReplacePolicy: Retain",
            "DeletionProtectionEnabled: true",
            "PointInTimeRecoveryEnabled: true",
            "DataClassification",
            "AccountStorageMetadata",
        ):
            self.assertIn(expected, table)
        self.assertIn("Path: /admin/drive-usage", function)
        self.assertIn("Method: GET", function)
        self.assertIn("Timeout: 300", refresh)
        self.assertIn("MemorySize: 512", refresh)
        self.assertIn("Type: Schedule", refresh)
        self.assertIn("Schedule: cron(15 9 * * ? *)", refresh)
        self.assertIn("MaximumRetryAttempts: 2", refresh)
        self.assertIn("GOOGLE_DRIVE_FOLDER_ID: !Ref GoogleDriveFolderId", function)
        self.assertIn("GOOGLE_OAUTH_PARAMETER: !Ref GoogleOAuthSecretArn", function)
        for action in ("dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem"):
            self.assertIn(action, function)
        for forbidden in ("dynamodb:Scan", "dynamodb:Query", "secretsmanager:", "kms:*"):
            self.assertNotIn(forbidden, function)
        self.assertIn("Resource: !GetAtt DriveUsageCacheTable.Arn", function)
        self.assertIn("Action: ssm:GetParameter", function)
        self.assertIn("SOURCES_GetGoogleDriveUsageFunction :=", MAKEFILE)
        self.assertIn("DEPS_GetGoogleDriveUsageFunction := google-auth==", MAKEFILE)
        self.assertIn("SOURCES_RefreshGoogleDriveUsageFunction :=", MAKEFILE)
        self.assertIn("DEPS_RefreshGoogleDriveUsageFunction := google-auth==", MAKEFILE)

    def test_raw_photo_viewer_is_admin_only_read_only_and_stores_nothing(self) -> None:
        function = resource_block("GetRawPhotosFunction")
        self.assertIn("Handler: admin_raw_photos.handler", function)
        self.assertIn("Path: /admin/raw-photos", function)
        self.assertIn("Method: GET", function)
        self.assertNotIn("Authorizer: NONE", function)
        self.assertIn("GOOGLE_OAUTH_PARAMETER: !Ref GoogleOAuthSecretArn", function)
        self.assertIn("Action: ssm:GetParameter", function)
        for forbidden in ("dynamodb:", "s3:", "sqs:", "lambda:", "secretsmanager:", "ssm:PutParameter", "kms:*", "Resource: '*'"):
            self.assertNotIn(forbidden, function)
        self.assertIn("SOURCES_GetRawPhotosFunction :=", MAKEFILE)
        self.assertIn("DEPS_GetRawPhotosFunction := google-auth==", MAKEFILE)
        source = (ROOT / "backend" / "functions" / "original_drive.py").read_text(encoding="utf-8")
        self.assertIn('READ_ONLY_SCOPES = ("https://www.googleapis.com/auth/drive.readonly",)', source)
        self.assertNotRegex(source, r'method="(?!GET)')

    def test_github_analytics_is_hourly_cached_admin_only_and_least_privilege(self) -> None:
        table = resource_block("GitHubAnalyticsCacheTable")
        function = resource_block("GetGitHubAnalyticsFunction")
        refresh = resource_block("RefreshGitHubAnalyticsFunction")
        for expected in (
            "DeletionPolicy: Retain",
            "UpdateReplacePolicy: Retain",
            "DeletionProtectionEnabled: true",
            "PointInTimeRecoveryEnabled: true",
            "PublicRepositoryMetadata",
        ):
            self.assertIn(expected, table)
        self.assertIn("Path: /admin/github-analytics", function)
        self.assertIn("Method: GET", function)
        self.assertIn("Action: dynamodb:GetItem", function)
        self.assertNotIn("dynamodb:PutItem", function)
        self.assertNotIn("secretsmanager:", function)
        self.assertNotIn("ssm:", function)
        self.assertIn("Timeout: 300", refresh)
        self.assertIn("MemorySize: 512", refresh)
        self.assertIn("Schedule: cron(20 * * * ? *)", refresh)
        self.assertIn("MaximumRetryAttempts: 2", refresh)
        self.assertIn("dynamodb:GetItem", refresh)
        self.assertIn("dynamodb:PutItem", refresh)
        self.assertNotIn("dynamodb:Scan", refresh)
        self.assertNotIn("GITHUB_TOKEN", refresh)
        self.assertIn("SOURCES_GetGitHubAnalyticsFunction :=", MAKEFILE)
        self.assertIn("SOURCES_RefreshGitHubAnalyticsFunction :=", MAKEFILE)

    def test_admin_observability_is_scoped_and_least_privilege(self) -> None:
        health = resource_block("GetSiteHealthFunction")
        audit = resource_block("GetAuditLogFunction")

        self.assertIn("Path: /admin/site-health", health)
        self.assertIn("Action: cloudformation:DescribeStacks", health)
        self.assertIn("Resource: !Ref AWS::StackId", health)
        self.assertIn("                - cloudwatch:DescribeAlarms\n                - cloudwatch:GetMetricData\n", health)
        self.assertNotIn("cloudwatch:*", health)
        self.assertNotIn("config:", health)

        self.assertIn("Path: /admin/audit-log", audit)
        self.assertIn("APPLICATION_LOG_GROUP: !Ref ApplicationLogGroup", audit)
        self.assertIn("Action: logs:StartQuery", audit)
        self.assertIn("- !GetAtt ApplicationLogGroup.Arn", audit)
        self.assertIn(
            "arn:${AWS::Partition}:logs:${AWS::Region}:${AWS::AccountId}:log-group:${ApplicationLogGroup}'",
            audit,
        )
        self.assertIn("Action: logs:GetQueryResults", audit)
        self.assertNotIn("logs:*", audit)

        self.assertIn("SOURCES_GetSiteHealthFunction :=", MAKEFILE)
        self.assertIn("SOURCES_GetAuditLogFunction :=", MAKEFILE)

    def test_existing_tables_do_not_toggle_dynamodb_encryption_mode(self) -> None:
        # DynamoDB always encrypts tables at rest. Explicitly adding/removing an
        # AWS-owned-key SSESpecification on these existing resources needlessly
        # consumes the service's guarded encryption-mode update quota.
        for logical_id in ("AlbumsTable", "GallerySettingsTable", "RateLimitTable", "CostReportCacheTable", "DriveUsageCacheTable", "GitHubAnalyticsCacheTable"):
            self.assertNotRegex(resource_block(logical_id), r"(?m)^\s+SSESpecification:")

    def test_media_bucket_is_private_versioned_and_tls_only(self) -> None:
        bucket = resource_block("ImagesBucket")
        policy = resource_block("ImagesBucketPolicy")
        self.assertIn("Status: Enabled", bucket)
        self.assertIn("BucketOwnerEnforced", bucket)
        self.assertEqual(bucket.count("BlockPublic"), 2)
        self.assertIn("RestrictPublicBuckets: true", bucket)
        self.assertIn("DenyInsecureTransport", policy)
        self.assertIn("aws:SecureTransport: false", policy)
        self.assertIn("AWS:SourceArn", policy)

    def test_media_boundary_can_deny_private_and_temporary_objects(self) -> None:
        policy = resource_block("ImagesBucketPolicy")
        # Only the site distribution reads the bucket. Public media goes through
        # the access point, which denies anything not tagged public; signed
        # private reads never include temporary ZIPs.
        self.assertIn("DenyNonPublicObjectsThroughPublicMediaAccessPoint", policy)
        self.assertNotIn("${ImagesCloudFront}", policy)
        private = policy.split("Sid: AllowFrontendDistributionPrivateMediaReads", 1)[1].split("- Sid:", 1)[0]
        self.assertNotIn("temp-zips", private)
        self.assertIn("s3:ExistingObjectTag/visibility", policy)
        self.assertIn("StringNotEquals:", policy)
        self.assertIn("s3:ExistingObjectTag/visibility: public", policy)
        # The deny is unconditional now that the rollout switch is retired.
        self.assertNotIn("EnforcePrivateMediaDeny", policy)

    def test_destructive_handlers_can_remove_noncurrent_versions(self) -> None:
        for logical_id in ("DeleteAlbumFunction", "DeleteImagesFunction", "DeleteUserFunction"):
            block = resource_block(logical_id)
            self.assertIn("s3:ListBucketVersions", block)
            self.assertIn("s3:DeleteObjectVersion", block)

    def test_protected_media_signers_have_get_object_and_exact_range_cors(self) -> None:
        for logical_id in (
            "GetAlbumsFunction", "GetAlbumFunction", "GetSharedAlbumFunction", "UpdateAlbumFunction",
            "DeleteImagesFunction",
        ):
            self.assertIn("s3:GetObject", resource_block(logical_id))
        # S3 answers GetObjectAttributes only to a role that may read the object.
        self.assertRegex(resource_block("GetUploadUrlFunction"), r"- s3:GetObject\n")
        bucket = resource_block("ImagesBucket")
        self.assertIn("AllowedOrigins:\n              - !Ref FrontendUrl", bucket)
        self.assertIn(
            "AllowedHeaders:\n              - Content-Type\n              - Range\n              - x-amz-tagging",
            bucket,
        )

    def test_admin_hero_upload_queues_responsive_publication_with_least_privilege(self) -> None:
        function = resource_block("HeroCoverFunction")
        worker = resource_block("PreviewWorkerFunction")
        policy = resource_block("ImagesBucketPolicy")
        self.assertIn("Path: /admin/hero/{operation}", function)
        self.assertIn("ReservedConcurrentExecutions: 2", function)
        self.assertIn("${ImagesBucket.Arn}/temp-zips/hero-pending", function)
        self.assertIn("Action: sqs:SendMessage", function)
        self.assertNotIn("${ImagesBucket.Arn}/site/hero/home", function)
        self.assertNotIn("GoogleDriveBackupFunction", function)
        self.assertNotIn("albums/*", function)
        self.assertNotIn("cloudfront:CreateInvalidation", function)
        self.assertIn("${ImagesBucket.Arn}/site/hero/original", worker)
        self.assertIn("${ImagesBucket.Arn}/site/hero/versions/v1/*", worker)
        self.assertIn("${ImagesBucket.Arn}/site/hero/current/*", worker)
        self.assertIn("cloudfront:CreateInvalidation", worker)
        # Hero media is served by the site distribution under /media.
        self.assertIn("distribution/EIOCCNR8XGQ1B", worker)
        self.assertNotIn("ImagesCloudFront", worker)
        self.assertNotIn("temp-zips", policy.split("Sid: AllowFrontendPublicMediaAccessPoint", 1)[1].split("- Sid:", 1)[0])

    def test_abandoned_pending_uploads_expire_after_recovery_window(self) -> None:
        bucket = resource_block("ImagesBucket")
        self.assertIn("Id: ExpireAbandonedPendingUploads", bucket)
        self.assertIn("Value: pending", bucket)
        self.assertIn("ExpirationInDays: 7", bucket)
        pending_rule = bucket.split("Id: ExpireAbandonedPendingUploads", 1)[1].split(
            "Id: AbortAbandonedAlbumMultipartUploads", 1
        )[0]
        self.assertNotIn("\n            AbortIncompleteMultipartUpload:", pending_rule)
        self.assertIn("Id: AbortAbandonedAlbumMultipartUploads", bucket)
        self.assertIn("DaysAfterInitiation: 1", bucket)


class BrowserBoundaryTests(unittest.TestCase):
    def test_immutable_behavior_preserves_required_cloudfront_fields(self) -> None:
        default = {
            "TargetOriginId": "origin",
            "FieldLevelEncryptionId": "",
            "TrustedSigners": {"Enabled": False, "Quantity": 0},
            "TrustedKeyGroups": {"Enabled": False, "Quantity": 0},
            "FunctionAssociations": {"Quantity": 0},
            "LambdaFunctionAssociations": {"Quantity": 0},
            "ForwardedValues": {"QueryString": False},
        }
        behavior = cloudfront_frontend.cache_behavior(
            default, "assets/*", "headers-policy", BASELINE
        )
        self.assertEqual(behavior["FieldLevelEncryptionId"], "")
        self.assertIn("TrustedSigners", behavior)
        self.assertIn("TrustedKeyGroups", behavior)
        self.assertIn("FunctionAssociations", behavior)
        self.assertIn("LambdaFunctionAssociations", behavior)
        self.assertNotIn("ForwardedValues", behavior)

    def test_cors_is_exact_and_not_wildcarded(self) -> None:
        self.assertNotRegex(TEMPLATE, r"Allow(?:ed)?Origins?:\s*\[?['\"]?\*")
        self.assertNotIn("AllowedHeaders: ['*']", TEMPLATE)
        self.assertGreaterEqual(TEMPLATE.count("- !Ref FrontendUrl"), 2)
        api = resource_block("Api")
        self.assertIn("AllowOrigins:\n          - !Ref FrontendUrl", api)

    def test_frontend_security_policy_has_strict_script_sources(self) -> None:
        csp = BASELINE["content_security_policy_template"]
        script_directive = next(part for part in csp.split(";") if part.strip().startswith("script-src"))
        self.assertNotIn("'unsafe-inline'", script_directive)
        self.assertNotIn("'unsafe-eval'", script_directive)
        self.assertIn("frame-ancestors 'none'", csp)
        self.assertIn("object-src 'none'", csp)
        self.assertEqual(BASELINE["html_cache_control"], "no-cache, max-age=0, must-revalidate")
        self.assertIn("immutable", BASELINE["immutable_cache_control"])
        self.assertEqual(
            BASELINE["cache_policies"]["html"],
            "4135ea2d-6df8-44a3-9df3-4b5a84be39ad",
        )

    def test_raw_photo_thumbnails_are_the_only_google_image_origin(self) -> None:
        directives = {
            tokens[0]: tokens[1:]
            for part in BASELINE["content_security_policy_template"].split(";")
            if (tokens := part.split())
        }
        google = {
            directive: [source for source in sources if "google" in source and "gstatic" not in source]
            for directive, sources in directives.items()
        }
        # The admin raw photo viewer loads Drive's resized thumbnails as plain
        # images only; Google may not be fetched, scripted, or framed.
        self.assertEqual({key: value for key, value in google.items() if value}, {"img-src": ["https://lh3.googleusercontent.com"]})

    def test_frontend_policy_renders_exact_s3_presigned_origins(self) -> None:
        csp = cloudfront_frontend.render_csp(
            BASELINE,
            media_domain="media.example.test",
            api_id="api-id",
            region="region-1",
            bucket="private-media",
        )
        self.assertIn("https://private-media.s3.amazonaws.com", csp)
        self.assertIn("https://private-media.s3.region-1.amazonaws.com", csp)
        self.assertNotIn("https://*.s3", csp)
        self.assertNotIn("{s3_origins}", csp)

    def test_cloudfront_apply_is_guarded(self) -> None:
        script = (ROOT / "ops" / "cloudfront_frontend.py").read_text(encoding="utf-8")
        for guard in ("--expected-etag", "--expected-account-id", "--apply"):
            self.assertIn(guard, script)
        self.assertIn('"ViewerProtocolPolicy": "redirect-to-https"', script)
        self.assertIn('"Compress": True', script)
        self.assertIn('desired_distribution["HttpVersion"] = "http2and3"', script)
        self.assertIn('desired_distribution["IsIPV6Enabled"] = True', script)
        main_source = script.split("def main() -> int:", 1)[1]
        self.assertLess(
            main_source.index("validate_apply_guards("),
            main_source.index("redirect_arn, redirect_action = ensure_www_redirect_function("),
        )

    def test_cloudfront_mutations_reject_stale_or_wrong_account_guards(self) -> None:
        with self.assertRaises(SystemExit):
            cloudfront_frontend.validate_apply_guards(
                apply=True,
                expected_etag="stale",
                current_etag="current",
                expected_account="account",
                account="account",
            )
        with self.assertRaises(SystemExit):
            cloudfront_frontend.validate_apply_guards(
                apply=True,
                expected_etag="current",
                current_etag="current",
                expected_account="wrong",
                account="account",
            )

    def test_www_redirect_source_and_association_guards(self) -> None:
        source = (ROOT / "ops" / "cloudfront_www_redirect.js").read_text(encoding="utf-8")
        self.assertIn("host === '__WWW_HOST__'", source)
        self.assertIn("https://__APEX_HOST__", source)
        self.assertIn("request.uri + suffix", source)
        self.assertIn("request.uri === '/api'", source)
        self.assertIn("request.uri.indexOf('/api/') === 0", source)
        self.assertIn("request.uri = '/index.html'", source)
        self.assertIn(
            ':function/{redirect_name}',
            (ROOT / "ops" / "dns_hardening.py").read_text(encoding="utf-8"),
        )
        self.assertTrue(cloudfront_frontend.certificate_covers("www.example.test", ["*.example.test"]))
        cloudfront_frontend.assert_no_foreign_viewer_request_function(
            {
                "DefaultCacheBehavior": {
                    "FunctionAssociations": {
                        "Items": [{
                            "EventType": "viewer-request",
                            "FunctionARN": "arn:aws:cloudfront::123:function/managed",
                        }, {
                            "EventType": "viewer-response",
                            "FunctionARN": "arn:aws:cloudfront::123:function/unrelated",
                        }]
                    }
                }
            },
            "managed",
        )
        with self.assertRaises(RuntimeError):
            cloudfront_frontend.assert_no_foreign_viewer_request_function(
                {
                    "DefaultCacheBehavior": {
                        "FunctionAssociations": {
                            "Items": [
                                {
                                    "EventType": "viewer-request",
                                    "FunctionARN": "arn:function/foreign",
                                }
                            ]
                        }
                    }
                },
                "managed",
            )

    def test_homepage_and_album_social_metadata_are_server_visible(self) -> None:
        index = (ROOT / "index.html").read_text(encoding="utf-8")
        for marker in (
            'property="og:title"',
            'property="og:description"',
            'property="og:image"',
            'name="twitter:card" content="summary_large_image"',
            '/site/hero/current/hero.jpg',
        ):
            self.assertIn(marker, index)
        template = (ROOT / "backend" / "template.yaml").read_text(encoding="utf-8")
        self.assertIn("Path: /public/social/{albumType}/{albumId}", template)
        baseline = json.loads(
            (ROOT / "ops" / "frontend_cloudfront_baseline.json").read_text(encoding="utf-8")
        )
        self.assertEqual(
            baseline["api_front_door"]["social_path_patterns"],
            ["album/*", "video/*"],
        )

    def test_homepage_supports_edge_to_edge_ios_safe_areas(self) -> None:
        index = (ROOT / "index.html").read_text(encoding="utf-8")
        self.assertIn(
            'content="width=device-width, initial-scale=1.0, viewport-fit=cover"',
            index,
        )

    def test_edge_social_router_maps_only_album_documents_and_preserves_www(self) -> None:
        node = shutil.which("node")
        if not node:
            self.skipTest("node is required to execute the CloudFront Function regression")
        source = (ROOT / "ops" / "cloudfront_social_router.js").read_text(encoding="utf-8")
        source = source.replace("__APEX_HOST__", "example.test").replace(
            "__WWW_HOST__", "www.example.test"
        )
        album_id = "11111111-1111-4111-8111-111111111111"
        requests = [
            {"method": "GET", "uri": f"/album/{album_id}", "headers": {"host": {"value": "example.test"}}, "querystring": {}},
            {"method": "HEAD", "uri": f"/video/{album_id}/", "headers": {"host": {"value": "example.test"}}, "querystring": {}},
            {"method": "GET", "uri": "/album/Not%20A%20Slug", "headers": {"host": {"value": "example.test"}}, "querystring": {}},
            {"method": "GET", "uri": f"/album/{album_id}", "headers": {"host": {"value": "www.example.test"}}, "querystring": {"view": {"value": "grid"}}},
            {"method": "GET", "uri": "/album/prague-2026", "headers": {"host": {"value": "example.test"}}, "querystring": {}},
            {"method": "GET", "uri": "/video/reel/", "headers": {"host": {"value": "example.test"}}, "querystring": {}},
            {"method": "GET", "uri": "/album/Prague", "headers": {"host": {"value": "example.test"}}, "querystring": {}},
            {"method": "GET", "uri": "/album/" + "a" * 81, "headers": {"host": {"value": "example.test"}}, "querystring": {}},
            {"method": "GET", "uri": "/album/prague/extra", "headers": {"host": {"value": "example.test"}}, "querystring": {}},
        ]
        runner = source + "\nprocess.stdout.write(JSON.stringify(" + json.dumps(requests) + ".map(function(request) { return handler({request: request}); })));"
        results = json.loads(subprocess.run(
            [node, "-e", runner], check=True, text=True, capture_output=True
        ).stdout)
        self.assertEqual(results[0]["uri"], f"/api/public/social/album/{album_id}")
        self.assertEqual(results[1]["uri"], f"/api/public/social/video/{album_id}")
        self.assertEqual(results[2]["uri"], "/api/public/social/album/invalid")
        self.assertEqual(
            results[3]["headers"]["location"]["value"],
            f"https://example.test/album/{album_id}?view=grid",
        )
        self.assertEqual(results[4]["uri"], "/api/public/social/album/prague-2026")
        self.assertEqual(results[5]["uri"], "/api/public/social/video/reel")
        for result in results[6:]:
            self.assertEqual(result["uri"], "/api/public/social/album/invalid")

    def test_edge_request_router_preserves_api_and_rewrites_only_spa_navigation(self) -> None:
        node = shutil.which("node")
        if not node:
            self.skipTest("node is required to execute the CloudFront Function regression")
        source = (ROOT / "ops" / "cloudfront_www_redirect.js").read_text(encoding="utf-8")
        source = source.replace("__APEX_HOST__", "example.test").replace(
            "__WWW_HOST__", "www.example.test"
        )
        requests = [
            {
                "method": "GET",
                "uri": "/album/Public%20Id",
                "headers": {"host": {"value": "example.test"}},
                "querystring": {},
            },
            {
                "method": "GET",
                "uri": "/album/11111111-1111-4111-8111-111111111111",
                "headers": {"host": {"value": "example.test"}},
                "querystring": {},
            },
            {
                "method": "GET",
                "uri": "/api/definitely-not-a-route",
                "headers": {"host": {"value": "example.test"}},
                "querystring": {},
            },
            {
                "method": "GET",
                "uri": "/api",
                "headers": {"host": {"value": "example.test"}},
                "querystring": {},
            },
            {
                "method": "GET",
                "uri": "/assets/app.js",
                "headers": {"host": {"value": "example.test"}},
                "querystring": {},
            },
            {
                "method": "POST",
                "uri": "/contact",
                "headers": {"host": {"value": "example.test"}},
                "querystring": {},
            },
            {
                "method": "GET",
                "uri": "/album/public-id",
                "headers": {"host": {"value": "www.example.test"}},
                "querystring": {
                    "view": {"value": "grid"},
                    "label": {"value": "golden%20hour"},
                },
            },
            {
                "method": "GET",
                "uri": "/video/prague-2026/",
                "headers": {"host": {"value": "example.test"}},
                "querystring": {},
            },
        ]
        runner = source + "\nprocess.stdout.write(JSON.stringify(" + json.dumps(requests) + ".map(function(request) { return handler({request: request}); })));"
        completed = subprocess.run(
            [node, "-e", runner], check=True, text=True, capture_output=True
        )
        results = json.loads(completed.stdout)
        self.assertEqual(results[0]["uri"], "/api/public/social/album/invalid")
        self.assertEqual(
            results[1]["uri"],
            "/api/public/social/album/11111111-1111-4111-8111-111111111111",
        )
        self.assertEqual(results[2]["uri"], "/api/definitely-not-a-route")
        self.assertEqual(results[3]["uri"], "/api")
        self.assertEqual(results[4]["uri"], "/assets/app.js")
        self.assertEqual(results[5]["uri"], "/contact")
        self.assertEqual(results[6]["statusCode"], 301)
        self.assertEqual(
            results[6]["headers"]["location"]["value"],
            "https://example.test/album/public-id?view=grid&label=golden%20hour",
        )
        self.assertEqual(results[7]["uri"], "/api/public/social/video/prague-2026")


PRIVATE_MEDIA_SIGNERS = (
    "GetAlbumFunction",
    "GetSharedAlbumFunction",
    "GetAdminAlbumMediaFunction",
    "AddImagesFunction",
    "UpdateImageFunction",
)
# Functions that sign single-object download URLs (originals and album ZIPs).
SIGNED_DOWNLOAD_SIGNERS = (
    "GetDownloadUrlFunction",
    "CreateZipFunction",
)


class PrivateMediaEdgeTests(unittest.TestCase):
    def test_signed_cookie_edge_resources_exist_and_trust_only_the_stack_key(self) -> None:
        for logical_id, resource_type in (
            ("PrivateMediaPublicKey", "AWS::CloudFront::PublicKey"),
            ("PrivateMediaKeyGroup", "AWS::CloudFront::KeyGroup"),
            ("PrivateMediaOriginAccessControl", "AWS::CloudFront::OriginAccessControl"),
            ("PrivateMediaCachePolicy", "AWS::CloudFront::CachePolicy"),
            ("PrivateMediaResponseHeadersPolicy", "AWS::CloudFront::ResponseHeadersPolicy"),
            ("PrivateMediaRewriteFunction", "AWS::CloudFront::Function"),
        ):
            with self.subTest(logical_id=logical_id):
                self.assertIn(f"Type: {resource_type}\n", resource_block(logical_id))
        public_key = resource_block("PrivateMediaPublicKey")
        self.assertIn("-----BEGIN PUBLIC KEY-----", public_key)
        self.assertNotIn("PRIVATE KEY", public_key)
        self.assertIn("CallerReference: !Sub 'ian-photography-private-media-2026-09-${Stage}'", public_key)
        group = resource_block("PrivateMediaKeyGroup")
        self.assertIn("Items:\n          - !Ref PrivateMediaPublicKey\n", group)
        self.assertEqual(group.count("- !Ref"), 1)
        oac = resource_block("PrivateMediaOriginAccessControl")
        for expected in ("OriginAccessControlOriginType: s3", "SigningBehavior: always", "SigningProtocol: sigv4"):
            self.assertIn(expected, oac)

    def test_private_media_cache_and_headers_never_key_on_viewer_input(self) -> None:
        cache = resource_block("PrivateMediaCachePolicy")
        for expected in (
            "DefaultTTL: 86400", "MaxTTL: 31536000", "MinTTL: 0",
            "CookieBehavior: none", "HeaderBehavior: none", "QueryStringBehavior: none",
            "EnableAcceptEncodingBrotli: false", "EnableAcceptEncodingGzip: false",
        ):
            self.assertIn(expected, cache)
        headers = resource_block("PrivateMediaResponseHeadersPolicy")
        self.assertNotIn("CorsConfig", headers)
        # Browsers may reuse protected bytes only for the signed-cookie TTL.
        self.assertIn("Value: private, max-age=600, must-revalidate\n              Override: true", headers)
        self.assertNotIn("max-age=86400", headers)
        self.assertIn("FrameOption: DENY", headers)

    def test_frontend_distribution_reads_only_album_objects(self) -> None:
        policy = resource_block("ImagesBucketPolicy")
        statement = re.search(
            r"(?ms)- Sid: AllowFrontendDistributionPrivateMediaReads\n(?P<body>.*?)(?=\n          - |\n\n)",
            policy,
        )
        self.assertIsNotNone(statement)
        body = statement.group("body")
        self.assertIn("Effect: Allow", body)
        self.assertIn("Service: cloudfront.amazonaws.com", body)
        self.assertIn("Action: s3:GetObject\n", body)
        # Album ZIPs are reachable only through exact single-object signed
        # URLs (the behavior trusts only PrivateMediaKeyGroup); temporary ZIP
        # state and every other namespace stay unreadable.
        self.assertIn(
            "Resource:\n              - !Sub '${ImagesBucket.Arn}/albums/*'\n"
            "              - !Sub '${ImagesBucket.Arn}/album-zips/*'\n            Condition:",
            body,
        )
        self.assertNotIn("temp-zips", body)
        self.assertEqual(body.count("${ImagesBucket.Arn}/"), 2)
        self.assertIn(
            "AWS:SourceArn: !Sub 'arn:${AWS::Partition}:cloudfront::${AWS::AccountId}:distribution/EIOCCNR8XGQ1B'",
            body,
        )
        public = policy.split("          - Sid: AllowFrontendPublicMediaAccessPoint", 1)[1]
        public, deny = public.split("          - Sid: DenyNonPublicObjectsThroughPublicMediaAccessPoint", 1)
        deny = deny.split("          - Sid:", 1)[0]
        self.assertIn("distribution/EIOCCNR8XGQ1B", public)
        self.assertIn("s3:DataAccessPointArn:", public)
        self.assertIn("s3:ExistingObjectTag/visibility: public", public)
        self.assertNotIn("/temp-zips/", public)
        self.assertNotIn("/album-zips/", public)
        self.assertIn("Effect: Deny", deny)
        self.assertIn("s3:DataAccessPointArn:", deny)
        self.assertIn("StringNotEquals:\n                s3:ExistingObjectTag/visibility: public", deny)
        self.assertEqual(policy.count("distribution/EIOCCNR8XGQ1B"), 2)

    def test_cookie_signers_are_enabled_with_exact_key_parameter_access(self) -> None:
        # Delivery was switched on 2026-09-30 once the frontend private-media/*
        # behavior was bound and verified; 'false' is the documented rollback.
        parameter_arn = (
            "Resource: !Sub 'arn:${AWS::Partition}:ssm:${AWS::Region}:${AWS::AccountId}"
            ":parameter/ian-website/${Stage}/private-media-signing-key'"
        )
        for logical_id in PRIVATE_MEDIA_SIGNERS:
            with self.subTest(function=logical_id):
                block = resource_block(logical_id)
                self.assertIn("PRIVATE_MEDIA_DELIVERY: 'true'\n", block)
                self.assertIn("PRIVATE_MEDIA_BASE_URL: !Sub '${FrontendUrl}/private-media'", block)
                self.assertIn("PRIVATE_MEDIA_KEY_PAIR_ID: !Ref PrivateMediaPublicKey", block)
                self.assertIn(
                    "PRIVATE_MEDIA_SIGNING_KEY_PARAMETER: !Sub '/ian-website/${Stage}/private-media-signing-key'",
                    block,
                )
                self.assertIn(f"Action: ssm:GetParameter\n              {parameter_arn}", block)
                self.assertIn(f"SOURCES_{logical_id} := ", MAKEFILE)
                sources = re.search(rf"(?m)^SOURCES_{logical_id} := (.+)$", MAKEFILE).group(1).split()
                self.assertIn("media_signing.py", sources)
                deps = re.search(rf"(?m)^DEPS_{logical_id} := (.+)$", MAKEFILE).group(1).split()
                self.assertIn("cryptography==50.0.0", deps)
        self.assertEqual(
            TEMPLATE.count("private-media-signing-key'"),
            2 * (len(PRIVATE_MEDIA_SIGNERS) + len(SIGNED_DOWNLOAD_SIGNERS)),
        )
        self.assertEqual(TEMPLATE.count("PRIVATE_MEDIA_DELIVERY:"), len(PRIVATE_MEDIA_SIGNERS))

    def test_download_signers_issue_signed_urls_with_exact_key_parameter_access(self) -> None:
        parameter_arn = (
            "Resource: !Sub 'arn:${AWS::Partition}:ssm:${AWS::Region}:${AWS::AccountId}"
            ":parameter/ian-website/${Stage}/private-media-signing-key'"
        )
        for logical_id in SIGNED_DOWNLOAD_SIGNERS:
            with self.subTest(function=logical_id):
                block = resource_block(logical_id)
                self.assertIn("SIGNED_DOWNLOAD_DELIVERY: 'true'\n", block)
                self.assertNotIn("PRIVATE_MEDIA_DELIVERY", block)
                self.assertIn("PRIVATE_MEDIA_BASE_URL: !Sub '${FrontendUrl}/private-media'", block)
                self.assertIn("PRIVATE_MEDIA_KEY_PAIR_ID: !Ref PrivateMediaPublicKey", block)
                self.assertIn(
                    "PRIVATE_MEDIA_SIGNING_KEY_PARAMETER: !Sub '/ian-website/${Stage}/private-media-signing-key'",
                    block,
                )
                self.assertIn(f"Action: ssm:GetParameter\n              {parameter_arn}", block)
                sources = re.search(rf"(?m)^SOURCES_{logical_id} := (.+)$", MAKEFILE).group(1).split()
                self.assertIn("media_signing.py", sources)
                deps = re.search(rf"(?m)^DEPS_{logical_id} := (.+)$", MAKEFILE).group(1).split()
                self.assertIn("cryptography==50.0.0", deps)
        self.assertEqual(TEMPLATE.count("SIGNED_DOWNLOAD_DELIVERY:"), len(SIGNED_DOWNLOAD_SIGNERS))
        self.assertIn("SIGNED_DOWNLOAD_TTL_SECONDS: '120'\n", resource_block("GetDownloadUrlFunction"))
        # The ZIP issuer updates only after album-zips/ is mapped and granted.
        self.assertIn(
            "DependsOn:\n      - PrivateMediaRewriteFunction\n      - ImagesBucketPolicy\n",
            resource_block("CreateZipFunction"),
        )

    def test_private_media_outputs_expose_edge_identifiers(self) -> None:
        outputs = TEMPLATE.split("\nOutputs:\n", 1)[1]
        for name, value in (
            ("PrivateMediaPublicKeyId", "!Ref PrivateMediaPublicKey"),
            ("PrivateMediaKeyGroupId", "!Ref PrivateMediaKeyGroup"),
            ("PrivateMediaOriginAccessControlId", "!GetAtt PrivateMediaOriginAccessControl.Id"),
            ("PrivateMediaCachePolicyId", "!Ref PrivateMediaCachePolicy"),
            ("PrivateMediaResponseHeadersPolicyId", "!Ref PrivateMediaResponseHeadersPolicy"),
            ("PrivateMediaRewriteFunctionArn", "!GetAtt PrivateMediaRewriteFunction.FunctionMetadata.FunctionARN"),
        ):
            self.assertRegex(outputs, rf"(?m)^  {name}:\n    Description: .+\n    Value: {re.escape(value)}$")

    def test_private_media_rewrite_accepts_only_album_objects_and_album_zips(self) -> None:
        node = shutil.which("node")
        if not node:
            self.skipTest("node is required to execute the CloudFront Function regression")
        block = resource_block("PrivateMediaRewriteFunction")
        self.assertIn("Runtime: cloudfront-js-2.0", block)
        self.assertIn("AutoPublish: true", block)
        source = textwrap.dedent(block.split("      FunctionCode: |\n", 1)[1])
        album_id = "11111111-1111-4111-8111-111111111111"
        hex_name = "0123456789abcdef0123456789abcdef"
        zip_version = "0123456789abcdef0123"
        accepted = [
            ("GET", f"/private-media/albums/{album_id}/original/photo%20one.jpg", f"/albums/{album_id}/original/photo%20one.jpg"),
            ("HEAD", f"/private-media/albums/{album_id}/preview/v3/abc-w640.webp", f"/albums/{album_id}/preview/v3/abc-w640.webp"),
            ("GET", "/private-media/albums/legacy.album_2019/clip_hls/segment0.ts", "/albums/legacy.album_2019/clip_hls/segment0.ts"),
            # Originals, videos, and nested HLS output all pass with a valid cookie.
            ("GET", f"/private-media/albums/{album_id}/original/{hex_name}.mp4", f"/albums/{album_id}/original/{hex_name}.mp4"),
            ("GET", f"/private-media/albums/{album_id}/original/{hex_name}_hls/{hex_name}.m3u8",
             f"/albums/{album_id}/original/{hex_name}_hls/{hex_name}.m3u8"),
            ("GET", f"/private-media/albums/{album_id}/original/{hex_name}_hls/{hex_name}.jpg",
             f"/albums/{album_id}/original/{hex_name}_hls/{hex_name}.jpg"),
            ("GET", f"/private-media/albums/legacy.album_2019/original/{hex_name}.jpg",
             f"/albums/legacy.album_2019/original/{hex_name}.jpg"),
            ("GET", f"/private-media/albums/{album_id}/original/{hex_name}.jpg", f"/albums/{album_id}/original/{hex_name}.jpg"),
            ("GET", f"/private-media/albums/{album_id}/thumbnail/{hex_name}.jpg", f"/albums/{album_id}/thumbnail/{hex_name}.jpg"),
            # Album ZIPs, reachable only with a single-object signed URL.
            ("GET", f"/private-media/album-zips/{album_id}/{zip_version}.zip", f"/album-zips/{album_id}/{zip_version}.zip"),
            ("HEAD", f"/private-media/album-zips/{album_id}/{zip_version}.zip", f"/album-zips/{album_id}/{zip_version}.zip"),
        ]
        rejected = [
            ("POST", f"/private-media/albums/{album_id}/photo.jpg"),
            ("GET", f"/private-media/albums/{album_id}"),
            ("GET", f"/private-media/albums/{album_id}/"),
            ("GET", f"/private-media/albums/{album_id}/../other/photo.jpg"),
            ("GET", f"/private-media/albums/{album_id}/./photo.jpg"),
            ("GET", f"/private-media/albums/{album_id}//photo.jpg"),
            ("GET", f"/private-media/albums/{album_id}/%2e%2e/photo.jpg"),
            ("GET", f"/private-media/albums/{album_id}/a%2Fb.jpg"),
            ("GET", "/private-media/albums/../temp-zips/archive.zip"),
            ("GET", "/private-media/albums/UPPER/photo.jpg"),
            ("GET", "/private-media/albums/-bad/photo.jpg"),
            ("GET", "/private-media/temp-zips/archive.zip"),
            ("GET", "/private-media/site/hero/current.jpg"),
            ("GET", f"/albums/{album_id}/photo.jpg"),
            ("GET", f"/private-mediax/albums/{album_id}/photo.jpg"),
            ("GET", f"/private-media/temp-zips/{album_id}/{zip_version}.failed.json"),
            ("GET", f"/private-media/temp-zips/{album_id}/{zip_version}.zip"),
            ("POST", f"/private-media/album-zips/{album_id}/{zip_version}.zip"),
            ("GET", f"/private-media/album-zips/{album_id}/{zip_version}.zip/"),
            ("GET", f"/private-media/album-zips/{album_id}/{zip_version}.ZIP"),
            ("GET", f"/private-media/album-zips/{album_id}/{zip_version}.json"),
            ("GET", f"/private-media/album-zips/{album_id}/archive.zip"),
            ("GET", f"/private-media/album-zips/{album_id}/.zip"),
            ("GET", f"/private-media/album-zips/{album_id}/nested/{zip_version}.zip"),
            ("GET", f"/private-media/album-zips/{album_id}"),
            ("GET", f"/private-media/album-zips/{album_id}/"),
            ("GET", f"/private-media/album-zips/ABCDEF01-1111-4111-8111-111111111111/{zip_version}.zip"),
            ("GET", f"/private-media/album-zips/legacy.album_2019/{zip_version}.zip"),
            ("GET", f"/private-media/album-zips/{album_id}/../../albums/{album_id}/x.zip"),
            ("GET", f"/private-media/album-zips/{album_id}/%2e%2e/{zip_version}.zip"),
            ("GET", f"/private-media/album-zips/{album_id}%2F{zip_version}.zip"),
            ("GET", f"/private-media/album-zips/{album_id}/{zip_version}%2ezip"),
            ("GET", f"/private-media/album-zips/{album_id}/{zip_version}.zip%5c"),
            ("GET", f"/private-media/album-zips/{album_id}//{zip_version}.zip"),
            ("GET", f"/private-media/albums/{album_id}/../../album-zips/{album_id}/{zip_version}.zip"),
            ("GET", f"/private-media/album-zips/../temp-zips/{album_id}/{zip_version}.zip"),
            ("GET", f"/album-zips/{album_id}/{zip_version}.zip"),
        ]
        requests = [{"method": method, "uri": uri, "headers": {}, "querystring": {}}
                    for method, uri, *_ in accepted + rejected]
        runner = source + "\nprocess.stdout.write(JSON.stringify(" + json.dumps(requests) + ".map(function(request) { return handler({request: request}); })));"
        results = json.loads(subprocess.run(
            [node, "-e", runner], check=True, text=True, capture_output=True
        ).stdout)
        for (method, uri, expected), result in zip(accepted, results):
            with self.subTest(uri=uri):
                self.assertEqual(result["uri"], expected)
                self.assertEqual(result["method"], method)
        for (method, uri), result in zip(rejected, results[len(accepted):]):
            with self.subTest(method=method, uri=uri):
                self.assertEqual(result["statusCode"], 404)
                self.assertEqual(result["headers"]["cache-control"]["value"], "private, no-store")


class IdentityAndSecretTests(unittest.TestCase):
    def test_global_environment_contains_only_identifiers(self) -> None:
        globals_section = TEMPLATE.split("Globals:", 1)[1].split("Resources:", 1)[0]
        self.assertIn("COGNITO_USER_POOL_ID: !Ref UserPool", globals_section)
        self.assertIn("COGNITO_CLIENT_ID: !Ref UserPoolClient", globals_section)
        self.assertIn(
            "FRONT_DOOR_CONFIG_PARAMETER: !Sub '/ian-website/${Stage}/front-door-config'",
            globals_section,
        )
        # The check itself has no off switch, only the parameter it reads.
        self.assertNotIn("FRONT_DOOR_ENFORCEMENT_ENABLED", TEMPLATE)
        self.assertIn(
            "FRONT_DOOR_SECRET_CACHE_TTL_SECONDS: !Ref FrontDoorSecretCacheTtlSeconds",
            globals_section,
        )
        for forbidden in (
            "API_KEY",
            "IMAGES_BUCKET",
            "ALBUMS_TABLE",
            "RATE_LIMIT_HASH_SECRET",
            "RESEND_API_KEY",
            "TURNSTILE_SECRET",
            "GOOGLE_OAUTH_SECRET",
            "FRONT_DOOR_ORIGIN_VALUE",
        ):
            self.assertNotIn(forbidden, globals_section)

    def test_python_functions_run_on_arm_with_matching_native_wheels(self) -> None:
        from cfnlint.decode import decode_str
        resources = decode_str(TEMPLATE)[0]["Resources"]
        x86 = {"HeroReelFunction", "PreviewWorkerFunction"}  # pinned x86 ffmpeg / sharp binaries
        for name, resource in resources.items():
            if resource.get("Type") != "AWS::Serverless::Function":
                continue
            with self.subTest(function=name):
                expected = ["x86_64"] if name in x86 else ["arm64"]
                self.assertEqual(resource["Properties"].get("Architectures"), expected)
        self.assertNotIn("Architectures", TEMPLATE.split("\nResources:", 1)[0])  # SAM concatenates Globals lists
        self.assertIn("PIP_PLATFORM ?= manylinux2014_aarch64", MAKEFILE)
        self.assertIn("ffmpeg-linux-x86_64", MAKEFILE)

    def test_release_invariant_outputs_are_fixed_values(self) -> None:
        # release_guard.require_stack_invariants reads these after every deploy.
        from cfnlint.decode import decode_str
        outputs = decode_str(TEMPLATE)[0]["Outputs"]
        expected = {"AlbumIndexDeploymentPhase": "both", "PrivateMediaCloudFrontDenyEnforced": "true",
                    "FrontDoorEnforcementEnabled": "true", "ExecuteApiEndpointDisabled": "true"}
        for key, value in expected.items():
            with self.subTest(output=key):
                self.assertEqual(outputs[key]["Value"], value)

    def test_legacy_plaintext_secret_parameters_are_retired(self) -> None:
        # Secrets come only from encrypted SSM parameters; the old plaintext
        # parameters and their environment variables are gone.
        for parameter in ("ResendApiKey", "TurnstileSecretKey", "ApplicationSecretsKmsKeyArn"):
            self.assertNotRegex(TEMPLATE, rf"(?m)^  {parameter}:$")
        for variable in ("TURNSTILE_SECRET_KEY:", "RESEND_API_KEY:"):
            self.assertNotIn(variable, TEMPLATE)

    def test_rate_limit_identifiers_use_one_exact_secure_parameter(self) -> None:
        self.assertEqual(
            TEMPLATE.count("RATE_LIMIT_HASH_PARAMETER: !Sub '/ian-website/${Stage}/rate-limit-hash'"),
            8,
        )
        # 20 pre-existing reads, the five private-media cookie signers, the two
        # signed-download URL signers, the read-only raw photo viewer's Google
        # credential, and the Cognito pre-authentication gate's marker secret.
        self.assertEqual(TEMPLATE.count("Action: ssm:GetParameter"), 28)

    def test_cognito_client_has_no_public_password_or_srp_flow(self) -> None:
        client = resource_block("UserPoolClient")
        self.assertIn("ALLOW_ADMIN_USER_PASSWORD_AUTH", client)
        self.assertIn("EnableTokenRevocation: true", client)
        self.assertIn("PreventUserExistenceErrors: ENABLED", client)
        self.assertNotIn("ALLOW_USER_PASSWORD_AUTH", client)
        self.assertNotIn("ALLOW_USER_SRP_AUTH", client)

    def test_passkey_flow_keeps_password_sign_in_behind_the_proxy(self) -> None:
        # ALLOW_USER_AUTH (needed for passkeys) also opens Cognito's public
        # InitiateAuth API to passwords, so it may only ship together with the
        # pre-authentication gate that rejects sign-ins without the proxy marker.
        client = resource_block("UserPoolClient")
        pool = resource_block("UserPool")
        gate = resource_block("PreAuthenticationFunction")
        permission = resource_block("PreAuthenticationInvokePermission")
        self.assertIn("- ALLOW_USER_AUTH", client)
        self.assertIn("PreAuthentication: !GetAtt PreAuthenticationFunction.Arn", pool)
        self.assertIn("- PreAuthenticationInvokePermission", pool)
        self.assertIn("Handler: pre_authentication.handler", gate)
        self.assertIn("Timeout: 5", gate)
        self.assertIn("Principal: cognito-idp.amazonaws.com", permission)
        self.assertIn("ClientMetadata=site_client_metadata()", (ROOT / "backend/functions/login.py").read_text())
        self.assertIn(
            "ClientMetadata=site_client_metadata()",
            (ROOT / "backend/functions/complete_challenge.py").read_text(),
        )
        # Passkeys stay on the site's own domain, need user verification, and
        # need the Essentials plan.
        self.assertIn("WebAuthnRelyingPartyID: !Ref FrontendHostname", pool)
        self.assertIn("WebAuthnUserVerification: required", pool)
        self.assertIn("UserPoolTier: ESSENTIALS", pool)
        self.assertIn("MfaConfiguration: OPTIONAL", pool)
        for factor in ("- PASSWORD", "- WEB_AUTHN"):
            self.assertIn(factor, pool)
        code = "\n".join(line for line in (gate + permission).splitlines() if not line.lstrip().startswith("#"))
        self.assertNotIn("UserPool", code)

    def test_admin_mfa_trigger_is_permitted_before_the_pool_attaches_it(self) -> None:
        pool = resource_block("UserPool")
        permission = resource_block("PreTokenGenerationInvokePermission")
        trigger = resource_block("PreTokenGenerationFunction")
        pool_pattern = (
            "!Sub 'arn:${AWS::Partition}:cognito-idp:${AWS::Region}:"
            "${AWS::AccountId}:userpool/${AWS::Region}_*'"
        )
        self.assertIn("PreTokenGeneration: !GetAtt PreTokenGenerationFunction.Arn", pool)
        self.assertIn("- PreTokenGenerationInvokePermission", pool.split("Properties:")[0])
        self.assertIn("Principal: cognito-idp.amazonaws.com", permission)
        self.assertIn(f"SourceArn: {pool_pattern}", permission)
        self.assertIn(f"Resource: {pool_pattern}", trigger)
        self.assertIn("Action: cognito-idp:AdminGetUser", trigger)
        # Any pool reference from the permission or trigger would be circular.
        for block in (permission, trigger):
            code = "\n".join(
                line for line in block.splitlines() if not line.lstrip().startswith("#")
            )
            self.assertNotIn("UserPool", code)
        self.assertIn("RefreshTokenValidity: 7", resource_block("UserPoolClient"))

    def test_login_permissions_are_split_by_operation(self) -> None:
        login = resource_block("LoginFunction")
        challenge = resource_block("CompleteChallengeFunction")
        self.assertIn("AdminInitiateAuth", login)
        self.assertNotIn("AdminRespondToAuthChallenge", login)
        self.assertIn("AdminRespondToAuthChallenge", challenge)
        self.assertNotIn("AdminInitiateAuth", challenge)


class MigrationAndPackagingTests(unittest.TestCase):
    def test_legacy_prefix_backfill_accepts_valid_single_segment_record(self) -> None:
        album_id = "22222222-2222-4222-8222-222222222222"
        prefix = "albums/summer-portraits-a1b2c3d4/"
        albums = [{
            "albumId": {"S": album_id},
            "s3Prefix": {"S": prefix},
            "coverImageUrl": {"S": prefix + "original/cover.jpg"},
            "coverThumbKey": {"S": prefix + "thumbnail/cover.jpg"},
            "images": {"L": [{"M": {
                "rawKey": {"S": prefix + "original/photo.jpg"},
                "thumbKey": {"S": prefix + "thumbnail/photo.jpg"},
                "hlsUrl": {"S": prefix + "original/photo_hls/photo.m3u8"},
            }}]},
        }]
        candidates, counts = backfill_legacy_media_prefix.build_backfill_plan(albums)
        self.assertEqual(candidates, [(album_id, prefix)])
        self.assertEqual(sum(counts.values()), 0)

    def test_legacy_prefix_backfill_refuses_duplicates_and_cross_prefix_keys(self) -> None:
        prefix = "albums/shared-prefix/"
        albums = [
            {"albumId": {"S": "11111111-1111-4111-8111-111111111111"}, "s3Prefix": {"S": prefix}},
            {"albumId": {"S": "22222222-2222-4222-8222-222222222222"}, "s3Prefix": {"S": prefix}},
            {
                "albumId": {"S": "33333333-3333-4333-8333-333333333333"},
                "s3Prefix": {"S": "albums/third/"},
                "images": {"L": [{"M": {"rawKey": {"S": "albums/foreign/photo.jpg"}}}]},
            },
        ]
        candidates, counts = backfill_legacy_media_prefix.build_backfill_plan(albums)
        self.assertEqual(candidates, [])
        self.assertEqual(counts["duplicatePrefixCount"], 2)
        self.assertEqual(counts["crossPrefixMediaKeyCount"], 1)

    def test_legacy_prefix_backfill_paginates_scan(self) -> None:
        pages = [
            {"Items": [{"albumId": {"S": "one"}}], "LastEvaluatedKey": {"albumId": {"S": "one"}}},
            {"Items": [{"albumId": {"S": "two"}}]},
        ]
        with patch.object(backfill_legacy_media_prefix, "aws_json", side_effect=pages) as mocked:
            items = backfill_legacy_media_prefix.scan_all("table", None, "region")
        self.assertEqual([item["albumId"]["S"] for item in items], ["one", "two"])
        self.assertIn("--exclusive-start-key", mocked.call_args_list[1].args[0])

    def test_legacy_prefix_plan_digest_is_stable_and_plan_bound(self) -> None:
        first = [
            ("22222222-2222-4222-8222-222222222222", "albums/two/"),
            ("11111111-1111-4111-8111-111111111111", "albums/one/"),
        ]
        self.assertEqual(
            backfill_legacy_media_prefix.plan_digest(first),
            backfill_legacy_media_prefix.plan_digest(list(reversed(first))),
        )
        changed = [*first[:-1], (first[-1][0], "albums/changed/")]
        self.assertNotEqual(
            backfill_legacy_media_prefix.plan_digest(first),
            backfill_legacy_media_prefix.plan_digest(changed),
        )

    def test_owner_backfill_uuid_validation(self) -> None:
        value = "11111111-1111-4111-8111-111111111111"
        self.assertEqual(backfill_album_owner_sub.valid_uuid(value), value)
        self.assertIsNone(backfill_album_owner_sub.valid_uuid("not-a-uuid"))
        self.assertIsNone(backfill_album_owner_sub.valid_uuid(""))
        self.assertIsNone(backfill_album_owner_sub.valid_uuid(None))

    def test_owner_backfill_builds_safe_private_candidate(self) -> None:
        album_id = "22222222-2222-4222-8222-222222222222"
        subject = "11111111-1111-4111-8111-111111111111"
        email = "person\u0040example.test"
        albums = [{
            "albumId": {"S": album_id},
            "ownerEmail": {"S": email},
            "visibility": {"S": "private"},
            "status": {"S": "active"},
        }]
        users = [{"Attributes": [{"Name": "email", "Value": email}, {"Name": "sub", "Value": subject}]}]
        candidates, counts = backfill_album_owner_sub.build_backfill_plan(albums, users)
        self.assertEqual(candidates, [(album_id, subject)])
        self.assertEqual(sum(counts.values()), 0)

    def test_tag_migration_paginates_dynamodb_scan(self) -> None:
        pages = [
            {"Items": [{"albumId": {"S": "one"}}], "LastEvaluatedKey": {"albumId": {"S": "one"}}},
            {"Items": [{"albumId": {"S": "two"}}]},
        ]
        with patch.object(tag_existing_media, "aws_json", side_effect=pages) as mocked:
            items = tag_existing_media.scan_all("table", None, "region")
        self.assertEqual([item["albumId"]["S"] for item in items], ["one", "two"])
        self.assertIn("--exclusive-start-key", mocked.call_args_list[1].args[0])

    def test_tag_migration_quarantines_every_orphan(self) -> None:
        assignments = {"albums/one/raw.jpg": "public", "albums/missing.jpg": "private"}
        universe = {"albums/one/raw.jpg", "albums/orphan.bin"}
        plan, orphans, missing = tag_existing_media.classify_existing_objects(
            assignments, universe
        )
        self.assertEqual(plan["albums/one/raw.jpg"], "public")
        self.assertEqual(plan["albums/orphan.bin"], "quarantined")
        self.assertEqual(orphans, {"albums/orphan.bin"})
        self.assertEqual(missing, {"albums/missing.jpg"})
        self.assertEqual(set(plan), universe)

    def test_tag_migration_uses_pooled_sdk_with_cli_fallback(self) -> None:
        source = (ROOT / "ops" / "tag_existing_media.py").read_text(encoding="utf-8")
        self.assertIn("max_pool_connections=max(16, workers * 2)", source)
        self.assertIn("tag_client.get_object_tagging", source)
        self.assertIn("tag_client.put_object_tagging", source)
        self.assertIn('"aws-cli"', source)
        self.assertIn("legacyS3Prefix", source)
        self.assertNotIn('album.get("s3Prefix")', source)

    def test_tag_migration_paginates_s3_listing(self) -> None:
        pages = [
            {"Contents": [{"Key": "one"}], "IsTruncated": True, "NextContinuationToken": "next"},
            {"Contents": [{"Key": "two"}], "IsTruncated": False},
        ]
        with patch.object(tag_existing_media, "aws_json", side_effect=pages) as mocked:
            keys = tag_existing_media.list_objects_all("bucket", "prefix", None, "region")
        self.assertEqual(keys, ["one", "two"])
        self.assertIn("--continuation-token", mocked.call_args_list[1].args[0])

    def test_tag_migration_refuses_truncated_s3_page_without_token(self) -> None:
        with patch.object(
            tag_existing_media,
            "aws_json",
            return_value={"Contents": [], "IsTruncated": True},
        ):
            with self.assertRaises(RuntimeError):
                tag_existing_media.list_objects_all("bucket", "prefix", None, "region")

    def test_gsi_rollout_is_explicit_and_sequential(self) -> None:
        # All three indexes are built; the staged-rollout parameter is retired.
        self.assertNotIn("  AlbumIndexDeploymentPhase:\n    Type:", TEMPLATE)
        self.assertNotIn("ALBUM_INDEX_DEPLOYMENT_PHASE", TEMPLATE)
        self.assertIn("VisibilityCreatedAtIndex", resource_block("AlbumsTable"))
        self.assertIn("VisibilityCreatedAtSummaryIndex", resource_block("AlbumsTable"))
        self.assertIn("OwnerSubCreatedAtIndex", resource_block("AlbumsTable"))

    def test_public_summary_index_excludes_manifests_and_private_fields(self) -> None:
        table = resource_block("AlbumsTable")
        summary = table.split("IndexName: VisibilityCreatedAtSummaryIndex", 1)[1].split(
            "- HasOwnerIndex", 1
        )[0]
        self.assertIn("ProjectionType: INCLUDE", summary)
        for required in (
            "status",
            "type",
            "title",
            "description",
            "category",
            "imageCount",
            "coverImageUrl",
            "coverThumbKey",
            "coverBlurhash",
            "legacyS3Prefix",
        ):
            self.assertRegex(summary, rf"(?m)^\s+- {required}$")
        for forbidden in (
            "images",
            "ownerEmail",
            "ownerSub",
            "shareCode",
            "isShared",
            "backupToGoogleDrive",
            "s3Prefix",
        ):
            self.assertNotRegex(summary, rf"(?m)^\s+- {forbidden}$")

    def test_build_uses_explicit_python_allowlists_and_pins_runtime_dependencies(self) -> None:
        self.assertNotIn("cp functions/*.py", MAKEFILE)
        self.assertIn("SOURCES_GetAlbumsFunction :=", MAKEFILE)
        self.assertIn("SOURCES_EditUserFunction :=", MAKEFILE)
        self.assertIn("no explicit Python source allowlist exists", MAKEFILE)
        self.assertIn('cp "functions/$$source" "$(ARTIFACTS_DIR)/"', MAKEFILE)
        self.assertNotIn("cp functions/*.json", MAKEFILE)
        for dependency in (
            "PyJWT==2.15.0",
            "cryptography==50.0.0",
            "resend==2.34.0",
            "ExifRead==3.5.1",
            "google-api-python-client==2.198.0",
            "google-auth==2.58.1",
            "google-auth-httplib2==0.4.0",
        ):
            self.assertIn(dependency, MAKEFILE)
        self.assertIn("credential-like JSON entered a Lambda artifact", MAKEFILE)

    def test_operational_mutations_are_dry_run_by_default(self) -> None:
        for name in (
            "backfill_album_owner_sub.py",
            "backfill_legacy_media_prefix.py",
            "cloudfront_frontend.py",
            "dns_hardening.py",
            "set_lambda_log_retention.py",
            "tag_existing_media.py",
        ):
            script = (ROOT / "ops" / name).read_text(encoding="utf-8")
            self.assertIn('parser.add_argument("--apply", action="store_true")', script)
            self.assertRegex(script, r"if not args\.apply:\n\s+return 0|if not args\.apply:\n\s+print")


if __name__ == "__main__":
    unittest.main()
