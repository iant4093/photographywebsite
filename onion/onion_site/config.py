"""Where things live and how much the server may copy. Everything has one default."""

import json
import os
from pathlib import Path

SITE = os.environ.get("ONION_SOURCE_SITE", "https://iantruongphotography.com").rstrip("/")
REPOSITORY = "iant4093/photographywebsite"
GITHUB = f"https://github.com/{REPOSITORY}"

# The checked-out release this code runs from (the repository root).
RELEASE = Path(__file__).resolve().parents[2]
DATA = Path(os.environ.get("ONION_DATA", "/var/lib/onion"))
INSTALL = Path(os.environ.get("ONION_INSTALL", "/opt/onion"))
WEB_PORT = int(os.environ.get("ONION_WEB_PORT", "8081"))
FRONT_URL = os.environ.get("ONION_FRONT_URL", "http://127.0.0.1:8080")

# Where this server says how it is. Only the admin dashboard can read it there.
STATUS_DESK = os.environ.get("ONION_STATUS_DESK", "wss://ian-photography-museum.iant4093.workers.dev/status/server")

GB = 1000 ** 3
# Web-size copies leave AWS inside CloudFront's monthly free allowance. This
# server cannot see that allowance, so it stops itself: 10 GB is $0.85 at worst.
WEB_COPY_LIMIT = 10 * GB
COPY_BYTES_PER_SECOND = 2_000_000
# The normal site blocks an address that asks 5,000 times in five minutes.
REQUESTS_PER_SECOND = 8
COPY_SECONDS_PER_RUN = 20 * 60
# Oracle includes 10 TB of sent data a month, and this stops at a tenth of it.
DOWNLOADS_STOP = 900 * GB
SITE_STOP = 1_000 * GB
DISK_RESERVE = 15 * GB  # Or a tenth of a smaller disk.
PAGE_SIZE = 24


def full_quality_limit():
    """GB a month the owner allowed for full-quality copies. Zero until he sets it."""
    try:
        value = json.loads((DATA / "settings.json").read_text())["full_quality_gb"]
        return max(0, int(value)) * GB
    except (OSError, ValueError, KeyError, TypeError):
        return 0


def release_id():
    """The commit this release was unpacked from, or "development" in a checkout."""
    return RELEASE.name if len(RELEASE.name) == 40 else "development"
