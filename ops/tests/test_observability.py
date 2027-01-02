from __future__ import annotations

import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import unittest


ROOT = Path(__file__).resolve().parents[2]
OPS = ROOT / "ops"
if str(OPS) not in sys.path:
    sys.path.insert(0, str(OPS))


TEMPLATE_PATH = OPS / "observability_template.yaml"
TEMPLATE = TEMPLATE_PATH.read_text(encoding="utf-8")
VALIDATOR = (OPS / "validate_infrastructure.sh").read_text(encoding="utf-8")
WORKFLOW = (ROOT / ".github" / "workflows" / "_quality.yml").read_text(encoding="utf-8")
PACKAGE = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))


def resource_block(logical_id: str) -> str:
    match = re.search(
        rf"(?ms)^  {re.escape(logical_id)}:\n(?P<body>.*?)(?=^  [A-Za-z][A-Za-z0-9]+:\n|^Outputs:)",
        TEMPLATE,
    )
    if not match:
        raise AssertionError(f"Missing resource {logical_id}")
    return match.group("body")


class ObservabilityTemplateTests(unittest.TestCase):
    def test_template_passes_cfn_lint(self):
        if not shutil.which("cfn-lint"):
            self.skipTest("cfn-lint is not installed")
        subprocess.run(
            ["cfn-lint", str(TEMPLATE_PATH)],
            cwd=ROOT,
            check=True,
            capture_output=True,
            text=True,
        )

    def test_paid_cloudfront_subscriptions_are_absent(self):
        self.assertNotIn("AWS::CloudFront::MonitoringSubscription", TEMPLATE)
        self.assertIn("DistributionIdsMustBeDistinct", TEMPLATE)

    def test_unused_browser_and_synthetic_components_are_removed(self):
        for removed in (
            "AWS::RUM::",
            "AWS::Synthetics::",
            "AWS::Cognito::IdentityPool",
            "AWS::IAM::Role",
            "AWS::S3::Bucket",
            "RumAppMonitor",
            "PublicCanary",
            "CanaryArtifact",
        ):
            self.assertNotIn(removed, TEMPLATE)
        self.assertNotIn("aws-rum-web", PACKAGE["dependencies"])
        self.assertNotIn("@aws-rum/web-core", PACKAGE.get("overrides", {}))
        self.assertFalse((ROOT / "src" / "utils" / "rum.js").exists())
        self.assertFalse((ROOT / "src" / "utils" / "rum.test.js").exists())
        self.assertNotIn("VITE_RUM_", WORKFLOW)
        self.assertNotIn("initializeRum", (ROOT / "src" / "main.jsx").read_text())

    def test_dashboard_and_two_alarms_are_the_complete_edge_contract(self):
        self.assertEqual(TEMPLATE.count("AlarmActions: !If"), 0)
        resources = TEMPLATE.split("\nResources:\n", 1)[1].split("\nOutputs:\n", 1)[0]
        self.assertEqual(
            set(re.findall(r"(?m)^  ([A-Za-z][A-Za-z0-9]+):$", resources)),
            {
                "ObservabilityDashboard",
            },
        )
        dashboard = resource_block("ObservabilityDashboard")
        self.assertIn("AWS/CloudFront", dashboard)
        self.assertNotIn("AWS/RUM", dashboard)
        self.assertNotIn("CloudWatchSynthetics", dashboard)
        self.assertIn("  DashboardName:", TEMPLATE)
        self.assertIn("ReleaseSha", TEMPLATE)

    def test_edge_alarms_and_notifications_use_correct_region_and_free_metrics(self):
        waf = (OPS / "waf_front_door_template.yaml").read_text()
        notifications = (OPS / "security_notifications_template.yaml").read_text()
        backend = (ROOT / "backend" / "template.yaml").read_text()
        self.assertIn("!Equals [!Ref AWS::Region, us-east-1]", waf)
        self.assertEqual(waf.count("MetricName: 5xxErrorRate"), 1)
        self.assertNotIn("CacheHitRate", TEMPLATE)
        self.assertNotIn("OriginLatency", TEMPLATE)
        self.assertIn("DetailedMetricsEnabled: false", backend)
        self.assertIn("MetricName: 5xx\n", backend)
        self.assertNotIn("MetricName: 5XXError", backend)
        self.assertIn("ian-photography-frontend-5xx-${Stage}", waf)
        self.assertIn("ian-photography-frontend-5xx-${Stage}", notifications)
        # The legacy media CDN only redirects, so its 5xx alarm was retired.
        self.assertNotIn("ian-photography-media-5xx-${Stage}", waf)
        self.assertNotIn("ian-photography-media-5xx-${Stage}", notifications)
        self.assertIn('"edge.alarm": ("high", "edge-health")', notifications)
        self.assertIn('"ian-photography-frontend-5xx-" + STAGE: "edge.alarm"', notifications)

    def test_validation_lists_and_release_identity_remain_complete(self):
        self.assertIn("VITE_RELEASE_SHA: ${{ github.sha }}", WORKFLOW)
        for source in (VALIDATOR, WORKFLOW):
            self.assertIn("ops/observability_template.yaml", source)
            self.assertIn("ops/waf_front_door_template.yaml", source)


if __name__ == "__main__":
    unittest.main()
