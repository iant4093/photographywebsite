"""The Stats page, from the normal site's own numbers."""

from datetime import date, datetime, timedelta, timezone

from . import render
from .render import e, long_date, number

TIMELINE_ALBUMS = 30  # The newest ones. Every cover costs time over Tor.
REM_PER_DAY, POINT_GAP, EDGE = 2.25, 18.5, 11


def write(site):
    report = site.catalog.get("stats") or {}
    hero = '<header class="photo-stats-hero"><div class="photo-stats-title-row"><h1>Photography <em>Stats</em></h1></div></header>'
    if not report:
        site.page("/stats", "Stats", f'<div class="photo-stats-page">{hero}<p>These numbers are still being prepared.</p></div>', current="/stats", styles=("stats",))
        return
    days = calendar_days(report.get("calendar") or {})
    years = sorted({day.year for day in days}, reverse=True) or [None]
    before, after = timeline(site) + capture(report), storage(report) + output(report) + categories(report) + gear(report)
    for year in years:
        grid = calendar(site, days, years, year) if year else ""
        site.page("/stats" if year == years[0] else f"/stats/{year}", "Stats", f'<div class="photo-stats-page">{hero}<div class="photo-stats-content">{before}{grid}{after}</div></div>', current="/stats", styles=("stats",))


def block(name, title, body):
    return f'<section id="{name}"><div class="photo-stats-section-heading"><h2>{title}</h2></div>{body}</section>'


def card(index, label, value):
    return f'<article class="photo-stats-card"><span class="photo-stats-card-index" aria-hidden="true">{index:02d}</span><p class="photo-stats-eyebrow">{label}</p><p class="photo-stats-value">{value}</p></article>'


def whole(value):
    try:
        return max(0, int(value or 0))
    except (TypeError, ValueError):
        return 0


def capture(report):
    taken, kept = report.get("taken") or {}, report.get("kept") or {}
    cards = card(1, "Photos taken", number(taken.get("photos"))) + card(2, "Videos taken", number(taken.get("videos"))) \
        + card(3, "Photos edited / published", number(kept.get("photos"))) + card(4, "Videos edited / published", number(kept.get("videos")))
    meters = ""
    for label, kind in (("Photos kept", "photo"), ("Videos kept", "video")):
        percent = max(0.0, min(100.0, float(kept.get(f"{kind}Percent") or 0)))
        meters += (
            f'<article class="photo-stats-kept-card"><div class="photo-stats-kept-heading"><div><p class="photo-stats-eyebrow">{label}</p><p class="photo-stats-kept-value">{percent:.1f}%</p></div>'
            f'<p class="photo-stats-kept-ratio">{number(kept.get(f"{kind}s"))} of {number(taken.get(f"{kind}s"))}</p></div><div class="photo-stats-meter"><span style="width:{percent:.1f}%"></span></div></article>')
    return block("capture", "Capture Stats", f'<div class="photo-stats-card-grid">{cards}</div><div class="photo-stats-kept-grid">{meters}</div>')


def storage(report):
    albums = report.get("albums") or {}
    total = render.file_size((report.get("storage") or {}).get("totalBytes"))
    return block("storage", "Total Storage Used", (
        f'<div class="photo-stats-scale-grid"><article class="photo-stats-storage-card"><p class="photo-stats-eyebrow">Total space taken</p><p class="photo-stats-storage-value">{total}</p></article>'
        f'{card(5, "Photo albums", number(albums.get("photos")))}{card(6, "Video albums", number(albums.get("videos")))}</div>'))


