import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ORACLE = Path(__file__).resolve().parents[1] / "oracle"
SIZE = "block-storage quota total-storage-gb"
ANYWHERE = f"set {SIZE} to 200 in tenancy"
ADDRESS = "http://a-made-up-address-for-the-tests.onion"

# A stand-in for Oracle's command line. It keeps its state in one JSON file.
OCI = f"#!{sys.executable}\n" + r'''
import json, os, sys
path = os.environ["FAKE_ORACLE"]
state = json.load(open(path))
words = [word for word in sys.argv[1:]]
options, command, index = {}, [], 0
while index < len(words):
    word = words[index]
    if word in ("--raw-output", "--force", "--no-retry"):
        options[word] = True
    elif word.startswith("--"):
        index += 1
        options[word] = words[index]
    else:
        command.append(word)
    index += 1
command = " ".join(command)
state["calls"].append([command, options])

def done(answer="", error="", code=0):
    json.dump(state, open(path, "w"))
    sys.stdout.write(answer if answer.endswith("\n") or not answer else answer + "\n")
    sys.stderr.write(error)
    sys.exit(code)

server = state["server"]
if command in state["broken"]:
    done(error="ServiceError: something else went wrong\n", code=1)
if command == "iam region-subscription list": done("us-test-1")
if command == "limits quota list": done("quota-1" if state["rules"] else "null")
if command == "limits quota get": done(json.dumps(state["rules"]))
if command == "limits quota update":
    state["rules"] = json.load(open(options["--statements"].removeprefix("file://")))
    done("{}")
if command in ("iam compartment list", "network vcn list", "network subnet list", "compute image list"): done("found-" + command.split()[1])
if command == "iam availability-domain list": done(json.dumps(["AD-1", "AD-2", "AD-3"], indent=2))
if command == "compute instance list": done(server["id"] if server else "null")
if command == "compute instance launch":
    assert open(options["--user-data-file"]).read().startswith("#!/bin/bash"), "no first-boot file"
    answer = state["launches"].pop(0) if state["launches"] else "made"
    if answer in ("made", "made, answer lost"):
        assert server is None, "a second server"
        state["server"] = {"id": "server-1", "place": options["--availability-domain"], "state": "PROVISIONING", "self_installing": True}
        if answer == "made": done("server-1")
        done(error="RequestException: The connection timed out\n", code=1)
    done(error=f'ServiceError:\n{{"message": "{answer}"}}\n', code=1)
if command == "compute instance action":
    server["state"] = "STARTING"
    done("{}")
if command == "compute instance get":
    if "lifecycle" in options["--query"]:
        now = server["state"]
        server["state"] = "RUNNING" if now in ("PROVISIONING", "STARTING") else now
        done(now)
    if "user_data" in options["--query"]: done("aGVsbG8=" if server["self_installing"] else "null")
    done(server["place"])
if command == "compute instance list-vnics": done("203.0.113.7")
if command == "compute console-history capture": done("history-1")
if command == "compute console-history get": done("SUCCEEDED")
if command == "compute console-history get-content":
    with open(options["--file"], "w") as output: output.write(state["console"].pop(0) if len(state["console"]) > 1 else state["console"][0])
    done()
if command == "compute console-history delete": done()
done(error=f"unknown command: {command}\n", code=2)
'''
CURL = f"#!{sys.executable}\n" + r'''
import os, shutil, sys
if os.environ.get("OFFLINE"): sys.exit(6)
shutil.copyfile(os.environ["FIRST_BOOT"], sys.argv[sys.argv.index("-o") + 1])
'''


def console(*lines):
    return "\x1b[0m[  OK  ] Reached target\r\nUbuntu 24.04 onion-site-1 ttyAMA0\r\n" + "".join(f"login: \r\nONION-SITE: {line}\r\n" for line in lines)


INSTALLED = console("Started installing", "Installing nginx, ffmpeg and Tor", f"READY {ADDRESS} It has 8 albums.")


class CreateServerTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home = Path(folder.name)
        (self.home / "bin").mkdir()
        for name, text in (("oci", OCI), ("curl", CURL)):
            (self.home / "bin" / name).write_text(text)
            (self.home / "bin" / name).chmod(0o755)
        (self.home / "onion-site-key.pub").write_text("ssh-rsa test")
        self.state = {"rules": ["zero compute-core quotas in tenancy", ANYWHERE, "set block-storage quota backup-count to 5 in tenancy"],
                      "server": None, "launches": [], "console": [INSTALLED], "calls": [], "broken": []}

    def run_it(self, **extra):
        path = self.home / "oracle.json"
        path.write_text(json.dumps(self.state))
        result = subprocess.run(["bash", str(ORACLE / "create-server.sh")], capture_output=True, text=True, timeout=60, env={
            "PATH": f"{self.home / 'bin'}:{os.environ['PATH']}", "HOME": str(self.home), "OCI_TENANCY": "tenancy-1", "FAKE_ORACLE": str(path),
            "FIRST_BOOT": str(ORACLE / "first-boot.sh"), "ONION_WAIT": "0", "ONION_POLL": "0", "ONION_SETTLE": "0", "ONION_LOOKS": "4", **extra})
        self.state = json.loads(path.read_text())
        return result

    def launched(self):
        return [options["--availability-domain"] for command, options in self.state["calls"] if command == "compute instance launch"]

    def test_one_run_makes_the_server_and_prints_the_address(self):
        self.state["console"] = ["", console("Started installing"), INSTALLED]
        result = self.run_it()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn(f"WORKING. It has 8 albums.\n\nYour onion address:\n\n  {ADDRESS}\n", result.stdout)
        self.assertEqual(result.stdout.count("Started installing"), 1)
        self.assertEqual(self.launched(), ["AD-1"])
        self.assertEqual(self.state["rules"], ["zero compute-core quotas in tenancy", f"zero {SIZE} in tenancy",
                                               f"set {SIZE} to 200 in tenancy where request.ad = 'AD-1'", "set block-storage quota backup-count to 5 in tenancy"])
        options = next(options for command, options in self.state["calls"] if command == "compute instance launch")
        self.assertEqual((options["--shape"], json.loads(options["--shape-config"]), options["--boot-volume-size-in-gbs"]),
                         ("VM.Standard.A1.Flex", {"ocpus": 1, "memoryInGBs": 1}, "200"))

    def test_running_it_again_changes_nothing(self):
        self.run_it()
        rules, self.state["calls"] = self.state["rules"], []
        result = self.run_it()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn(ADDRESS, result.stdout)
        self.assertEqual(self.launched(), [])
        self.assertEqual(self.state["rules"], rules)
        self.assertNotIn("limits quota update", [command for command, _ in self.state["calls"]])

    def test_no_free_server_is_said_plainly_and_tried_again(self):
        self.state["launches"] = ["Out of host capacity.", "Out of capacity for shape VM.Standard.A1.Flex in availability domain AD-2.", "TooManyRequests", "Out of host capacity.", "made"]
        result = self.run_it()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("NO FREE SERVER", result.stdout)
        self.assertEqual(self.launched(), ["AD-1", "AD-2", "AD-3", "AD-1", "AD-2"])

    def test_any_other_refusal_stops_at_once(self):
        self.state["launches"] = ["QuotaExceeded"]
        result = self.run_it()
        self.assertEqual(result.returncode, 1)
        self.assertIn("QuotaExceeded", result.stderr)
        self.assertIn("NOT WORKING YET", result.stderr)
        self.assertEqual(self.launched(), ["AD-1"])

    def test_a_lost_answer_never_makes_a_second_server(self):
        self.state["launches"] = ["made, answer lost"]
        self.assertEqual(self.run_it().returncode, 0)
        self.assertEqual(self.launched(), ["AD-1"])

    def test_it_makes_nothing_when_it_cannot_see_what_is_there(self):
        for command in ("compute instance list", "limits quota get", "limits quota list"):
            with self.subTest(command):
                self.state["broken"], self.state["calls"] = [command], []
                result = self.run_it()
                self.assertEqual(result.returncode, 1)
                self.assertEqual(result.stderr.count("NOT WORKING YET"), 1)
                self.assertEqual(self.launched(), [])

    def test_it_makes_nothing_without_the_free_only_limits(self):
        self.state["rules"] = []
        result = self.run_it()
        self.assertIn("free-only.sh", result.stderr)
        self.assertEqual(self.launched(), [])

    def test_a_new_server_can_go_somewhere_else_than_a_removed_one(self):
        self.state["rules"] = [f"zero {SIZE} in tenancy", f"set {SIZE} to 200 in tenancy where request.ad = 'AD-3'"]
        self.assertEqual(self.run_it().returncode, 0)
        self.assertEqual(self.state["rules"], [f"zero {SIZE} in tenancy", f"set {SIZE} to 200 in tenancy where request.ad = 'AD-1'"])

    def test_a_stopped_server_is_started(self):
        self.state["server"] = {"id": "server-1", "place": "AD-2", "state": "STOPPED", "self_installing": True}
        self.assertEqual(self.run_it().returncode, 0)
        self.assertEqual(self.launched(), [])

    def test_a_server_from_the_older_script_gets_the_one_line_it_needs(self):
        self.state["server"] = {"id": "server-1", "place": "AD-2", "state": "RUNNING", "self_installing": False}
        result = self.run_it()
        self.assertEqual(result.returncode, 1)
        self.assertRegex(result.stderr, r'ubuntu@203\.0\.113\.7 "curl -fsSL https://raw\.githubusercontent\.com/\S+/onion/system/setup\.sh \| sudo bash"')

    def test_a_server_that_never_finishes_is_not_called_working(self):
        self.state["console"] = [console("Started installing", "Setup stopped: no version has passed its checks yet.")]
        result = self.run_it()
        self.assertEqual(result.returncode, 1)
        self.assertNotIn("WORKING.", result.stdout)
        self.assertIn("no version has passed", result.stdout)

    def test_no_way_to_github_is_explained(self):
        result = self.run_it(OFFLINE="yes")
        self.assertIn("Public network", result.stderr)
        self.assertEqual(self.launched(), [])

    def test_half_a_download_does_nothing(self):
        whole = (ORACLE / "create-server.sh").read_text()
        part = self.home / "part.sh"
        for length in (len(whole) // 3, len(whole) // 2, len(whole) - 5):
            part.write_text(whole[:length])
            (self.home / "oracle.json").write_text(json.dumps(self.state))
            subprocess.run(["bash", str(part)], capture_output=True, timeout=20, check=False, env={
                "PATH": f"{self.home / 'bin'}:{os.environ['PATH']}", "HOME": str(self.home), "FAKE_ORACLE": str(self.home / "oracle.json")})
            self.assertEqual(json.loads((self.home / "oracle.json").read_text())["calls"], [])


if __name__ == "__main__":
    unittest.main()
