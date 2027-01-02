"""The Explore pages: the same modules, choices and counts as on the normal site."""

import random
import re
import sys
from collections import defaultdict

from . import appdata, config, render
from .render import NORMAL_SITE, e, heading, number

SHELL = '<div class="explore-page animate-fade-in pt-masthead"><header class="explore-header max-w-7xl mx-auto px-6 pt-14 pb-8 md:pt-20 md:pb-12">{top}</header>{body}</div>'
CONTENT = '<section class="{kind} max-w-7xl mx-auto px-6 pb-20 md:pb-28"><a href="/explore" class="explore-back">← All Explore modules</a>{body}</section>'
# path: (mode, number, what to choose, detail)
EXPLORERS = {
    "colors": ("color", "01", "color", "Colors are sampled from each photograph and included only when they occupy a meaningful part of the frame."),
    "lenses": ("lens", "02", "lens", "Browse photographs by the lens used to make them."),
    "exposure": ("exposure", "03", "setting", "Browse the archive by the choices behind each exposure."),
    "time-of-day": ("time", "05", "time of day", "Follow the changing character of light from dawn through night."),
    "seasons": ("season", "06", "season", "See the archive shift through winter, spring, summer, and autumn."),
}
QUIZ_PATH = "/explore/guess-settings"
QUIZ = (
    ("focalRatio", "Which aperture made this photograph?", ("f/1.4", "f/2.8", "f/5.6", "f/8", "f/11")),
    ("shutterSpeed", "Which shutter speed made this photograph?", ("1/30s", "1/125s", "1/500s", "1/1000s", "1/4000s")),
    ("iso", "Which ISO made this photograph?", ("ISO 100", "ISO 400", "ISO 800", "ISO 1600", "ISO 3200")),
    ("focalLength", "Which focal length made this photograph?", ("17mm", "33mm", "56mm", "100mm", "400mm")),
)
QUIZ_ROUNDS = 24
COLOR = re.compile(r"#[0-9a-fA-F]{3,8}|rgb\([0-9 ,]+\)")
DOTS = {"lens": ("explore-module-lens", 3), "exposure": ("explore-module-exposure", 4), "time": ("explore-module-time", 5), "season": ("explore-module-season", 4)}


def address(module):
    """Where a module opens. The 3D gallery needs graphics that Tor Browser turns off."""
    return NORMAL_SITE + module["path"] if module["id"] == "immersive" else module["path"]


def exposure_buckets(exif):
    """The normal site's own exposure groups, so a photo lands on the same page on both."""
    folder = str(config.RELEASE / "backend" / "functions")
    if folder not in sys.path:
        sys.path.append(folder)
    import explore_index
    return explore_index.exposure_buckets(exif)


def write(site):
    every = [reference for entry in site.albums if not entry["video"]
             for reference in (site.photos[(entry["summary"]["albumId"], image["id"])] for image in entry["images"])]
    titles = {module["path"]: module["title"] for module in appdata.explore_modules()}
    shuffler = random.Random(site.seed)
    for path, options in choices(site, every).items():
        mode, place, noun, detail = EXPLORERS[path]
        base, title = f"/explore/{path}", titles[f"/explore/{path}"]
        filled = [option for option in options if option["photos"]]
        for option in filled:
            option["path"] = base if option is filled[0] else f"{base}/{option['slug']}"
            shuffler.shuffle(option["photos"])
        if not filled:
            body = '<div class="explore-empty"><h2>These pages are still being prepared.</h2></div>'
            site.page(base, title, SHELL.format(top=heading(title, kicker="Visual index", detail=detail), body=CONTENT.format(kind="explore-content", body=body)), current="/explore", styles=("explore",))
        for option in filled:
            results(site, base, title, detail, panel(mode, place, noun, options, option), mode, option)
    quiz(site, every)
    landing(site)


def choices(site, every):
    """{path: [{slug, label, detail, photos, total, ...}]}"""
    labels, stored = appdata.explore_options(), site.catalog.get("explore") or {}
    found = {path: [] for path in EXPLORERS}
    for path, mode in (("colors", "color"), ("time-of-day", "time"), ("seasons", "season")):
        for option in labels[mode]:
            listed = stored.get(f"{mode}:{option['id']}") or {}
            photos = [(*site.photos[tuple(pair[:2])], pair[2] if len(pair) > 2 else ()) for pair in listed.get("photos", []) if tuple(pair[:2]) in site.photos]
            found[path].append({**option, "slug": option["id"], "photos": photos, "total": max(listed.get("total") or 0, len(photos))})
    lenses, settings = defaultdict(list), defaultdict(list)
    for reference in every:
        exif = reference[1].get("exif") if isinstance(reference[1].get("exif"), dict) else {}
        if exif.get("lens"):
            lenses[" ".join(str(exif["lens"]).split())].append((*reference, ()))
        for bucket in exposure_buckets(exif):
            settings[bucket].append((*reference, ()))
    taken = set()
    for name, photos in sorted(lenses.items(), key=lambda item: (-len(item[1]), render.natural(item[0]))):
        slug = render.slugify(name)
        if slug not in taken:
            taken.add(slug)
            found["lenses"].append({"slug": slug, "label": name, "photos": photos, "total": len(photos)})
    for option in labels["exposure"]:
        photos = settings[option["id"]]
        found["exposure"].append({**option, "slug": option["id"].replace(":", "-"), "photos": photos, "total": len(photos)})
    return found


