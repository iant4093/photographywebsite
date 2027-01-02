"""The edge helper fills in the live setup, and applies only the plan that was read."""

import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
ACL = "arn:aws:wafv2:us-east-1:123456789012:global/webacl/site/1"
CERTIFICATE = "arn:aws:acm:us-west-2:123456789012:certificate/1"
AWS = f"""#!/bin/sh
case "$*" in
    *get-caller-identity*) echo 123456789012 ;;
    *TargetOriginId*) echo frontend ;;
    *Origins.Items*) echo "$ORIGIN_DOMAIN" ;;
    *WebACLId*) echo {ACL} ;;
    *get-domain-name*) echo {CERTIFICATE} ;;
    *describe-parameters*) echo /ian-website/prod/front-door-config ;;
    *"wait distribution-deployed"*) ;;
    *"get-distribution --id"*) echo '{{}}' ;;
    *) exit 9 ;;
esac
"""


class EdgeRunTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.calls = Path(folder.name) / "calls"
        programs = {"aws": AWS, "python3": f"""#!/bin/sh
case "$1 $2" in
    "ops/cloudfront_frontend.py "*) printf '%s\\n' "$@" >> "$CALLS" ;;
    *sanitized_distribution*) echo new-hash ;;
    *) exec {sys.executable} "$@" ;;
esac
"""}
        for name, text in programs.items():
            path = Path(folder.name) / name
            path.write_text(text)
            path.chmod(path.stat().st_mode | stat.S_IXUSR)
        self.environment = {**os.environ, "PATH": f"{folder.name}:{os.environ['PATH']}", "CALLS": str(self.calls),
                            "ORIGIN_DOMAIN": "bucket.s3.us-west-2.amazonaws.com"}

    def run_helper(self, *arguments, **environment):
        result = subprocess.run([str(ROOT / "ops/edge_run.sh"), *arguments], env={**self.environment, **environment},
                                capture_output=True, text=True, timeout=30, check=False)
        called = self.calls.read_text().splitlines() if self.calls.exists() else []
        return result, called

    def value(self, called, name):
        return called[called.index(name) + 1]

    def test_without_options_it_only_looks(self):
        result, called = self.run_helper()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertNotIn("--apply", called)
        for flag in ("--include-www", "--include-api-front-door", "--include-private-media"):
            self.assertIn(flag, called)
        self.assertEqual(self.value(called, "--web-acl-arn"), ACL)
        self.assertEqual(self.value(called, "--origin-parameter-name"), "/ian-website/prod/front-door-config")

    def test_apply_needs_the_etag_that_was_shown_and_passes_every_guard(self):
        result, called = self.run_helper("--apply")
        self.assertEqual((result.returncode, called), (1, []))
        result, called = self.run_helper("--apply", "E1")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.value(called, "--expected-etag"), "E1")
        baseline = json.loads((ROOT / "ops/frontend_cloudfront_baseline.json").read_text())
        for name, expected in {
            "--expected-account-id": "123456789012", "--expected-frontend-origin-id": "frontend",
            "--expected-frontend-origin-domain": "bucket.s3.us-west-2.amazonaws.com",
            "--expected-api-origin-domain": baseline["api_front_door"]["origin_domain"],
            "--expected-api-certificate-arn": CERTIFICATE, "--expected-web-acl-arn": ACL,
        }.items():
            self.assertEqual(self.value(called, name), expected)
        self.assertIn("new-hash", result.stdout)

    def test_a_missing_part_or_unknown_option_changes_nothing(self):
        for arguments, environment in ((("--force",), {}), (("--apply", "E1"), {"ORIGIN_DOMAIN": "None"})):
            with self.subTest(arguments=arguments):
                result, called = self.run_helper(*arguments, **environment)
                self.assertEqual((result.returncode, called), (1, []))


if __name__ == "__main__":
    unittest.main()
