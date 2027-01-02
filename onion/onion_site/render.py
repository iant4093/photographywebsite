"""HTML for every page, with the normal site's own class names. No page needs scripts."""

import json
import re
import unicodedata
from datetime import datetime, timedelta
from html import escape
from urllib.parse import urlencode
from zoneinfo import ZoneInfo

from . import config

HOME_ZONE = ZoneInfo("America/Los_Angeles")
NAME = "Ian Truong Photography"
NORMAL_SITE = "https://iantruongphotography.com"
NAVIGATION = (
    ("/", "Photographs"), ("/videos", "Videos"), ("/explore", "Explore"), ("/apps", "Apps"), ("/stats", "Stats"), ("/contact", "Contact"),
)
POLICIES = (
    ("/about", "Privacy"), (f"{NORMAL_SITE}/terms", "Terms & photo use"), (f"{NORMAL_SITE}/print-policy", "Prints & returns"),
    (f"{NORMAL_SITE}/accessibility", "Accessibility"), (f"{NORMAL_SITE}/licenses", "Licenses"),
)
SAFE_ID = re.compile(r"[A-Za-z0-9_-]{1,80}")
BASE83 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~"

# The normal site's own line drawings.
ICONS = {
    "moon": '<path d="M20.4 15.5A8.5 8.5 0 0 1 8.5 3.6 8.5 8.5 0 1 0 20.4 15.5Z"/>',
    "sun": '<circle cx="12" cy="12" r="3.5"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    "tv": '<rect x="3" y="5" width="18" height="12" rx="1.5"/><path d="M8 21h8M12 17v4"/>',
    "search": '<path d="m20 20-5-5m3-4a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z"/>',
    "heart": '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/>',
    "shuffle": '<path d="M4 4h3l10 16h3M20 4h-3l-3.5 5.6M4 20h3l3.5-5.6"/>',
    "info": '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7v1"/>',
    "picture": '<path d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"/>',
    "film": '<path d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z"/><path d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/>',
    "arrow": '<path d="M5 12h14m-6-6 6 6-6 6"/>',
    "left": '<path d="M15 19l-7-7 7-7"/>',
    "right": '<path d="M9 5l7 7-7 7"/>',
    "down": '<path d="m6 9 6 6 6-6"/>',
    "close": '<path d="M6 18L18 6M6 6l12 12"/>',
    "download": '<path d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/>',
    "print": '<path d="M6 9V3h12v6M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2m-12-4h12v7H6v-7z"/>',
    "mail": '<rect x="3" y="5" width="18" height="14" rx="1.5"/><path d="m3 6 9 7 9-7"/>',
}
PLAY = '<svg class="w-6 h-6 ml-1" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>'
STACK = ('<svg class="w-6 h-6 ml-1" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm16-4H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12'
         'c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-8 12.5v-9l6 4.5-6 4.5z"/></svg>')
INSTAGRAM = ("M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 100 12.324 6.162 6.162 0 000-12.324zM12 16a4 4 0 110-8 4 4 0 010 8zm6.406-11.845a1.44 1.44 0 100 2.881 1.44 1.44 0 000-2.88z")
GITHUB = ("M12 2C6.477 2 2 6.477 2 12c0 4.42 2.865 8.166 6.839 9.489.5.092.682-.217.682-.482 0-.237-.008-.866-.013-1.7-2.782.604-3.369-1.34-3.369-1.34-.454-1.156-1.11-1.464-1.11-1.464-.908-.62.069-.608.069-.608 1.003.07 1.531 1.03 1.531 1.03.892 1.529 2.341 1.087 2.91.831.092-.646.35-1.086.636-1.336-2.22-.253-4.555-1.11-4.555-4.943 0-1.091.39-1.984 1.029-2.683-.103-.253-.446-1.27.098-2.647 0 0 .84-.269 2.75 1.025A9.578 9.578 0 0112 6.836c.85.004 1.705.114 2.504.336 1.909-1.294 2.747-1.025 2.747-1.025.546 1.377.203 2.394.1 2.647.64.699 1.028 1.592 1.028 2.683 0 3.842-2.339 4.687-4.566 4.935.359.309.678.919.678 1.852 0 1.336-.012 2.415-.012 2.743 0 .267.18.578.688.48C19.138 20.161 22 16.416 22 12c0-5.523-4.477-10-10-10z")


def e(value):
    return escape(str(value if value is not None else ""))


def icon(name, classes="w-4 h-4", width=2):
    return (f'<svg class="{classes}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="{width}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
            f'{ICONS[name]}</svg>')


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


def recent(value, days):
    moment = when(value)
    return bool(moment) and datetime.now(moment.tzinfo) - moment < timedelta(days=days)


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


