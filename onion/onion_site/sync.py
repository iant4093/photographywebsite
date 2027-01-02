"""Keep this server's copy in step with the normal site's public albums."""

import json
import logging
import os
import shutil
import subprocess
import tempfile
import time
import urllib.parse
import zlib
from datetime import datetime, timedelta, timezone
from pathlib import Path

from . import appdata, build, config, media, store
from .naming import VIDEO_HEIGHTS, photo_sizes, stored_key
from .source import CopyLimit, NotFound, Source, SourceError, joined_address, media_address

logger = logging.getLogger("onion.sync")

EXPLORE_PAGES = 5  # 48 photos each, for every color, time of day and season
RETRY_HOURS = 24
FAILED_ALBUMS = 5  # After this many in a row the site is having trouble. Ask for the rest next time.


class NotReady(Exception):
    """The normal site has not finished converting this video. Nothing was downloaded yet."""


def _older_than(stamp, hours):
    try:
        return datetime.fromisoformat(stamp) < datetime.now(timezone.utc) - timedelta(hours=hours)
    except (TypeError, ValueError):
        return True


def _converting(image):
    """A new photo whose web sizes the normal site is still making. Photos narrower than the largest never get any."""
    return not image.get("previewSrcSet") and (image.get("width") or 0) >= 1920


def _unfinished(record):
    """Whether the normal site is still preparing this album, so look again next time."""
    video = record["summary"].get("type") == "video"
    return any(not image.get("hlsUrl") if video else _converting(image) for image in record["images"])


def refresh_catalog(source, catalog):
    """(new catalog, problem). Raises SourceError, leaving the old one in use, if the list is incomplete.

    An album that is not on the list always goes. One whose details can't be read
    keeps its last copy, so it can't hold back the removal of another album.
    """
    listed = source.albums()
    if not listed and catalog.get("albums"):
        raise SourceError("the album list came back empty")
    albums, unread, in_a_row = {}, 0, 0
    for summary in listed:
        album_id = summary["albumId"]
        known = catalog.get("albums", {}).get(album_id)
        if known and known["summary"] == summary and not _unfinished(known) and not _older_than(known["checked"], 24):
            albums[album_id] = known
            continue
        try:
            if in_a_row >= FAILED_ALBUMS:
                raise SourceError("too many albums failed")
            detail = source.album(album_id)
        except NotFound:
            continue  # Taken down since the list was read.
        except SourceError as error:
            if in_a_row < FAILED_ALBUMS:
                logger.warning("an album kept from last time: %s", error)
            unread, in_a_row = unread + 1, in_a_row + 1
            if known:
                albums[album_id] = known
            continue
        in_a_row = 0
        images = [image for image in detail.get("images") or [] if isinstance(image, dict) and image.get("id")]
        albums[album_id] = {"summary": summary, "images": images, "checked": store.now()}
    fresh = {**catalog, "albums": albums, "updated": store.now()}
    for name, read in (("stats", source.stats), ("heroes", lambda: _heroes(source, catalog.get("heroes") or {}))):
        try:
            fresh[name] = read()
        except (NotFound, SourceError, ValueError, KeyError, TypeError) as error:
            logger.warning("%s kept from last time: %s", name, type(error).__name__)
    if _older_than(catalog.get("explored"), 24):
        fresh.update(_explore(source, catalog))
    return fresh, f"{unread} album{'' if unread == 1 else 's'} could not be read" if unread else ""


def _heroes(source, known):
    found = dict(known)
    for kind, path in (("photo", "site/hero/manifest.json"), ("video", "site/hero/video/manifest.json")):
        try:
            sizes = json.loads(source.document(media_address(path)))["variants"]["webp"]
        except (NotFound, SourceError):
            continue  # Keep the one in use, or the picture that comes with the site.
        best = min((item for item in sizes if item["width"] >= 1280), key=lambda item: item["width"], default=sizes[-1])
        found[kind] = media_address(best["key"])
    return found