def output(report):
    rows = "".join(f'<tr><th scope="row">{e(row.get("year"))}</th>' + "".join(f"<td>{number(row.get(key))}</td>" for key in ("photoAlbums", "photos", "videoAlbums", "videos")) + "</tr>"
                   for row in report.get("outputByYear") or [])
    busiest = report.get("mostActive") or {}
    year, category = busiest.get("year") or {}, busiest.get("category") or {}
    notes = (
        f'<div class="photo-stats-highlights"><article><p class="photo-stats-eyebrow">Most active year</p><strong>{e(year.get("year") or "—")}</strong><span>{number(year.get("photos"))} photos · {number(year.get("videos"))} videos</span></article>'
        f'<article><p class="photo-stats-eyebrow">Most active category</p><strong>{e(category.get("category") or "—")}</strong><span>{number(category.get("albums"))} albums</span></article></div>') if busiest else ""
    return block("output", "Output by year", (
        '<div class="photo-stats-table-wrap"><table class="photo-stats-table"><thead><tr><th scope="col">Year</th><th scope="col">Photo albums</th><th scope="col">Photos</th><th scope="col">Video albums</th><th scope="col">Videos</th></tr></thead>'
        f'<tbody>{rows}</tbody></table></div>{notes}'))


def categories(report):
    rows = report.get("categories") or []
    most = max([whole(row.get("photos")) + whole(row.get("videos")) for row in rows], default=0) or 1
    items = "".join(
        f'<li><div class="photo-stats-category-copy"><span class="photo-stats-category-rank">{index:02d}</span><strong>{e(row.get("category"))}</strong>'
        f'<span>{number(row.get("albums"))} albums · {number(row.get("photos"))} photos · {number(row.get("videos"))} videos</span></div>'
        f'<div class="photo-stats-category-track" aria-hidden="true"><span style="width:{max(1, (whole(row.get("photos")) + whole(row.get("videos"))) / most * 100):.1f}%"></span></div></li>'
        for index, row in enumerate(rows, 1))
    return block("categories", "Category distribution", f'<ol class="photo-stats-categories">{items}</ol>')


def gear(report):
    found = report.get("gear") or {}
    most = max([whole(row.get("photos")) for key in ("cameras", "lenses") for row in found.get(key) or []], default=0) or 1
    lists = ""
    for title, key in (("Cameras", "cameras"), ("Lenses", "lenses")):
        rows = "".join(
            f'<li><strong class="photo-stats-gear-model">{e(str(row.get("name") or "Unknown model").split("|")[0].strip())}</strong><span class="photo-stats-gear-count">{number(row.get("photos"))}</span>'
            f'<div class="photo-stats-gear-track" aria-hidden="true"><span style="width:{whole(row.get("photos")) / most * 100:.1f}%"></span></div></li>' for row in found.get(key) or [])
        lists += (f'<section class="photo-stats-gear-list"><header class="photo-stats-gear-heading"><h3>{title}</h3><span aria-hidden="true" class="photo-stats-eyebrow">Photos</span></header>'
                  f'{f"<ol>{rows}</ol>" if rows else "<p class=photo-stats-gear-empty>No gear data yet.</p>"}</section>')
    return block("gear", "Gear", f'<div class="photo-stats-gear-grid">{lists}</div>')


# The album timeline

