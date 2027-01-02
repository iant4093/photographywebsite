"""Prove a release works before visitors see it: build every page, then follow every link."""

import json
import re
import tempfile
import threading
import urllib.request
from pathlib import Path

from . import build, config, store, web

PAGES = ("index.html", "videos/index.html", "explore/index.html", "stats/index.html", "apps/index.html", "contact/index.html",
         "about/index.html", "featured/index.html", "tv/index.html", "errors/404/index.html", "errors/503/index.html")
SERVED = ("/random", "/search", "/zip/", "/m/", "/full/", "/theme/")


def broken_links(www):
    """Every link on every page that goes nowhere, or loads something from another site."""
    problems = set()
    for page in www.rglob("*.html"):
        text = page.read_text(encoding="utf-8")
        for address in re.findall(r'<(?:img|script|source|track|link|video)\b[^>]*?\b(?:src|href|poster)="([^"]+)"', text):
            if not address.startswith("/") or address.startswith("//"):
                problems.add(f"{page.relative_to(www)} loads {address}")
        if "<style" in text or re.search(r'style="[^"]*url\(', text) or re.search(r"\son\w+=", re.sub(r">[^<]*<", "><", text)):
            problems.add(f"{page.relative_to(www)} has inline code")
        for address in re.findall(r'(?:href|src|poster)="(/[^"#]*)', text):
            if address.startswith(SERVED):
                continue
            target = www / address.strip("/")
            if not (target.is_file() or (target / "index.html").is_file()):
                problems.add(f"{page.relative_to(www)} links to {address}")
    return sorted(problems)


def run(catalog=None, files=None):
    """Raises on the first failure. Uses the live catalog, and touches nothing visitors see."""
    catalog = catalog if catalog is not None else store.read_json("catalog.json", {})
    files = files if files is not None else store.read_json("files.json", {})
    catalog = {"albums": {}, **catalog}
    with tempfile.TemporaryDirectory(prefix="check-", dir=config.DATA) as folder:
        root = Path(folder) / "build"
        site = build.Site(catalog, files, root)
        site.build()
        missing = [name for name in PAGES if not (root / "www" / name).is_file()]
        problems = missing or broken_links(root / "www")
        if problems:
            raise RuntimeError(f"{len(problems)} problems, such as: {problems[0]}")
        server = web.Server(("127.0.0.1", 0))
        server.library.current = lambda: (json.loads((root / "data" / "search.json").read_text()), site.zip_lists)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(f"http://127.0.0.1:{server.server_port}/search?q=", timeout=20) as response:
                if f"<strong>{len(site.albums):,}</strong> album" not in response.read().decode("utf-8"):
                    raise RuntimeError("search does not list every album")
        finally:
            server.shutdown()
            server.server_close()
    return len(site.albums), len(site.photos)
