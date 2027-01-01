"""Small JSON files, written so a power cut never leaves half a file."""

import fcntl
import json
import os
import time
from contextlib import contextmanager
from datetime import datetime, timezone

from . import config


def read_json(name, default):
    try:
        return json.loads((config.DATA / name).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def write_json(name, value):
    path = config.DATA / name
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f".{path.name}.{os.getpid()}")
    temporary.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    os.replace(temporary, path)


@contextmanager
def lock(wait=0):
    """One sync or update at a time. Yields False when another one holds the lock."""
    config.DATA.mkdir(parents=True, exist_ok=True)
    with open(config.DATA / ".lock", "w") as handle:
        deadline = time.monotonic() + wait
        while True:
            try:
                fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                if time.monotonic() >= deadline:
                    yield False
                    return
                time.sleep(1)
        yield True


def month():
    return datetime.now(timezone.utc).strftime("%Y-%m")


def now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