def timeline(site):
    dated = sorted((entry for entry in site.albums if entry["when"]), key=lambda entry: (entry["when"].date(), entry["title"]), reverse=True)
    shown = dated[:TIMELINE_ALBUMS]
    if not shown:
        return ""
    groups = {}
    for index, entry in enumerate(shown, 1):
        groups.setdefault(entry["when"].date(), []).append((index, entry))
    spots, position, last = {}, 0.0, None
    for day in groups:
        if last:
            position += POINT_GAP + max((last - day).days - 1, 0) * REM_PER_DAY
        spots[day], last = position, day

    def place(moment):
        """Where a date sits between the two nearest albums."""
        days = list(spots)
        if moment >= days[0]:
            return spots[days[0]]
        for newer, older in zip(days, days[1:]):
            if older <= moment <= newer:
                return spots[newer] + (newer - moment).days / max(1, (newer - older).days) * (spots[older] - spots[newer])
        return spots[days[-1]]

    def period(kind, label, start, end):
        left, right = place(min(end, days[0])), place(max(start, days[-1]))
        return f'<span class="photo-stats-timeline-{kind}" style="--timeline-period-left:{EDGE + left:.2f}rem;--timeline-period-width:{max(right - left, .1):.2f}rem"><strong>{label}</strong></span>'

    days, ruler = list(groups), ""
    for year in range(days[0].year, days[-1].year - 1, -1):
        ruler += period("year", year, date(year, 1, 1), date(year + 1, 1, 1))
    month = days[0].replace(day=1)
    while month >= days[-1].replace(day=1):
        ruler += period("month", f"{month:%b}", month, (month + timedelta(days=32)).replace(day=1))
        month = (month - timedelta(days=1)).replace(day=1)
    items = ""
    for number_, (day, entries) in enumerate(groups.items()):
        usual = "above" if number_ % 2 == 0 else "below"
        sides = {"above": [], "below": []}
        for spot, item in enumerate(entries):
            sides[usual if len(entries) == 1 else "above" if spot % 2 == 0 else "below"].append(item)
        columns = max(1, *map(len, sides.values()))
        rows = "".join(f'<div class="photo-stats-timeline-row is-{side}">{"".join(timeline_card(site, index, entry) for index, entry in found)}</div><span class="photo-stats-timeline-branch is-{side}" aria-hidden="true"></span>'
                       for side, found in sides.items() if found)
        items += (f'<li class="photo-stats-timeline-item is-date-{usual}" style="--timeline-group-width:calc({columns} * var(--timeline-card-width) + {columns - 1} * var(--timeline-group-card-gap));--timeline-x:{spots[day]:.2f}rem">'
                  f'{rows}<span class="photo-stats-timeline-node"><span aria-hidden="true"></span><time datetime="{day}">{day:%b} {day.day}, {day.year}</time></span></li>')
    more = f'<a class="onion-all" href="/search">All {number(len(site.albums))} albums →</a>' if len(dated) > len(shown) else ""
    return (
        f'<section class="photo-stats-timeline-section"><div class="photo-stats-timeline-heading"><h2>Album Timeline</h2>{more}</div><div class="photo-stats-timeline-shell">'
        f'<div class="photo-stats-timeline-scroll" tabindex="0" role="group" aria-label="Public albums, newest to oldest"><div class="photo-stats-timeline-stage" style="--timeline-stage-width:{position + 2 * EDGE:.2f}rem">'
        f'<div class="photo-stats-timeline-ruler" aria-hidden="true">{ruler}</div><ol class="photo-stats-timeline-track">{items}</ol></div></div></div></section>')


def timeline_card(site, index, entry):
    found = site.card(entry)
    return (f'<a class="photo-stats-timeline-card" href="{e(found["path"])}"><span class="photo-stats-timeline-index" aria-hidden="true">{index:02d}</span>'
            f'<span class="photo-stats-timeline-image">{render.picture(found["cover"], color=found["color"], classes="photo-stats-timeline-progressive-image")}</span>'
            f'<strong>{e(entry["title"])}</strong><small>{"Video" if entry["video"] else "Photo"} · {e(entry["section"])}</small></a>')


# The shooting calendar

def calendar_days(report):
    """{date: (photos, videos, [album ids])}"""
    albums, found = report.get("albums") or [], {}
    for row in report.get("days") or []:
        try:
            day, photos, videos = date.fromisoformat(row[0]), whole(row[1]), whole(row[2])
            ids = [albums[index] for index in (row[3] if len(row) > 3 else []) if isinstance(index, int) and 0 <= index < len(albums)]
        except (ValueError, TypeError, IndexError):
            continue
        if photos or videos:
            found[day] = (photos, videos, ids)
    return found


def count_label(photos, videos):
    return " · ".join(render.plural(count, word) for count, word in ((photos, "photo"), (videos, "video")) if count) or "Nothing published"


