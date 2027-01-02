#!/usr/bin/env python3
"""Package, scope, and deploy the museum multiplayer Cloudflare Worker.

Subcommands:

package  Turn the `wrangler deploy --dry-run --outdir` bundle into an exact,
         deterministic release directory (bundle/, wrangler.json, artifact.json)
         after checking that every bundled source stays inside the reviewed
         multiplayer roots.
scope    Credential-free comparison of the release artifact digest with the
         digest the live Worker reports on GET /health. Unknown, unreachable,
         or mismatched deployments require a deploy.
deploy   Read the Cloudflare API token from AWS Secrets Manager with the
         dedicated OIDC role, mask it, and upload the exact prebuilt bundle with
         the pinned Wrangler (`--no-bundle`). The token is passed only through
         the child process environment; it is never printed or written to disk.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import tomllib
import urllib.error
import urllib.request
from urllib.parse import urlsplit, urlunsplit

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from ops.ci.aws_requests import client  # noqa: E402  (boto3 is imported lazily)
PARAMETER_NAME = "/ian-photography/multiplayer/cloudflare-api-token"
# The token's first home, read only until the parameter above exists and the
# deploy role may read it. Remove this once the secret is deleted.
SECRET_NAME = "ian-photography/multiplayer/cloudflare-api-token"
NOT_MOVED_YET = ("ParameterNotFound", "AccessDeniedException")
WORKER_NAME = "ian-photography-museum"
BINDING = {"name": "MUSEUM_ROOM", "class_name": "MuseumRoom"}
# Every bundled input must come from these repository roots; anything else
# (for example a shared frontend utility) must be reviewed and added here,
# because it changes what the Worker executes.
ALLOWED_INPUT_ROOTS = ("multiplayer/src", "src/multiplayer")
SHA = re.compile(r"[0-9a-f]{40}")
DIGEST = re.compile(r"[0-9a-f]{64}")
ACCOUNT = re.compile(r"[0-9a-f]{32}")
TOKEN = re.compile(r"[A-Za-z0-9_-]{32,200}")
POOL = re.compile(r"([a-z]{2}-[a-z]+-\d)_[A-Za-z0-9]{1,55}")
CLIENT = re.compile(r"[A-Za-z0-9]{1,128}")
HOST = re.compile(r"^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$")


class ReleaseError(ValueError):
    """The multiplayer release is unsafe, incomplete, or misconfigured."""


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def load_source_config(path: Path) -> dict:
    try:
        config = tomllib.loads(path.read_text(encoding="utf-8"))
    except (OSError, tomllib.TOMLDecodeError) as error:
        raise ReleaseError("wrangler configuration is unreadable") from error
    if config.get("name") != WORKER_NAME or config.get("main") != "src/worker.js":
        raise ReleaseError("wrangler configuration does not name the museum worker entry")
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(config.get("compatibility_date", ""))):
        raise ReleaseError("wrangler configuration needs an exact compatibility_date")
    bindings = config.get("durable_objects", {}).get("bindings", [])
    if bindings != [BINDING]:
        raise ReleaseError("wrangler configuration must bind exactly one MuseumRoom Durable Object")
    migrations = config.get("migrations", [])
    if not migrations or migrations[0].get("new_sqlite_classes") != ["MuseumRoom"]:
        raise ReleaseError("MuseumRoom must be created as a SQLite-backed class (free plan)")
    if "account_id" in config or "route" in config:
        raise ReleaseError("the account comes from CI variables; use routes for a custom domain")
    for route in config.get("routes", []):
        if (not isinstance(route, dict) or route.get("custom_domain") is not True
                or not HOST.match(str(route.get("pattern", "")))):
            raise ReleaseError("only exact custom_domain routes are allowed")
    if "env" in config:
        raise ReleaseError("named environments are not used; production is the top-level config")
    return config


def check_inputs(metafile: Path, project: Path, repository: Path = ROOT) -> list[str]:
    try:
        inputs = json.loads(metafile.read_text(encoding="utf-8"))["inputs"]
    except (OSError, ValueError, KeyError, TypeError) as error:
        raise ReleaseError("bundle metafile is unreadable") from error
    if not isinstance(inputs, dict) or not inputs:
        raise ReleaseError("bundle metafile lists no inputs")
    repository = repository.resolve()
    allowed = [(repository / root).resolve() for root in ALLOWED_INPUT_ROOTS]
    relative_inputs = []
    for name in inputs:
        path = (project / name).resolve()
        if not any(path.is_relative_to(root) for root in allowed):
            raise ReleaseError("bundle includes a source outside the reviewed multiplayer roots")
        relative_inputs.append(path.relative_to(repository).as_posix())
    return sorted(relative_inputs)


def artifact_digest(release: Path) -> str:
    """Digest of exactly what Wrangler uploads: the bundle and its config."""
    entries = []
    bundle = release / "bundle"
    if not bundle.is_dir() or bundle.is_symlink():
        raise ReleaseError("release bundle directory is missing")
    for path in sorted(bundle.rglob("*")):
        if path.is_symlink():
            raise ReleaseError("release bundle contains a symbolic link")
        if path.is_file():
            entries.append([path.relative_to(release).as_posix(), sha256_bytes(path.read_bytes())])
    config = release / "wrangler.json"
    if not entries or not config.is_file() or config.is_symlink():
        raise ReleaseError("release bundle or deploy configuration is missing")
    entries.append(["wrangler.json", sha256_bytes(config.read_bytes())])
    return sha256_bytes(json.dumps(entries, separators=(",", ":")).encode())


def verified_digest(release: Path) -> str:
    digest = artifact_digest(release)
    try:
        recorded = json.loads((release / "artifact.json").read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise ReleaseError("release artifact record is unreadable") from error
    if recorded.get("artifactSha256") != digest:
        raise ReleaseError("release artifact digest does not match its contents")
    return digest


def protocol_version(path: Path) -> int:
    try:
        match = re.search(r"(?m)^export const PROTOCOL_VERSION = ([1-9][0-9]{0,4})$", path.read_text(encoding="utf-8"))
    except OSError as error:
        raise ReleaseError("shared protocol module is unreadable") from error
    if not match:
        raise ReleaseError("shared protocol module does not declare a literal PROTOCOL_VERSION")
    return int(match.group(1))


def package(source_config: Path, build_dir: Path, metafile: Path, output: Path, repository: Path = ROOT) -> dict:
    config = load_source_config(source_config)
    version = protocol_version(repository / "src" / "multiplayer" / "protocol.js")
    inputs = check_inputs(metafile, source_config.parent, repository)
    if not build_dir.is_dir():
        raise ReleaseError("wrangler build output is missing")
    files = sorted(path for path in build_dir.iterdir())
    names = {path.name for path in files}
    if "worker.js" not in names or names - {"worker.js", "README.md"}:
        raise ReleaseError("wrangler build output must contain only worker.js")
    if any(path.is_symlink() for path in files):
        raise ReleaseError("wrangler build output contains a symbolic link")
    if output.exists():
        raise ReleaseError("release output directory already exists")
    (output / "bundle").mkdir(parents=True)
    shutil.copyfile(build_dir / "worker.js", output / "bundle" / "worker.js")
    deploy_config = {**config, "main": "bundle/worker.js", "no_bundle": True}
    (output / "wrangler.json").write_text(json.dumps(deploy_config, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    record = {
        "schemaVersion": 1,
        "worker": WORKER_NAME,
        "compatibilityDate": config["compatibility_date"],
        "protocolVersion": version,
        "artifactSha256": artifact_digest(output),
        "inputs": inputs,
    }
    (output / "artifact.json").write_text(json.dumps(record, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return record


def endpoint(url: str, path: str) -> str:
    parts = urlsplit(url)
    if parts.scheme not in {"wss", "ws"} or not parts.hostname or parts.path != "/room" or parts.query or parts.fragment:
        raise ReleaseError("multiplayer URL must be wss://host/room")
    if parts.username or parts.password:
        raise ReleaseError("multiplayer URL must not contain credentials")
    loopback = parts.hostname in {"localhost", "127.0.0.1"}
    if parts.scheme == "ws" and not loopback:
        raise ReleaseError("plain ws:// is accepted only for loopback development")
    if not loopback and not HOST.match(parts.hostname):
        raise ReleaseError("multiplayer URL host is invalid")
    scheme = "https" if parts.scheme == "wss" else "http"
    return urlunsplit((scheme, parts.netloc, path, "", ""))


def fetch_health(url: str, *, opener=urllib.request.urlopen, timeout: float = 10.0) -> dict:
    request = urllib.request.Request(
        endpoint(url, "/health"),
        headers={"accept": "application/json", "user-agent": "ian-photography-multiplayer-release"},
    )
    with opener(request, timeout=timeout) as response:
        if response.status != 200:
            raise ReleaseError("multiplayer health check returned an unexpected status")
        body = json.loads(response.read(65_536).decode("utf-8"))
    if not isinstance(body, dict) or body.get("ok") is not True or body.get("service") != "museum-multiplayer":
        raise ReleaseError("multiplayer health response is not the museum worker")
    return body


def release_protocol(release: Path) -> int:
    try:
        value = json.loads((release / "artifact.json").read_text(encoding="utf-8")).get("protocolVersion")
    except (OSError, ValueError) as error:
        raise ReleaseError("release artifact record is unreadable") from error
    if not isinstance(value, int) or isinstance(value, bool) or value < 1:
        raise ReleaseError("release artifact record has no protocol version")
    return value


def scope(release: Path, url: str, *, refuse_protocol_downgrade: bool = False,
          opener=urllib.request.urlopen) -> dict:
    digest = verified_digest(release)
    try:
        health = fetch_health(url, opener=opener)
    except (ReleaseError, OSError, ValueError, urllib.error.URLError):
        health = {}
    deployed = str(health.get("artifact", ""))
    if not DIGEST.fullmatch(deployed):
        deployed = "unknown"
    live_protocol = health.get("protocol")
    if refuse_protocol_downgrade and isinstance(live_protocol, int) and live_protocol > release_protocol(release):
        # Visitors on the newer frontend would be refused with 4002 by an older room.
        raise ReleaseError("this artifact would downgrade the room protocol; redeploy with layers=all")
    return {"deploy_required": deployed != digest, "deployed_artifact": deployed, "artifact": digest}


def read_token(region: str, *, client_factory=None) -> tuple[str, str]:
    """(token, where it was read). Parameter Store is free; Secrets Manager charges for each secret."""
    make = client_factory or client
    try:
        try:
            value = make("ssm", region).get_parameter(Name=PARAMETER_NAME, WithDecryption=True)["Parameter"]["Value"]
            source = "Parameter Store"
        except Exception as error:  # noqa: BLE001 - only the two codes below fall back
            code = (getattr(error, "response", None) or {}).get("Error", {}).get("Code")
            if code not in NOT_MOVED_YET:
                raise
            value = make("secretsmanager", region).get_secret_value(SecretId=SECRET_NAME, VersionStage="AWSCURRENT").get("SecretString")
            source = "Secrets Manager"
    except Exception as error:  # noqa: BLE001 - provider errors may echo request context
        raise ReleaseError("the Cloudflare deploy token could not be read") from error
    if not isinstance(value, str) or not TOKEN.fullmatch(value.strip()):
        raise ReleaseError("the stored Cloudflare deploy token is not a single API token string")
    return value.strip(), source


def wrangler_environment(token: str, account_id: str, base: dict | None = None) -> dict:
    source = os.environ if base is None else base
    # Pass only what Node and Wrangler need; AWS session credentials stay out.
    keep = ("PATH", "HOME", "TMPDIR", "LANG", "CI", "GITHUB_ACTIONS", "NODE_OPTIONS")
    environment = {key: source[key] for key in keep if key in source}
    environment.update({
        "CLOUDFLARE_API_TOKEN": token,
        "CLOUDFLARE_ACCOUNT_ID": account_id,
        "WRANGLER_SEND_METRICS": "false",
        "WRANGLER_LOG": "log",
        "NO_COLOR": "1",
    })
    return environment


def sign_in_settings(pool_id: str, client_id: str) -> list[str]:
    """Public settings with which the Worker checks who may read the status desk."""
    pool = POOL.fullmatch(pool_id)
    if not pool or not CLIENT.fullmatch(client_id):
        raise ReleaseError("the Cognito user pool and client IDs are missing or invalid")
    issuer = f"https://cognito-idp.{pool.group(1)}.amazonaws.com/{pool_id}"
    return ["--var", f"COGNITO_ISSUER:{issuer}", "--var", f"COGNITO_CLIENT_ID:{client_id}"]


def deploy(release: Path, wrangler: Path, release_sha: str, account_id: str, *, user_pool_id: str, client_id: str,
           region: str = "us-west-2", client_factory=None, run=None, emit=print) -> int:
    if not SHA.fullmatch(release_sha):
        raise ReleaseError("release SHA must be exact")
    if not ACCOUNT.fullmatch(account_id):
        raise ReleaseError("CLOUDFLARE_ACCOUNT_ID must be the 32-character account ID")
    sign_in = sign_in_settings(user_pool_id, client_id)
    if not wrangler.is_file():
        raise ReleaseError("the pinned Wrangler executable is missing; run npm ci in multiplayer/")
    digest = verified_digest(release)
    token, source = read_token(region, client_factory=client_factory)
    emit(f"Deploy token read from {source}.")
    with tempfile.TemporaryDirectory(prefix="multiplayer-deploy-") as work:
        workdir = Path(work)
        shutil.copytree(release / "bundle", workdir / "bundle")
        shutil.copyfile(release / "wrangler.json", workdir / "wrangler.json")
        if artifact_digest(workdir) != digest:
            raise ReleaseError("staged deploy files differ from the verified release")
        command = [
            str(wrangler.resolve()), "deploy", "--config", "wrangler.json",
            "--var", f"RELEASE_SHA:{release_sha}",
            "--var", f"ARTIFACT_SHA256:{digest}",
            *sign_in,
            "--message", f"release {release_sha[:12]} artifact {digest[:12]}",
        ]
        try:
            completed = (run or subprocess.run)(command, cwd=workdir, env=wrangler_environment(token, account_id), timeout=600,
                                                check=False, capture_output=True, text=True)
        except subprocess.TimeoutExpired as error:
            raise ReleaseError("wrangler deploy timed out") from error
    # The token is never written to the log, not even to mask it: Wrangler's
    # output is captured and shown with any copy of the token blanked out.
    for stream in (completed.stdout, completed.stderr):
        if stream:
            emit(redact(stream, token))
    return completed.returncode


def redact(text: str, secret: str) -> str:
    return text.replace(secret, "[redacted]") if secret else text


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)
    pack = commands.add_parser("package")
    pack.add_argument("--source-config", type=Path, default=Path("multiplayer/wrangler.toml"))
    pack.add_argument("--build-dir", type=Path, default=Path("multiplayer/dist/worker"))
    pack.add_argument("--metafile", type=Path, default=Path("multiplayer/dist/metafile.json"))
    pack.add_argument("--output", type=Path, required=True)
    pack.add_argument("--repository", type=Path, default=ROOT)
    check = commands.add_parser("scope")
    check.add_argument("--release", type=Path, required=True)
    check.add_argument("--url", required=True)
    check.add_argument("--github-output", type=Path)
    check.add_argument("--refuse-protocol-downgrade", action="store_true")
    ship = commands.add_parser("deploy")
    ship.add_argument("--release", type=Path, required=True)
    ship.add_argument("--wrangler", type=Path, default=Path("multiplayer/node_modules/.bin/wrangler"))
    ship.add_argument("--release-sha", required=True)
    ship.add_argument("--region", default="us-west-2")
    digest = commands.add_parser("digest")
    digest.add_argument("--release", type=Path, required=True)
    args = parser.parse_args(argv)

    try:
        if args.command == "package":
            record = package(args.source_config, args.build_dir, args.metafile, args.output, args.repository)
            print(json.dumps({"artifactSha256": record["artifactSha256"], "inputs": len(record["inputs"])}))
        elif args.command == "digest":
            print(verified_digest(args.release))
        elif args.command == "scope":
            result = scope(args.release, args.url, refuse_protocol_downgrade=args.refuse_protocol_downgrade)
            if args.github_output:
                with args.github_output.open("a", encoding="utf-8") as output:
                    for key, value in result.items():
                        output.write(f"{key}={str(value).lower()}\n")
            print(json.dumps(result, sort_keys=True))
        else:
            return deploy(
                args.release, args.wrangler, args.release_sha,
                os.environ.get("CLOUDFLARE_ACCOUNT_ID", ""), region=args.region,
                user_pool_id=os.environ.get("COGNITO_USER_POOL_ID", ""), client_id=os.environ.get("COGNITO_CLIENT_ID", ""),
            )
    except ReleaseError as error:
        print(f"multiplayer release failed: {error}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