def panel(mode, place, noun, options, current):
    def choice(option, inside):
        active = option is current
        if not option["photos"]:
            return f"<button disabled>{inside}</button>"
        return f'<a href="{option["path"]}"{" class=is-active aria-current=true" if active else ""}>{inside}</a>'

    if mode == "exposure":
        groups = list(dict.fromkeys(option["group"] for option in options))
        first = {group: next((option for option in options if option["group"] == group and option["photos"]), None) for group in groups}
        tabs = "".join(f'<a href="{first[group]["path"]}"{" class=is-active" if group == current["group"] else ""}>{e(group)}</a>' for group in groups if first[group])
        rows = "".join(choice(option, f'<strong>{e(option["label"])}</strong><span>{e(option["detail"])}</span><small>{number(option["total"])}</small>')
                       for option in options if option["group"] == current["group"])
        return (f'<section class="explore-exposure-panel"><div class="explore-exposure-heading"><span>{place}</span><h2>Choose a setting</h2></div>'
                f'<div class="explore-exposure-groups">{tabs}</div><div class="explore-exposure-options">{rows}</div></section>')
    if mode == "color":
        kind, rows = "explore-color-options", [choice(option, f'<i style="background-color:{e(option["color"])}"></i><span>{e(option["label"])}</span><small>{option["total"]}</small>') for option in options if option["photos"]]
    elif mode == "lens":
        kind, rows = "explore-lens-options", [choice(option, f'<span>{e(option["label"])}</span><small>{option["total"]}</small>') for option in options]
    else:
        kind = f"explore-temporal-options explore-temporal-options--{mode}"
        rows = [choice(option, f'<i aria-hidden="true"></i><span><strong>{e(option["label"])}</strong><small>{e(option["detail"])}</small></span><b>{option["total"]}</b>') for option in options]
    return f'<section class="explore-filter-panel"><div><span>{place}</span><h2>Choose a {noun}</h2></div><div class="{kind}">{"".join(rows)}</div></section>'