def _explore(source, catalog):
    groups = {}
    try:
        for mode in ("color", "time", "season"):
            for option in appdata.explore_options()[mode]:
                photos, total = source.explore(mode, option["id"], EXPLORE_PAGES)
                groups[f"{mode}:{option['id']}"] = {
                    "photos": [[photo["albumId"], photo["id"], *([photo["palette"]] if mode == "color" and photo.get("palette") else [])]
                               for photo in photos if photo.get("albumId") and photo.get("id")],
                    "total": total,
                }
    except (NotFound, SourceError) as error:
        logger.warning("explore kept from last time: %s", type(error).__name__)
        return {"explore": {**catalog.get("explore", {}), **groups}}
    return {"explore": groups, "explored": store.now()}


def wanted_files(catalog):
    """Every file the pages need, most useful first: [(key, address, kind, how)]."""
    small, medium, large, clips, originals, videos = [], [], [], [], [], []
    for album in catalog.get("albums", {}).values():
        video = album["summary"].get("type") == "video"
        for image in album["images"]:
            sizes = photo_sizes(image)
            if video:
                poster = image.get("thumbnailUrl")
                if poster and poster != image.get("url"):
                    small.append((poster, "web", "image"))
                if image.get("hlsUrl"):
                    clips.extend((image["hlsUrl"], "web", height) for height in VIDEO_HEIGHTS)
                if image.get("downloadUrl"):
                    videos.append((image["downloadUrl"], "full", "video"))
                continue
            small.append((sizes["small"], "web", "image"))
            if not _converting(image):
                medium.append((sizes["medium"], "web", "image"))
                large.append((sizes["large"], "web", "image"))
            if image.get("downloadUrl"):
                originals.append((image["downloadUrl"], "full", "image"))
    small[:0] = [(address, "web", "image") for address in (catalog.get("heroes") or {}).values()]
    seen, plan = set(), []
    for address, kind, how in (*small, *medium, *large, *sorted(clips, key=lambda clip: clip[2]), *originals, *videos):
        if not address:
            continue
        key = stored_key(address, kind, how)
        if key not in seen:
            seen.add(key)
            plan.append((key, address, kind, how))
    return plan


def folder(kind):
    return config.DATA / ("media" if kind == "web" else "originals")


def remove_unwanted(files, plan):
    """Delete copies of anything that is not public any more."""
    wanted = {item[0] for item in plan}
    for key in [key for key in files if key not in wanted]:
        del files[key]
    kept = {record["file"] for record in files.values() if "file" in record}
    for kind in ("web", "full"):
        directory = folder(kind)
        directory.mkdir(parents=True, exist_ok=True)
        for path in directory.iterdir():
            if path.name not in kept:
                path.unlink()


def _checksum(path):
    value = 0
    with open(path, "rb") as handle:
        while chunk := handle.read(1024 * 1024):
            value = zlib.crc32(chunk, value)
    return value


def _publish(temporary, key, extension, kind, location):
    target = folder(kind) / f"{key}{extension}"
    temporary.chmod(0o644)
    os.replace(temporary, target)
    record = {"file": target.name, "size": target.stat().st_size}
    if kind == "full":
        record["crc"] = _checksum(target)
    if location:
        record["located"] = True
    return record


def _copy_image(source, key, address, kind, work):
    raw = work / "download"
    source.copy(address, raw, kind)
    cleaned, extension, location = media.clean_image(raw.read_bytes())
    raw.write_bytes(cleaned)
    return _publish(raw, key, extension, kind, location)


def _copy_original_video(source, key, address, kind, work):
    raw, clean = work / "download", work / "clean.mp4"
    source.copy(address, raw, kind)
    location = media.video_has_location(raw)
    media.clean_video(raw, clean)
    return _publish(clean, key, ".mp4", kind, location)