def tint(blurhash):
    """The average color of a picture, to show while it loads."""
    try:
        value = 0
        for character in str(blurhash or "")[2:6]:
            value = value * 83 + BASE83.index(character)
    except ValueError:
        return ""
    return f"#{value:06x}" if blurhash and 0 < value < 1 << 24 else ""


class Frame:
    """What surrounds every page: its files, menus and footer."""

    def __init__(self, assets, menus):
        self.assets, self.menus = assets, menus

    def saved(self):
        return json.dumps([self.assets, self.menus])

    @classmethod
    def load(cls, text):
        return cls(*json.loads(text))

    def _head(self, title, styles, head):
        full = NAME if title == NAME else f"{title} | {NAME}"
        sheets = "".join(f'<link rel="stylesheet" href="{self.assets[f"{name}.css"]}">' for name in ("site", *styles))
        return (f'<!doctype html>\n<html lang="en" data-theme="light">\n<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
                f'<title>{e(full)}</title><link rel="icon" href="/favicon.svg" type="image/svg+xml">{sheets}<script src="{self.assets["site.js"]}" defer></script>{head}</head>\n')

    def bare(self, title, body, *, styles=(), head=""):
        """A page that fills the whole window, like the photo viewer."""
        return f'{self._head(title, styles, head)}<body class="onion-bare"><div class="linen-site" data-theme="light"><main>\n{body}\n</main></div></body>\n</html>\n'

    def page(self, title, body, *, path="/", current="", styles=(), head=""):
        def link(address, label, classes=""):
            active = address == current
            names = " ".join(filter(None, (classes, "is-active" if active else "")))
            return f'<a href="{address}"{f" class={chr(34)}{names}{chr(34)}" if names else ""}{" aria-current=page" if active else ""}>{label}</a>'

        desktop = "".join(
            f'<div class="linen-nav-dropdown">{link(address, label)}<div class="linen-nav-dropdown-panel"><div class="linen-nav-dropdown-inner">{self.menus[address]}</div></div></div>'
            if address in self.menus else link(address, label) for address, label in NAVIGATION)
        desktop = desktop.replace(f'<li><a href="{e(path)}">', f'<li><a href="{e(path)}" class="is-active" aria-current="page">')
        phone = "".join(link(address, label, "font-serif text-4xl md:text-5xl lg:text-6xl text-charcoal hover:text-amber transition-colors")
                        for address, label in (*NAVIGATION[:5], ("/tv", "TV Mode"), NAVIGATION[5]))
        icon_classes = "linen-theme-icon"
        policies = "".join(f'<a href="{address}">{e(label)}</a>' for address, label in POLICIES)
        return f"""{self._head(title, styles, head)}<body>
<div class="linen-site min-h-screen flex flex-col bg-cream" data-theme="light" id="top">
<a class="linen-skip-link" href="#main-content">Skip to main content</a>
<input type="checkbox" id="menu" class="sr-only" aria-label="Open the menu">
<nav class="linen-nav fixed top-0 left-0 right-0 z-50" aria-label="Main"><div class="linen-nav-inner max-w-7xl mx-auto px-6 flex items-center justify-between">
<div class="linen-brand-cluster flex items-center gap-3"><a href="/" class="linen-brand flex items-center gap-3"><span class="linen-logo-tile flex items-center justify-center"><span class="font-serif font-bold">IT</span></span><span class="font-serif text-xl font-semibold text-charcoal tracking-tight">Ian Truong</span></a>
<a class="linen-theme-toggle onion-to-dark" rel="nofollow" href="/theme/dark{e(path)}" title="Dark mode" aria-label="Switch to dark mode">{icon("moon", icon_classes, 1.5)}</a><a class="linen-theme-toggle onion-to-light" rel="nofollow" href="/theme/light{e(path)}" title="Light mode" aria-label="Switch to light mode">{icon("sun", icon_classes, 1.5)}</a>
<a class="linen-theme-toggle" href="/tv" title="TV mode" aria-label="TV mode: slideshow of favorite photos">{icon("tv", icon_classes, 1.5)}</a><a class="linen-theme-toggle" href="/search" title="Search" aria-label="Search">{icon("search", icon_classes, 1.5)}</a></div>
<div class="linen-desktop-links hidden">{desktop}</div>
<label for="menu" class="linen-menu-toggle w-10 h-10 flex flex-col justify-center items-center gap-1.5"><span class="w-5 h-0.5 bg-charcoal"></span><span class="w-5 h-0.5 bg-charcoal"></span><span class="w-5 h-0.5 bg-charcoal"></span></label>
</div></nav>
<div class="linen-menu fixed left-0 right-0 z-40 flex flex-col items-center"><div class="linen-menu-list flex flex-col items-center">{phone}</div></div>
<main id="main-content" class="flex-1">
{body}
</main>
<footer class="linen-footer linen-closing-footer mt-auto border-t border-warm-border"><div class="linen-closing-inner">
<div class="linen-closing-top"><a class="linen-closing-back" href="#top">Back to top <span aria-hidden="true">↑</span></a></div>
<div class="linen-closing-signature"><span class="linen-closing-rule" aria-hidden="true"></span><p class="linen-footer-mark">Ian Truong</p><span class="linen-closing-rule" aria-hidden="true"></span></div>
<div class="linen-closing-bottom"><p class="linen-closing-copyright">© {datetime.now(HOME_ZONE).year} — Photography archive</p>
<nav class="linen-footer-links linen-closing-policies" aria-label="Policies">{policies}</nav>
<nav class="linen-closing-contact" aria-label="Contact and social links"><a href="/contact">{icon("mail", "", 1.6)}Contact me</a><a href="https://www.instagram.com/iant4093/"><svg fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="{INSTAGRAM}"/></svg>Instagram</a><a href="https://github.com/iant4093/photographywebsite"><svg fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="{GITHUB}"/></svg>Source Code</a></nav>
</div></div></footer>
</div>
</body>
</html>
"""


