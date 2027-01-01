"""HTML for every page. No page needs scripts, cookies or anything from another site."""

import re
import unicodedata
from datetime import datetime
from html import escape
from zoneinfo import ZoneInfo

HOME_ZONE = ZoneInfo("America/Los_Angeles")
NAME = "Ian Truong Photography"
NAVIGATION = (
    ("/", "Photos"), ("/videos", "Videos"), ("/explore", "Explore"), ("/stats", "Stats"),
    ("/apps", "Apps"), ("/search", "Search"), ("/contact", "Contact"),
)
SAFE_ID = re.compile(r"[A-Za-z0-9_-]{1,80}")


def e(value):
    return escape(str(value if value is not None else ""))


def slugify(value):
    plain = unicodedata.normalize("NFKD", str(value)).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", plain).strip("-") or "other"


def natural(value):
    """Sort "Day 2" before "Day 10", ignoring capitals and accents."""
    plain = "".join(c for c in unicodedata.normalize("NFKD", str(value or "")) if not unicodedata.combining(c)).casefold()
    return [(0, int(part), "") if part.isdigit() else (1, 0, part) for part in re.split(r"(\d+)", plain) if part]


def when(value):
    try:
        moment = datetime.fromisoformat(str(value))
    except ValueError:
        return None
    return moment.astimezone(HOME_ZONE) if moment.tzinfo else moment


def long_date(value):
    moment = when(value)
    return f"{moment:%B} {moment.day}, {moment.year}" if moment else ""


def number(value):
    try:
        return f"{int(value):,}"
    except (TypeError, ValueError):
        return "0"


def plural(count, word):
    return f"{number(count)} {word}{'' if count == 1 else 's'}"


def file_size(count):
    value = float(count or 0)
    for unit in ("bytes", "KB", "MB", "GB", "TB"):
        if value < 1000 or unit == "TB":
            return f"{value:.0f} {unit}" if unit in ("bytes", "KB") or value >= 100 else f"{value:.1f} {unit}"
        value /= 1000
    return ""


def layout(title, body, *, assets, current="", head="", wide=False):
    links = "".join(
        f'<a href="{path}"{" aria-current=page" if path == current else ""}>{label}</a>' for path, label in NAVIGATION
    )
    full = NAME if title == NAME else f"{title} · {NAME}"
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(full)}</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="{assets['site.css']}">
<script src="{assets['site.js']}" defer></script>
{head}</head>
<body{' class=wide' if wide else ''}>
<a class="skip" href="#main">Skip to the page</a>
<header class="masthead"><a class="mark" href="/">Ian Truong</a><nav aria-label="Main">{links}</nav></header>
<main id="main">
{body}
</main>
<footer><p>Ian Truong</p>
<nav aria-label="Footer"><a href="/about">About this onion site</a><a href="/contact">Contact</a><a href="https://iantruongphotography.com/terms">Terms and photo use</a><a href="https://github.com/iant4093/photographywebsite">Source code</a></nav>
</footer>
</body>
</html>
"""


def heading(title, *, kicker="", detail="", back=None):
    above = f'<p class="back"><a href="{e(back[0])}">← {e(back[1])}</a></p>' if back else ""
    return (
        f'{above}<header class="heading">{f"<p class=kicker>{e(kicker)}</p>" if kicker else ""}'
        f'<h1>{e(title)}</h1>{f"<p>{e(detail)}</p>" if detail else ""}</header>'
    )


def choices(label, options, current):
    """A row of links where a normal page would have a menu. ``options`` is [(address, label)]."""
    items = "".join(
        f'<a href="{e(address)}"{" aria-current=true" if address == current else ""}>{e(name)}</a>' for address, name in options
    )
    return f'<nav class="choices" aria-label="{e(label)}"><span>{e(label)}</span>{items}</nav>'


def pager(base, page, pages):
    """Links between numbered pages. The first page has no number in its address."""
    if pages < 2:
        return ""

    def address(index):
        return base if index == 1 else f"{base.rstrip('/')}/{index}"

    shown = sorted({1, pages, *range(max(1, page - 2), min(pages, page + 2) + 1)})
    items, last = [], 0
    for index in shown:
        if index > last + 1:
            items.append("<span>…</span>")
        items.append(f'<a href="{e(address(index))}"{" aria-current=page" if index == page else ""}>{index}</a>')
        last = index
    before = f'<a href="{e(address(page - 1))}" rel="prev">← Previous</a>' if page > 1 else ""
    after = f'<a href="{e(address(page + 1))}" rel="next">Next →</a>' if page < pages else ""
    return f'<nav class="pager" aria-label="Pages">{before}{"".join(items)}{after}</nav>'


def picture(address, alt, image, *, eager=False):
    width, height = int(image.get("width") or 0), int(image.get("height") or 0)
    size = f' width="{width}" height="{height}"' if width > 0 and height > 0 else ""
    if not address:
        return '<span class="pending">Not copied yet</span>'
    return f'<img src="{e(address)}" alt="{e(alt)}"{size}{"" if eager else " loading=lazy"} decoding="async">'


def album_card(card):
    return (
        f'<a class="card" href="{e(card["path"])}"><span class="frame">'
        f'{picture(card["cover"], "", {})}</span><strong>{e(card["title"])}</strong>'
        f'<small>{e(" · ".join(part for part in (card["date"], card["count"]) if part))}</small></a>'
    )


def album_grid(cards):
    return f'<div class="grid">{"".join(map(album_card, cards))}</div>' if cards else "<p>No albums here yet.</p>"


SEARCH_TYPES = (("all", "Photos and videos"), ("photo", "Photos"), ("video", "Videos"))
SEARCH_SORTS = (("newest", "Newest first"), ("oldest", "Oldest first"), ("title", "Title"))


def _select(name, label, options, current):
    items = "".join(f'<option value="{value}"{" selected" if value == current else ""}>{e(text)}</option>' for value, text in options)
    return f'<label>{label}<select name="{name}">{items}</select></label>'


def search_results(query, cards):
    found = f'{plural(len(cards), "album")}{f" for “{e(query)}”" if query else ""}'
    return f'<p role="status">{found}</p>{album_grid(cards) if cards else "<p>Try a place, an event or a subject.</p>"}'


def search_page(query, kind, sort, cards):
    return (
        heading("Search", detail="Find albums by title, section or description.")
        + '<form class="search" action="/search" method="get" role="search">'
        + f'<label class="term">Search<input type="search" name="q" value="{e(query)}" maxlength="100" autocomplete="off"></label>'
        + _select("type", "Show", SEARCH_TYPES, kind) + _select("sort", "Sort", SEARCH_SORTS, sort)
        + f'<button>Search</button></form><div id="results">{search_results(query, cards)}</div>'
    )
