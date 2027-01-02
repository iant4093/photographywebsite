"""The token move makes one known change, and removes the old secret last."""

import os
from pathlib import Path
import stat
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
EXPECTED = "Modify\tMultiplayerDeployRole\tFalse"
AWS = """#!/bin/sh
case "$*" in
    *get-caller-identity*) echo 123456789012 ;;
    *ReleaseArtifactBucketName*) echo "$BUCKET" ;;
    *ReleaseArtifactManagedKeyArn*) echo arn:aws:kms:us-west-2:123456789012:key/1 ;;
    *get-secret-value*) echo old-token ;;
    *describe-parameters*) echo 0 ;;
    *put-parameter*) cat >/dev/null; echo copy >> "$CALLS" ;;
    "cloudformation deploy "*) echo "$PLAN" ;;
    *describe-change-set*) printf '%s\\n' "$CHANGES" ;;
    *execute-change-set*) echo execute >> "$CALLS" ;;
    *"wait stack-update-complete"*) ;;
    *simulate-principal-policy*) echo "$DECISION" ;;
    *delete-secret*"--recovery-window-in-days 30"*) echo delete >> "$CALLS" ;;
    *) exit 9 ;;
esac
"""
CURL = """#!/bin/sh
cat >/dev/null
echo '{"result":{"status":"active"}}'
"""
PLAN = ("aws cloudformation describe-change-set --change-set-name "
        "arn:aws:cloudformation:us-west-2:123456789012:changeSet/plan/1")


class TokenMoveTests(unittest.TestCase):
    def run_move(self, answer="yes\n", **environment):
        with tempfile.TemporaryDirectory() as folder:
            calls = Path(folder) / "calls"
            for name, text in {"aws": AWS, "curl": CURL}.items():
                path = Path(folder) / name
                path.write_text(text)
                path.chmod(path.stat().st_mode | stat.S_IXUSR)
            result = subprocess.run(
                [str(ROOT / "ops/multiplayer_token_move.sh")], input=answer, capture_output=True, text=True,
                timeout=30, check=False, env={
                    **os.environ, "PATH": f"{folder}:{os.environ['PATH']}", "CALLS": str(calls), "BUCKET": "releases",
                    "PLAN": PLAN, "CHANGES": EXPECTED, "DECISION": "allowed", "CLOUDFLARE_ACCOUNT_ID": "a" * 32,
                    **environment,
                })
            self.assertNotIn("old-token", result.stdout + result.stderr)
            return result, calls.read_text().split() if calls.exists() else []

    def test_it_copies_then_changes_access_then_removes_the_old_secret(self):
        result, calls = self.run_move()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(calls, ["copy", "execute", "delete"])

    def test_a_second_run_with_access_already_in_place_only_finishes(self):
        result, calls = self.run_move(PLAN="No changes to deploy.")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(calls, ["copy", "delete"])

    def test_it_stops_before_the_old_secret_goes(self):
        for name, options, expected in (
            ("no stack", {"BUCKET": "None"}, []),
            ("declined", {"answer": "no\n"}, ["copy"]),
            ("another change", {"CHANGES": f"{EXPECTED}\nModify\tPlanRole\tFalse"}, ["copy"]),
            ("replacement", {"CHANGES": "Modify\tMultiplayerDeployRole\tTrue"}, ["copy"]),
            ("no access yet", {"DECISION": "implicitDeny"}, ["copy", "execute"]),
        ):
            with self.subTest(name):
                result, calls = self.run_move(**options)
                self.assertEqual((result.returncode, calls), (1, expected))


if __name__ == "__main__":
    unittest.main()