def menu_head(label, address, link):
    return f'<div class="linen-nav-dropdown-head"><span>{e(label)}</span><a href="{address}">{e(link)} →</a></div>'


def menu_list(items, kind=""):
    """``items`` is [(address, label, note)]."""
    rows = "".join(f'<li><a href="{e(address)}"><span>{e(label)}</span><small>{e(note)}</small></a></li>' for address, label, note in items)
    return f'<ul class="linen-nav-dropdown-list{f" linen-nav-dropdown-list--{kind}" if kind else ""}">{rows}</ul>'


def heading(title, *, kicker="", detail="", level="h1"):
    """The ruled heading at the top of most pages."""
    return (
        f'<div class="linen-section-heading"><span>{e(kicker)}</span><{level} class="font-serif text-4xl md:text-6xl font-normal text-charcoal wrap-anywhere">{e(title)}</{level}>'
        f'<p>{e(detail)}</p></div>'
    )


def select(label, options, current, classes=""):
    """A menu of links that looks like the normal site's menus and opens without scripts."""
    chosen = next((name for address, name in options if address == current), options[0][1])
    items = "".join(f'<a class="site-select-option" href="{e(address)}"{" aria-current=true" if address == current else ""}>{e(name)}</a>' for address, name in options)
    return (
        f'<details class="onion-menu {classes}"><summary class="site-select-control site-select-trigger" aria-label="{e(label)}: {e(chosen)}"><span class="site-select-value">{e(chosen)}</span>'
        f'{icon("down", "site-select-chevron", 1.5)}</summary><div class="site-select-menu">{items}</div></details>'
    )


def pager(base, page, pages):
    """Links between numbered pages. The first page has no number in its address."""
    return page_links(lambda index: base if index == 1 else f"{base.rstrip('/')}/{index}", page, pages)


def page_links(address, page, pages):
    if pages < 2:
        return ""
    shown = sorted({1, pages, *range(max(1, page - 2), min(pages, page + 2) + 1)})
    items, last = [], 0
    for index in shown:
        if index > last + 1:
            items.append("<span>…</span>")
        items.append(f'<a href="{e(address(index))}"{" aria-current=page" if index == page else ""}>{index}</a>')
        last = index
    before = f'<a href="{e(address(page - 1))}" rel="prev">← Previous</a>' if page > 1 else ""
    after = f'<a href="{e(address(page + 1))}" rel="next">Next →</a>' if page < pages else ""
    return f'<nav class="onion-pager" aria-label="Pages">{before}{"".join(items)}{after}</nav>'


def picture(address, alt="", *, color="", classes="", eager=False):
    """A picture that fills its box, like the normal site's. Its average color shows while it loads."""
    shade = f' style="background-color:{color}"' if color else ""
    if not address:
        return f'<div class="relative overflow-hidden onion-pending {classes}"{shade}><span>Not copied yet</span></div>'
    return (f'<div class="relative overflow-hidden {classes}"{shade}><img src="{e(address)}" alt="{e(alt)}" class="w-full h-full object-cover"'
            f'{" fetchpriority=high" if eager else " loading=lazy"} decoding="async"></div>')


