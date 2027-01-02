import json
import os
import re
import shutil
import subprocess
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
import zipfile
from datetime import date, datetime, timedelta, timezone
from io import BytesIO
from pathlib import Path
from unittest import mock

from onion_site import appdata, build, check, config, media, stats, store, styles, sync, traffic, update, web
from onion_site.source import Source, SourceError
from tests import fixture

opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))


class SiteCase(unittest.TestCase):
    """A copy of the stand-in site, made by the same run the server does."""

    full_quality = 1

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.data = Path(folder.name)
        self.normal = fixture.Site().start()
        self.addCleanup(self.normal.server_close)
        self.addCleanup(self.normal.shutdown)
        for name, value in (("DATA", self.data), ("SITE", self.normal.address), ("DISK_RESERVE", 0)):
            patch = mock.patch.object(config, name, value)
            patch.start()
            self.addCleanup(patch.stop)
        for target in ("onion_site.source._opener", "onion_site.source.time.sleep"):
            patch = mock.patch(target, opener if target.endswith("opener") else lambda _seconds: None)
            patch.start()
            self.addCleanup(patch.stop)
        store.write_json("settings.json", {"full_quality_gb": self.full_quality})

    def page(self, path):
        return (self.data / "current" / "www" / path.strip("/") / "index.html").read_text(encoding="utf-8")

    def files(self):
        return store.read_json("files.json", {})


