"""Multiplayer Worker release, smoke, bootstrap role, CSP and workflow contracts."""
import base64
import contextlib
import io
import json
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest
from unittest import mock
import urllib.error

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "ops"))

from ops.ci import artifact_budget, multiplayer_release as release, multiplayer_smoke as smoke  # noqa: E402
import ci_bootstrap_preflight  # noqa: E402
import cloudfront_frontend  # noqa: E402

WORKFLOWS = ROOT / ".github" / "workflows"
QUALITY = (WORKFLOWS / "_quality.yml").read_text(encoding="utf-8")
PRODUCTION = (WORKFLOWS / "release-production.yml").read_text(encoding="utf-8")
MANUAL = (WORKFLOWS / "manual-release.yml").read_text(encoding="utf-8")
BOOTSTRAP = (ROOT / "ops" / "ci_bootstrap_template.yaml").read_text(encoding="utf-8")
BASELINE = json.loads((ROOT / "ops" / "frontend_cloudfront_baseline.json").read_text(encoding="utf-8"))
SHA = "a" * 40
ACCOUNT = "0" * 32
SIGN_IN = {"user_pool_id": "us-west-2_TestPool", "client_id": "testclient1"}
TOKEN = "T" * 40

CONFIG = """
name = "ian-photography-museum"
main = "src/worker.js"
compatibility_date = "2026-11-01"
workers_dev = true
[vars]
ALLOWED_ORIGINS = "https://example.test"
[[durable_objects.bindings]]
name = "MUSEUM_ROOM"
class_name = "MuseumRoom"
[[migrations]]
tag = "v1"
new_sqlite_classes = ["MuseumRoom"]
"""


def write_repository(root: Path, *, config: str = CONFIG, inputs=None, protocol="export const PROTOCOL_VERSION = 3\n",
                     outputs=("worker.js", "README.md")) -> dict:
    project = root / "multiplayer"
    (project / "dist" / "worker").mkdir(parents=True)
    (root / "src" / "multiplayer").mkdir(parents=True)
    (project / "src").mkdir()
    (project / "wrangler.toml").write_text(config, encoding="utf-8")
    (root / "src" / "multiplayer" / "protocol.js").write_text(protocol, encoding="utf-8")
    for name in outputs:
        (project / "dist" / "worker" / name).write_text(f"// {name}\n", encoding="utf-8")
    metafile = project / "dist" / "metafile.json"
    metafile.write_text(json.dumps({"inputs": {name: {} for name in (inputs or ["src/worker.js", "../src/multiplayer/room.js"])}}))
    return {"source_config": project / "wrangler.toml", "build_dir": project / "dist" / "worker",
            "metafile": metafile, "output": root / "release", "repository": root}


class Response:
    def __init__(self, body, status=200):
        self.body = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.status = status

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def read(self, limit):
        return self.body[:limit]


def opener_for(body, status=200):
    def opener(request, timeout):
        opener.request = request
        return Response(body, status)
    return opener