def calendar(site, days, years, year):
    """A year of squares, one a day. Each day shot opens its list of albums, without scripts."""
    shot = {day: value for day, value in sorted(days.items()) if day.year == year}
    totals = sorted(photos + videos for photos, videos, _ in shot.values())
    limits = [totals[int(part * (len(totals) - 1))] for part in (.25, .5, .75)]
    today = datetime.now(timezone.utc).date()
    first, last = date(year, 1, 1), date(year, 12, 31)
    start = first - timedelta(days=(first.weekday() + 1) % 7)
    weeks = ((last - start).days // 7) + 1
    cells, months = "", ""
    for offset in range(weeks * 7):
        day = start + timedelta(days=offset)
        if day.year == year and day.day == 1:
            months += f'<span style="grid-column:{offset // 7 + 1}">{day:%b}</span>'
        if day in shot:
            photos, videos, _ = shot[day]
            level = 1 + sum(photos + videos > limit for limit in limits)
            label = f"{day:%A}, {long_date(day.isoformat())}: {count_label(photos, videos)}"
            cells += f'<a class="shooting-calendar-cell level-{level}" href="#day-{day}" title="{label}" aria-label="{label}"></a>'
        else:
            cells += f'<span class="shooting-calendar-cell{" is-outside" if day.year != year else " is-future" if day > today else ""}"></span>'
    streak = best = 0
    previous = None
    for day in shot:
        streak = streak + 1 if previous and day - previous == timedelta(days=1) else 1
        best, previous = max(best, streak), day
    busiest = max(shot, key=lambda day: shot[day][0] + shot[day][1])
    summary = (("Days shooting", number(len(shot))), ("Longest streak", render.plural(best, "day")),
               ("Busiest day", f'<a class="shooting-calendar-link" href="#day-{busiest}">{busiest:%b} {busiest.day}</a>'),
               ("Published", count_label(sum(value[0] for value in shot.values()), sum(value[1] for value in shot.values()))))
    tabs = "".join(f'<a href="/stats{"" if value == years[0] else f"/{value}"}#calendar"{" aria-pressed=true" if value == year else ""}>{value}</a>' for value in years)
    albums = {entry["summary"]["albumId"]: entry for entry in site.albums}
    panels = ""
    for day, (photos, videos, ids) in shot.items():
        listed = "".join(f'<li><a href="{e(albums[album]["path"])}"><span><strong>{e(albums[album]["title"])}</strong><small>{e(albums[album]["section"])}</small></span></a></li>' for album in ids if album in albums)
        panels += (f'<div class="shooting-calendar-day" id="day-{day}"><div class="shooting-calendar-day-heading"><h3>{day:%A}, {long_date(day.isoformat())}</h3><p>{count_label(photos, videos)}</p></div>'
                   f'{f"<ul>{listed}</ul>" if listed else "<p class=shooting-calendar-hint>These albums are no longer public.</p>"}</div>')
    return block("calendar", "Shooting Calendar", (
        f'<div class="shooting-calendar">{f"<div class=shooting-calendar-years>{tabs}</div>" if len(years) > 1 else ""}'
        f'<dl class="shooting-calendar-summary">{"".join(f"<div><dt>{label}</dt><dd>{value}</dd></div>" for label, value in summary)}</dl>'
        f'<div class="shooting-calendar-scroll"><div class="shooting-calendar-grid" style="--weeks:{weeks}"><div class="shooting-calendar-months" aria-hidden="true">{months}</div>'
        f'<div class="shooting-calendar-weekdays" aria-hidden="true">{"".join(f"<span>{label}</span>" for label in ("", "Mon", "", "Wed", "", "Fri", ""))}</div><div class="shooting-calendar-cells">{cells}</div></div></div>'
        f'<div class="shooting-calendar-legend" aria-hidden="true"><span>Less</span><span class="shooting-calendar-cell"></span>{"".join(f"<span class={chr(34)}shooting-calendar-cell level-{level}{chr(34)}></span>" for level in range(1, 5))}<span>More</span></div>'
        f'{panels}<p class="shooting-calendar-hint onion-hint">Pick a day to see what was shot.</p></div>'))