def album_card(card):
    """``card`` holds path, cover, color, title, description, date, new, and films for a video album."""
    films = card.get("films", 0)
    count = f'<div class="onion-film-count bg-amber text-xs font-bold flex items-center justify-center border border-cream">{films}</div>' if films > 1 else ""
    play = f'<div class="absolute inset-0 flex items-center justify-center pointer-events-none"><div class="album-play w-12 h-12 flex items-center justify-center text-white relative">{count}{STACK if films > 1 else PLAY}</div></div>' if films else ""
    flag = '<span class="album-card-new-flag absolute right-0 top-0 z-30">New</span>' if card.get("new") else ""
    description = f'<p class="mt-1 text-sm text-warm-gray line-clamp-2">{e(card["description"])}</p>' if card.get("description") else ""
    date = f'<p class="mt-auto pt-4 text-xs text-date">{e(card["date"])}</p>' if card["date"] else ""
    return (
        f'<a class="album-card group flex w-full flex-col h-full overflow-hidden text-left" href="{e(card["path"])}">'
        f'<div class="album-card-image relative aspect-photo overflow-hidden">{picture(card["cover"], color=card.get("color", ""), classes="w-full h-full")}{play}{flag}'
        '<div class="album-card-wash absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity z-20 pointer-events-none"></div></div>'
        f'<div class="album-card-copy py-4 flex-1 flex flex-col"><h3 class="font-serif text-xl font-normal text-charcoal group-hover:text-amber-dark transition-colors">{e(card["title"])}</h3>{description}{date}</div></a>'
    )


def album_grid(cards, classes="section-albums-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-10"):
    return f'<div class="{classes}">{"".join(map(album_card, cards))}</div>'


SEARCH_TYPES = (("all", "Photos & videos"), ("photo", "Photos"), ("video", "Videos"))
SEARCH_SORTS = (("newest", "Newest first"), ("oldest", "Oldest first"), ("title", "Title A–Z"))
SEARCH_DEFAULTS = {"q": "", "type": "all", "category": "all", "year": "all", "sort": "newest"}


def _select(name, label, options, current):
    items = "".join(f'<option value="{e(value)}"{" selected" if value == current else ""}>{e(text)}</option>' for value, text in options)
    return f'<label><span>{label}</span><select name="{name}" class="site-select-control">{items}</select></label>'


def search_address(asked, page=1):
    query = {name: value for name, value in asked.items() if value != SEARCH_DEFAULTS[name]}
    return "/search" + (f"?{urlencode({**query, **({'page': page} if page > 1 else {})})}" if query or page > 1 else "")


def search_results(asked, cards, page=1):
    """One page of results. Each cover costs seconds over Tor, so never all of them at once."""
    pages = max(1, -(-len(cards) // config.PAGE_SIZE))
    page = min(max(page, 1), pages)
    shown = cards[(page - 1) * config.PAGE_SIZE:page * config.PAGE_SIZE]
    query = asked["q"]
    matching = f" matching “{e(query)}”" if query else " in the public archive"
    reset = '<a href="/search">Reset search</a>' if any(asked[name] not in ("", "all") for name in ("q", "type", "category", "year")) or asked["sort"] != "newest" else ""
    summary = f'<div class="archive-search-summary"><p role="status"><strong>{number(len(cards))}</strong> album{"" if len(cards) == 1 else "s"}{matching}</p>{reset}</div>'
    empty = ('<div class="archive-search-empty"><span aria-hidden="true">No. 00</span><h2>No albums found</h2><p>Try a broader phrase or reset the filters to browse the full archive.</p>'
             '<a href="/search">Show the full archive</a></div>')
    links = page_links(lambda index: f"{search_address(asked, index)}#results", page, pages)
    return summary + (album_grid(shown, "archive-search-results") + links if cards else empty)


def search_page(asked, categories, years, cards, page=1):
    filters = (
        _select("type", "Format", SEARCH_TYPES, asked["type"])
        + _select("category", "Category", (("all", "All categories"), *((name, name) for name in categories)), asked["category"])
        + _select("year", "Year", (("all", "All years"), *((year, year) for year in years)), asked["year"])
        + _select("sort", "Order", SEARCH_SORTS, asked["sort"])
    )
    return (
        '<div class="archive-search-page animate-fade-in pt-masthead"><header class="archive-search-header max-w-7xl mx-auto px-6 pt-14 pb-8 md:pt-20 md:pb-12">'
        + heading("Find a photograph or film", kicker="Archive search", detail="Search every public photo and video album by title, description, category, or date.")
        + '</header><section class="max-w-7xl mx-auto px-6 pb-20 md:pb-28"><form class="archive-search-controls" action="/search" method="get" role="search">'
        + '<div class="archive-search-query"><label for="archive-search-input">Search the archive</label><span class="archive-search-input-wrap">'
        + '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m21 21-4.35-4.35m2.35-5.65a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z"/></svg>'
        + f'<input id="archive-search-input" type="search" name="q" value="{e(asked["q"])}" maxlength="100" autocomplete="off" placeholder="Try wildlife, Spain, portraits…"><button>Search</button></span></div>'
        + f'<div class="archive-search-filter-grid">{filters}</div></form><div id="results">{search_results(asked, cards, page)}</div></section></div>'
    )