class CopyTest(SiteCase):
    def test_everything_public_is_copied_clean_and_every_link_works(self):
        self.assertEqual(sync.run(), 0)
        self.assertEqual(check.run(), (8, 87))
        files = self.files()
        self.assertEqual(sum("file" in record for record in files.values()), len(files) - 3)  # No video is as large as 1080p.
        for path in (*(self.data / "media").iterdir(), *(self.data / "originals").iterdir()):
            content = path.read_bytes()
            self.assertNotIn(b"secret note", content)
            self.assertNotIn(b"eXIf", content)
            self.assertNotIn(b"+45.5", content)
        self.assertEqual(sum(bool(record.get("located")) for record in files.values() if "crc" in record), 87)
        album = self.page("/album/smith-rock")
        self.assertIn("Download All", album)
        self.assertEqual(album.count("<img"), 24 + 3)  # A page of photos, then the albums under Explore More.
        self.assertIn('href="/album/smith-rock/2"', album)
        self.assertIn("&lt;b&gt;Final&lt;/b&gt;", self.page("/album/city-championship"))
        photo = self.page(f"/album/prague-2026/{fixture.identifier('Prague 2026-4')}")
        self.assertIn("Canon EOS R7", photo)
        self.assertIn("www.pictorem.com/order.html", photo)
        self.assertRegex(photo, r'href="/full/[0-9a-f]{24}-full\.png" download=')
        video = self.page(f"/video/coast-road/{fixture.identifier('Coast road-0')}")
        self.assertIn('kind="captions"', video)
        self.assertRegex(video, r"360p[^<]*<")
        self.assertRegex(video, r"720p[^<]*<")

    def test_pages_use_the_normal_sites_look(self):
        sync.run()
        pages = "".join(path.read_text(encoding="utf-8") for path in (self.data / "current" / "www").rglob("*.html"))
        rules = "".join(styles.bundle(name) for name in styles.BUNDLES).replace("\\", "")
        used = {name for value in re.findall(r'\bclass="([^"]*)"', pages) for name in value.split()}
        self.assertEqual({name for name in used if name not in rules}, set())
        # nginx swaps this one word for visitors who picked dark.
        for path in (self.data / "current" / "www").rglob("*.html"):
            self.assertIn('<html lang="en" data-theme="light"', path.read_text(encoding="utf-8"))
        self.assertIn('href="/theme/dark/album/smith-rock"', self.page("/album/smith-rock"))

    def test_albums_taken_down_disappear_with_their_files(self):
        sync.run()
        before = len(list((self.data / "media").iterdir()))
        self.normal.hidden.add("Prague 2026")
        self.assertEqual(sync.run(), 0)
        self.assertFalse((self.data / "current" / "www" / "album" / "prague-2026").exists())
        self.assertLess(len(list((self.data / "media").iterdir())), before)
        self.assertNotIn("Prague", self.page("/"))

    def test_an_outage_changes_nothing(self):
        sync.run()
        home = self.page("/")
        self.normal.broken = True
        self.assertEqual(sync.run(), 1)
        self.assertEqual(self.page("/"), home)
        self.assertTrue(store.read_json("sync.json", {})["problem"])

    def test_being_told_to_slow_down_never_takes_an_album_down(self):
        sync.run()
        store.write_json("catalog.json", {**store.read_json("catalog.json", {}), "albums": {
            key: {**value, "checked": "2020-01-01T00:00:00Z"} for key, value in store.read_json("catalog.json", {})["albums"].items()}})
        self.normal.refuse_albums = True
        self.assertEqual(sync.run(), 1)
        self.assertIn("Prague", self.page("/"))
        # After a few refusals in a row it stops asking until the next run.
        asked = [path for path in self.normal.requests if path.startswith("/api/public/albums/")]
        self.assertEqual(len(asked) - 8, sync.FAILED_ALBUMS)

    def test_an_album_made_private_goes_even_when_another_album_fails(self):
        sync.run()
        catalog = store.read_json("catalog.json", {})
        for record in catalog["albums"].values():
            record["checked"] = "2020-01-01T00:00:00Z"
        store.write_json("catalog.json", catalog)
        self.normal.hidden.add("Prague 2026")
        self.normal.refuse_albums = True
        self.assertEqual(sync.run(), 1)
        self.assertIn("could not be read", store.read_json("sync.json", {})["problem"])
        self.assertFalse((self.data / "current" / "www" / "album" / "prague-2026").exists())
        self.assertNotIn("Prague", self.page("/"))
        self.assertIn("Smith Rock", self.page("/"))
        # Nothing of the album that stayed was lost, and the next good run is clean.
        self.normal.refuse_albums = False
        self.assertEqual(sync.run(), 0)
        self.assertEqual(store.read_json("sync.json", {})["problem"], "")

    def test_requests_are_paced(self):
        waits = []
        source = Source()
        source.sleep = waits.append
        for _ in range(3):
            source.stats()
        self.assertEqual(len(waits), 2)
        self.assertTrue(all(0 < wait <= 1 / config.REQUESTS_PER_SECOND for wait in waits))

    def test_a_second_run_downloads_no_media(self):
        sync.run()
        self.normal.requests.clear()
        sync.run()
        self.assertFalse([path for path in self.normal.requests if "/media/albums/" in path or "/previews/" in path])

    def test_a_video_in_one_file_is_downloaded_once(self):
        sync.run()
        pieces = [path for path in self.normal.requests if path.endswith("clip_720p.ts")]
        self.assertEqual(len(pieces), 3)
        self.assertEqual(len(set(pieces)), 3)

    def test_a_video_whose_files_have_spaces_in_their_names_is_copied(self):
        plain = fixture.video_files()
        spaced = {name.replace("clip_", "clip one_"): body.replace(b"clip_", b"clip one_") if name.endswith(".m3u8") else body
                  for name, body in plain.items()}
        with mock.patch.object(fixture, "video_files", lambda: spaced):
            sync.run()
            self.assertTrue(any("clip%20one_720p.ts" in path for path in self.normal.requests))
            self.assertFalse([record for record in self.files().values() if "failed" in record])
            self.normal.requests.clear()
            sync.run()
        self.assertFalse([path for path in self.normal.requests if "/media/albums/" in path])

    def test_a_video_that_was_not_ready_is_tried_again_within_the_hour(self):
        sync.run()
        files = self.files()
        plan = sync.wanted_files(store.read_json("catalog.json", {}))
        size = next(key for key, _address, _kind, how in plan if how == 720)
        del files[size]
        with mock.patch.dict(fixture.video_files()):
            del fixture.video_files()["clip.m3u8"]
            sync.copy_files(Source(), plan, files)
        self.assertTrue(files[size]["waiting"])
        # Anything that failed after its download still waits a day.
        for record, minutes, tried in (({"waiting": True}, 30, False), ({"waiting": True}, 90, True), ({}, 90, False)):
            files[size] = {**record, "failed": (datetime.now(timezone.utc) - timedelta(minutes=minutes)).isoformat()}
            sync.copy_files(Source(), plan, files)
            self.assertEqual("file" in files[size], tried)


