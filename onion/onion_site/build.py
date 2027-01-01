"""Write every page to a new folder, then switch to it in one step."""

import hashlib
import json
import logging
import os
import random
import re
import shutil
import sys
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode

from . import appdata, config, render, store
from .naming import VIDEO_HEIGHTS, photo_sizes, stored_key
from .render import e, heading, long_date, number, plural

logger = logging.getLogger("onion.build")

NORMAL_SITE = "https://iantruongphotography.com"
SLUG = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
SECTION_SORTS = ("Curated order", "Newest albums", "Oldest albums", "Title: A–Z", "Title: Z–A", "Most albums", "Fewest albums")
EXPLORE_TITLES = {
    "colors": ("Color Explorer", "Browse photographs by the colors that shape each frame.", "color"),
    "lenses": ("Lens Explorer", "See how each lens renders the archive.", "lens"),
    "exposure": ("Exposure Explorer", "Browse by aperture, shutter speed, ISO and focal length.", "exposure"),
    "time-of-day": ("Time of Day Explorer", "Follow the light from dawn through night.", "time"),
    "seasons": ("Season Explorer", "See the archive through winter, spring, summer and autumn.", "season"),
}
QUIZ = (
    ("focalRatio", "Which aperture made this photograph?", ("f/1.4", "f/2.8", "f/5.6", "f/8", "f/11")),
    ("shutterSpeed", "Which shutter speed made this photograph?", ("1/30s", "1/125s", "1/500s", "1/1000s", "1/4000s")),
    ("iso", "Which ISO made this photograph?", ("ISO 100", "ISO 400", "ISO 800", "ISO 1600", "ISO 3200")),
    ("focalLength", "Which focal length made this photograph?", ("17mm", "33mm", "56mm", "100mm", "400mm")),
)
QUIZ_ROUNDS = 24
SLIDES = 120


def exposure_buckets(exif):
    """The normal site's own exposure groups, so a photo lands on the same page on both."""
    folder = str(config.RELEASE / "backend" / "functions")
    if folder not in sys.path:
        sys.path.append(folder)
    import explore_index
    return explore_index.exposure_buckets(exif)


def album_order(album):
    """The normal gallery's order: his own order first, then newest, then title."""
    order = album.get("galleryOrder")
    placed = isinstance(order, int) and not isinstance(order, bool) and order >= 0
    stamp = [-ord(character) for character in str(album.get("createdAt") or "")] + [1]
    return (not placed, order if placed else 0, stamp, render.natural(album.get("title")), album["albumId"])


