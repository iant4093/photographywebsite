"""Read the normal site's public API and copy its public media, within a monthly limit."""

import gzip
import json
import os
import shutil
import time
import urllib.error
import urllib.parse
import urllib.request

from . import config, store

USER_AGENT = "onion-edition/1"
CHUNK = 256 * 1024


class CopyLimit(Exception):
    """This month's copy limit, or the free disk, is used up."""


class NotFound(Exception):
    """The item is not public any more."""


class SourceError(Exception):
    """The normal site could not answer. Keep what we already have."""


class _SameSiteOnly(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, address):
        _check_address(address)
        return super().redirect_request(request, response, code, message, headers, address)


def _check_address(address):
    """Only ever contact the normal site, whatever an API answer says."""
    wanted, found = urllib.parse.urlsplit(config.SITE), urllib.parse.urlsplit(address)
    if (found.scheme, found.netloc) != (wanted.scheme, wanted.netloc):
        raise SourceError("address is outside the normal site")


_opener = urllib.request.build_opener(_SameSiteOnly())


def _open(address, headers=None, method="GET"):
    _check_address(address)
    request = urllib.request.Request(address, method=method, headers={"User-Agent": USER_AGENT, **(headers or {})})
    try:
        return _opener.open(request, timeout=40)
    except urllib.error.HTTPError as error:
        # A 403 can also mean "slow down", so it never counts as taken down.
        if error.code in (404, 410):
            raise NotFound(address) from None
        raise SourceError(f"the normal site answered {error.code}") from None
    except (OSError, ValueError) as error:
        raise SourceError(type(error).__name__) from None


class Source:
    def __init__(self):
        self.pace = config.COPY_BYTES_PER_SECOND
        self.sleep = time.sleep
        self.next_request = 0.0
        usage = store.read_json("usage.json", {})
        self.usage = usage if usage.get("month") == store.month() else {"month": store.month(), "web": 0, "full": 0}

    def _open(self, address, headers=None, method="GET"):
        """Ask for an address, no faster than the normal site is happy with."""
        wait = self.next_request - time.monotonic()
        if wait > 0:
            self.sleep(wait)
        self.next_request = time.monotonic() + 1 / config.REQUESTS_PER_SECOND
        return _open(address, headers, method)

    def save(self):
        store.write_json("usage.json", self.usage)

    def remaining(self, kind):
        limit = config.WEB_COPY_LIMIT if kind == "web" else config.full_quality_limit()
        return max(0, limit - self.usage[kind])

    def _get_json(self, path, query=None):
        address = f"{config.SITE}{path}" + (f"?{urllib.parse.urlencode(query)}" if query else "")
        with self._open(address, {"Accept": "application/json", "Accept-Encoding": "gzip"}) as response:
            try:
                body = response.read(64 * 1024 * 1024)
                self.usage["web"] += len(body)
                if response.headers.get("Content-Encoding") == "gzip":
                    body = gzip.decompress(body)
                value = json.loads(body)
            except (OSError, ValueError, EOFError) as error:
                raise SourceError(type(error).__name__) from None
        if not isinstance(value, dict):
            raise SourceError("unexpected answer")
        return value

    def pages(self, path, query, limit=200):
        """Every item behind a paged public endpoint."""
        items, cursor = [], None
        for _ in range(limit):
            page = self._get_json(path, {**query, **({"cursor": cursor} if cursor else {})})
            if not isinstance(page.get("items"), list):
                raise SourceError("unexpected answer")
            items.extend(page["items"])
            following = page.get("nextCursor")
            if not following:
                return items
            if following == cursor:
                raise SourceError("repeated page")
            cursor = following
        return items

    def albums(self):
        found = {}
        for kind in ("photo", "video"):
            for album in self.pages("/api/public/albums", {"type": kind, "limit": 100}):
                if album.get("visibility") == "public" and album.get("albumId"):
                    found[album["albumId"]] = album
        return list(found.values())

    def album(self, album_id):
        return self._get_json(f"/api/public/albums/{urllib.parse.quote(album_id, safe='')}")

    def stats(self):
        return self._get_json("/api/public/stats")

    def explore(self, mode, value, pages):
        """(photos, total or None). Slowly, because that endpoint's limit is shared by every visitor."""
        found, total, cursor = [], None, None
        for _ in range(pages):
            query = {"mode": mode, "value": value, "limit": 48, **({"cursor": cursor} if cursor else {})}
            page = self._get_json("/api/public/explore", query)
            found.extend(page.get("items") or [])
            total = page.get("total", total)
            cursor = page.get("nextCursor")
            self.sleep(1)
            if not cursor:
                break
        return found, total

    def document(self, address):
        """A small public JSON or text file from the media address."""
        with self._open(address) as response:
            body = response.read(4 * 1024 * 1024)
        self.usage["web"] += len(body)
        return body.decode("utf-8", "replace")

    def copy(self, address, destination, kind):
        """Download one file, stopping before the month's limit or the disk reserve."""
        started, received = time.monotonic(), 0
        with self._open(address) as response:
            expected = int(response.headers.get("Content-Length") or 0)
            if expected > self.remaining(kind) or not self.remaining(kind):
                raise CopyLimit(kind)
            # Cleaning makes a second copy, so leave room for both.
            disk = shutil.disk_usage(config.DATA)
            if disk.free - 2 * expected < min(config.DISK_RESERVE, disk.total // 10):
                raise CopyLimit("disk")
            try:
                with open(destination, "wb") as output:
                    while chunk := response.read(CHUNK):
                        received += len(chunk)
                        self.usage[kind] += len(chunk)
                        if self.remaining(kind) == 0:
                            raise CopyLimit(kind)
                        output.write(chunk)
                        ahead = received / self.pace - (time.monotonic() - started)
                        if ahead > 0:
                            self.sleep(ahead)
            except OSError as error:
                raise SourceError(type(error).__name__) from None
        if expected and received != expected:
            raise SourceError("download was cut short")
        return received

    def size(self, address):
        """The size of a file, without downloading it."""
        try:
            with self._open(address, method="HEAD") as response:
                return int(response.headers.get("Content-Length") or 0)
        except (NotFound, SourceError, ValueError):
            return 0


def media_address(key):
    return f"{config.SITE}/media/{urllib.parse.quote(key, safe='/~')}"


def sent_this_month():
    """Bytes this server sent this month, kept across restarts."""
    total = 0
    try:
        with open("/proc/net/dev", encoding="ascii") as handle:
            for line in handle.readlines()[2:]:
                name, counters = line.split(":", 1)
                if name.strip() != "lo":
                    total += int(counters.split()[8])
    except (OSError, ValueError, IndexError):
        return 0
    known = store.read_json("sent.json", {})
    previous = known.get("counter", 0)
    added = total - previous if total >= previous else total
    used = (known.get("bytes", 0) if known.get("month") == store.month() else 0) + (added if known else 0)
    store.write_json("sent.json", {"month": store.month(), "counter": total, "bytes": used})
    flag = config.DATA / "downloads-off"
    if used >= config.MONTHLY_SEND_LIMIT:
        flag.touch()
    elif flag.exists():
        os.unlink(flag)
    return used
