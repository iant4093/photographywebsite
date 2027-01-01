"""The one running program: search, a random photo and album downloads. nginx serves the rest."""

import hashlib
import json
import logging
import random
import re
import threading
import time
import os
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlencode, urlsplit

from . import config, render
from .zipstream import ZipStream

logger = logging.getLogger("onion.web")

ZIP_LIMIT = 4


class Library:
    """The search and ZIP lists of the pages that are live now."""

    def __init__(self):
        self.root, self.search, self.zips, self.guard = None, {}, {}, threading.Lock()

    def current(self):
        root = os.path.realpath(config.DATA / "current")
        with self.guard:
            if root != self.root:
                with open(f"{root}/data/search.json", encoding="utf-8") as search, open(f"{root}/data/zips.json", encoding="utf-8") as zips:
                    self.search, self.zips, self.root = json.load(search), json.load(zips), root
            return self.search, self.zips


def find(albums, asked):
    words = asked["q"].casefold().split()
    found = [album for album in albums if all(asked[field] in ("all", album[field]) for field in ("type", "category", "year"))
             and all(word in album["text"] for word in words)]
    if asked["sort"] == "title":
        return sorted(found, key=lambda album: render.natural(album["title"]))
    return sorted(found, key=lambda album: album["stamp"], reverse=asked["sort"] == "newest")


def byte_range(header, size):
    """(start, end) for one range, None for the whole file. Raises ValueError when it can't be met."""
    match = re.fullmatch(r"bytes=(\d*)-(\d*)", header or "")
    if not match or not (match[1] or match[2]):
        return None
    if not match[1]:
        return max(0, size - int(match[2])), size
    start, end = int(match[1]), min(size, int(match[2]) + 1) if match[2] else size
    if start >= end:
        raise ValueError("outside the file")
    return start, end


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version, sys_version = "onion", ""
    timeout = 60

    def log_message(self, *_arguments):
        """Visits are never logged."""

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        address = urlsplit(self.path)
        try:
            search, zips = self.server.library.current()
            if address.path == "/search":
                self.search(search, parse_qs(address.query))
            elif address.path == "/random" and search["photos"]:
                section = (parse_qs(address.query).get("section") or [""])[0]
                photos = search["photos"].get(section) or [photo for group in search["photos"].values() for photo in group]
                self.answer(302, "", {"Location": random.choice(photos)})
            elif address.path == "/health":
                self.answer(200, json.dumps({"release": config.release_id(), "albums": len(search["albums"])}), kind="application/json")
            elif address.path.startswith("/zip/") and address.path.removeprefix("/zip/").removesuffix(".zip") in zips:
                self.album(zips[address.path.removeprefix("/zip/").removesuffix(".zip")])
            else:
                self.answer(404, "")
        except (BrokenPipeError, ConnectionResetError, TimeoutError):
            self.close_connection = True
        except (OSError, ValueError, KeyError) as error:
            logger.warning("request failed: %s", type(error).__name__)
            self.close_connection = True
            if not getattr(self, "started", False):
                self.answer(503, "")

    def answer(self, status, body, headers=None, kind="text/html; charset=utf-8"):
        data = body.encode("utf-8")
        self.send_response(status)
        for name, value in {"Content-Type": kind, "Content-Length": str(len(data)), "Cache-Control": "no-store", **(headers or {})}.items():
            self.send_header(name, value)
        self.end_headers()
        self.started = True
        if self.command != "HEAD":
            self.wfile.write(data)

    def search(self, library, values):
        albums = library["albums"]
        categories, years = sorted({album["category"] for album in albums}, key=render.natural), sorted({album["year"] for album in albums if album["year"]}, reverse=True)
        allowed = {"type": [value for value, _ in render.SEARCH_TYPES], "category": ["all", *categories], "year": ["all", *years], "sort": [value for value, _ in render.SEARCH_SORTS]}
        given = {name: found[0].strip()[:100] for name, found in values.items()}
        asked = {"q": given.get("q", ""), **{name: given[name] if given.get(name) in choices else choices[0] for name, choices in allowed.items()}}
        cards = find(albums, asked)
        if given.get("part"):
            self.answer(200, render.search_results(asked, cards))
            return
        query = urlencode({name: value for name, value in asked.items() if value and value != (allowed.get(name) or [""])[0]})
        self.answer(200, render.Frame.load(library["frame"]).page(
            f"Search: {asked['q']}" if asked["q"] else "Search", render.search_page(asked, categories, years, cards),
            path=f"/search?{query}" if query else "/search", styles=("search",)))

    def album(self, listing):
        if (config.DATA / "downloads-off").exists() or not self.server.zip_slots.acquire(blocking=False):
            self.answer(503, "")
            return
        try:
            archive = ZipStream([(name, config.DATA / "originals" / file, size, crc) for name, file, size, crc in listing["files"]],
                                datetime.fromisoformat(listing["when"]))
            tag = '"' + hashlib.sha256(json.dumps(listing).encode("utf-8")).hexdigest()[:24] + '"'
            try:
                # A changed album must restart, or the two halves would not match.
                wanted = byte_range(self.headers.get("Range"), archive.size) if self.headers.get("If-Range", tag) == tag else None
            except ValueError:
                self.answer(416, "", {"Content-Range": f"bytes */{archive.size}"})
                return
            start, end = wanted or (0, archive.size)
            self.send_response(206 if wanted else 200)
            self.send_header("Content-Type", "application/zip")
            self.send_header("Content-Length", str(end - start))
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("ETag", tag)
            self.send_header("Content-Disposition", f'attachment; filename="{render.slugify(listing["title"])}.zip"')
            if wanted:
                self.send_header("Content-Range", f"bytes {start}-{end - 1}/{archive.size}")
            self.end_headers()
            self.started = True
            if self.command != "HEAD":
                for chunk in archive.read(start, end):
                    self.wfile.write(chunk)
        finally:
            self.server.zip_slots.release()

    def handle_one_request(self):
        self.started = False
        super().handle_one_request()


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, address):
        super().__init__(address, Handler)
        self.library, self.zip_slots = Library(), threading.BoundedSemaphore(ZIP_LIMIT)


def _stop_after_update():
    """Exit once a newer release is in place. systemd starts the new one."""
    while os.path.realpath(config.INSTALL / "current") == str(config.RELEASE) or config.release_id() == "development":
        time.sleep(5)
    os._exit(0)


def run():
    threading.Thread(target=_stop_after_update, daemon=True).start()
    Server(("127.0.0.1", config.WEB_PORT)).serve_forever()