class Site:
    def __init__(self, catalog, files, root):
        self.catalog, self.files, self.root = catalog, files, Path(root)
        self.www, self.data = self.root / "www", self.root / "data"
        self.assets, self.section_paths, self.zip_lists = {}, {}, {}
        self.seed = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        self.albums = []
        self.stored = {f"/m/{record['file']}": record["size"] for record in files.values() if "file" in record}
        self.photos = {}  # (album id, photo id) -> (album, image, path)
        taken = set()
        for record in catalog["albums"].values():
            album = record["summary"]
            slug = album.get("slug")
            handle = slug if isinstance(slug, str) and SLUG.fullmatch(slug) else album["albumId"]
            if not render.SAFE_ID.fullmatch(handle) or handle in taken:
                continue
            taken.add(handle)
            video = album.get("type") == "video"
            images = [image for image in record["images"] if render.SAFE_ID.fullmatch(str(image["id"]))]
            # Featured photos come first, as on the normal album page.
            images = images if video else sorted(images, key=lambda image: not image.get("isFavorite"))
            path = f"/{'video' if video else 'album'}/{handle}"
            entry = {"summary": album, "images": images, "video": video, "path": path, "handle": handle,
                     "section": str(album.get("category") or "Uncategorized"), "when": render.when(album.get("createdAt"))}
            self.albums.append(entry)
            for image in images:
                self.photos[(album["albumId"], image["id"])] = (entry, image, f"{path}/{image['id']}")
        self.albums.sort(key=lambda entry: album_order(entry["summary"]))

    # Files

    def _file(self, address, kind="web", how="image"):
        return self.files.get(stored_key(address, kind, how), {}) if address else {}

    def media(self, address, how="image"):
        name = self._file(address, "web", how).get("file")
        return f"/m/{name}" if name else ""

    def original(self, image):
        for how in ("image", "video"):
            record = self._file(image.get("downloadUrl"), "full", how)
            if "file" in record:
                return record
        return {}

    def sizes(self, image):
        found = {name: self.media(address) for name, address in photo_sizes(image).items()}
        found["medium"] = found["medium"] or found["large"] or found["small"]
        return found

    def cover(self, entry):
        album = entry["summary"]
        names = {album.get("coverThumbnailUrl"), album.get("coverImageUrl")} - {"", None}
        images = entry["images"]
        chosen = next((image for image in images if names & {image.get("thumbnailUrl"), image.get("url")}), images[0] if images else None)
        if not chosen:
            return ""
        return self.media(chosen.get("thumbnailUrl")) if entry["video"] else self.sizes(chosen)["small"]

    # Writing

    def page(self, path, title, body, *, current="", head="", wide=False):
        target = self.www / path.strip("/") / "index.html"
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(render.layout(title, body, assets=self.assets, current=current, head=head, wide=wide), encoding="utf-8")

    def static_files(self):
        for name in ("site.css", "site.js"):
            content = (Path(__file__).parent / "static" / name).read_bytes()
            stem, extension = name.split(".")
            address = f"/s/{stem}-{hashlib.sha256(content).hexdigest()[:12]}.{extension}"
            target = self.www / address.strip("/")
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(content)
            self.assets[name] = address
        public = config.RELEASE / "public"
        shutil.copyfile(public / "favicon.svg", self.www / "favicon.svg")
        shutil.copyfile(public / "images" / "heroes" / "photo-1280.webp", self.www / "s" / "hero.webp")
        shutil.copyfile(public / "images" / "heroes" / "video-1280.webp", self.www / "s" / "hero-video.webp")
        (self.www / "robots.txt").write_text("User-agent: *\nAllow: /\n", encoding="utf-8")
        (self.www / "version.txt").write_text(config.release_id() + "\n", encoding="utf-8")

    # Galleries

    def card(self, entry):
        count = len(entry["images"])
        return {
            "path": entry["path"], "cover": self.cover(entry), "title": entry["summary"].get("title") or "Untitled album",
            "date": long_date(entry["summary"].get("createdAt")), "count": plural(count, "video" if entry["video"] else "photo"),
        }

    def sections(self, video):
        grouped = defaultdict(list)
        for entry in self.albums:
            if entry["video"] == video:
                grouped[entry["section"]].append(entry)

        def curated(name):
            orders = [entry["summary"].get("galleryCategoryOrder") for entry in grouped[name]]
            order = next((value for value in orders if isinstance(value, int) and not isinstance(value, bool) and value >= 0), None)
            return (order is None, order or 0, name == "Uncategorized", render.natural(name))

        names, taken = {}, set()
        for name in sorted(grouped, key=curated):
            slug = render.slugify(name)
            while slug in taken:
                slug += "-more"
            taken.add(slug)
            names[name] = f"/sections/{'video' if video else 'photo'}/{slug}"
        return names, grouped

    def galleries(self, video):
        names, grouped = self.sections(video)
        self.section_paths[video] = names
        home = "/videos" if video else "/"
        prefix = "/videos" if video else "/photos"

        def newest(name):
            return max((str(entry["summary"].get("uploadedAt") or entry["summary"].get("createdAt") or "") for entry in grouped[name]), default="")

        curated = list(names)
        orders = (
            curated, sorted(curated, key=newest, reverse=True), sorted(curated, key=newest),
            sorted(curated, key=render.natural), sorted(curated, key=render.natural, reverse=True),
            sorted(curated, key=lambda name: -len(grouped[name])), sorted(curated, key=lambda name: len(grouped[name])),
        )
        sorts = [(home if index == 0 else f"{prefix}/sorted/{render.slugify(label)}", label) for index, label in enumerate(SECTION_SORTS)]
        for (path, _label), order in zip(sorts, orders):
            blocks = []
            for name in order:
                entries = grouped[name]
                blocks.append(
                    f'<section class="section"><header><h2><a href="{e(names[name])}">{e(name)}</a></h2>'
                    f'<a href="{e(names[name])}">{plural(len(entries), "album")} →</a></header>'
                    f'{render.album_grid([self.card(entry) for entry in entries[:4]])}</section>'
                )
            menu = render.choices("Sort sections", sorts, path)
            if path != home:
                self.page(path, "Video albums" if video else "Photo albums",
                          heading("Videos" if video else "Photo albums") + menu + "".join(blocks), current=home)
                continue
            address = self.media((self.catalog.get("heroes") or {}).get("video" if video else "photo"))
            links = (
                '<a href="#albums">Explore videos</a><a href="/">Explore photos</a>' if video else
                '<a href="#albums">Explore photos</a><a href="/videos">Explore videos</a>'
                '<a href="/featured">Featured photos</a><a href="/random">A random photo</a><a href="/slideshow">Slideshow</a>'
            )
            fallback = "/s/hero-video.webp" if video else "/s/hero.webp"
            hero = (
                f'<section class="hero"><img src="{e(address or fallback)}" alt=""><div><div class="content">'
                f'<h1>{"Videos" if video else "Ian Truong<br>Photography"}</h1>{links}</div></div></section>'
            )
            body = f'{hero}<div class="content" id="albums">{menu}{"".join(blocks) or "<p>No albums here yet.</p>"}</div>'
            self.page(path, "Videos" if video else render.NAME, body, current=home, wide=True)
        for name, path in names.items():
            self.section(name, path, grouped[name], home, video)

    def section(self, name, path, entries, home, video):
        years = sorted({entry["when"].year for entry in entries if entry["when"]}, reverse=True)
        options = [(path, "All years"), *((f"{path}/{year}", str(year)) for year in years)]
        for address, label in options:
            shown = entries if address == path else [entry for entry in entries if entry["when"] and str(entry["when"].year) == label]
            body = heading(name, kicker="Video collection" if video else "Photo collection", detail=plural(len(shown), "album"),
                           back=(home if video else "/#albums", "All albums"))
            body += render.choices("Year", options, address) if len(years) > 1 else ""
            self.page(address, name, body + render.album_grid([self.card(entry) for entry in shown]), current=home)

    def tiles(self, references):
        items = []
        for entry, image, path in references:
            alt = image.get("altText") or f"Photo from {entry['summary'].get('title') or 'an album'}"
            items.append(f'<a href="{e(path)}">{render.picture(self.sizes(image)["small"], alt, image)}</a>')
        return f'<div class="tiles">{"".join(items)}</div>'

    def photo_list(self, base, title, top, references, current):
        """Numbered pages of photos under one heading."""
        pages = max(1, -(-len(references) // config.PAGE_SIZE))
        for page in range(1, pages + 1):
            shown = references[(page - 1) * config.PAGE_SIZE:page * config.PAGE_SIZE]
            body = top + (self.tiles(shown) if shown else "<p>No photos here yet.</p>") + render.pager(base, page, pages)
            self.page(base if page == 1 else f"{base}/{page}", title if page == 1 else f"{title}, page {page}", body, current=current)

    def album_pages(self):
        for entry in self.albums:
            album, title = entry["summary"], entry["summary"].get("title") or "Untitled album"
            names = self.section_paths[entry["video"]]
            top = heading(title, kicker=long_date(album.get("createdAt")), detail=album.get("description") or "",
                          back=(names[entry["section"]], entry["section"]))
            if entry["video"]:
                self.video_album(entry, title, top)
                continue
            top += self.album_download(entry)
            references = [self.photos[(album["albumId"], image["id"])] for image in entry["images"]]
            self.photo_list(entry["path"], title, top, references, "/")
            for index, image in enumerate(entry["images"]):
                self.photo(entry, title, index, image)

    def album_download(self, entry):
        originals = [(image, self.original(image)) for image in entry["images"]]
        count = plural(len(originals), "photo")
        if not originals or not all(record for _, record in originals):
            return f'<p class="note">{count}. Open a photo for its download sizes.</p>'
        listing, used = [], set()
        for index, (image, record) in enumerate(originals, 1):
            name = download_name(image, record, index)
            while name.lower() in used:
                name = f"{index}-{name}"
            used.add(name.lower())
            listing.append([name, record["file"], record["size"], record["crc"]])
        moment = entry["when"] or datetime(1980, 1, 1)
        self.zip_lists[entry["handle"]] = {
            "title": entry["summary"].get("title") or entry["handle"], "files": listing, "when": moment.strftime("%Y-%m-%d"),
        }
        size = sum(record["size"] for _, record in originals)
        return (
            f'<div class="actions"><a class="main" href="/zip/{entry["handle"]}.zip">Download album ({render.file_size(size)})</a>'
            f'<span class="note">{count} at full quality, in one ZIP file. It can resume if Tor drops the connection.</span></div>'
        )

    def downloads(self, image, sizes, index):
        """Links to every size, and to the full-quality file wherever it is."""
        links = []
        record = self.original(image)
        if record:
            name = e(download_name(image, record, index))
            links.append(f'<a class="main" href="/full/{record["file"]}" download="{name}">Full quality ({render.file_size(record["size"])})</a>')
        for label, key in (("Large", "large"), ("Medium", "medium"), ("Small", "small")):
            if sizes.get(key) and sizes[key] not in "".join(links):
                extension = sizes[key].rsplit(".", 1)[-1]
                links.append(f'<a href="{sizes[key]}" download="photo-{index}-{key}.{extension}">{label} ({render.file_size(self.stored[sizes[key]])})</a>')
        address = image.get("downloadUrl") or ""
        if not record and address.startswith(f"{config.SITE}/media/"):
            links.append(f'<a href="{e(address)}" rel="noopener">Full quality, from the normal site</a>')
        return f'<div class="actions">{"".join(links)}</div>' if links else ""

    def photo(self, entry, title, index, image):
        images, base = entry["images"], entry["path"]
        sizes, exif = self.sizes(image), image.get("exif") if isinstance(image.get("exif"), dict) else {}
        alt = image.get("altText") or f"Photo {index + 1} from {title}"
        page = index // config.PAGE_SIZE + 1
        album_page = base if page == 1 else f"{base}/{page}"
        before = f'<a rel="prev" href="{base}/{images[index - 1]["id"]}">← Previous</a>' if index else "<span></span>"
        after = f'<a rel="next" href="{base}/{images[index + 1]["id"]}">Next →</a>' if index + 1 < len(images) else "<span></span>"
        shown = render.picture(sizes["medium"], alt, image, eager=True)
        if sizes["large"]:
            shown = f'<a href="{sizes["large"]}">{shown}</a>'
        facts = [
            (label, exif.get(key)) for label, key in (
                ("Camera", "model"), ("Lens", "lens"), ("Focal length", "focalLength"), ("Aperture", "focalRatio"),
                ("Shutter speed", "shutterSpeed"), ("ISO", "iso"))
        ]
        listed = "".join(f"<dt>{label}</dt><dd>{e(str(value).removeprefix('ISO '))}</dd>" for label, value in facts if value)
        order = print_address(image)
        body = (
            f'<p class="back"><a href="{album_page}">← {e(title)}</a></p>'
            f'<div class="viewer">{shown}</div>'
            f'<nav class="steps" aria-label="Photos">{before}<span>{index + 1} of {len(images)}</span>{after}</nav>'
            f'<h1 class="caption">{e(alt)}</h1>'
            + (f'<dl class="facts">{listed}</dl>' if listed else "")
            + self.downloads(image, sizes, index + 1)
            + (f'<p class="note"><a href="{e(order)}" rel="noopener">Order a print</a> on Pictorem, outside this onion site.</p>' if order else "")
        )
        self.page(f"{base}/{image['id']}", alt, body, current="/")

    # Videos

    def video_album(self, entry, title, top):
        base = entry["path"]
        if len(entry["images"]) == 1:
            self.video(entry, title, 0, entry["images"][0], base, top)
            self.video(entry, title, 0, entry["images"][0], f"{base}/{entry['images'][0]['id']}", top)
            return
        cards = [{
            "path": f"{base}/{image['id']}", "cover": self.media(image.get("thumbnailUrl")), "date": "", "count": "",
            "title": image.get("altText") or f"Video {index}",
        } for index, image in enumerate(entry["images"], 1)]
        self.page(base, title, top + render.album_grid(cards), current="/videos")
        for index, image in enumerate(entry["images"]):
            self.video(entry, title, index, image, f"{base}/{image['id']}", "")

    def video(self, entry, title, index, image, path, top):
        name = image.get("altText") or (title if len(entry["images"]) == 1 else f"{title}, video {index + 1}")
        sizes = [(height, self._file(image.get("hlsUrl"), "web", height)) for height in VIDEO_HEIGHTS]
        sizes = [(height, record) for height, record in sizes if "file" in record]
        top = top or (f'<p class="back"><a href="{entry["path"]}">← {e(title)}</a></p>' + heading(name))
        poster = self.media(image.get("thumbnailUrl"))
        captions = image.get("captionVtt")
        track = ""
        if isinstance(captions, str) and captions.startswith("WEBVTT"):
            target = self.www / "captions" / f"{image['id']}.vtt"
            target.parent.mkdir(exist_ok=True)
            target.write_text(captions, encoding="utf-8")
            track = f'<track kind="captions" src="/captions/{image["id"]}.vtt" srclang="{e(image.get("captionLanguage") or "en")}" default>'
        options = [(path if order == 0 else f"{path}/{height}p", f"{height}p") for order, (height, _record) in enumerate(sizes)]
        record = self.original(image)
        links = "".join(
            f'<a href="/m/{item["file"]}" download="video-{index + 1}-{height}p.mp4">{height}p ({render.file_size(item["size"])})</a>'
            for height, item in sizes)
        if record:
            links = f'<a class="main" href="/full/{record["file"]}" download="video-{index + 1}.mp4">Full quality ({render.file_size(record["size"])})</a>' + links
        elif str(image.get("downloadUrl") or "").startswith(f"{config.SITE}/media/"):
            links += f'<a href="{e(image["downloadUrl"])}" rel="noopener">Full quality, from the normal site</a>'
        transcript = image.get("transcript")
        below = (
            "<h2>Download</h2><p class=\"note\">If a video pauses a lot, downloading it first works better over Tor.</p>"
            f'<div class="actions">{links}</div>'
            + (f'<h2>Transcript</h2><p class="prose">{e(transcript)}</p>' if isinstance(transcript, str) and transcript else "")
        )
        if not sizes:
            self.page(path, name, top + '<div class="viewer"><span class="pending">Not copied yet</span></div>' + below, current="/videos")
        for (address, _label), (_height, item) in zip(options, sizes):
            player = (
                f'<div class="viewer"><video controls preload="none"{f" poster={chr(34)}{poster}{chr(34)}" if poster else ""}>'
                f'<source src="/m/{item["file"]}" type="video/mp4">{track}</video></div>'
            )
            menu = render.choices("Size", options, address) if len(options) > 1 else ""
            self.page(address, name, top + player + menu + below, current="/videos")

    # Other ways in

    def featured(self):
        found = [self.photos[(entry["summary"]["albumId"], image["id"])] for entry in self.albums if not entry["video"]
                 for image in entry["images"] if image.get("isFavorite")]
        mixed = list(found)
        random.Random(self.seed).shuffle(mixed)
        self.photo_list("/featured", "Featured photos", heading("Featured photos", detail=f"{plural(len(found), 'photo')}, in a new order each day.",
                                                                back=("/", "Photo albums")), mixed, "/")
        slides = [reference for reference in mixed if self.sizes(reference[1])["medium"]][:SLIDES]
        for index, (entry, image, path) in enumerate(slides):
            following = "/slideshow" if index + 1 == len(slides) else f"/slideshow/{index + 2}"
            title = entry["summary"].get("title") or ""
            self.page("/slideshow" if index == 0 else f"/slideshow/{index + 1}", "Slideshow", (
                f'<div class="viewer">{render.picture(self.sizes(image)["medium"], image.get("altText") or f"Photo from {title}", image, eager=True)}</div>'
                f'<nav class="steps" aria-label="Slideshow"><a href="{e(path)}">Stop on this photo</a><span>{e(title)}</span><a rel="next" href="{following}">Next →</a></nav>'
                '<p class="note">Moves on every 12 seconds.</p>'
            ), head=f'<meta http-equiv="refresh" content="12; url={following}">\n', current="/")
        if not slides:
            self.page("/slideshow", "Slideshow", heading("Slideshow") + "<p>No featured photos yet.</p>", current="/")

    def explore(self):
        labels = appdata.explore_options()
        stored = self.catalog.get("explore") or {}
        every = [reference for entry in self.albums if not entry["video"]
                 for reference in (self.photos[(entry["summary"]["albumId"], image["id"])] for image in entry["images"])]
        groups = {path: [] for path in EXPLORE_TITLES}  # path -> [(slug, label, detail, photos, total)]
        for path, mode in (("colors", "color"), ("time-of-day", "time"), ("seasons", "season")):
            for option in labels[mode]:
                found = stored.get(f"{mode}:{option['id']}") or {}
                references = [self.photos[tuple(pair)] for pair in found.get("photos", []) if tuple(pair) in self.photos]
                if references:
                    groups[path].append((option["id"], option["label"], option.get("detail", ""), references, found.get("total")))
        lenses, settings = defaultdict(list), defaultdict(list)
        for reference in every:
            exif = reference[1].get("exif") if isinstance(reference[1].get("exif"), dict) else {}
            if exif.get("lens"):
                lenses[" ".join(str(exif["lens"]).split())].append(reference)
            for bucket in exposure_buckets(exif):
                settings[bucket].append(reference)
        taken = set()
        for name, references in sorted(lenses.items(), key=lambda item: (-len(item[1]), render.natural(item[0]))):
            slug = render.slugify(name)
            if slug not in taken:
                taken.add(slug)
                groups["lenses"].append((slug, name, "", references, len(references)))
        for option in labels["exposure"]:
            if settings[option["id"]]:
                groups["exposure"].append((option["id"].replace(":", "-"), f"{option['group']}: {option['label']}", option["detail"],
                                           settings[option["id"]], len(settings[option["id"]])))
        shuffler = random.Random(self.seed)
        cards = []
        for path, (title, detail, _mode) in EXPLORE_TITLES.items():
            base, options = f"/explore/{path}", groups[path]
            menu_items = [(f"{base}/{slug}", label) for slug, label, *_ in options]
            rows = []
            for slug, label, hint, references, total in options:
                references = list(references)
                shuffler.shuffle(references)
                count = f"{number(len(references))} of {number(total)} photos, in a new order each day." if total and total > len(references) \
                    else f"{plural(len(references), 'photo')}, in a new order each day."
                top = heading(label, kicker=title, detail=f"{hint}. {count}" if hint else count, back=(base, title))
                self.photo_list(f"{base}/{slug}", label, top + render.choices("Choose", menu_items, f"{base}/{slug}"), references, "/explore")
                cover = next((found for _e, image, _p in references if (found := self.sizes(image)["small"])), "")
                rows.append({"path": f"{base}/{slug}", "title": label, "cover": cover, "date": hint, "count": plural(total or len(references), "photo")})
            self.page(base, title, heading(title, detail=detail, back=("/explore", "Explore")) + render.album_grid(rows)
                      if rows else heading(title, detail=detail, back=("/explore", "Explore")) + "<p>These pages are still being prepared.</p>", current="/explore")
            cards.append({"path": base, "title": title, "cover": next((row["cover"] for row in rows if row["cover"]), ""), "date": detail, "count": ""})
        quiz_cover = self.quiz(every)
        cards.append({"path": "/explore/guess-settings", "title": "Guess the Settings", "cover": quiz_cover,
                      "date": "Read the frame, then test your eye.", "count": ""})
        self.page("/explore", "Explore", heading("Explore", detail="Choose a different way into the photography archive.") + render.album_grid(cards)
                  + f'<p class="note">The 3D gallery needs graphics features that Tor Browser turns off. It’s on <a href="{NORMAL_SITE}/explore">the normal site</a>.</p>', current="/explore")

    def quiz(self, every):
        shuffler = random.Random(self.seed + "quiz")
        ready = [reference for reference in every if isinstance(reference[1].get("exif"), dict)
                 and all(reference[1]["exif"].get(field) for field, *_ in QUIZ) and self.sizes(reference[1])["medium"]]
        chosen = shuffler.sample(ready, min(QUIZ_ROUNDS, len(ready)))
        base = "/explore/guess-settings"
        intro = heading("Guess the Settings", detail="Look closely at the photograph, then open the setting you think made it.", back=("/explore", "Explore"))
        for index, (entry, image, path) in enumerate(chosen):
            field, question, usual = QUIZ[index % len(QUIZ)]
            answer = str(image["exif"][field])
            others = [value for value in usual if value != answer]
            options = [answer, *shuffler.sample(others, 3)]
            shuffler.shuffle(options)
            following = base if index + 1 == len(chosen) else f"{base}/{index + 2}"
            answers = "".join(
                f'<details{" class=right" if value == answer else ""}><summary>{e(value)}</summary>'
                f'<p>{"That’s right." if value == answer else "Not this one. Try again."}</p></details>' for value in options)
            self.page(base if index == 0 else f"{base}/{index + 1}", "Guess the Settings", (
                intro + f'<div class="viewer">{render.picture(self.sizes(image)["medium"], "The photograph to study", image, eager=True)}</div>'
                f'<section class="prose" data-quiz="{index + 1}"><h2>{e(question)}</h2>{answers}'
                f'<p id="score" role="status"></p><p><a href="{e(path)}">See this photo</a> · <a rel="next" href="{following}">Next photo →</a></p></section>'
            ), current="/explore")
        if not chosen:
            self.page(base, "Guess the Settings", intro + "<p>These pages are still being prepared.</p>", current="/explore")
        return self.sizes(chosen[0][1])["small"] if chosen else ""

    def stats(self):
        report = self.catalog.get("stats") or {}
        if not report:
            self.page("/stats", "Stats", heading("Photography stats") + "<p>These numbers are still being prepared.</p>", current="/stats")
            return
        taken, kept, albums = report.get("taken") or {}, report.get("kept") or {}, report.get("albums") or {}

        def figures(items):
            return '<div class="figures">' + "".join(f"<div><strong>{e(value)}</strong><span>{e(label)}</span></div>" for label, value in items) + "</div>"

        def percent(value):
            return f"{max(0.0, min(100.0, float(value or 0))):.1f}%"

        def bars(title, items, head="Photos"):
            most = max([count for _, count in items], default=0) or 1
            rows = "".join(f'<tr><th scope="row">{e(name)}</th><td><meter min="0" max="{most}" value="{count}">{number(count)}</meter></td>'
                           f'<td class="figure">{number(count)}</td></tr>' for name, count in items)
            return f'<div class="scroll"><table class="bars"><thead><tr><th>{title}</th><th></th><th class="figure">{head}</th></tr></thead><tbody>{rows}</tbody></table></div>'

        years = "".join(
            f'<tr><th scope="row">{e(row.get("year"))}</th>' + "".join(f'<td class="figure">{number(row.get(key))}</td>' for key in ("photoAlbums", "photos", "videoAlbums", "videos")) + "</tr>"
            for row in report.get("outputByYear") or [])
        sections = [(row.get("category"), int(row.get("photos") or 0) + int(row.get("videos") or 0)) for row in report.get("categories") or []]
        gear = report.get("gear") or {}
        cameras, lenses = ([(str(row.get("name")).split("|")[0].strip(), int(row.get("photos") or 0)) for row in gear.get(key) or []] for key in ("cameras", "lenses"))
        body = (
            heading("Photography stats")
            + figures((("Photos taken", number(taken.get("photos"))), ("Videos taken", number(taken.get("videos"))),
                       ("Photos published", number(kept.get("photos"))), ("Videos published", number(kept.get("videos"))),
                       ("Photos kept", percent(kept.get("photoPercent"))), ("Videos kept", percent(kept.get("videoPercent"))),
                       ("Photo albums", number(albums.get("photos"))), ("Video albums", number(albums.get("videos"))),
                       ("Storage used", render.file_size((report.get("storage") or {}).get("totalBytes")))))
            + f'<section class="section"><h2>Shooting calendar</h2>{calendar((report.get("calendar") or {}).get("days") or [])}</section>'
            + '<section class="section"><h2>Output by year</h2><div class="scroll"><table><thead><tr><th>Year</th><th class="figure">Photo albums</th>'
            + f'<th class="figure">Photos</th><th class="figure">Video albums</th><th class="figure">Videos</th></tr></thead><tbody>{years}</tbody></table></div></section>'
            + f'<section class="section"><h2>Sections</h2>{bars("Section", sections, "Published")}</section>'
            + f'<section class="section"><h2>Gear</h2>{bars("Camera", cameras)}{bars("Lens", lenses)}</section>'
        )
        self.page("/stats", "Stats", body, current="/stats")

    def apps(self):
        details, body = appdata.details(), heading("Apps", kicker="Software", detail="Photography, media and desktop tools.")
        for group in appdata.categories():
            items = []
            for module in group["modules"]:
                icon = self.app_image(module["id"], "icon.png")
                state = "Coming soon" if module.get("comingSoon") else module.get("platform", "")
                items.append(
                    f'<li><a href="/apps/{module["id"]}">{f"<img src={chr(34)}{icon}{chr(34)} alt={chr(34)}{chr(34)}>" if icon else f"<i>{e(module["title"][:1])}</i>"}'
                    f'<strong>{e(module["title"])}</strong><span>{e(module["detail"])}</span><span><small>{e(state)}</small></span></a></li>')
                self.app(module, details.get(module["id"]), icon, state)
            body += f'<section class="section"><header><h2>{e(group["title"])}</h2></header><ul class="app-list">{"".join(items)}</ul></section>'
        self.page("/apps", "Apps", body, current="/apps")

    def app_image(self, app_id, name):
        source = config.RELEASE / "public" / "apps" / app_id / name
        if not source.is_file():
            return ""
        target = self.www / "app-images" / app_id / name
        if not target.exists():
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, target)
        return f"/app-images/{app_id}/{name}"

    def app(self, module, detail, icon, state):
        title, repository = module["title"], f"https://github.com/iant4093/{module['title']}"
        mark = f'<img src="{icon}" alt="">' if icon else ""
        head = f'<p class="back"><a href="/apps">← All apps</a></p><header class="heading"><div class="app-title">{mark}<h1>{e(title)}</h1></div>'
        if not detail:
            path = module.get("path") or "/apps"
            body = f'{head}<p>{e(module["detail"])}</p><p class="kicker">{e(state)}</p></header>'
            body += "" if module.get("comingSoon") else (
                f'<div class="actions"><a class="main" href="{NORMAL_SITE}{e(path)}">Open it on the normal site</a></div>'
                '<p class="note">It runs on the normal site, outside this onion site.</p>')
            self.page(f"/apps/{module['id']}", title, body, current="/apps")
            return
        downloads = detail.get("downloads") or []
        if detail.get("phone"):
            downloads = [{"label": "iPhone", "file": f"{title}.ipa", "requirement": "iOS 27 or later. Unsigned IPA, so signing is required",
                          "instructions": "Import the file into a sideloading or signing tool and sign it with your Apple account."}]
        links = "".join(f'<a class="main" href="{repository}/releases/latest/download/{e(item["file"])}">Download for {e(item["label"])}</a>' for item in downloads)
        shots = []
        for name, caption, alt, *_ in (screen + [screen[1]] if len(screen) < 3 else screen for screen in detail["screens"]):
            address = self.app_image(module["id"], f"{name}.webp")
            if address:
                shots.append(f'<figure><a href="{address}"><img src="{address}" alt="{e(alt)}" loading="lazy"></a><figcaption>{e(caption)}</figcaption></figure>')
        install = "".join(f'<h3>{e(item["label"])}</h3><p class="note">{e(item["requirement"])}</p><p>{e(item["instructions"])}</p>' for item in downloads)
        body = (
            f'{head}<p>{e(detail["intro"])}</p><p class="kicker">{e(state)}</p></header>'
            f'<div class="actions">{links}<a href="{repository}">View on GitHub</a></div>'
            '<p class="note">Downloads and GitHub are outside this onion site.</p>'
            f'<section class="section prose"><h2>Features</h2><ul>{"".join(f"<li>{e(item)}</li>" for item in detail["features"])}</ul></section>'
            f'<section class="section"><h2 class="group">Screenshots</h2><div class="shots{" phone" if detail.get("phone") else ""}">{"".join(shots)}</div>'
            f'<p class="note">{e(detail.get("screenshotNote") or "")}</p></section>'
            f'<section class="section prose"><h2>Installation</h2>{install}<p>{e(detail.get("setup") or "")}</p></section>'
        )
        self.page(f"/apps/{module['id']}", title, body, current="/apps")

    def simple_pages(self):
        email = e(appdata.support_email())
        self.page("/contact", "Contact", heading("Get in touch", detail="Interested in booking a session, or just want to say hello?")
                  + f'<div class="prose"><p>Email <a href="mailto:{email}">{email}</a>.</p><p>The contact form is only on <a href="{NORMAL_SITE}/contact">the normal site</a>, because its spam check can’t run here.</p>'
                  '<p>For a privacy or photo-removal request, please include the page or photograph. Keep passwords and payment details out of your message.</p></div>', current="/contact")
        self.page("/about", "About this onion site", heading("About this onion site") + (
            '<div class="prose"><p>This is a view-only edition of Ian Truong Photography, made for Tor Browser. It has the same public albums, videos and downloads, and it works with JavaScript off.</p>'
            '<h2>Your privacy</h2><p>There are no accounts, cookies, trackers or visit logs here, and nothing loads from another site. Tor means this server can’t see who you are.</p>'
            '<p>With JavaScript on, Guess the Settings keeps your score in the open tab, and only there.</p>'
            '<h2>Hidden data</h2><p>Location and other hidden data is removed from every photo and video stored here. Camera settings are shown on the page. Files marked “from the normal site” come straight from there, unchanged.</p>'
            f'<h2>What’s only on the normal site</h2><p>The 3D galleries, the photo editor, the contact form, and private or shared albums are on <a href="{NORMAL_SITE}">iantruongphotography.com</a>.</p>'
            '<p class="note">Links to GitHub, Pictorem and the normal site leave this onion site.</p></div>'))
        for name, title, text in (("404", "Page not found", "That page isn’t here. It may have been moved or taken down."),
                                  ("503", "Busy right now", "Too many large downloads are running, or this month’s limit is used up. Please try again later.")):
            self.page(f"/errors/{name}", title, heading(title, detail=text) + '<p><a href="/">Browse photo albums</a></p>')

    def build(self):
        self.www.mkdir(parents=True)
        self.data.mkdir()
        self.static_files()
        self.galleries(False)
        self.galleries(True)
        self.album_pages()
        self.featured()
        self.explore()
        self.stats()
        self.apps()
        self.simple_pages()
        search = [{**self.card(entry), "text": " ".join(str(part or "") for part in (entry["summary"].get("title"), entry["section"], entry["summary"].get("description"))).casefold(),
                   "type": "video" if entry["video"] else "photo", "stamp": str(entry["summary"].get("createdAt") or "")} for entry in self.albums]
        photos = [path for entry, image, path in self.photos.values() if not entry["video"]]
        (self.data / "search.json").write_text(json.dumps({"albums": search, "photos": photos, "assets": self.assets}), encoding="utf-8")
        (self.data / "zips.json").write_text(json.dumps(self.zip_lists), encoding="utf-8")


def download_name(image, record, index):
    """The file's own name when the normal site shows one, always with the right ending."""
    stem = str(image.get("downloadUrl") or "").rsplit("/", 1)[-1].rsplit(".", 1)[0]
    stem = re.sub(r"[^A-Za-z0-9._-]+", "-", stem).strip("-.")[:80] or f"photo-{index}"
    return stem + "." + record["file"].rsplit(".", 1)[-1]


def print_address(image):
    address = str(image.get("downloadUrl") or "")
    if not re.fullmatch(rf"{re.escape(config.SITE)}/media/albums/[^?#]+\.(jpe?g|png)", address, re.IGNORECASE):
        return ""
    return "https://www.pictorem.com/order.html?" + urlencode({"apiid": "HQ1RAJ10HOD", "import": address})


def calendar(days):
    """One grid a year, newest first: months down, days across."""
    counts = {}
    for row in days:
        try:
            counts[datetime.strptime(row[0], "%Y-%m-%d").date()] = int(row[1]) + int(row[2])
        except (ValueError, TypeError, IndexError):
            continue
    if not counts:
        return "<p>No dated photos yet.</p>"
    blocks = []
    for year in sorted({day.year for day in counts}, reverse=True):
        rows = []
        for month in range(1, 13):
            cells = []
            for day in range(1, 32):
                try:
                    moment = datetime(year, month, day).date()
                except ValueError:
                    cells.append('<td class="gone"></td>')
                    continue
                count = counts.get(moment, 0)
                level = 0 if not count else 1 if count < 10 else 2 if count < 30 else 3 if count < 80 else 4
                cells.append(f'<td class="l{level}" title="{moment:%B} {day}: {count}"></td>' if count else "<td></td>")
            rows.append(f'<tr><th scope="row">{datetime(year, month, 1):%b}</th>{"".join(cells)}</tr>')
        active = [count for day, count in counts.items() if day.year == year]
        blocks.append(f'<h3 class="group">{year}</h3><p class="note">{plural(len(active), "day")} shooting, {number(sum(active))} published photos and videos</p>'
                      f'<div class="scroll"><table class="calendar">{"".join(rows)}</table></div>')
    return blocks[0] + (f'<details><summary>Earlier years</summary>{"".join(blocks[1:])}</details>' if blocks[1:] else "")


def fingerprint(catalog, files):
    """Changes whenever a page would: content, copied files, this code, or the day."""
    content = {key: value for key, value in catalog.items() if key not in ("updated", "explored")}
    content["albums"] = {key: {**value, "checked": ""} for key, value in catalog["albums"].items()}
    parts = (content, {key: value for key, value in files.items() if "file" in value}, config.release_id(), datetime.now(timezone.utc).date().isoformat())
    return hashlib.sha256(json.dumps(parts, sort_keys=True).encode("utf-8")).hexdigest()


def switch(link, target):
    """Point a link somewhere new with no moment where it is missing."""
    temporary = link.with_name(f".{link.name}.new")
    temporary.unlink(missing_ok=True)
    temporary.symlink_to(target)
    os.replace(temporary, link)


def publish(catalog, files, *, force=False):
    """Build the pages and make them live. Skips the work when nothing changed."""
    mark = fingerprint(catalog, files)
    if not force and store.read_json("built.json", {}).get("fingerprint") == mark:
        return False
    builds = config.DATA / "builds"
    builds.mkdir(parents=True, exist_ok=True)
    root = builds / datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%f")
    try:
        site = Site(catalog, files, root)
        site.build()
    except BaseException:
        shutil.rmtree(root, ignore_errors=True)
        raise
    switch(config.DATA / "current", root)
    store.write_json("built.json", {"fingerprint": mark, "at": store.now(), "release": config.release_id(), "albums": len(site.albums), "photos": len(site.photos)})
    for old in sorted(path for path in builds.iterdir() if path != root)[:-1]:
        shutil.rmtree(old, ignore_errors=True)
    logger.info("built %d albums", len(site.albums))
    return True