class LimitTest(SiteCase):
    full_quality = 0

    def test_full_quality_stays_off_until_he_sets_a_limit(self):
        sync.run()
        self.assertFalse(list((self.data / "originals").iterdir()))
        page = self.page("/album/smith-rock")
        self.assertNotIn("/zip/", page)
        self.assertIn("from the normal site", self.page(f"/album/smith-rock/{fixture.identifier('Smith Rock-4')}"))

    def test_an_album_still_being_prepared_waits_for_its_web_sizes(self):
        photos, films = "Autumn in the Gorge", "Coast road"
        self.normal.converting = {photos, films}
        self.assertEqual(sync.run(), 0)
        original = f"/media/albums/{fixture.album_id(photos)}/original/"
        copied = {path for path in self.normal.requests if path.startswith(original)}
        images = next(images for summary, images in self.normal.albums("photo") if summary["title"] == photos)
        narrow = [image["url"].removeprefix(self.normal.address) for image in images if image["width"] < 1920]
        self.assertEqual(copied, set(narrow))  # Too small to ever get web sizes.
        check.run()
        # Nothing in the album list changes when they are ready.
        self.normal.converting = set()
        self.normal.requests.clear()
        self.assertEqual(sync.run(), 0)
        for path in (f"/media/previews/{fixture.album_id(photos)}/", f"/media/albums/{fixture.album_id(films)}/0/clip.m3u8"):
            self.assertTrue([request for request in self.normal.requests if request.startswith(path)], path)
        self.normal.requests.clear()
        sync.run()
        self.assertFalse([path for path in self.normal.requests if path.startswith("/api/public/albums/")])

    def test_copying_stops_at_the_monthly_limit(self):
        with mock.patch.object(config, "WEB_COPY_LIMIT", 300_000):
            sync.run()
            usage = store.read_json("usage.json", {})
            self.assertLessEqual(usage["web"], 300_000)
            self.assertGreater(sum("file" in record for record in self.files().values()), 0)
            self.assertIn("Not copied yet", "".join(page.read_text() for page in (self.data / "current" / "www" / "album").rglob("*.html")))
            check.run()

    def test_a_small_disk_keeps_a_tenth_free(self):
        sizes = {"total": 20 * config.GB, "used": 0}
        with mock.patch.object(config, "DISK_RESERVE", 15 * config.GB), mock.patch("onion_site.source.shutil.disk_usage") as usage:
            usage.return_value = mock.Mock(**sizes, free=14 * config.GB)
            sync.run()
            copied = sum("file" in record for record in self.files().values())
            self.assertGreater(copied, 0)
            usage.return_value = mock.Mock(**sizes, free=1 * config.GB)
            store.write_json("files.json", {})
            sync.run()
        self.assertEqual(sum("file" in record for record in self.files().values()), 0)

    def test_last_months_use_does_not_count(self):
        store.write_json("usage.json", {"month": "2020-01", "web": 10 ** 15, "full": 10 ** 15})
        self.assertEqual(Source().remaining("web"), config.WEB_COPY_LIMIT)

    def test_only_the_normal_site_is_ever_contacted(self):
        with self.assertRaises(SourceError):
            Source().copy("https://elsewhere.example/a.jpg", self.data / "a", "web")


class TrafficTest(unittest.TestCase):
    """The stop that keeps the server free. tests/server_check.sh proves the same on a real computer."""

    HEADER = "Inter-| Receive | Transmit\n face |bytes packets errs drop fifo frame compressed multicast|bytes packets errs drop fifo colls carrier compressed\n"

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.data = Path(folder.name)
        for target, name, value in ((config, "DATA", self.data), (traffic, "COUNTERS", self.data / "dev"), (traffic, "BOOT", self.data / "boot")):
            patch = mock.patch.object(target, name, value)
            patch.start()
            self.addCleanup(patch.stop)
        self.start()

    def start(self, name="one"):
        (self.data / "boot").write_text(name + "\n")

    def count(self, network, second=0, inside=0):
        rows = (("lo", inside), ("ens3", network), ("ens4", second))
        (self.data / "dev").write_text(self.HEADER + "".join(f"{name}: 999999 1 0 0 0 0 0 0 {sent} 1 0 0 0 0 0 0\n" for name, sent in rows))
        used = traffic.run()
        return used, (self.data / "downloads-off").exists(), (self.data / "site-off").exists()

    def test_every_connection_out_counts_and_nothing_inside_the_computer_does(self):
        self.assertEqual(self.count(500, 200, inside=10 ** 15), (700, False, False))
        self.assertEqual(self.count(800, 300), (1100, False, False))

    def test_downloads_stop_first_and_then_the_whole_site(self):
        self.assertEqual(self.count(config.DOWNLOADS_STOP)[1:], (True, False))
        self.assertEqual(self.count(config.SITE_STOP)[1:], (True, True))

    def test_a_restart_keeps_the_total_and_the_stop(self):
        self.count(config.SITE_STOP)
        self.start("two")
        self.assertEqual(self.count(1000), (config.SITE_STOP + 1000, True, True))
        # Even when more was sent since the restart than in the whole time before it.
        self.start("three")
        self.assertEqual(self.count(2 * config.SITE_STOP)[0], 3 * config.SITE_STOP + 1000)

    def test_a_new_month_starts_again(self):
        self.count(config.SITE_STOP)
        with mock.patch.object(store, "month", return_value="2099-01"):
            self.assertEqual(self.count(config.SITE_STOP + 5), (5, False, False))

    def test_a_lost_total_counts_from_the_last_restart(self):
        self.count(400)
        (self.data / "sent.json").write_text("")
        self.assertEqual(self.count(900)[0], 900)

    def test_unreadable_counters_fail_out_loud(self):
        """onion-traffic.service then stops Tor."""
        (self.data / "dev").unlink(missing_ok=True)
        with self.assertRaises(OSError):
            traffic.run()