def results(site, base, title, detail, chooser, mode, option):
    photos, label = option["photos"], option["label"]
    pages = -(-len(photos) // config.PAGE_SIZE)
    path = f"{base}/{option['slug']}"
    shown = f'<strong>{number(len(photos))}</strong> {f"of {number(option["total"])} " if option["total"] > len(photos) else ""}{"photograph" if len(photos) == 1 else "photographs"}'
    note = f'{e(option["group"])} · {e(label)}' if mode == "exposure" else e(label)
    for page in range(1, pages + 1):
        cards = "".join(card(site, reference, index) for index, reference in enumerate(photos[(page - 1) * config.PAGE_SIZE:page * config.PAGE_SIZE]))
        body = (f'{chooser}<div class="explore-results-heading" id="results"><div class="explore-result-label"><p>{shown}</p><span>{note}</span></div><p>A new order each day</p></div>'
                f'<div class="explore-grid">{cards}</div>{render.pager(path, page, pages)}')
        text = SHELL.format(top=heading(title, kicker="Visual index", detail=detail), body=CONTENT.format(kind="explore-content", body=body))
        name = f"{label}, {title}" + (f", page {page}" if page > 1 else "")
        site.page(path if page == 1 else f"{path}/{page}", name, text, current="/explore", styles=("explore",))
        if page == 1 and option["path"] == base:
            site.page(base, title, text, current="/explore", styles=("explore",))


def card(site, reference, index):
    entry, image, path, palette = reference
    colors = "".join(f'<i style="background-color:{color}"></i>' for color in (palette[:5] if isinstance(palette, (list, tuple)) else ()) if COLOR.fullmatch(str(color)))
    return (
        f'<a href="{e(path)}" class="explore-photo-card linen-media-frame linen-photo-frame"><span class="linen-photo-glow"></span>'
        f'{render.picture(site.sizes(image)["small"], image.get("altText") or "", color=render.tint(image.get("blurhash")), classes="explore-photo-image", eager=index < 4)}'
        f'<span class="explore-photo-copy"><span><strong>{e(entry["title"])}</strong><small>{e(entry["section"])}</small></span>'
        f'{f"<span class=explore-palette aria-hidden=true>{colors}</span>" if colors else ""}</span></a>')


def drawing(module):
    """The card's illustration, which the normal site draws with styles alone."""
    name = module["id"]
    if name == "immersive":
        return f'<div class="explore-module-museum" aria-hidden="true"><span class="explore-module-museum-ceiling"></span>{"<i></i>" * 6}<strong>ENTER GALLERY</strong></div>'
    if name == "color":
        swatches = "".join(f'<i style="background-color:{e(option["color"])}"></i>' for option in appdata.explore_options()["color"][:8])
        return f'<div class="explore-module-colors" aria-hidden="true">{swatches}</div>'
    if name == "guess":
        return '<div class="explore-module-game" aria-hidden="true"><span>?</span><i>1/500</i><i>f/2.8</i><i>ISO 400</i></div>'
    kind, count = DOTS.get(name, ("", 0))
    return f'<div class="{kind}" aria-hidden="true">{"<i></i>" * count}</div>'


def landing(site):
    cards = []
    for index, module in enumerate(appdata.explore_modules(), 1):
        outside = module["id"] == "immersive"
        detail = f'{module["detail"]} It opens on the normal site, because Tor Browser turns off the 3D graphics it needs.' if outside else module["detail"]
        cards.append(
            f'<a href="{e(address(module))}" class="explore-module-card linen-media-frame linen-photo-frame{" explore-module-card--immersive" if outside else ""}"><span class="linen-photo-glow"></span>'
            f'<span class="explore-module-number">{index:02d}</span>{drawing(module)}<div><h2>{e(module["title"])}</h2><p>{e(detail)}</p></div><span class="explore-module-arrow" aria-hidden="true">→</span></a>')
    site.page("/explore", "Explore", SHELL.format(
        top=heading("Explore", kicker="Visual index", detail="Choose a different way into the photography archive."),
        body=f'<section class="explore-modules max-w-7xl mx-auto px-6 pb-20 md:pb-28">{"".join(cards)}</section>'), current="/explore", styles=("explore",))


def quiz(site, every):
    shuffler = random.Random(site.seed + "quiz")
    title, detail = "Guess the Settings", "Look closely at the photograph, then choose the setting you think made it."
    ready = [reference for reference in every if isinstance(reference[1].get("exif"), dict)
             and all(reference[1]["exif"].get(field) for field, *_ in QUIZ) and site.sizes(reference[1])["medium"]]
    chosen = shuffler.sample(ready, min(QUIZ_ROUNDS, len(ready)))

    def page(path, body):
        site.page(path, title, SHELL.format(top=heading(title, kicker="Visual index", detail=detail), body=CONTENT.format(kind="explore-game", body=body)), current="/explore", styles=("explore",))

    for index, (entry, image, path) in enumerate(chosen):
        field, question, usual = QUIZ[index % len(QUIZ)]
        answer = str(image["exif"][field])
        options = [answer, *shuffler.sample([value for value in usual if value != answer], 3)]
        shuffler.shuffle(options)
        following = QUIZ_PATH if index + 1 == len(chosen) else f"{QUIZ_PATH}/{index + 2}"
        buttons = "".join(f'<input type="radio" name="answer" id="answer-{spot}" class="sr-only{" onion-right" if value == answer else ""}"><label for="answer-{spot}">{e(value)}</label>' for spot, value in enumerate(options))
        facts = " · ".join(e(image["exif"][key]) for key in ("focalLength", "focalRatio", "shutterSpeed", "iso"))
        page(QUIZ_PATH if index == 0 else f"{QUIZ_PATH}/{index + 1}", (
            f'<div class="explore-game-board" data-quiz="{index + 1}"><div class="explore-game-photo"><div class="explore-game-image relative"><img src="{site.sizes(image)["medium"]}" alt="A photograph from {e(entry["title"])}" class="absolute inset-0 w-full h-full object-contain" fetchpriority="high"></div>'
            f'<span>{e(entry["title"])}</span></div><div class="explore-game-question"><div class="explore-game-score"><span>{index + 1:02d} · Round {index + 1}</span><strong id="score"></strong></div>'
            f'<div class="explore-game-prompt"><h2>{e(question)}</h2></div><div class="explore-game-options">{buttons}</div>'
            f'<div class="explore-game-feedback"><div class="explore-game-answer" role="status"><strong class="onion-if-right">Correct.</strong><strong class="onion-if-wrong">The answer was {e(answer)}.</strong>'
            f'<p>{facts} · <a class="underline" href="{e(path)}">See the photo</a></p></div><a class="explore-game-skip" rel="next" href="{following}">Skip photograph</a>'
            f'<div class="explore-game-actions"><a class="explore-game-next inline-flex items-center justify-center" href="{following}">Next photograph →</a></div></div></div></div>'))
    if not chosen:
        page(QUIZ_PATH, '<div class="explore-empty"><h2>Not enough settings yet</h2><p>The game needs photographs with complete exposure metadata.</p></div>')
