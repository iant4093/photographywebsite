"""Write every page to a new folder, then switch to it in one step."""

import hashlib
import json
import logging
import os
import random
import re
import shutil
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode

from . import appdata, apps, config, explore, render, stats, store, styles
from .naming import VIDEO_HEIGHTS, photo_sizes, stored_key
from .render import NORMAL_SITE, e, icon, long_date, number, plural

logger = logging.getLogger("onion.build")

SLUG = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
SECTION_SORTS = ("Curated order", "Newest albums", "Oldest albums", "Title: A–Z", "Title: Z–A", "Most albums", "Fewest albums")
ROW = 4  # Albums in a row on the front pages. The normal site has them all, but each cover costs seconds over Tor.
SLIDES = 120
SLIDE_SECONDS = 12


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
        self.zip_lists = {}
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
            entry = {"summary": album, "images": images, "video": video, "path": path, "handle": handle, "title": album.get("title") or "Untitled album",
                     "section": str(album.get("category") or "Uncategorized"), "when": render.when(album.get("createdAt"))}
            self.albums.append(entry)
            for image in images:
                self.photos[(album["albumId"], image["id"])] = (entry, image, f"{path}/{image['id']}")
        self.albums.sort(key=lambda entry: album_order(entry["summary"]))
        self.groups = {video: self.sections(video) for video in (False, True)}  # video -> ({section: path}, {section: albums})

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
        """(address, color) of an album's cover."""
        album, images = entry["summary"], entry["images"]
        names = {album.get("coverThumbnailUrl"), album.get("coverImageUrl")} - {"", None}
        chosen = next((image for image in images if names & {image.get("thumbnailUrl"), image.get("url")}), images[0] if images else None)
        if not chosen:
            return "", ""
        color = render.tint(album.get("coverBlurhash") or chosen.get("blurhash"))
        return self.media(chosen.get("thumbnailUrl")) if entry["video"] else self.sizes(chosen)["small"], color

    # Writing

    def write(self, path, text):
        target = self.www / path.strip("/") / "index.html"
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text, encoding="utf-8")

    def page(self, path, title, body, **options):
        self.write(path, self.frame.page(title, body, path=path, **options))

    def viewer(self, path, title, body, **options):
        self.write(path, self.frame.bare(title, body, **options))

    def static_files(self):
        assets = {}
        content = {f"{name}.css": styles.bundle(name) for name in styles.BUNDLES}
        content["site.js"] = (styles.STATIC / "site.js").read_text(encoding="utf-8")
        for name, text in content.items():
            stem, extension = name.split(".")
            assets[name] = f"/s/{stem}-{hashlib.sha256(text.encode('utf-8')).hexdigest()[:12]}.{extension}"
            target = self.www / assets[name].strip("/")
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(text, encoding="utf-8")
        public = config.RELEASE / "public"
        shutil.copyfile(public / "favicon.svg", self.www / "favicon.svg")
        for kind in ("photo", "video"):
            shutil.copyfile(public / "images" / "heroes" / f"{kind}-1280.webp", self.www / "s" / f"hero-{kind}.webp")
        (self.www / "robots.txt").write_text("User-agent: *\nAllow: /\n", encoding="utf-8")
        (self.www / "version.txt").write_text(config.release_id() + "\n", encoding="utf-8")
        return assets

    def menus(self):
        """The masthead's hover menus: {address: HTML}."""
        found = {}
        for video, home in ((False, "/"), (True, "/videos")):
            names, grouped = self.groups[video]
            noun = "video" if video else "photo"
            if names:
                items = [(path, name, number(len(grouped[name]))) for name, path in names.items()]
                found[home] = (render.menu_head(f"{noun.title()} sections", "/videos" if video else "/#photo-albums", f"All {noun} albums")
                               + render.menu_list(items, "columns" if len(items) > 8 else ""))
        found["/explore"] = render.menu_head("Explore modules", "/explore", "All modules") + render.menu_list(
            [(explore.address(module), module["title"], module["summary"]) for module in appdata.explore_modules()], "modules")
        groups = "".join(
            f'<div><p class="linen-nav-dropdown-category">{e(group["title"])}</p>'
            + render.menu_list([(f"/apps/{module['id']}", module["title"], module["summary"]) for module in group["modules"]], "apps") + "</div>"
            for group in appdata.categories())
        found["/apps"] = render.menu_head("Apps", "/apps", "All apps") + f'<div class="linen-nav-dropdown-categories">{groups}</div>'
        return found

    # Galleries

    def card(self, entry):
        cover, color = self.cover(entry)
        album, count = entry["summary"], len(entry["images"])
        only = entry["video"] and count == 1  # Straight to the player, as on the normal site.
        return {
            "path": f"{entry['path']}/{entry['images'][0]['id']}" if only else entry["path"], "cover": cover, "color": color, "title": entry["title"],
            "description": album.get("description") or "", "date": long_date(album.get("createdAt")), "films": count if entry["video"] else 0,
            "new": render.recent(album.get("uploadedAt") or album.get("createdAt"), 4),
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

    def hero(self, video):
        name = "video" if video else "photo"
        address = self.media((self.catalog.get("heroes") or {}).get(name)) or f"/s/hero-{name}.webp"
        shade = '<div class="absolute inset-0 bg-gradient-to-b"></div>' if video else '<div class="home-hero-overlay absolute inset-0"></div>'
        image = (f'<img src="{e(address)}" alt="" fetchpriority="high" class="{"video-hero-media w-full object-cover object-center" if video else "home-hero-media"}"'
                 f'{"" if video else " data-loaded"}>')
        if video:
            words = '<div class="linen-hero-copy max-w-2xl"><h1 class="font-serif text-5xl md:text-7xl font-normal text-white tracking-tight w-fit leading-hero">Videography</h1></div>'
        else:
            links = "".join(
                f'<a href="{address}" class="linen-text-link inline-flex items-center gap-2 px-1 py-2 text-white font-medium transition-all">{label}{icon(mark)}</a>'
                for address, label, mark in (("/videos", "Explore Videos", "film"), ("/featured", "Explore Featured Photos", "heart"), ("/random", "Explore Random Photos", "shuffle")))
            words = (
                '<div class="linen-hero-copy max-w-xs sm:max-w-sm md:max-w-md"><h1 class="font-serif text-5xl md:text-7xl font-normal text-white leading-hero tracking-tight">Ian Truong<br>Photography</h1>'
                '<div class="linen-hero-actions flex flex-wrap items-center gap-4">'
                f'<a href="#photo-albums" class="linen-button inline-flex items-center gap-2 px-6 py-3 text-white font-medium transition-all">Explore Photos{icon("picture")}</a>'
                f'<div class="flex flex-col items-start">{links}</div></div></div>')
        return (f'<section class="{"linen-video-hero" if video else "home-hero linen-hero"} relative overflow-hidden"><div class="absolute inset-0 overflow-hidden">{image}{shade}</div>'
                f'<div class="linen-hero-content relative max-w-7xl mx-auto px-6 py-32 md:py-48">{words}</div></section>')

    def print_wall(self, entries):
        """Three slowly moving lanes of covers. They are covers the rows below load anyway."""
        entries = [entry for entry in entries if self.cover(entry)[0]]
        random.Random(self.seed).shuffle(entries)
        if not entries:
            return ""
        length, lanes = min(10, len(entries)), []
        for lane in range(3):
            chosen = [entries[(lane * length + index) % len(entries)] for index in range(length)]
            cards = "".join(
                f'<a class="floating-print-card" href="{e(entry["path"])}" tabindex="-1" style="--floating-tilt:{(-.3, .14, .28, -.12)[(index + lane) % 4]}deg">'
                f'<span class="floating-frame-number">{index + lane + 1:02d}</span>{render.picture(self.cover(entry)[0], color=self.cover(entry)[1], classes="w-full h-full")}'
                f'<span class="floating-card-copy"><strong>{e(entry["title"])}</strong><small data-category="{e(entry["section"])}"></small></span></a>'
                for index, entry in enumerate(chosen))
            group = f'<div class="floating-loop-group">{cards}</div>'
            lanes.append(f'<div class="floating-lane floating-lane-{lane}"><div class="floating-loop-track">{group}{group}</div></div>')
        return f'<section class="floating-print-wall is-floating-visible" aria-hidden="true"><div class="floating-stage">{"".join(lanes)}</div></section>'

    def tools(self, name, path, labels=False):
        """The heart, shuffle and statistics buttons beside a section."""
        items = ((f"{path}/featured", "heart", "Featured photos"), (f"/random?section={path.rsplit('/', 1)[-1]}", "shuffle", "Random photos"), (f"{path}#statistics", "info", "Section statistics"))
        return "".join(
            f'<a class="linen-theme-toggle" href="{e(address)}" title="{label} in {e(name)}" aria-label="{label} in {e(name)}">{icon(mark, "linen-theme-icon", 1.5)}{f"<span>{label}</span>" if labels else ""}</a>'
            for address, mark, label in items)

    def years(self, entries, path):
        years = sorted({entry["when"].year for entry in entries if entry["when"]}, reverse=True)
        return [(path, "All"), *((f"{path}/{year}", str(year)) for year in years)]

    def row(self, index, name, path, entries, video):
        cards = "".join(f'<div class="shrink-0 w-card sm:w-card lg:w-card snap-start">{render.album_card(self.card(entry))}</div>' for entry in entries[:ROW])
        more = f'<a class="onion-more shrink-0 snap-start" href="{e(path)}"><span>All {plural(len(entries), "album")}</span>{icon("arrow", "w-6 h-6", 1.5)}</a>' if len(entries) > ROW else ""
        tools = "" if video else f'<div class="flex shrink-0 items-center gap-2 sm:gap-4">{self.tools(name, path)}</div>'
        menu = render.select(f"{name} albums by year", self.years(entries, path), path, "ml-auto w-28 sm:w-32 shrink-0 text-sm")
        return (
            '<div class="mb-16 catalog-section"><div class="flex flex-wrap items-center gap-3 sm:flex-nowrap sm:gap-4 mb-8"><div class="flex min-w-0 items-center gap-2 sm:gap-4">'
            f'<span class="linen-category-number shrink-0">{index:02d}</span><h3 class="font-serif text-2xl font-normal text-charcoal min-w-0 wrap-anywhere">'
            f'<a href="{e(path)}" class="inline-flex min-h-11 items-center gap-2 hover:text-amber transition-colors"><span>{e(name)}</span>{icon("arrow", "h-4 w-4 shrink-0", 1)}</a></h3></div>{tools}'
            f'<div class="hidden sm:block h-px bg-warm-border flex-1"></div>{menu}</div>'
            f'<div class="onion-row flex overflow-x-auto gap-6 px-8 -mx-6 pt-6 pb-10 snap-x md:snap-none" tabindex="0" role="group" aria-label="{e(name)} albums">{cards}{more}</div></div>'
        )

    def galleries(self, video):
        names, grouped = self.groups[video]
        home, prefix = ("/videos", "/videos") if video else ("/", "/photos")

        def newest(name):
            return max((str(entry["summary"].get("uploadedAt") or entry["summary"].get("createdAt") or "") for entry in grouped[name]), default="")

        curated = list(names)
        orders = (
            curated, sorted(curated, key=newest, reverse=True), sorted(curated, key=newest),
            sorted(curated, key=render.natural), sorted(curated, key=render.natural, reverse=True),
            sorted(curated, key=lambda name: -len(grouped[name])), sorted(curated, key=lambda name: len(grouped[name])),
        )
        anchor = "#video-projects" if video else "#photo-albums"
        sorts = [((home if index == 0 else f"{prefix}/sorted/{render.slugify(label)}") + anchor, label) for index, label in enumerate(SECTION_SORTS)]
        title = "Video Projects" if video else "Photo Albums"
        hero = self.hero(video)
        wall = "" if video else self.print_wall([entry for name in curated for entry in grouped[name][:ROW]])
        for (address, _label), order in zip(sorts, orders):
            rows = "".join(self.row(index, name, names[name], grouped[name], video) for index, name in enumerate(order, 1))
            body = (
                f'{hero}<section class="max-w-7xl mx-auto px-6 {"py-16 md:py-24" if video else "pt-10 pb-16 md:pt-14 md:pb-24"}">{wall}'
                f'<div id="{anchor[1:]}" class="linen-section-heading linen-section-heading-no-index mb-14"><h2 class="font-serif text-4xl md:text-5xl font-normal text-charcoal">{title}</h2>'
                f'<div class="onion-sort w-full"><span class="linen-category-number block mb-1">Sort sections</span>{render.select("Sort sections", sorts, address)}</div></div>'
                f'{rows or "<p>No albums here yet.</p>"}</section>')
            self.page(address.partition("#")[0], "Videos" if video else render.NAME, body, current=home)
        for name, path in names.items():
            self.section(name, path, grouped[name], home, video)

    def section(self, name, path, entries, home, video):
        noun, options = "video" if video else "photo", self.years(entries, path)
        top = (
            f'<a href="{home}{"" if video else "#photo-albums"}" class="linen-gallery-back mb-10 inline-flex items-center gap-2 text-sm text-warm-gray hover:text-amber"><span aria-hidden="true">←</span> All {noun} albums</a>'
            f'<div class="mb-10">{render.heading(name, kicker=f"{noun} collection", detail=plural(len(entries), "album"))}</div>')
        tools = "" if video else f'<div class="section-photo-actions" role="group" aria-label="{e(name)} photo tools">{self.tools(name, path, labels=True)}</div>'
        for address, label in options:
            shown = entries if address == path else [entry for entry in entries if entry["when"] and str(entry["when"].year) == label]
            body = (
                f'<div class="max-w-7xl mx-auto px-6 pt-28 pb-20 md:pt-36 md:pb-28">{top}<div class="mb-8 flex flex-wrap items-center gap-x-6 gap-y-5">{tools}'
                f'<div class="flex min-w-0 flex-1 basis-64 items-center justify-between gap-4"><p class="text-sm text-warm-gray">{"All years" if address == path else label} · {plural(len(shown), "album")}</p>'
                f'{render.select(f"{name} albums by year", options, address, "w-32 shrink-0")}</div></div>{render.album_grid([self.card(entry) for entry in shown])}</div>'
                f'{"" if video else self.section_statistics(name, entries)}')
            self.page(address, name, body, current=home, styles=("section",))
        if not video:
            found = [self.photos[(entry["summary"]["albumId"], image["id"])] for entry in entries for image in entry["images"] if image.get("isFavorite")]
            random.Random(self.seed).shuffle(found)
            self.photo_list(f"{path}/featured", f"Featured photos in {name}", self.listing_top(f"Featured {name}", len(found), (path, name)), found)

    def section_statistics(self, name, entries):
        """A panel that opens from the section's statistics button, without scripts."""
        images = [image for entry in entries for image in entry["images"]]
        cameras, lenses = (Counter(" ".join(str(image["exif"][field]).split()) for image in images if isinstance(image.get("exif"), dict) and image["exif"].get(field)) for field in ("model", "lens"))
        dates = sorted(entry["when"] for entry in entries if entry["when"])
        span = " – ".join(dict.fromkeys(f"{moment:%b} {moment.year}" for moment in (dates[0], dates[-1]))) if dates else "Not recorded"
        rows = [("Date range", span), ("Albums", number(len(entries))), ("Photos", number(len(images))),
                ("Cameras used" if len(cameras) > 1 else "Camera used", " · ".join(e(camera) for camera, _ in cameras.most_common()) or "Not recorded"),
                ("Lenses used", f'<ul>{"".join(f"<li>{e(lens)} ({number(count)})</li>" for lens, count in lenses.most_common())}</ul>' if lenses else "Not recorded")]
        listed = "".join(f"<dt>{label}</dt><dd>{value}</dd>" for label, value in rows)
        return (
            '<div id="statistics" class="linen-lightbox section-stats-lightbox" role="dialog" aria-label="Section statistics"><div class="section-stats-panel"><div class="section-stats-heading">'
            f'<div><p class="section-stats-eyebrow">Section statistics</p><h2>{e(name)}</h2></div><a class="section-stats-close" href="#top" aria-label="Close">{icon("close", "", 1.5)}</a></div>'
            f'<div class="section-stats-body"><dl class="section-stats-list">{listed}</dl></div></div></div>')

    def listing_top(self, title, count, back):
        return (f'<a href="{e(back[0])}" class="linen-gallery-back mb-10 inline-flex items-center gap-2 text-sm text-warm-gray hover:text-amber"><span aria-hidden="true">←</span> {e(back[1])}</a>'
                f'<div class="mb-10">{render.heading(title, kicker="Featured photos", detail=f"{plural(count, "photo")}, in a new order each day.")}</div>')

    def tile(self, reference, index):
        entry, image, path = reference
        alt = image.get("altText") or f"Photo from {entry['title']}"
        return (
            '<a class="album-photo-tile linen-media-frame linen-photo-frame group rounded-xl overflow-hidden transition-shadow aspect-photo relative text-left" '
            f'href="{e(path)}"><div class="linen-photo-viewport">{render.picture(self.sizes(image)["small"], alt, color=render.tint(image.get("blurhash")), classes="w-full h-full", eager=index < 3)}'
            '<div class="linen-photo-glow"></div></div></a>')

    def tiles(self, references):
        return f'<div class="linen-media-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">{"".join(self.tile(reference, index) for index, reference in enumerate(references))}</div>'

    def photo_list(self, base, title, top, references):
        """Numbered pages of photos under one heading."""
        pages = max(1, -(-len(references) // config.PAGE_SIZE))
        for page in range(1, pages + 1):
            shown = references[(page - 1) * config.PAGE_SIZE:page * config.PAGE_SIZE]
            body = (f'<div class="linen-gallery-page max-w-7xl mx-auto px-6 pt-28 pb-20 md:pt-36 md:pb-28">{top}'
                    f'{self.tiles(shown) if shown else "<p>No photos here yet.</p>"}{render.pager(base, page, pages)}</div>')
            self.page(base if page == 1 else f"{base}/{page}", title if page == 1 else f"{title}, page {page}", body, current="/")

    # Albums

    def album_header(self, entry, back, details, actions):
        return (
            f'<a href="{e(back[0])}" class="linen-gallery-back inline-flex items-center gap-2 text-sm font-medium text-warm-gray hover:text-amber transition-colors mb-8">{icon("left")}{e(back[1])}</a>'
            '<div class="linen-gallery-header mb-12 flex flex-col md:flex-row md:items-end justify-between gap-6 pb-6 border-b border-faint"><div class="min-w-0">'
            f'<h1 class="font-serif text-4xl md:text-5xl font-semibold text-charcoal mb-4 w-fit wrap-anywhere">{e(entry["title"])}</h1>'
            + (f'<p class="text-lg text-warm-gray max-w-2xl leading-relaxed whitespace-pre-wrap">{e(entry["summary"]["description"])}</p>' if entry["summary"].get("description") else "")
            + f'{details}</div><div class="flex flex-col items-stretch gap-3 shrink-0 mb-1">{actions}</div></div>')

    def related(self, entry):
        """Three more albums, from the same section first."""
        others = [other for other in self.albums if other["video"] == entry["video"] and other is not entry]
        random.Random(self.seed + entry["handle"]).shuffle(others)
        others.sort(key=lambda other: other["section"] != entry["section"])
        cards = "".join(f'<div class="w-full min-w-0 sm:w-card lg:w-card">{render.album_card(self.card(other))}</div>' for other in others[:3])
        return ('<section class="mt-16 border-t border-warm-border pt-10"><div class="mb-8 text-center"><h2 class="font-serif text-3xl font-normal text-charcoal">Explore More</h2></div>'
                f'<div class="flex flex-wrap justify-center gap-6 pt-6 pb-10">{cards}</div></section>') if cards else ""

    def album_facts(self, entry):
        images = entry["images"]
        found = {field: Counter(" ".join(str(image["exif"][field]).split()) for image in images if isinstance(image.get("exif"), dict) and image["exif"].get(field)) for field in ("model", "lens")}
        lenses = "".join(f"<li>{e(name)} ({count})</li>" for name, count in found["lens"].most_common())
        rows = (("Total photos", number(len(images))), ("Cameras used" if len(found["model"]) > 1 else "Camera used", " · ".join(map(e, found["model"])) or "Not recorded"),
                ("Lenses used", f'<ul class="flex flex-wrap gap-x-4 gap-y-1">{lenses}</ul>' if lenses else "Not recorded"))
        listed = "".join(f'<dt class="font-medium">{label}</dt><dd class="min-w-0 wrap-anywhere">{value}</dd>' for label, value in rows)
        return (f'<p class="text-sm text-date mt-4 uppercase tracking-wider font-medium">{long_date(entry["summary"].get("createdAt"))}</p>'
                f'<dl class="mt-5 grid grid-cols-facts gap-x-4 gap-y-1 text-xs leading-relaxed text-warm-gray">{listed}</dl>')

    def album_pages(self):
        for entry in self.albums:
            if entry["video"]:
                self.video_album(entry)
                continue
            base, album_id = entry["path"], entry["summary"]["albumId"]
            header = self.album_header(entry, (self.groups[False][0][entry["section"]], "Back to Albums"), self.album_facts(entry), self.album_download(entry))
            references = [self.photos[(album_id, image["id"])] for image in entry["images"]]
            favorites = sum(1 for image in entry["images"] if image.get("isFavorite"))
            pages = max(1, -(-len(references) // config.PAGE_SIZE))
            more = self.related(entry)
            for page in range(1, pages + 1):
                start, end = (page - 1) * config.PAGE_SIZE, page * config.PAGE_SIZE
                blocks = []
                for title, total, shown in (("Featured photos", favorites, references[start:min(end, favorites)]), ("All photos", len(references) - favorites, references[max(start, favorites):end])):
                    if shown:
                        label = (f'<div class="linen-photo-section-heading mb-6 flex items-center gap-4 border-b border-warm-border pb-4"><h2 class="font-serif text-2xl text-charcoal">{title}</h2>'
                                 f'<span class="text-sm text-warm-gray">{plural(total, "photo")}</span></div>') if favorites else ""
                        blocks.append(f"<section>{label}{self.tiles(shown)}</section>")
                body = (f'<div class="linen-gallery-page linen-album-page pb-16 pt-page md:pt-page"><div class="max-w-7xl mx-auto px-6 pt-8 md:pt-12 linen-album-content">{header}'
                        f'<div class="mb-12 space-y-12">{"".join(blocks) or "<p>No photos in this album yet.</p>"}</div>{render.pager(base, page, pages)}{more}</div></div>')
                self.page(base if page == 1 else f"{base}/{page}", entry["title"] if page == 1 else f"{entry['title']}, page {page}", body, current="/")
            for index, image in enumerate(entry["images"]):
                self.photo(entry, index, image)

    def album_download(self, entry):
        originals = [(image, self.original(image)) for image in entry["images"]]
        if not originals or not all(record for _, record in originals):
            return ""
        listing, used = [], set()
        for index, (image, record) in enumerate(originals, 1):
            name = download_name(image, record, index)
            while name.lower() in used:
                name = f"{index}-{name}"
            used.add(name.lower())
            listing.append([name, record["file"], record["size"], record["crc"]])
        moment = entry["when"] or datetime(1980, 1, 1)
        self.zip_lists[entry["handle"]] = {"title": entry["title"], "files": listing, "when": moment.strftime("%Y-%m-%d")}
        size = render.file_size(sum(record["size"] for _, record in originals))
        return (
            f'<a class="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-medium shadow-warm-sm bg-amber text-white hover:bg-amber-dark" href="/zip/{entry["handle"]}.zip">{icon("download", "w-5 h-5")}Download All</a>'
            f'<p class="text-xs text-warm-gray text-center">{size}, full quality. It can resume.</p>')

    def photo(self, entry, index, image):
        images, base = entry["images"], entry["path"]
        sizes, exif = self.sizes(image), image.get("exif") if isinstance(image.get("exif"), dict) else {}
        alt = image.get("altText") or f"Photo {index + 1} from {entry['title']}"
        page = index // config.PAGE_SIZE + 1
        width, height = (int(image.get(side) or 0) for side in ("width", "height"))
        shape = f"--ratio:{width / height:.4f};" if width > 0 and height > 0 else "--ratio:1.5;"
        color = render.tint(image.get("blurhash"))
        if sizes["medium"]:
            shown = (f'<a class="linen-lightbox-photo-frame is-loaded" href="{sizes["large"] or sizes["medium"]}" title="Open the large photo">'
                     f'<img class="linen-lightbox-photo" src="{sizes["medium"]}" alt="{e(alt)}" fetchpriority="high" style="{shape}{f"background-color:{color}" if color else ""}"></a>')
        else:
            shown = '<p class="text-white">Not copied yet</p>'
        camera = "".join(f'<p class="{classes}">{e(exif.get(key))}</p>' for key, classes in (
            ("model", "text-white font-medium text-sm md:text-base drop-shadow-md"), ("lens", "text-white/80 text-xs md:text-sm drop-shadow-md mb-1")) if exif.get(key))
        settings = "".join(f"<span>{e(exif[key])}</span>" for key in ("focalLength", "focalRatio", "shutterSpeed", "iso") if exif.get(key))
        facts = (f'<div class="linen-lightbox-metadata shrink-0 mt-4 text-center max-w-2xl px-4">{camera}<div class="flex items-center justify-center gap-4 text-white/70 text-xs md:text-sm font-light tracking-wide italic mt-2">{settings}</div></div>'
                 if camera or settings else "")
        order = print_address(image)
        buttons = self.downloads(image, sizes, index + 1) + (
            f'<a class="linen-lightbox-print {PILL}" href="{e(order)}" rel="noopener" title="Opens Pictorem, outside this onion site">{icon("print", "h-5 w-5", 1.5)}<span>Order a Print</span></a>' if order else "")
        last = len(images) - 1
        steps = [f"{base}/{images[number]['id']}" for number in ((index - 1) % len(images), (index + 1) % len(images))] if last else None
        self.viewer(f"{base}/{image['id']}", alt, lightbox(
            "photo", (base if page == 1 else f"{base}/{page}", "Close photo viewer"), alt,
            f'<div class="linen-lightbox-content flex-1 w-full min-h-0 flex flex-col items-center justify-center relative z-0"><div class="linen-lightbox-media-stage flex-1 min-h-0 flex items-center justify-center w-full relative"><div class="linen-lightbox-media absolute inset-0">{shown}</div></div></div>',
            steps, facts, buttons, f"{index + 1} / {len(images)}"), styles=("viewer",))

    def downloads(self, image, sizes, index):
        """A button for the best copy here, and a menu of the other sizes."""
        links = []
        record = self.original(image)
        if record:
            links.append((f"/full/{record['file']}", download_name(image, record, index), "Full quality", record["size"]))
        for label, key in (("Large", "large"), ("Medium", "medium"), ("Small", "small")):
            if sizes.get(key) and sizes[key] not in [link[0] for link in links]:
                links.append((sizes[key], f"photo-{index}-{key}.{sizes[key].rsplit('.', 1)[-1]}", label, self.stored[sizes[key]]))
        return download_menu(links, "" if record else image.get("downloadUrl"))

    # Videos

    def video_album(self, entry):
        """The same page as on the normal site: a header, then every video."""
        base = entry["path"]
        tiles = []
        for index, image in enumerate(entry["images"], 1):
            shown = render.picture(self.media(image.get("thumbnailUrl")), image.get("altText") or f"Video {index}", color=render.tint(image.get("blurhash")), classes="w-full h-full", eager=index < 4)
            tiles.append(
                f'<a class="linen-media-frame group rounded-xl overflow-hidden shadow-warm-sm transition-all aspect-video relative text-left" href="{base}/{image["id"]}">{shown}'
                '<div class="absolute inset-0 bg-black/20 transition-colors flex items-center justify-center"><div class="w-16 h-16 rounded-full bg-black/40 flex items-center justify-center text-white group-hover:scale-110 transition-transform">'
                f'{render.PLAY}</div></div></a>')
            self.video(entry, index - 1, image)
        header = self.album_header(entry, (self.groups[True][0][entry["section"]], "Back to Videos"), "", self.album_download(entry))
        self.page(base, entry["title"], (
            f'<div class="linen-album-page linen-gallery-page max-w-7xl mx-auto px-6 py-12 pt-page md:pt-page">{header}'
            f'<div class="linen-media-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">{"".join(tiles)}</div>{self.related(entry)}</div>'), current="/videos")

    def video(self, entry, index, image):
        videos, path = entry["images"], f"{entry['path']}/{image['id']}"
        name = image.get("altText") or (entry["title"] if len(videos) == 1 else f"{entry['title']}, video {index + 1}")
        sizes = [(height, self._file(image.get("hlsUrl"), "web", height)) for height in VIDEO_HEIGHTS]
        sizes = [(height, record) for height, record in sizes if "file" in record]
        poster = self.media(image.get("thumbnailUrl"))
        captions, track = image.get("captionVtt"), ""
        if isinstance(captions, str) and captions.startswith("WEBVTT"):
            target = self.www / "captions" / f"{image['id']}.vtt"
            target.parent.mkdir(exist_ok=True)
            target.write_text(captions, encoding="utf-8")
            track = f'<track kind="captions" src="/captions/{image["id"]}.vtt" srclang="{e(image.get("captionLanguage") or "en")}" default>'
        options = [(path if order == 0 else f"{path}/{height}p", f"{height}p") for order, (height, _record) in enumerate(sizes)]
        record = self.original(image)
        links = [(f"/full/{record['file']}", f"video-{index + 1}.mp4", "Full quality", record["size"])] if record else []
        links += [(f"/m/{item['file']}", f"video-{index + 1}-{height}p.mp4", f"{height}p", item["size"]) for height, item in reversed(sizes)]
        transcript = image.get("transcript")
        words = (f'<details class="onion-menu onion-menu--up"><summary class="{PILL}">Transcript</summary><div class="site-select-menu onion-transcript">{e(transcript)}</div></details>'
                 if isinstance(transcript, str) and transcript else "")
        steps = [f"{entry['path']}/{videos[number]['id']}" for number in ((index - 1) % len(videos), (index + 1) % len(videos))] if len(videos) > 1 else None
        for address, item in zip([address for address, _ in options] or [path], [item for _, item in sizes] or [None]):
            player = (f'<video controls preload="none"{f" poster={chr(34)}{poster}{chr(34)}" if poster else ""}><source src="/m/{item["file"]}" type="video/mp4">{track}</video>'
                      if item else '<p class="text-white">Not copied yet</p>')
            quality = ""
            if len(options) > 1:
                rows = "".join(f'<a class="site-select-option" href="{option}"{" aria-current=true" if option == address else ""}>{label}</a>' for option, label in options)
                quality = f'<details class="onion-menu onion-menu--up"><summary class="{PILL}">{next(label for option, label in options if option == address)}</summary><div class="site-select-menu">{rows}</div></details>'
            self.viewer(address, name, lightbox(
                "video", (entry["path"], "Close video player"), name,
                f'<div class="linen-lightbox-content flex-1 w-full max-w-6xl min-h-0 flex items-center justify-center relative bg-black md:rounded-xl overflow-hidden">{player}</div>',
                steps, "", quality + download_menu(links, "" if record else image.get("downloadUrl")) + words, f"{index + 1} / {len(videos)}" if steps else ""), styles=("viewer",))

    # Other ways in

    def featured(self):
        found = [self.photos[(entry["summary"]["albumId"], image["id"])] for entry in self.albums if not entry["video"]
                 for image in entry["images"] if image.get("isFavorite")]
        random.Random(self.seed).shuffle(found)
        self.photo_list("/featured", "Featured photos", self.listing_top("Featured photos", len(found), ("/", "Photo albums")), found)
        slides = [reference for reference in found if self.sizes(reference[1])["medium"]][:SLIDES]
        addresses = ["/tv" if index == 0 else f"/tv/{index + 1}" for index in range(len(slides))]
        for index, (entry, image, path) in enumerate(slides):
            following, sizes, exif = addresses[(index + 1) % len(slides)], self.sizes(image), image.get("exif") if isinstance(image.get("exif"), dict) else {}
            camera = " · ".join(str(exif[key]) for key in ("model", "focalLength", "focalRatio", "shutterSpeed", "iso") if exif.get(key))
            width, height = (int(image.get(side) or 0) for side in ("width", "height"))
            ratio = f"{width / height:.4f}" if width > 0 and height > 0 else "1.5"
            upcoming = self.sizes(slides[(index + 1) % len(slides)][1])["medium"]
            self.viewer(addresses[index], "TV mode", (
                f'<div class="tv-mode is-awake has-motion" style="--tv-interval:{SLIDE_SECONDS}s;--tv-fade:900ms" role="region" aria-label="Favorite photos slideshow">'
                f'<div class="tv-layer is-current"><img class="tv-backdrop" src="{sizes["small"] or sizes["medium"]}" alt=""><div class="tv-stage"><div class="tv-frame tv-drift-{index % 4}">'
                f'<img src="{sizes["medium"]}" alt="{e(image.get("altText") or f"{entry["title"]} photo")}" style="--ratio:{ratio}"></div></div></div>'
                f'<div class="tv-caption"><span class="tv-caption-title">{e(entry["title"])}</span><span class="tv-caption-camera">{e(camera)}</span></div><div class="tv-progress"><span></span></div>'
                f'<div class="tv-top"><span class="tv-count">{index + 1} / {len(slides)}</span><div class="tv-top-buttons"><a class="tv-button" href="/" aria-label="Close slideshow">{icon("close")}</a></div></div>'
                f'<div class="tv-transport"><a class="tv-button" rel="prev" href="{addresses[index - 1]}" aria-label="Previous photo">{icon("left")}</a>'
                f'<a class="tv-button is-primary" href="{e(path)}" aria-label="Stop on this photo"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/></svg></a>'
                f'<a class="tv-button" rel="next" href="{following}" aria-label="Next photo">{icon("right")}</a></div></div>'
            ), styles=("tv",), head=f'<meta http-equiv="refresh" content="{SLIDE_SECONDS}; url={following}"><link rel="preload" as="image" href="{upcoming}">')
        if not slides:
            self.viewer("/tv", "TV mode", '<div class="tv-mode is-awake"><div class="tv-message"><p>There are no favorite photos to show yet.</p><a class="tv-text-button" href="/">Back to the photos</a></div></div>', styles=("tv",))

    def simple_pages(self):
        email = e(appdata.support_email())
        button = "inline-flex items-center justify-center px-6 py-3"
        self.page("/contact", "Contact", (
            '<div class="max-w-3xl mx-auto px-6 pt-page md:pt-page pb-20 w-full animate-fade-in"><div class="text-center mb-16"><h1 class="font-serif text-4xl md:text-5xl font-semibold text-charcoal mb-4">Get In Touch</h1>'
            '<p class="text-warm-gray text-lg max-w-xl mx-auto">Interested in booking a session, or just want to say hello? Send an email and I\'ll get back to you as soon as possible.</p></div>'
            f'<div class="bg-white rounded-3xl p-8 md:p-12 border border-warm-border text-center"><p class="mb-4 text-sm font-medium text-charcoal">Email</p><p class="font-serif text-3xl text-charcoal mb-8 wrap-anywhere">{email}</p>'
            f'<a class="contact-submit w-full {button} border border-charcoal bg-charcoal text-cream font-medium" href="mailto:{email}">Write an email</a>'
            f'<p class="mt-6 text-xs leading-relaxed text-warm-gray">The contact form is only on <a class="underline" href="{NORMAL_SITE}/contact">the normal site</a>, because its spam check can’t run here.</p></div>'
            '<p class="mt-6 text-sm leading-relaxed text-warm-gray text-center">For a privacy or photo-removal request, please include the relevant page or photograph, and keep passwords and payment details out of your message.</p></div>'), current="/contact")
        self.page("/about", "Privacy on this onion site", (
            '<article class="legal-page max-w-3xl mx-auto px-6 pt-page md:pt-page pb-20 text-charcoal-light"><h1 class="font-serif text-4xl md:text-5xl font-semibold text-charcoal mb-6">Privacy on this onion site</h1><div class="legal-copy">'
            '<section><p>This is a view-only edition of Ian Truong Photography, made for Tor Browser. It has the same public albums and videos, and it works with JavaScript off. Downloads are web size unless marked full quality, and some full-quality files open on the normal site.</p></section>'
            '<section><h2>What it knows about you</h2><p>There are no accounts, trackers or visit logs here, and nothing loads from another site. Tor means this server can’t see who you are.</p>'
            '<p>One cookie exists, and only if you use the dark mode switch. It says “light” or “dark” and nothing else. Closing Tor Browser deletes it.</p>'
            '<p>With JavaScript on, Guess the Settings keeps your score in the open tab, and only there.</p></section>'
            '<section><h2>Hidden data</h2><p>Location and other hidden data is removed from every photo and video stored here. Camera settings are shown on the page. Files marked “from the normal site” come straight from there, unchanged.</p></section>'
            f'<section><h2>What’s only on the normal site</h2><p>The 3D gallery, the photo editor, the contact form, sign-in, and private or shared albums are on <a href="{NORMAL_SITE}">iantruongphotography.com</a>. Links to it, GitHub, Instagram and Pictorem leave this onion site.</p></section></div></article>'))
        for name, large, text in (("404", "404", "The page you are looking for doesn't exist."),
                                  ("503", "Busy right now", "Too many large downloads are running, or this month’s traffic limit is used up. Please try again later.")):
            self.page(f"/errors/{name}", large if name == "503" else "Page not found", (
                f'<div class="onion-error flex flex-col items-center justify-center px-4 text-center"><h1 class="text-5xl font-light text-charcoal mb-4 tracking-tight">{large}</h1><p class="text-xl text-warm-gray mb-8 font-light">{text}</p>'
                f'<a href="/" class="{button} bg-charcoal text-cream hover:bg-charcoal-light uppercase tracking-widest text-sm">Return Home</a></div>'))

    def build(self):
        self.www.mkdir(parents=True)
        self.data.mkdir()
        self.frame = render.Frame(self.static_files(), self.menus())
        self.galleries(False)
        self.galleries(True)
        self.album_pages()
        self.featured()
        explore.write(self)
        stats.write(self)
        apps.write(self)
        self.simple_pages()
        listed = [{**self.card(entry), "text": " ".join(str(part or "") for part in (entry["title"], entry["section"], entry["summary"].get("description"), long_date(entry["summary"].get("createdAt")))).casefold(),
                   "type": "video" if entry["video"] else "photo", "category": entry["section"], "year": str(entry["when"].year) if entry["when"] else "",
                   "stamp": str(entry["summary"].get("createdAt") or "")} for entry in self.albums]
        photos = defaultdict(list)
        for entry, _image, path in self.photos.values():
            if not entry["video"]:
                photos[self.groups[False][0][entry["section"]].rsplit("/", 1)[-1]].append(path)
        (self.data / "search.json").write_text(json.dumps({"albums": listed, "photos": photos, "frame": self.frame.saved()}), encoding="utf-8")
        (self.data / "zips.json").write_text(json.dumps(self.zip_lists), encoding="utf-8")


PILL = "onion-pill inline-flex items-center gap-2 rounded-full border border-white/30 px-4 py-2.5 text-sm text-white/80 transition-colors hover:border-white/60 hover:bg-white/10 hover:text-white"


def lightbox(kind, back, title, content, steps, facts, buttons, counter):
    """The normal site's photo and video viewer, as a page of its own."""
    def arrow(address, name, side, rel):
        return (f'<a class="linen-lightbox-{name} absolute {side} top-1/2 w-12 h-12 rounded-full bg-white/10 hover:bg-white/25 text-white flex items-center justify-center transition-colors z-10" '
                f'rel="{rel}" href="{address}" aria-label="{name.title()} {kind}">{icon("left" if rel == "prev" else "right", "w-6 h-6")}</a>')

    navigation = ""
    if steps or facts:
        before, after = (arrow(steps[0], "previous", "left-4 md:left-8", "prev"), arrow(steps[1], "next", "right-4 md:right-8", "next")) if steps else ("", "")
        navigation = f'<nav class="linen-lightbox-nav {"has-navigation" if steps else ""}" aria-label="{kind.title()} navigation">{before}{facts}{after}</nav>'
    return (
        f'<div class="linen-lightbox linen-{kind}-lightbox fixed inset-0 flex flex-col items-center justify-center p-4 md:p-12"><h1 class="sr-only">{e(title)}</h1>'
        f'<a class="linen-lightbox-close onion-close fixed w-12 h-12 text-white/80 hover:text-white transition-colors flex items-center justify-center" href="{back[0]}" title="{back[1]}" aria-label="{back[1]}">{icon("close", "w-8 h-8")}</a>'
        f'{content}<div class="linen-lightbox-footer">{navigation}<div class="linen-lightbox-actions shrink-0 mt-6 flex flex-col items-center gap-2 z-10"><div class="linen-lightbox-action-buttons flex items-center justify-center gap-2">{buttons}</div>'
        f'{f"<span class={chr(34)}linen-lightbox-counter text-white/70 text-sm font-medium drop-shadow-md{chr(34)}>{counter}</span>" if counter else ""}</div></div></div>')


def download_menu(links, elsewhere):
    """``links`` is [(address, file name, label, size)], best first. ``elsewhere`` is the full file on the normal site."""
    rows = "".join(f'<a class="site-select-option" href="{address}" download="{e(name)}"><span>{label}</span><small>{render.file_size(size)}</small></a>' for address, name, label, size in links[1:])
    if str(elsewhere or "").startswith(f"{config.SITE}/media/"):
        rows += f'<a class="site-select-option" href="{e(elsewhere)}" rel="noopener"><span>Full quality, from the normal site</span></a>'
    button = "".join(
        f'<a class="linen-lightbox-download {PILL}" href="{address}" download="{e(name)}" title="{label}, {render.file_size(size)}">{icon("download", "h-5 w-5", 1.5)}<span>Download ({render.file_size(size)})</span></a>'
        for address, name, label, size in links[:1])
    return button + (f'<details class="onion-menu onion-menu--up"><summary class="{PILL}">Sizes</summary><div class="site-select-menu">{rows}</div></details>' if rows else "")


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