class PackageTests(unittest.TestCase):
    def test_package_is_deterministic_and_records_digest_protocol_and_inputs(self):
        with tempfile.TemporaryDirectory() as folder:
            paths = write_repository(Path(folder))
            record = release.package(**paths)
            output = paths["output"]
            self.assertEqual(sorted(p.relative_to(output).as_posix() for p in output.rglob("*") if p.is_file()),
                             ["artifact.json", "bundle/worker.js", "wrangler.json"])
            deploy_config = json.loads((output / "wrangler.json").read_text())
            self.assertEqual(deploy_config["main"], "bundle/worker.js")
            self.assertIs(deploy_config["no_bundle"], True)
            self.assertEqual(record["protocolVersion"], 3)
            self.assertEqual(record["inputs"], ["multiplayer/src/worker.js", "src/multiplayer/room.js"])
            self.assertEqual(release.verified_digest(output), record["artifactSha256"])
            self.assertEqual(release.release_protocol(output), 3)
            second = release.package(**{**paths, "output": Path(folder) / "again"})
            self.assertEqual(second["artifactSha256"], record["artifactSha256"])
            with self.assertRaisesRegex(release.ReleaseError, "already exists"):
                release.package(**paths)
            (output / "bundle" / "worker.js").write_text("tampered")
            with self.assertRaisesRegex(release.ReleaseError, "does not match"):
                release.verified_digest(output)

    def test_package_refuses_sources_outside_reviewed_roots_and_unexpected_outputs(self):
        cases = [
            ({"inputs": ["../src/utils/helper.js"]}, "outside the reviewed"),
            ({"outputs": ("worker.js", "worker.js.map")}, "only worker.js"),
            ({"outputs": ("index.js",)}, "only worker.js"),
            ({"protocol": "export const PROTOCOL_VERSION = VERSION\n"}, "literal PROTOCOL_VERSION"),
        ]
        for overrides, message in cases:
            with self.subTest(message=message), tempfile.TemporaryDirectory() as folder:
                paths = write_repository(Path(folder), **overrides)
                with self.assertRaisesRegex(release.ReleaseError, message):
                    release.package(**paths)
        with tempfile.TemporaryDirectory() as folder:
            paths = write_repository(Path(folder))
            (paths["build_dir"] / "linked.js").symlink_to(paths["build_dir"] / "worker.js")
            with self.assertRaisesRegex(release.ReleaseError, "only worker.js"):
                release.package(**paths)
            for path in paths["build_dir"].iterdir():
                path.unlink()
            paths["build_dir"].rmdir()
            with self.assertRaisesRegex(release.ReleaseError, "output is missing"):
                release.package(**paths)
            with self.assertRaisesRegex(release.ReleaseError, "unreadable"):
                release.protocol_version(Path(folder) / "missing.js")
        with tempfile.TemporaryDirectory() as folder:
            paths = write_repository(Path(folder))
            target = paths["build_dir"] / "worker.js"
            target.unlink()
            target.symlink_to(paths["metafile"])
            with self.assertRaisesRegex(release.ReleaseError, "symbolic link"):
                release.package(**paths)

    def test_metafile_must_be_readable_and_non_empty(self):
        with tempfile.TemporaryDirectory() as folder:
            metafile = Path(folder) / "meta.json"
            for content in ("not json", json.dumps({}), json.dumps({"inputs": {}})):
                metafile.write_text(content)
                with self.subTest(content=content), self.assertRaises(release.ReleaseError):
                    release.check_inputs(metafile, Path(folder), Path(folder))

    def test_source_configuration_contract(self):
        base = CONFIG
        bad = {
            "worker entry": base.replace('main = "src/worker.js"', 'main = "src/other.js"'),
            "compatibility_date": base.replace('compatibility_date = "2026-11-01"', 'compatibility_date = "latest"'),
            "exactly one MuseumRoom": base.replace('class_name = "MuseumRoom"', 'class_name = "Other"'),
            "SQLite-backed": base.replace('new_sqlite_classes = ["MuseumRoom"]', 'new_classes = ["MuseumRoom"]'),
            "account comes from CI": 'account_id = "abc"\n' + base,
            "custom_domain routes": base.replace("workers_dev = true", 'workers_dev = true\nroutes = [{ pattern = "*.example.test/*" }]'),
            "named environments": base + "\n[env.staging]\nname = \"x\"\n",
            "unreadable": "name = ",
        }
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "wrangler.toml"
            path.write_text(base.replace("workers_dev = true", 'workers_dev = true\nroutes = [{ pattern = "multiplayer.example.test", custom_domain = true }]'))
            self.assertEqual(release.load_source_config(path)["name"], "ian-photography-museum")
            for message, text in bad.items():
                path.write_text(text)
                with self.subTest(message=message), self.assertRaisesRegex(release.ReleaseError, message):
                    release.load_source_config(path)

    def test_repository_config_and_lockfile_pin_wrangler(self):
        config = release.load_source_config(ROOT / "multiplayer" / "wrangler.toml")
        self.assertTrue(config["observability"]["enabled"])
        self.assertIn("https://iantruongphotography.com", config["vars"]["ALLOWED_ORIGINS"])
        self.assertNotIn("localhost", config["vars"]["ALLOWED_ORIGINS"])
        package = json.loads((ROOT / "multiplayer" / "package.json").read_text())
        self.assertRegex(package["devDependencies"]["wrangler"], r"^\d+\.\d+\.\d+$")
        lock = json.loads((ROOT / "multiplayer" / "package-lock.json").read_text())
        self.assertEqual(lock["packages"]["node_modules/wrangler"]["version"], package["devDependencies"]["wrangler"])
        self.assertIn("127.0.0.1", package["scripts"]["dev"])
        self.assertIn("--dry-run", package["scripts"]["build"])

    def test_digest_rejects_missing_or_linked_bundles(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            with self.assertRaisesRegex(release.ReleaseError, "bundle directory"):
                release.artifact_digest(root)
            (root / "bundle").mkdir()
            with self.assertRaisesRegex(release.ReleaseError, "missing"):
                release.artifact_digest(root)
            (root / "bundle" / "worker.js").write_text("x")
            (root / "bundle" / "link.js").symlink_to(root / "bundle" / "worker.js")
            with self.assertRaisesRegex(release.ReleaseError, "symbolic link"):
                release.artifact_digest(root)
            (root / "bundle" / "link.js").unlink()
            (root / "wrangler.json").write_text("{}")
            with self.assertRaisesRegex(release.ReleaseError, "record is unreadable"):
                release.verified_digest(root)
            with self.assertRaisesRegex(release.ReleaseError, "record is unreadable"):
                release.release_protocol(root)
            (root / "artifact.json").write_text(json.dumps({"protocolVersion": True}))
            with self.assertRaisesRegex(release.ReleaseError, "no protocol version"):
                release.release_protocol(root)


class ScopeTests(unittest.TestCase):
    def release_dir(self, folder):
        paths = write_repository(Path(folder))
        record = release.package(**paths)
        return paths["output"], record["artifactSha256"]

    def test_endpoint_accepts_only_exact_room_urls(self):
        self.assertEqual(release.endpoint("wss://room.example.test/room", "/health"), "https://room.example.test/health")
        self.assertEqual(release.endpoint("ws://127.0.0.1:8787/room", "/health"), "http://127.0.0.1:8787/health")
        for url in ["https://room.example.test/room", "wss://room.example.test/", "wss://room.example.test/room?x=1",
                    "ws://room.example.test/room", "wss://u:p@room.example.test/room", "wss://bad_host/room",
                    "wss://room.example.test/room#f"]:
            with self.subTest(url=url), self.assertRaises(release.ReleaseError):
                release.endpoint(url, "/health")

    def test_health_must_be_the_museum_worker(self):
        healthy = {"ok": True, "service": "museum-multiplayer", "artifact": "b" * 64, "protocol": 1}
        opener = opener_for(healthy)
        self.assertEqual(release.fetch_health("wss://room.example.test/room", opener=opener), healthy)
        self.assertEqual(opener.request.full_url, "https://room.example.test/health")
        for body, status in [({"ok": False}, 200), (healthy, 503), ([1], 200)]:
            with self.subTest(body=body, status=status), self.assertRaises(release.ReleaseError):
                release.fetch_health("wss://room.example.test/room", opener=opener_for(body, status))

    def test_scope_skips_only_an_identical_live_artifact_and_fails_toward_deploying(self):
        with tempfile.TemporaryDirectory() as folder:
            output, digest = self.release_dir(folder)
            url = "wss://room.example.test/room"
            same = opener_for({"ok": True, "service": "museum-multiplayer", "artifact": digest, "protocol": 3})
            self.assertEqual(release.scope(output, url, opener=same),
                             {"deploy_required": False, "deployed_artifact": digest, "artifact": digest})
            other = opener_for({"ok": True, "service": "museum-multiplayer", "artifact": "development"})
            self.assertTrue(release.scope(output, url, opener=other)["deploy_required"])

            def unreachable(request, timeout):
                raise urllib.error.URLError("down")
            result = release.scope(output, url, opener=unreachable)
            self.assertEqual((result["deploy_required"], result["deployed_artifact"]), (True, "unknown"))

    def test_lone_protocol_downgrade_is_refused_when_requested(self):
        with tempfile.TemporaryDirectory() as folder:
            output, _ = self.release_dir(folder)
            newer = opener_for({"ok": True, "service": "museum-multiplayer", "artifact": "c" * 64, "protocol": 4})
            self.assertTrue(release.scope(output, "wss://room.example.test/room", opener=newer)["deploy_required"])
            with self.assertRaisesRegex(release.ReleaseError, "downgrade"):
                release.scope(output, "wss://room.example.test/room", refuse_protocol_downgrade=True, opener=newer)

    def test_cli_package_digest_and_scope(self):
        with tempfile.TemporaryDirectory() as folder:
            paths = write_repository(Path(folder))
            argv = ["package", "--source-config", str(paths["source_config"]), "--build-dir", str(paths["build_dir"]),
                    "--metafile", str(paths["metafile"]), "--output", str(paths["output"]), "--repository", folder]
            with contextlib.redirect_stdout(io.StringIO()) as out:
                self.assertEqual(release.main(argv), 0)
            self.assertIn("artifactSha256", out.getvalue())
            with contextlib.redirect_stdout(io.StringIO()) as out:
                self.assertEqual(release.main(["digest", "--release", str(paths["output"])]), 0)
            digest = out.getvalue().strip()
            github_output = Path(folder) / "github-output"
            with mock.patch.object(release, "fetch_health", return_value={"artifact": digest}), \
                    contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(release.main(["scope", "--release", str(paths["output"]), "--url",
                                               "wss://room.example.test/room", "--github-output", str(github_output)]), 0)
            self.assertIn("deploy_required=false\n", github_output.read_text())
            with contextlib.redirect_stderr(io.StringIO()) as errors:
                self.assertEqual(release.main(["digest", "--release", str(Path(folder) / "nothing")]), 2)
            self.assertIn("multiplayer release failed", errors.getvalue())


class DeployTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        paths = write_repository(Path(self.folder.name))
        self.digest = release.package(**paths)["artifactSha256"]
        self.release = paths["output"]
        self.wrangler = Path(self.folder.name) / "wrangler"
        self.wrangler.write_text("#!/bin/sh\n")

    def secrets(self, value=TOKEN, error=None):
        store = mock.Mock()
        if error:
            store.get_parameter.side_effect = error
        else:
            store.get_parameter.return_value = {"Parameter": {"Value": value}}
        factory = mock.Mock(return_value=store)
        return factory, store

    def test_the_old_secret_is_read_only_until_the_token_has_moved(self):
        class ProviderError(Exception):
            def __init__(self, code):
                super().__init__(code)
                self.response = {"Error": {"Code": code}}

        for code in ("ParameterNotFound", "AccessDeniedException"):
            factory, store = self.secrets(error=ProviderError(code))
            store.get_secret_value.return_value = {"SecretString": TOKEN}
            with self.subTest(code=code):
                self.assertEqual(release.read_token("us-west-2", client_factory=factory), (TOKEN, "Secrets Manager"))
                store.get_secret_value.assert_called_once_with(SecretId=release.SECRET_NAME, VersionStage="AWSCURRENT")
        factory, store = self.secrets(error=ProviderError("ThrottlingException"))
        with self.assertRaisesRegex(release.ReleaseError, "could not be read"):
            release.read_token("us-west-2", client_factory=factory)
        store.get_secret_value.assert_not_called()

    def test_deploy_masks_token_and_uploads_only_the_verified_bundle_without_aws_credentials(self):
        factory, secrets = self.secrets(TOKEN + "\n")
        emitted = []
        calls = []

        def run(command, **kwargs):
            workdir = Path(kwargs["cwd"])
            calls.append((command, kwargs, release.artifact_digest(workdir)))
            # Even if Wrangler echoed the token, the log must not show it.
            return subprocess.CompletedProcess(command, 0, stdout=f"Uploaded with {TOKEN}\n", stderr="")

        base = {"PATH": "/bin", "AWS_SECRET_ACCESS_KEY": "aws", "AWS_SESSION_TOKEN": "aws", "HOME": "/h"}
        with mock.patch.dict(release.os.environ, base, clear=True):
            code = release.deploy(self.release, self.wrangler, SHA, ACCOUNT, **SIGN_IN, client_factory=factory, run=run, emit=emitted.append)
        self.assertEqual(code, 0)
        self.assertEqual(emitted, ["Deploy token read from Parameter Store.", "Uploaded with [redacted]\n"])
        self.assertFalse(any(TOKEN in line for line in emitted))
        factory.assert_called_once_with("ssm", "us-west-2")
        secrets.get_parameter.assert_called_once_with(Name=release.PARAMETER_NAME, WithDecryption=True)
        command, kwargs, staged_digest = calls[0]
        self.assertEqual(staged_digest, self.digest)
        self.assertEqual(command[1:4], ["deploy", "--config", "wrangler.json"])
        self.assertIn(f"RELEASE_SHA:{SHA}", command)
        self.assertIn(f"ARTIFACT_SHA256:{self.digest}", command)
        self.assertIn("COGNITO_ISSUER:https://cognito-idp.us-west-2.amazonaws.com/us-west-2_TestPool", command)
        self.assertIn("COGNITO_CLIENT_ID:testclient1", command)
        self.assertNotIn(TOKEN, " ".join(command))
        env = kwargs["env"]
        self.assertEqual(env["CLOUDFLARE_API_TOKEN"], TOKEN)
        self.assertEqual(env["CLOUDFLARE_ACCOUNT_ID"], ACCOUNT)
        self.assertFalse(any(key.startswith("AWS_") for key in env))
        self.assertEqual(env["WRANGLER_SEND_METRICS"], "false")

    def test_deploy_fails_closed_without_leaking_provider_errors(self):
        cases = [
            ({"release_sha": "abc"}, "exact"),
            ({"account_id": "acct"}, "32-character"),
            ({"wrangler": Path(self.folder.name) / "missing"}, "Wrangler executable"),
            ({"user_pool_id": ""}, "Cognito"),
            ({"client_id": "two words"}, "Cognito"),
        ]
        factory, _ = self.secrets()
        for overrides, message in cases:
            arguments = {"release_sha": SHA, "account_id": ACCOUNT, "wrangler": self.wrangler, **SIGN_IN, **overrides}
            with self.subTest(message=message), self.assertRaisesRegex(release.ReleaseError, message):
                release.deploy(self.release, arguments["wrangler"], arguments["release_sha"], arguments["account_id"],
                               user_pool_id=arguments["user_pool_id"], client_id=arguments["client_id"],
                               client_factory=factory, run=mock.Mock(), emit=mock.Mock())
        for factory, message in [(self.secrets(error=RuntimeError("arn:secret:leak"))[0], "could not be read"),
                                 (self.secrets(value="two words")[0], "single API token"),
                                 (self.secrets(value=None)[0], "single API token")]:
            with self.subTest(message=message):
                with self.assertRaises(release.ReleaseError) as raised:
                    release.deploy(self.release, self.wrangler, SHA, ACCOUNT, **SIGN_IN, client_factory=factory, run=mock.Mock(), emit=mock.Mock())
                self.assertIn(message, str(raised.exception))
                self.assertNotIn("leak", str(raised.exception))

    def test_deploy_reports_wrangler_failure_timeout_and_staging_mismatch(self):
        factory, _ = self.secrets()
        failed = mock.Mock(return_value=subprocess.CompletedProcess([], 1))
        self.assertEqual(release.deploy(self.release, self.wrangler, SHA, ACCOUNT, **SIGN_IN, client_factory=factory, run=failed, emit=mock.Mock()), 1)
        timeout = mock.Mock(side_effect=subprocess.TimeoutExpired("wrangler", 600))
        with self.assertRaisesRegex(release.ReleaseError, "timed out"):
            release.deploy(self.release, self.wrangler, SHA, ACCOUNT, **SIGN_IN, client_factory=factory, run=timeout, emit=mock.Mock())
        with mock.patch.object(release, "artifact_digest", side_effect=[self.digest, "different"]), \
                self.assertRaisesRegex(release.ReleaseError, "staged deploy files"):
            release.deploy(self.release, self.wrangler, SHA, ACCOUNT, **SIGN_IN, client_factory=factory, run=failed, emit=mock.Mock())

    def test_cli_deploy_reads_account_from_environment_and_default_client(self):
        factory, _ = self.secrets()
        run = mock.Mock(return_value=subprocess.CompletedProcess([], 0))
        with mock.patch.object(release, "client", factory), mock.patch.object(release.subprocess, "run", run), \
                mock.patch.dict(release.os.environ, {"CLOUDFLARE_ACCOUNT_ID": ACCOUNT, "COGNITO_USER_POOL_ID": SIGN_IN["user_pool_id"],
                                                       "COGNITO_CLIENT_ID": SIGN_IN["client_id"]}), \
                contextlib.redirect_stdout(io.StringIO()) as out:
            code = release.main(["deploy", "--release", str(self.release), "--wrangler", str(self.wrangler), "--release-sha", SHA])
        self.assertEqual(code, 0)
        self.assertNotIn("add-mask", out.getvalue())
        self.assertEqual(release.redact("plain", ""), "plain")
        self.assertEqual(release.wrangler_environment("t", ACCOUNT, {"PATH": "/bin"})["PATH"], "/bin")


class FakeSocket:
    def __init__(self, incoming=b"", chunk=7):
        self.incoming = incoming
        self.chunk = chunk
        self.sent = b""
        self.closed = False
        self.timeout = None
        self.fail_send = False

    def recv(self, size):
        data, self.incoming = self.incoming[:min(size, self.chunk)], self.incoming[min(size, self.chunk):]
        return data

    def sendall(self, data):
        if self.fail_send:
            raise OSError("closed")
        self.sent += data

    def settimeout(self, value):
        self.timeout = value

    def close(self):
        self.closed = True


def frame(opcode, payload=b"", *, masked=False, fin=True, length_override=None):
    first = (0x80 if fin else 0) | opcode
    length = len(payload) if length_override is None else length_override
    mask_bit = 0x80 if masked else 0
    if length < 126:
        head = struct.pack("!BB", first, mask_bit | length)
    elif length < 1 << 16:
        head = struct.pack("!BBH", first, mask_bit | 126, length)
    else:
        head = struct.pack("!BBQ", first, mask_bit | 127, length)
    if masked:
        mask = b"\x01\x02\x03\x04"
        return head + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
    return head + payload


def text(message):
    return frame(0x1, json.dumps(message).encode())


KEY = base64.b64encode(b"0123456789abcdef").decode()


def upgrade_response(status=101, accept=None, extra=b""):
    if status != 101:
        return f"HTTP/1.1 {status} Forbidden\r\ncontent-type: text/plain\r\n\r\nOrigin not allowed.".encode()
    accept = smoke.accept_key(KEY) if accept is None else accept
    return (f"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
            f"Sec-WebSocket-Accept: {accept}\r\n\r\n").encode() + extra


class WebSocketClientTests(unittest.TestCase):
    def test_frames_encode_with_masks_and_extended_lengths(self):
        mask = b"\x00\x00\x00\x00"
        self.assertEqual(smoke.encode_frame(0x1, b"hi", mask), b"\x81\x82" + mask + b"hi")
        self.assertEqual(smoke.encode_frame(0x1, b"x" * 200, mask)[1:4], b"\xfe\x00\xc8")
        self.assertEqual(smoke.encode_frame(0x2, b"x" * 70_000, mask)[1], 0xFF)
        self.assertEqual(len(smoke.encode_frame(0x8, b"")), 6)

    def test_connection_reads_masked_extended_and_fragmented_messages(self):
        payload = json.dumps({"type": "welcome", "pad": "x" * 300}).encode()
        stream = frame(0x9, b"p") + frame(0xA) + frame(0x1, payload[:10], fin=False) + frame(0x0, payload[10:])
        stream += frame(0x1, b'{"type":"pong"}', masked=True)
        sock = FakeSocket(stream)
        connection = smoke.Connection(sock)
        self.assertEqual(connection.receive_json()["type"], "welcome")
        self.assertEqual(connection.receive_json(), {"type": "pong"})
        self.assertTrue(sock.sent.startswith(b"\x8a\x81"))
        huge = smoke.Connection(FakeSocket(frame(0x1, b"", length_override=70_000)[:10]))
        with self.assertRaisesRegex(smoke.SmokeError, "closed the connection"):
            huge.read_frame()
        oversized = smoke.Connection(FakeSocket(frame(0x1, b"", length_override=smoke.MAX_FRAME_BYTES + 1)))
        with self.assertRaisesRegex(smoke.SmokeError, "oversized"):
            oversized.read_frame()

    def test_connection_reports_close_codes_and_bad_frames(self):
        for stream, message in [
            (frame(0x8, struct.pack("!H", 4001)), "code 4001"),
            (frame(0x8), "code 1005"),
            (frame(0x2, b"bin"), "unexpected frame"),
            (b"", "closed the connection"),
        ]:
            with self.subTest(message=message), self.assertRaisesRegex(smoke.SmokeError, message):
                smoke.Connection(FakeSocket(stream)).receive_json()
        with mock.patch.object(smoke, "MAX_FRAME_BYTES", 4):
            with self.assertRaisesRegex(smoke.SmokeError, "unreadable"):
                smoke.Connection(FakeSocket(frame(0x1, b"{{{") + frame(0x0, b"{{"))).receive_json()

    def test_close_sends_close_frame_and_tolerates_dead_sockets(self):
        sock = FakeSocket()
        smoke.Connection(sock).close()
        self.assertTrue(sock.sent.startswith(b"\x88\x82"))
        self.assertTrue(sock.closed)
        dead = FakeSocket()
        dead.fail_send = True
        smoke.Connection(dead).close()
        self.assertTrue(dead.closed)

    def handshake(self, response, url="ws://127.0.0.1:8787/room"):
        sock = FakeSocket(response, chunk=4096)
        connect = mock.Mock(return_value=sock)
        return sock, connect, smoke.handshake(url, "https://site.test", connect=connect, key=KEY)

    def test_tls_context_verifies_and_refuses_tls_before_1_2(self):
        context = smoke.tls_context()
        self.assertEqual(context.minimum_version, smoke.ssl.TLSVersion.TLSv1_2)
        self.assertEqual(context.verify_mode, smoke.ssl.CERT_REQUIRED)
        self.assertTrue(context.check_hostname)

    def test_handshake_upgrades_with_origin_and_validates_accept(self):
        sock, connect, (status, connection) = self.handshake(upgrade_response(extra=text({"type": "x"})))
        self.assertEqual(status, 101)
        connect.assert_called_once_with(("127.0.0.1", 8787), timeout=10.0)
        request = sock.sent.decode()
        self.assertIn("GET /room HTTP/1.1", request)
        self.assertIn("Origin: https://site.test", request)
        self.assertIn(f"Sec-WebSocket-Key: {KEY}", request)
        self.assertEqual(connection.receive_json(), {"type": "x"})

        sock, _, (status, connection) = self.handshake(upgrade_response(403))
        self.assertEqual((status, connection), (403, None))
        self.assertTrue(sock.closed)
        for response, message in [(upgrade_response(accept="wrong"), "accept key"), (b"HTTP/1.1 101", "incomplete"),
                                  (b"garbage\r\n\r\n", "malformed")]:
            with self.subTest(message=message), self.assertRaisesRegex(smoke.SmokeError, message):
                self.handshake(response)

    def test_secure_handshake_wraps_with_tls_and_server_name(self):
        raw = FakeSocket()
        tls = FakeSocket(upgrade_response(), chunk=4096)
        context = mock.Mock()
        context.wrap_socket.return_value = tls
        status, _ = smoke.handshake("wss://room.example.test/room", "https://site.test",
                                    connect=mock.Mock(return_value=raw), context=context, key=KEY)
        self.assertEqual(status, 101)
        context.wrap_socket.assert_called_once_with(raw, server_hostname="room.example.test")


class SmokeFlowTests(unittest.TestCase):
    def opener(self, *connections):
        queue = list(connections)

        def open_socket(url, origin):
            open_socket.origins.append(origin)
            return queue.pop(0)
        open_socket.origins = []
        return open_socket

    def live(self, *messages):
        sock = FakeSocket(b"".join(text(message) for message in messages), chunk=4096)
        return sock, smoke.Connection(sock)

    def test_room_check_requires_origin_guard_welcome_and_pong(self):
        sock, connection = self.live({"type": "welcome", "version": 1}, {"type": "pose"}, {"type": "pong"})
        opener = self.opener((403, None), (101, connection))
        self.assertEqual(smoke.check_room("wss://room.example.test/room", "https://site.test", 1, open_socket=opener), "welcomed")
        self.assertEqual(opener.origins, [smoke.HOSTILE_ORIGIN, "https://site.test"])
        self.assertIn(b"\x81", sock.sent)
        self.assertTrue(sock.closed)

    def test_room_check_accepts_a_room_that_is_resting_or_full(self):
        # A release on a day the free allowance ran out, or with every room
        # full, must not fail: the Worker is live and turning people away.
        now = 1_700_000_000.0
        hour = 60 * 60 * 1000
        for message, outcome in [
            ({"type": "resting", "until": int(now * 1000) + 5 * hour}, "resting"),
            ({"type": "resting", "until": int(now * 1000) + hour, "reason": "address"}, "resting"),
            ({"type": "full", "maxVisitors": 12, "rooms": 4}, "full"),
        ]:
            with self.subTest(outcome=outcome):
                sock, connection = self.live(message)
                opener = self.opener((403, None), (101, connection))
                self.assertEqual(smoke.check_room("wss://r.test/room", "https://site.test", 1, open_socket=opener,
                                                  now=lambda: now), outcome)
                self.assertTrue(sock.closed)
        # A resting time in the past, or more than a day ahead, is not a real rest.
        for until in (int(now * 1000) - 1, int(now * 1000) + 27 * hour, "soon", True):
            with self.subTest(until=until), self.assertRaisesRegex(smoke.SmokeError, "did not welcome"):
                smoke.check_room("wss://r.test/room", "https://site.test", 1, now=lambda: now,
                                 open_socket=self.opener((403, None), (101, self.live({"type": "resting", "until": until})[1])))
        self.assertEqual(smoke.smoke("wss://r.test/room", "https://site.test", None,
                                     health=mock.Mock(return_value={"protocol": 1}), room=mock.Mock(return_value="resting"))["room"],
                         "resting")

    def test_room_check_failures(self):
        cases = [
            ([(101, None)], "hostile origin"),
            ([(403, None), (403, None)], "HTTP 403"),
            ([(403, None), (101, self.live({"type": "full"})[1])], "did not welcome"),
            ([(403, None), (101, self.live({"type": "welcome", "version": 2})[1])], "did not welcome"),
            ([(403, None), (101, self.live({"type": "welcome", "version": 1}, *[{"type": "pose"}] * 8)[1])], "ping"),
        ]
        for responses, message in cases:
            with self.subTest(message=message), self.assertRaisesRegex(smoke.SmokeError, message):
                smoke.check_room("wss://room.example.test/room", "https://site.test", 1, open_socket=self.opener(*responses))

    def test_smoke_checks_artifact_and_protocol_before_the_room(self):
        room = mock.Mock()
        health = mock.Mock(return_value={"artifact": "d" * 64, "protocol": 2})
        result = smoke.smoke("wss://r.test/room", "https://site.test", "d" * 64, health=health, room=room)
        self.assertEqual(result["protocol"], 2)
        room.assert_called_once_with("wss://r.test/room", "https://site.test", 2)
        with self.assertRaisesRegex(smoke.SmokeError, "expected artifact"):
            smoke.smoke("wss://r.test/room", "https://site.test", "e" * 64, health=health, room=room)
        for version in (None, True, 0):
            with self.subTest(version=version), self.assertRaisesRegex(smoke.SmokeError, "protocol"):
                smoke.smoke("wss://r.test/room", "o", None, health=mock.Mock(return_value={"protocol": version}), room=room)

    def test_main_retries_then_reports_without_secrets(self):
        args = ["--url", "wss://r.test/room", "--origin", "https://site.test/", "--attempts", "3", "--retry-delay", "0"]
        run = mock.Mock(side_effect=[OSError("reset"), smoke.SmokeError("not yet"), {"health": "ok"}])
        sleep = mock.Mock()
        with contextlib.redirect_stdout(io.StringIO()) as out, contextlib.redirect_stderr(io.StringIO()) as errors:
            self.assertEqual(smoke.main(args, run=run, sleep=sleep), 0)
        self.assertEqual(run.call_args.args[1], "https://site.test")
        self.assertEqual(sleep.call_count, 2)
        self.assertIn("transport error", errors.getvalue())
        self.assertIn('"health": "ok"', out.getvalue())
        failing = mock.Mock(side_effect=release.ReleaseError("bad url"))
        with contextlib.redirect_stderr(io.StringIO()) as errors:
            self.assertEqual(smoke.main(args[:4] + ["--attempts", "1"], run=failing, sleep=sleep), 1)
        self.assertIn("bad url", errors.getvalue())


class BudgetTests(unittest.TestCase):
    def test_multiplayer_bundle_budget(self):
        section = {"fileCount": 1, "bundleBytes": 100, "bundleGzipBytes": 100}
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "worker.js").write_text("export default {}\n")
            evidence = artifact_budget.evaluate_multiplayer(root, section)
            self.assertTrue(evidence["passed"])
            (root / "worker.js").write_text("x" * 500)
            self.assertEqual(artifact_budget.evaluate_multiplayer(root, section)["violations"][0]["subject"], "bundleBytes")
            (root / "notes.txt").write_text("x")
            with self.assertRaises(artifact_budget.BudgetError):
                artifact_budget.evaluate_multiplayer(root, section)
            with self.assertRaises(artifact_budget.BudgetError):
                artifact_budget.evaluate_multiplayer(root, None)
            (root / "notes.txt").unlink()
            output = root / "evidence.json"
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(artifact_budget.main(["--output", str(output), "multiplayer", "--root", str(root)]), 0)
            self.assertEqual(json.loads(output.read_text())["kind"], "multiplayer-artifact-budget")
        config = json.loads((ROOT / "ops/ci/artifact_budgets.json").read_text())["multiplayer"]
        # Workers Free uploads are capped at 3 MB compressed; stay far below.
        self.assertLess(config["bundleGzipBytes"], 3_000_000)