class WebTest(SiteCase):
    def setUp(self):
        super().setUp()
        sync.run()
        self.server = web.Server(("127.0.0.1", 0))
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def get(self, path, headers=None):
        try:
            return opener.open(urllib.request.Request(f"http://127.0.0.1:{self.server.server_port}{path}", headers=headers or {}), timeout=20)
        except urllib.error.HTTPError as error:
            return error

    def test_search(self):
        page = self.get("/search?q=refuge+FIRST").read().decode()
        self.assertIn("Snow geese &amp; cranes", page)
        self.assertRegex(page, r"<strong>1</strong> album matching")
        self.assertIn("<strong>2</strong> albums", self.get("/search?type=video&part=1").read().decode())
        nasty = self.get("/search?q=%3Cscript%3Ealert(1)%3C/script%3E&sort=nonsense").read().decode()
        self.assertNotIn("<script>alert", nasty)
        with mock.patch.object(config, "PAGE_SIZE", 3):
            pages = [self.get(f"/search?sort=title&page={page}&part=1").read().decode() for page in (1, 2, 3, 99)]
            self.assertEqual([page.count("album-card ") for page in pages], [3, 3, 2, 2])
            self.assertEqual(len(set(re.findall(r'href="(/(?:album|video)/[^"]+)"', "".join(pages)))), 8)
            self.assertIn('href="/search?sort=title&amp;page=2#results" rel="next"', pages[0])
            self.assertIn('href="/search?sort=title#results" rel="prev"', pages[1])
            self.assertIn("<strong>8</strong> albums", pages[2])
            self.assertEqual(self.get("/search?page=%E0").status, 200)
        titles = re.findall(r"<strong>(.*?)</strong>", self.get("/search?sort=title&part=1").read().decode())
        self.assertEqual(titles, sorted(titles))

    def test_album_download_resumes(self):
        whole = self.get("/zip/smith-rock.zip")
        tag, data = whole.headers["ETag"], whole.read()
        self.assertEqual(int(whole.headers["Content-Length"]), len(data))
        with zipfile.ZipFile(BytesIO(data)) as album:
            self.assertEqual(len(album.namelist()), 30)
            self.assertIsNone(album.testzip())
        rest = self.get("/zip/smith-rock.zip", {"Range": "bytes=1000-", "If-Range": tag})
        self.assertEqual((rest.status, rest.read()), (206, data[1000:]))
        self.assertEqual(self.get("/zip/smith-rock.zip", {"Range": "bytes=1000-", "If-Range": '"older"'}).status, 200)
        self.assertEqual(self.get("/zip/smith-rock.zip", {"Range": f"bytes={len(data)}-"}).status, 416)

    def test_the_rest(self):
        self.assertEqual(self.get("/zip/..%2f..%2fetc.zip").status, 404)
        self.assertEqual(self.get("/nothing").status, 404)
        self.assertIn("/album/", self.server.library.current()[0]["photos"]["landscapes"][0])
        self.assertEqual(json.loads(self.get("/health").read())["albums"], 8)
        (self.data / "downloads-off").touch()
        self.assertEqual(self.get("/zip/smith-rock.zip").status, 503)


class AppListTest(unittest.TestCase):
    def test_every_app_on_the_normal_site_is_read(self):
        groups = appdata.categories()
        node = shutil.which("node")
        if node:
            script = "import('./src/utils/appModules.js').then(list => console.log(JSON.stringify(list.APP_CATEGORIES)))"
            expected = json.loads(subprocess.run([node, "--input-type=module", "-e", script], cwd=config.RELEASE, capture_output=True, text=True, check=True).stdout)
            self.assertEqual(groups, expected)
        details = appdata.details()
        for module in (module for group in groups for module in group["modules"]):
            if module["id"] not in details:
                self.assertTrue(module.get("comingSoon") or module["id"] in ("web-editor", "photo-api"), f"{module['id']} has no page text")
        for app in details.values():
            self.assertTrue(app["intro"] and app["features"] and app["screens"])
        self.assertIn("@", appdata.support_email())

    def test_calculated_text_is_refused(self):
        for text in ("const A = `a ${b}`", "const A = [b]", "const A = {a: 'x", "const B = 1"):
            with self.assertRaises(appdata.AppDataError):
                appdata.read_constant(text + "\n", "A")


class UpdateTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        self.install, self.data = root / "opt", root / "data"
        self.data.mkdir()
        for name, value in (("DATA", self.data), ("INSTALL", self.install)):
            patch = mock.patch.object(config, name, value)
            patch.start()
            self.addCleanup(patch.stop)
        store.write_json("catalog.json", {"albums": {"a": {}}})
        self.old = self.release("a" * 40)
        build.switch(self.install / "current", self.old)
        store.write_json("update.json", {"release": "a" * 40, "run": 4})
        self.ran = []

    def release(self, commit):
        path = self.install / "releases" / commit
        path.mkdir(parents=True, exist_ok=True)
        return path

    def update(self, commit="b" * 40, number=5, *, fails=None, healthy=True):
        def run(release, command, **_options):
            self.ran.append((release.name[0], command))
            if command == fails and release.name[0] != "a":
                raise subprocess.CalledProcessError(1, command)
        with mock.patch.object(update, "newest", return_value=(commit, number)), mock.patch.object(update, "download", self.release), \
                mock.patch.object(update, "run_release", run), mock.patch.object(update, "healthy", return_value=healthy), self.assertLogs("onion.update"):
            code = update.run()
        return code, Path(os.path.realpath(self.install / "current")).name[0]

    def test_a_good_version_is_installed(self):
        self.assertEqual(self.update(), (0, "b"))
        self.assertEqual(self.ran, [("b", "check"), ("b", "build")])
        self.assertEqual(store.read_json("update.json", {})["release"], "b" * 40)

    def test_a_version_that_fails_its_checks_is_never_used(self):
        self.assertEqual(self.update(fails="check"), (1, "a"))
        self.assertEqual(self.ran, [("b", "check")])

    def test_a_version_that_breaks_pages_is_undone_and_not_tried_again(self):
        self.assertEqual(self.update(healthy=False), (1, "a"))
        self.assertEqual(self.ran[-1], ("a", "build"))
        with mock.patch.object(update, "newest", return_value=("b" * 40, 5)), mock.patch.object(update, "install") as install:
            update.run()
            install.assert_not_called()
        self.assertEqual(self.update("c" * 40, 6), (0, "c"))

    def test_an_older_run_is_ignored(self):
        with mock.patch.object(update, "newest", return_value=("b" * 40, 3)), mock.patch.object(update, "install") as install:
            update.run()
            install.assert_not_called()

    def test_only_a_passed_push_to_main_counts(self):
        good = {"head_sha": "b" * 40, "head_branch": "main", "event": "push", "conclusion": "success", "run_number": 9, "head_repository": {"full_name": config.REPOSITORY}}
        for change, expected in (({}, ("b" * 40, 9)), ({"event": "pull_request"}, None), ({"head_branch": "other"}, None), ({"conclusion": "failure"}, None),
                                 ({"head_sha": "../../etc"}, None), ({"head_repository": {"full_name": "someone/else"}}, None)):
            with mock.patch.object(update, "_get", return_value=BytesIO(json.dumps({"workflow_runs": [{**good, **change}]}).encode())):
                self.assertEqual(update.newest(), expected)


class SmallPartsTest(unittest.TestCase):
    def test_portrait_video_sizes_use_the_short_side(self):
        text = "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1,RESOLUTION=1080x1920\nbig.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=1,RESOLUTION=360x640\nsmall.m3u8\n"
        self.assertEqual(media.parse_master_playlist(text), [(360, "small.m3u8"), (1080, "big.m3u8")])

    def test_gallery_order_follows_the_normal_site(self):
        albums = [{"albumId": "1", "title": "Old", "createdAt": "2024"}, {"albumId": "2", "title": "New", "createdAt": "2026"}, {"albumId": "3", "title": "Placed", "createdAt": "2020", "galleryOrder": 0}]
        self.assertEqual([album["albumId"] for album in sorted(albums, key=build.album_order)], ["3", "2", "1"])

    def test_calendar_survives_odd_rows(self):
        days = stats.calendar_days({"albums": ["a"], "days": [["2026-02-28", 3, 1, [0, 7, "x"]], ["bad", 1, 1, []], [], ["2026-03-01", 0, 0, []]]})
        self.assertEqual(days, {date(2026, 2, 28): (3, 1, ["a"])})


if __name__ == "__main__":
    unittest.main()
