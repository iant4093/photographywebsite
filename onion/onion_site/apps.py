"""The Apps page, and a page for every app."""

import shutil

from . import appdata, config, render
from .render import NORMAL_SITE, e, heading

SHELL = '<div class="explore-page {kind} animate-fade-in pt-masthead">{body}</div>'
BACK = '<a href="/apps" class="explore-back">← All apps</a>'


def write(site):
    details, groups = appdata.details(), []
    for index, group in enumerate(appdata.categories(), 1):
        cards = []
        for module in group["modules"]:
            state = "Coming soon" if module.get("comingSoon") else module.get("platform", "")
            cards.append(
                f'<a href="/apps/{module["id"]}" class="explore-module-card linen-media-frame linen-photo-frame"><span class="linen-photo-glow"></span>{drawing(module["id"])}'
                f'<div><span class="app-status">{e(state)}</span><h3>{e(module["title"])}</h3><p>{e(module["detail"])}</p></div><span class="explore-module-arrow" aria-hidden="true">→</span></a>')
            app(site, module, details.get(module["id"]), state)
        groups.append(
            f'<section class="catalog-section"><div class="flex items-center gap-4 mb-8"><span class="linen-category-number shrink-0">{index:02d}</span>'
            f'<h2 class="font-serif text-2xl font-normal text-charcoal">{e(group["title"])}</h2></div><div class="explore-modules app-modules">{"".join(cards)}</div></section>')
    site.page("/apps", "Apps", SHELL.format(kind="", body=(
        f'<header class="explore-header max-w-7xl mx-auto px-6 pt-14 pb-8 md:pt-20 md:pb-12">{heading("Apps", kicker="Software", detail="Photography, media, and desktop tools.")}</header>'
        f'<div class="app-categories max-w-7xl mx-auto px-6 pb-20 md:pb-28">{"".join(groups)}</div>')), current="/apps", styles=("apps",))


def drawing(app_id):
    drawings = appdata.app_drawings()
    return f'<div class="app-module-art" aria-hidden="true">{drawings.get(app_id, drawings[""])}</div>'


def image(site, app_id, name):
    source = config.RELEASE / "public" / "apps" / app_id / name
    if not source.is_file():
        return ""
    target = site.www / "app-images" / app_id / name
    if not target.exists():
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
    return f"/app-images/{app_id}/{name}"


def app(site, module, detail, state):
    title, path = module["title"], f"/apps/{module['id']}"
    if not detail:
        soon = module.get("comingSoon")
        link = "" if soon else (f'<a href="{NORMAL_SITE}{e(module.get("path") or "/apps")}" class="app-editor-link">Open it on the normal site →</a><p>It runs on the normal site, outside this onion site.</p>')
        site.page(path, title, SHELL.format(kind="", body=(
            f'<section class="app-coming-soon max-w-7xl mx-auto px-6 py-20 md:py-28">{BACK}<div class="app-coming-soon-content">{drawing(module["id"])}<span class="app-status">{e(state)}</span>'
            f'<h1 class="font-serif text-4xl md:text-6xl text-charcoal">{e(title)}</h1><p>{e(module["detail"])}</p>{link}</div></section>')), current="/apps", styles=("apps",))
        return
    phone, repository, folder = detail.get("phone"), f"https://github.com/iant4093/{title}", module["id"]
    downloads = detail.get("downloads") or []
    if phone:
        downloads = [{"label": "iPhone", "file": f"{title}.ipa", "requirement": "iOS 27+ · Unsigned IPA · Signing required",
                      "instructions": "Import the file into a sideloading or signing tool and sign it with your Apple account."}]
    # Tor Browser hides which computer this is, so every download is listed.
    links = "".join(f'<a class="cam-button cam-button-primary" href="{repository}/releases/latest/download/{e(item["file"])}">Download for {e(item["label"])} <span aria-hidden="true">↓</span></a>' for item in downloads)
    shots = []
    for name, caption, alt, *_ in (screen + [screen[1]] if len(screen) < 3 else screen for screen in detail["screens"]):
        address = image(site, folder, f"{name}.webp")
        if address:
            shots.append((address, caption, alt))
    hero, icon = "", image(site, folder, "icon.png")
    if shots:
        address, caption, alt = shots[0]
        picture = f'<div class="cam-phone"><img src="{address}" alt="{e(alt)}" fetchpriority="high"></div>' if phone else f'<img class="desktop-app-hero-image" src="{address}" alt="{e(alt)}" fetchpriority="high">'
        hero = f'<figure class="cam-hero-visual">{picture}<figcaption>{e(caption)}</figcaption></figure>'
    features = "".join(f'<li><span aria-hidden="true">{index:02d}</span><p>{e(feature)}</p></li>' for index, feature in enumerate(detail["features"], 1))
    gallery = "".join(f'<figure><a class="cam-screen-mat" href="{address}"><img src="{address}" alt="{e(alt)}" loading="lazy"></a><figcaption>{e(caption)}</figcaption></figure>' for address, caption, alt in shots[1:])
    install = "".join(f'<section><h3>{e(item["label"])}</h3><p class="desktop-app-note">{e(item["requirement"])}</p><p>{e(item["instructions"])}</p></section>' for item in downloads)
    available = f'<p class="desktop-app-availability">{"Coming soon" if module.get("comingSoon") or not downloads else "Available"} for {e(detail.get("platforms") or "iPhone")}.</p>'
    site.page(path, title, SHELL.format(kind="photo-app-page" if phone else "desktop-app-page", body=(
        f'<div class="cam-shell">{BACK}<header class="cam-hero"><div><div class="cam-title">{f"<img src={chr(34)}{icon}{chr(34)} alt={chr(34)}{chr(34)} width=56 height=56>" if icon else ""}<h1>{e(title)}</h1></div>'
        f'<p class="cam-intro">{e(detail["intro"])}</p>{available}<div class="cam-actions">{links}<a class="cam-button" href="{repository}">View on GitHub <span aria-hidden="true">↗</span></a></div>'
        f'<p class="cam-install-note">Downloads come from GitHub, outside this onion site. <a href="#installation">How to install</a></p></div>{hero}</header>'
        f'<section class="cam-features"><h2>Features</h2><ul class="cam-feature-list">{features}</ul></section>'
        f'<section class="cam-screenshots"><h2>Screenshots</h2><div class="cam-gallery">{gallery}</div><p class="desktop-app-note">{e(detail.get("screenshotNote") or "")}</p></section>'
        f'<section id="installation" class="cam-install"><h2>Installation</h2><div class="desktop-app-instructions">{install}<p class="desktop-app-note">{e(detail.get("setup") or "")}</p>'
        f'<a class="cam-guide" href="{repository}#install">Full installation guide ↗</a></div></section></div>')), current="/apps", styles=("apps",))