class BootstrapAndPreflightTests(unittest.TestCase):
    def role(self):
        start = BOOTSTRAP.index("  MultiplayerDeployRole:")
        return BOOTSTRAP[start:BOOTSTRAP.index("\n  AuditRole:", start)]

    def test_role_reads_only_the_exact_current_token(self):
        role = self.role()
        self.assertIn("RoleName: ian-photography-github-production-multiplayer", role)
        self.assertIn("token.actions.githubusercontent.com:sub: !Sub 'repo:iant4093/photographywebsite:ref:refs/heads/${DefaultBranch}'", role)
        self.assertIn("Action: ssm:GetParameter\n", role)
        self.assertIn(":parameter/${MultiplayerTokenSecretName}'", role)
        self.assertIn("Action: secretsmanager:GetSecretValue", role)
        self.assertIn("secret:${MultiplayerTokenSecretName}-??????", role)
        self.assertIn("secretsmanager:VersionStage: AWSCURRENT", role)
        self.assertIn("DenyEveryOtherSecretRead", role)
        self.assertNotRegex(role, r"(?m)^\s+(- |Action: )kms:")
        self.assertNotIn("Resource: '*'\n                Condition", role)
        for forbidden in ("s3:", "cloudformation:", "iam:", "sts:TagSession"):
            self.assertNotIn(forbidden, role)
        self.assertIn("AllowedValues: [ian-photography/multiplayer/cloudflare-api-token]", BOOTSTRAP)
        self.assertIn("  MultiplayerRoleArn:", BOOTSTRAP)
        self.assertEqual(release.PARAMETER_NAME, ci_bootstrap_preflight.MULTIPLAYER_PARAMETER_NAME)
        self.assertEqual(release.PARAMETER_NAME, f"/{release.SECRET_NAME}")

    def parameter(self, **overrides):
        return {"Parameters": [{"Name": ci_bootstrap_preflight.MULTIPLAYER_PARAMETER_NAME, "Type": "SecureString",
                                "KeyId": "alias/aws/ssm", "Tier": "Standard", **overrides}]}

    def test_preflight_checks_parameter_metadata_only(self):
        self.assertEqual(ci_bootstrap_preflight.validate_multiplayer_parameter(self.parameter()), {"multiplayerToken": "present"})
        for response, message in [
            ({}, "does not exist"),
            (self.parameter(Name="/other"), "does not exist"),
            (self.parameter(Type="String"), "not encrypted"),
            (self.parameter(KeyId="arn:aws:kms:us-west-2:123456789012:key/abc"), "AWS-managed"),
            (self.parameter(Tier="Advanced"), "free Standard tier"),
        ]:
            with self.subTest(message=message), self.assertRaisesRegex(SystemExit, message):
                ci_bootstrap_preflight.validate_multiplayer_parameter(response)

        calls = []

        def aws(arguments, profile, region):
            calls.append(arguments)
            if arguments[0] == "sts":
                return {"Account": "123456789012"}
            if arguments[0] == "iam":
                return {"OpenIDConnectProviderList": []}
            return self.parameter()

        with mock.patch.object(ci_bootstrap_preflight, "aws_json", side_effect=aws):
            result = ci_bootstrap_preflight.validate_preflight(
                provider_mode="create", existing_provider_arn="", expected_account_id="123456789012",
                stack_name="ian-photography-ci-bootstrap", region="us-west-2", profile=None,
                check_multiplayer_token=True)
        self.assertEqual(calls[-1][:2], ["ssm", "describe-parameters"])
        self.assertFalse(any("get-parameter" in call for call in calls))
        self.assertEqual(result["multiplayerToken"], "present")


