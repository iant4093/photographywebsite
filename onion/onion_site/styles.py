"""The normal site's own style files, joined for these pages.

A change to the look of the normal site reaches this one with no second copy
to edit. Only static/*.css is written for this site.
"""

import re
from pathlib import Path

from . import config

STATIC = Path(__file__).parent / "static"
EXPLORE_SHARED, EXPLORE, APPS = "src/pages/ExploreShared.css", "src/pages/Explore.css", "src/pages/Apps.css"
# What each page loads, in order. "site" is on every page.
BUNDLES = {
    "site": ("base.css", "src/index.css", "src/linen.css", "src/dark-theme.css", "src/components/SiteSelect.css", "src/components/NavDropdowns.css",
             "src/components/Footer.css", "src/components/AlbumHeader.css", "src/components/LegalPage.css", "site.css"),
    "section": ("src/pages/SectionAlbums.css", "src/components/SectionStats.css", "section.css"),
    "viewer": ("src/components/AccessibleLightbox.css", "viewer.css"),
    "explore": (EXPLORE_SHARED, EXPLORE, "explore.css"),
    "apps": (EXPLORE_SHARED, APPS, "src/pages/DesktopApp.css", "src/pages/PhotoApp.css", "src/pages/TruongCam.css"),
    "search": ("src/pages/Search.css", "search.css"),
    "stats": ("src/pages/Stats.css", "stats.css"),
    "tv": ("src/pages/TvMode.css", "tv.css"),
}


def _shared(text, links):
    """One of the normal site's files, without what only its build tools use."""
    text = re.sub(r"^@(?:import|source)[^;]*;", "", text, flags=re.MULTILINE)
    text = re.sub(r"@font-face\s*{[^}]*}", "", text).replace("@theme {", ":root {")
    # Buttons that run scripts there are plain links here, with the same look.
    return re.sub(r"(?<![\w.#\[-])button(?![\w-])", ":is(button, a, label)", text) if links else text


def bundle(name):
    parts = []
    for path in BUNDLES[name]:
        own = "/" not in path
        text = ((STATIC if own else config.RELEASE) / path).read_text(encoding="utf-8")
        text = re.sub(r"/\*.*?\*/", "", text, flags=re.DOTALL)
        parts.append(text if own else _shared(text, name != "site"))
    return re.sub(r"\s+", " ", "".join(parts)).strip() + "\n"