def _copy_rendition(source, key, address, height, work):
    """Join one size of an already-converted video into a single MP4."""
    try:
        renditions = dict(media.parse_master_playlist(source.document(address)))
    except (NotFound, SourceError) as error:
        raise NotReady(address) from error
    if height not in renditions:
        # A small video has fewer sizes. Its largest stands in for the first choice.
        smaller = [size for size in renditions if size < VIDEO_HEIGHTS[0]]
        if height != VIDEO_HEIGHTS[0] or not smaller:
            return {"missing": True}
        height = max(smaller)
    playlist_address = joined_address(address, renditions[height])
    text = source.document(playlist_address)
    names, copied = [], {}  # Many pieces can be parts of one file, which is copied once.
    for line in text.splitlines():
        if line.strip() and not line.startswith("#"):
            piece = joined_address(playlist_address, line.strip())
            if piece not in copied:
                copied[piece] = f"{len(copied):05d}.ts"
                source.copy(piece, work / copied[piece], "web")
            names.append(copied[piece])
    joined = work / "joined.mp4"
    media.clean_video(media.write_local_playlist(text, work, names), joined, playlist=True)
    return _publish(joined, key, ".mp4", "web", False)


def copy_files(source, plan, files, seconds=config.COPY_SECONDS_PER_RUN):
    """Copy what is missing. Returns how many files were added."""
    deadline, added, tried, failures, full_up = time.monotonic() + seconds, 0, 0, 0, set()
    for key, address, kind, how in plan:
        known = files.get(key)
        if known and not ("failed" in known and _older_than(known["failed"], 1 if known.get("waiting") else RETRY_HOURS)):
            continue
        if kind in full_up or source.remaining(kind) == 0:
            continue
        if time.monotonic() > deadline or failures >= 10:
            break
        with tempfile.TemporaryDirectory(dir=config.DATA, prefix="copy-") as work:
            work = Path(work)
            try:
                if isinstance(how, int):
                    files[key] = _copy_rendition(source, key, address, how, work)
                elif how == "video":
                    files[key] = _copy_original_video(source, key, address, kind, work)
                else:
                    files[key] = _copy_image(source, key, address, kind, work)
                added, failures = added + 1, 0
            except CopyLimit:
                full_up.add(kind)
            except media.UnsupportedMedia:
                files[key] = {"missing": True}  # It can't be cleaned here, so it is never published.
            except NotReady:
                files[key] = {"failed": store.now(), "waiting": True}
                failures += 1
            except (NotFound, SourceError, OSError, subprocess.SubprocessError) as error:
                logger.warning("copy failed: %s", type(error).__name__)
                files[key] = {"failed": store.now()}
                failures += 1
        tried += 1
        if tried % 200 == 0:
            store.write_json("files.json", files)
            source.save()
    store.write_json("files.json", files)
    source.save()
    return added


def clear_leftovers():
    for pattern in ("copy-*", "check-*"):
        for path in config.DATA.glob(pattern):
            shutil.rmtree(path, ignore_errors=True)


def run():
    """One scheduled run. Returns a process exit code."""
    with store.lock() as held:
        if not held:
            logger.info("another run is still working")
            return 0
        clear_leftovers()
        source, problem = Source(), ""
        catalog, files = store.read_json("catalog.json", {}), store.read_json("files.json", {})
        try:
            catalog, problem = refresh_catalog(source, catalog)
            store.write_json("catalog.json", catalog)
        except (SourceError, NotFound) as error:
            problem = str(error) or type(error).__name__
            logger.warning("catalog kept from last time: %s", problem)
        finally:
            source.save()
        if not catalog.get("albums"):
            store.write_json("sync.json", {"finished": store.now(), "problem": problem or "no albums yet"})
            return 1
        plan = wanted_files(catalog)
        remove_unwanted(files, plan)
        store.write_json("files.json", files)
        build.publish(catalog, files)
        if copy_files(source, plan, files):
            build.publish(catalog, files)
        store.write_json("sync.json", {"finished": store.now(), "problem": problem})
        return 1 if problem else 0


def measure():
    """(files, bytes, unknown) for full-quality files that are not copied yet, without downloading them."""
    source, files = Source(), store.read_json("files.json", {})
    count = total = unknown = 0
    for key, address, kind, _how in wanted_files(store.read_json("catalog.json", {})):
        if kind == "full" and "file" not in files.get(key, {}):
            size = source.size(address)
            count, total, unknown = count + 1, total + size, unknown + (size == 0)
    return count, total, unknown