class CspAndScopeTests(unittest.TestCase):
    args = dict(media_domain="media.example.test", api_id="api", region="us-west-2", bucket="media")

    def test_multiplayer_origin_is_added_only_to_connect_src(self):
        without = cloudfront_frontend.render_csp(BASELINE, **self.args)
        self.assertNotIn("  ", without)
        self.assertNotIn("{multiplayer_origin}", without)
        rendered = cloudfront_frontend.render_csp(BASELINE, **self.args, multiplayer_origin="wss://Room.Example.test/")
        directives = {part.split()[0]: part.split()[1:] for part in rendered.split(";") if part.strip()}
        self.assertIn("wss://room.example.test", directives["connect-src"])
        self.assertEqual([name for name, values in directives.items() if "wss://room.example.test" in values], ["connect-src"])
        for value in ("https://room.example.test", "wss://*.workers.dev", "wss://room.example.test/room", "ws://room.test"):
            with self.subTest(value=value), self.assertRaises(SystemExit):
                cloudfront_frontend.render_csp(BASELINE, **self.args, multiplayer_origin=value)


    def test_gallery_model_textures_may_be_fetched_from_blob_urls(self):
        # GLTFLoader hands embedded textures to ImageBitmapLoader, which fetch()es
        # a blob: URL in Chrome and Firefox. Without blob: in connect-src every
        # visitor avatar renders untextured (all white) in production.
        rendered = cloudfront_frontend.render_csp(BASELINE, **self.args)
        directives = {part.split()[0]: part.split()[1:] for part in rendered.split(";") if part.strip()}
        self.assertIn("blob:", directives["connect-src"])
        self.assertIn("blob:", directives["img-src"])


