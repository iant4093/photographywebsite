"""Install the newest version whose checks passed on GitHub, and go back if it fails here.

The server asks GitHub's public pages. GitHub holds no login for this server,
and nothing has to be open for it to reach in.
"""

import json
import logging
import os
import re
import shutil
import subprocess
import sys
import tarfile
import time
import urllib.error
import urllib.request
from pathlib import Path

from . import build, config, store
from .source import USER_AGENT

logger = logging.getLogger("onion.update")

RUNS = (f"https://api.github.com/repos/{config.REPOSITORY}/actions/workflows/onion.yml/runs"
        "?branch=main&event=push&status=success&per_page=1")
ARCHIVE = f"https://codeload.github.com/{config.REPOSITORY}/tar.gz"
ARCHIVE_LIMIT = 300 * 1000 * 1000
NEEDED = ("onion/", "public/apps/", "public/images/heroes/", "public/favicon.svg", "src/utils/", "src/pages/", "src/components/",
          "src/index.css", "src/linen.css", "src/dark-theme.css", "backend/functions/explore_index.py")


class UpdateError(Exception):
    """The new version did not install. The old one is still in use."""


def _get(address, accept="application/json"):
    return urllib.request.urlopen(urllib.request.Request(address, headers={"User-Agent": USER_AGENT, "Accept": accept}), timeout=60)


def newest():
    """(commit, run number) of the newest push to main that passed the onion checks, or None."""
    with _get(RUNS) as response:
        runs = json.load(response).get("workflow_runs") or []
    for run in runs:
        commit = str(run.get("head_sha") or "")
        if (re.fullmatch(r"[0-9a-f]{40}", commit) and run.get("head_branch") == "main" and run.get("event") == "push"
                and run.get("conclusion") == "success" and (run.get("head_repository") or {}).get("full_name") == config.REPOSITORY):
            return commit, int(run["run_number"])
    return None


def download(commit):
    """Unpack only the parts this site uses into a new release folder."""
    releases = config.INSTALL / "releases"
    releases.mkdir(parents=True, exist_ok=True)
    target, temporary = releases / commit, releases / f".{commit}"
    shutil.rmtree(temporary, ignore_errors=True)
    temporary.mkdir()
    archive = temporary / "source.tar.gz"
    received = 0
    with _get(f"{ARCHIVE}/{commit}", "application/gzip") as response, open(archive, "wb") as output:
        while chunk := response.read(256 * 1024):
            received += len(chunk)
            if received > ARCHIVE_LIMIT:
                raise UpdateError("the download is far too large")
            output.write(chunk)
    with tarfile.open(archive) as source:
        for member in source:
            _, _, name = member.name.partition("/")
            if member.isfile() and name.startswith(NEEDED):
                member.name = name
                source.extract(member, temporary, filter="data")
    archive.unlink()
    shutil.rmtree(target, ignore_errors=True)
    os.replace(temporary, target)
    return target


def run_release(release, *arguments, timeout=900):
    subprocess.run([sys.executable, "-m", "onion_site", *arguments], cwd=release / "onion", check=True, timeout=timeout)


def healthy(commit, wait=60):
    """Whether visitors now get this version: its pages through nginx, and its search program."""
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    deadline = time.monotonic() + wait
    while True:
        try:
            pages = opener.open(f"{config.FRONT_URL}/version.txt", timeout=10).read().decode().strip()
            search = json.load(opener.open(f"http://127.0.0.1:{config.WEB_PORT}/health", timeout=10))["release"]
            front = opener.open(f"{config.FRONT_URL}/", timeout=10).read()
            found = opener.open(f"{config.FRONT_URL}/search?q=a", timeout=10).read()
            if pages == search == commit and b"</html>" in front and b"</html>" in found:
                return True
        except (OSError, ValueError, KeyError):
            pass
        if time.monotonic() >= deadline:
            return False
        time.sleep(3)


def install(commit, *, check_front=True):
    """Test the new release on its own, switch to it, and switch back if visitors would see a problem."""
    link = config.INSTALL / "current"
    previous = Path(os.path.realpath(link)) if link.exists() else None
    release = download(commit)
    try:
        run_release(release, "check")
    except subprocess.SubprocessError as error:
        shutil.rmtree(release, ignore_errors=True)
        raise UpdateError("its own checks failed on this server") from error
    # Before the first copy there are no pages to rebuild or to ask for.
    has_pages = bool(store.read_json("catalog.json", {}).get("albums"))
    build.switch(link, release)
    try:
        if has_pages:
            run_release(release, "build")
        if check_front and has_pages and not healthy(commit):
            raise UpdateError("pages did not open after the switch")
    except (UpdateError, subprocess.SubprocessError) as error:
        if previous:
            build.switch(link, previous)
            if has_pages:
                run_release(previous, "build")
        raise UpdateError(str(error) if isinstance(error, UpdateError) else "its pages could not be built") from error
    for old in (config.INSTALL / "releases").iterdir():
        if old not in (release, previous):
            shutil.rmtree(old, ignore_errors=True)


def run(*, check_front=True):
    """One look for a newer version. Returns a process exit code."""
    state = store.read_json("update.json", {})
    try:
        found = newest()
    except (OSError, ValueError) as error:
        logger.warning("could not ask GitHub: %s", type(error).__name__)
        return 0
    state["checked"] = store.now()
    if not found or found[0] in (state.get("release"), state.get("failed")) or found[1] < state.get("run", 0):
        store.write_json("update.json", state)
        return 0
    commit, number = found
    with store.lock(wait=45 * 60) as held:
        if not held:
            return 0
        try:
            install(commit, check_front=check_front)
        except (OSError, urllib.error.URLError, tarfile.TarError) as error:
            # A broken download says nothing about the version, so try again next time.
            logger.warning("update did not download: %s", type(error).__name__)
            return 1
        except UpdateError as error:
            logger.error("update %s was not installed: %s", commit[:7], error)
            store.write_json("update.json", {**state, "failed": commit, "reason": str(error), "failed_at": store.now()})
            return 1
    store.write_json("update.json", {"release": commit, "run": number, "installed": store.now(), "checked": store.now()})
    logger.info("installed %s", commit[:7])
    return 0