class WorkflowContractTests(unittest.TestCase):
    def job(self, source, name):
        start = source.index(f"\n  {name}:\n")
        following = [source.find(f"\n  {other}:\n", start + 1) for other in
                     ("quality", "attest", "backend-plan", "backend-deploy", "backend-smoke", "multiplayer-deploy",
                      "frontend-deploy", "release-storage-cleanup", "release-record", "backend-only-smoke",
                      "prepare", "multiplayer", "dependency-workflow-security", "codeql", "quality-gate")]
        end = min([index for index in following if index > start] or [len(source)])
        return source[start:end]

    def test_quality_gate_has_a_multiplayer_coverage_domain_and_exact_artifact(self):
        job = self.job(QUALITY, "multiplayer")
        for expected in ("npm ci --ignore-scripts --prefix multiplayer", "npm run test:coverage --prefix multiplayer",
                         "npm run build --prefix multiplayer", "multiplayer_release.py package --output release-multiplayer",
                         "build-manifest release-multiplayer", "name: release-multiplayer", "inputs.publish_release_artifacts"):
            self.assertIn(expected, job)
        self.assertIn("      - multiplayer\n", QUALITY.split("  quality-gate:")[1])
        self.assertIn("VITE_MULTIPLAYER_URL: ${{ vars.VITE_MULTIPLAYER_URL || '' }}", QUALITY)
        self.assertIn("npm audit --audit-level=low --prefix multiplayer", QUALITY)
        vitest = (ROOT / "multiplayer" / "vitest.config.js").read_text()
        for metric in ("lines: 80", "branches: 80"):
            self.assertIn(metric, vitest)

    def test_production_deploys_the_attested_worker_before_the_frontend(self):
        for workflow in (PRODUCTION, MANUAL):
            self.assertIn("COGNITO_USER_POOL_ID: ${{ vars.VITE_COGNITO_USER_POOL_ID }}", self.job(workflow, "multiplayer-deploy"))
            self.assertIn("COGNITO_CLIENT_ID: ${{ vars.VITE_COGNITO_CLIENT_ID }}", self.job(workflow, "multiplayer-deploy"))
        job = self.job(PRODUCTION, "multiplayer-deploy")
        self.assertIn("needs: attest", job)
        self.assertIn("if: vars.VITE_MULTIPLAYER_URL != ''", job)
        self.assertIn("role-to-assume: ${{ vars.AWS_MULTIPLAYER_ROLE_ARN }}", job)
        self.assertIn("verify-manifest release/multiplayer", job)
        self.assertLess(job.index("multiplayer_release.py scope"), job.index("multiplayer_release.py deploy"))
        self.assertLess(job.index("multiplayer_release.py deploy"), job.index("multiplayer_smoke.py"))
        self.assertIn("npm ci --ignore-scripts --prefix multiplayer", job)
        self.assertNotIn("npx wrangler", PRODUCTION + MANUAL)
        self.assertNotIn("secrets.", PRODUCTION + MANUAL + QUALITY)
        self.assertNotIn("cache:", job)
        self.assertIn("needs: [attest, backend-smoke, multiplayer-deploy]", self.job(PRODUCTION, "frontend-deploy"))
        self.assertIn("subject-path: release/multiplayer/manifest.json", self.job(PRODUCTION, "attest"))

    def test_manual_release_supports_multiplayer_and_guards_protocol_rollback(self):
        self.assertIn("options: [frontend, backend, multiplayer, both, all]", MANUAL)
        job = self.job(MANUAL, "multiplayer-deploy")
        self.assertIn("--refuse-protocol-downgrade", job)
        self.assertIn("gh attestation verify release/multiplayer/manifest.json", MANUAL)
        frontend = self.job(MANUAL, "frontend-deploy")
        self.assertIn("needs.multiplayer-deploy.result == 'success'", frontend)

    def test_dependabot_tracks_the_worker_lockfile(self):
        self.assertIn("directory: /multiplayer", (ROOT / ".github" / "dependabot.yml").read_text())


if __name__ == "__main__":
    unittest.main()
