"""A small stand-in for the normal site: the same addresses, answers and kinds of file.

Run it on its own to look at the pages: python3 -m tests.fixture <port>
"""

import colorsys
import hashlib
import json
import math
import struct
import subprocess
import sys
import tempfile
import threading
import zlib
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

PHOTO_ALBUMS = (
    ("Smith Rock", "Landscapes", "2026-09-12T12:00:00", 30, "Two mornings above the Crooked River."),
    ("Autumn in the Gorge", "Landscapes", "2025-10-25T12:00:00", 9, ""),
    ("Snow geese & cranes", "Wildlife", "2026-02-08T12:00:00", 12, "First light at the refuge."),
    ("Herons of the delta", "Wildlife", "2024-05-18T12:00:00", 8, ""),
    ("City championship", "Sports", "2026-06-20T12:00:00", 11, "<b>Final</b> round, day 2"),
    ("Prague 2026", "Travel", "2026-04-02T12:00:00", 14, "Old Town to the castle."),
)
VIDEO_ALBUMS = (("Coast road", "Travel films", "2026-08-01T12:00:00", 1, ""), ("Race weekend", "Sports films", "2026-06-21T12:00:00", 2, ""))
LENSES = ("RF100-500mm F4.5-7.1 L IS USM", "RF15-30mm F4.5-6.3 IS STM", "RF50mm F1.8 STM")
EXIF = (("f/8", "1/250s", "ISO 100", "24mm"), ("f/2.8", "1/1000s", "ISO 400", "50mm"), ("f/7.1", "1/2000s", "ISO 1600", "500mm"), ("f/11", "1/30s", "ISO 200", "15mm"))


def identifier(text, length=24):
    return hashlib.sha256(text.encode()).hexdigest()[:length]


def album_id(title):
    value = identifier(title, 32)
    return f"{value[:8]}-{value[8:12]}-4{value[13:16]}-a{value[17:20]}-{value[20:]}"


def scene(seed, width, height):
    """Rows of a simple layered landscape, so pages look like photographs."""
    def color(*parts):
        return bytes(int(part * 255) for part in colorsys.hsv_to_rgb(parts[0] % 1, *parts[1:]))

    hue = seed * 0.137
    hills = [color(hue + 0.45, 0.3, 0.18 + layer * 0.13) for layer in range(4)]
    tops = [[0.78 - layer * 0.13 + 0.06 * math.sin(x / width * (5 + layer * 3) + seed + layer) for layer in range(4)] for x in range(width)]
    for y in range(height):
        down = y / height
        sky = color(hue + 0.04 * down, 0.18 + 0.35 * down, 0.95 - 0.25 * down)
        yield b"".join(next((hill for top, hill in zip(column, hills) if down > top), sky) for column in tops)


@lru_cache(maxsize=None)
def png(seed, width, height):
    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))
    pixels = zlib.compress(b"".join(b"\0" + row for row in scene(seed, width, height)))
    note = chunk(b"tEXt", b"Comment\0secret note") + chunk(b"eXIf", tiff(1, True))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">2I5B", width, height, 8, 2, 0, 0, 0)) + note + chunk(b"IDAT", pixels) + chunk(b"IEND", b"")


def tiff(orientation, location):
    """A minimal EXIF block with an orientation and, optionally, a latitude."""
    entries = [struct.pack("<HHIHH", 0x0112, 3, 1, orientation, 0)]
    if location:
        entries.append(struct.pack("<HHII", 0x8825, 4, 1, 8 + 2 + 2 * 12 + 4))
    body = struct.pack("<2sHI", b"II", 42, 8) + struct.pack("<H", len(entries)) + b"".join(entries) + struct.pack("<I", 0)
    if location:
        body += struct.pack("<H", 1) + struct.pack("<HHII", 2, 5, 3, 0) + struct.pack("<I", 0)
    return body


@lru_cache(maxsize=1)
def video_files():
    """{name: bytes} of a short clip converted to two sizes, plus its original with a location.

    The larger size is one file, its playlist naming a part of it per piece, like new videos on the normal site.
    """
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        source = ["-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=12:duration=4", "-f", "lavfi", "-i", "sine=duration=4"]
        quiet = ["ffmpeg", "-nostdin", "-loglevel", "error", "-y"]
        master = ["#EXTM3U"]
        for height, width in ((360, 640), (720, 1280)):
            pieces = ["-hls_segment_filename", str(root / f"clip_{height}p_%05d.ts")] if height == 360 else ["-hls_flags", "single_file"]
            subprocess.run([*quiet, *source, "-vf", f"scale={width}:{height}", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac",
                            "-g", "12", "-hls_time", "2", "-hls_playlist_type", "vod", *pieces,
                            str(root / f"clip_{height}p.m3u8")], check=True)
            master += [f"#EXT-X-STREAM-INF:BANDWIDTH={height * 2000},RESOLUTION={width}x{height}", f"clip_{height}p.m3u8"]
        (root / "clip.m3u8").write_text("\n".join(master) + "\n")
        subprocess.run([*quiet, *source, "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-metadata", "location=+45.5-122.6/", str(root / "original.mp4")], check=True)
        return {path.name: path.read_bytes() for path in root.iterdir()}


class Site(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, port=0):
        super().__init__(("127.0.0.1", port), _Handler)
        self.address = f"http://127.0.0.1:{self.server_port}"
        self.hidden, self.broken, self.refuse_albums, self.requests = set(), False, False, []
        self.converting = set()  # Albums whose web sizes and streams are not made yet.

    def start(self):
        threading.Thread(target=self.serve_forever, daemon=True).start()
        return self

    def photo(self, title, index):
        folder, name = f"{self.address}/media/albums/{album_id(title)}", identifier(f"{title}-{index}")
        aperture, shutter, iso, focal = EXIF[index % 4]
        tall = index % 5 == 3
        image = {
            "id": name, "url": f"{folder}/original/{name}.png", "downloadUrl": f"{folder}/original/{name}.png", "thumbnailUrl": f"{folder}/thumb/{name}.png",
            "width": 1600 if index == 2 else 1280 if tall else 1920, "height": 1920 if tall else 1280, "isFavorite": index % 4 == 1, "blurhash": "LEHV6nWB2yk8pyo0adR*.7kCMdnj",
            "exif": {"model": "Canon EOS R7", "lens": LENSES[index % 3], "focalRatio": aperture, "shutterSpeed": shutter, "iso": iso, "focalLength": focal},
        }
        if index != 2 and title not in self.converting:  # Small photos have no previews.
            image["previewSrcSet"] = [{"width": width, "url": f"{self.address}/media/previews/{album_id(title)}/{name}-w{width}.png"} for width in (640, 960, 1440, 1920)]
        return image

    def album(self, row, kind):
        title, category, created, count, description = row
        folder = f"{self.address}/media/albums/{album_id(title)}"
        if kind == "photo":
            images = [self.photo(title, index) for index in range(count)]
        else:
            images = [{
                "id": identifier(f"{title}-{index}"), "url": f"{folder}/{index}/original.mp4", "downloadUrl": f"{folder}/{index}/original.mp4",
                "thumbnailUrl": f"{folder}/{index}/poster.png", "width": 1280, "height": 720,
                **({} if title in self.converting else {"hlsUrl": f"{folder}/{index}/clip.m3u8"}),
                **({"captionVtt": "WEBVTT\n\n00:00.000 --> 00:02.000\nWaves.", "transcript": "Waves."} if index == 0 else {}),
            } for index in range(count)]
        summary = {
            "albumId": album_id(title), "type": kind, "title": title, "description": description, "category": category, "createdAt": created,
            "uploadedAt": created, "visibility": "public", "imageCount": count, "coverImageUrl": images[0]["url"], "coverThumbnailUrl": images[0]["thumbnailUrl"],
            "slug": title.lower().replace(" & ", "-").replace(" ", "-"),
        }
        return summary, images

    def albums(self, kind):
        rows = PHOTO_ALBUMS if kind == "photo" else VIDEO_ALBUMS
        return [self.album(row, kind) for row in rows if row[0] not in self.hidden]


class _Handler(BaseHTTPRequestHandler):
    def log_message(self, *_arguments):
        pass

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        address = urlsplit(self.path)
        path, query = unquote(address.path), {key: values[0] for key, values in parse_qs(address.query).items()}
        self.server.requests.append(self.path)
        if self.server.broken:
            return self.send(500, b"{}")
        if self.server.refuse_albums and path.startswith("/api/public/albums/"):
            return self.send(403, b"{}")
        if path.startswith("/api/public/"):
            value = self.api(path.removeprefix("/api/public/"), query)
            return self.send(404 if value is None else 200, json.dumps(value or {}).encode(), "application/json")
        body = self.media(path)
        return self.send(404 if body is None else 200, body or b"", "application/octet-stream")

    def send(self, status, body, kind="application/json"):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def api(self, path, query):
        site = self.server
        if path == "albums":
            albums = [summary for summary, _ in site.albums(query["type"])]
            start = int(query.get("cursor", 0))
            return {"items": albums[start:start + 4], "nextCursor": str(start + 4) if start + 4 < len(albums) else None}
        if path.startswith("albums/"):
            for summary, images in (*site.albums("photo"), *site.albums("video")):
                if summary["albumId"] == path.removeprefix("albums/"):
                    return {**summary, "images": images}
            return None
        if path == "explore":
            photos = [{"albumId": summary["albumId"], "id": image["id"], "palette": ["#4f6d8f", "#8fb0c4", "red;}"]} for summary, images in site.albums("photo") for image in images]
            offset = sum(map(ord, query["value"])) % 4
            return {"items": photos[offset::4], "nextCursor": None}
        if path == "stats":
            return {
                "taken": {"photos": 48210, "videos": 612}, "kept": {"photos": 84, "videos": 3, "photoPercent": 7.7, "videoPercent": 5.6},
                "storage": {"totalBytes": 2_410_000_000_000}, "albums": {"photos": 6, "videos": 2},
                "outputByYear": [{"year": 2026, "photoAlbums": 4, "photos": 67, "videoAlbums": 2, "videos": 3}, {"year": 2025, "photoAlbums": 1, "photos": 9, "videoAlbums": 0, "videos": 0}],
                "categories": [{"category": "Wildlife", "albums": 2, "photos": 20, "videos": 0}, {"category": "Landscapes", "albums": 2, "photos": 39, "videos": 0}],
                "mostActive": {"year": {"year": 2026, "photos": 67, "videos": 3}, "category": {"category": "Landscapes", "albums": 2}},
                "gear": {"cameras": [{"name": "Canon EOS R7", "photos": 84}], "lenses": [{"name": lens, "photos": 28} for lens in LENSES]},
                "calendar": {"albums": [summary["albumId"] for summary, _ in site.albums("photo")], "days": [[f"2026-{month:02d}-{day:02d}", (month * day) % 97 + 1, 0, [day % 6]] for month in range(1, 12) for day in range(month % 3 + 1, 29, month % 4 + 3)]
                             + [["2025-10-25", 9, 0, [1]], ["bad", 1, 1, []], []]},
            }
        return None

    def media(self, path):
        name = path.rsplit("/", 1)[-1]
        if path == "/media/site/hero/manifest.json":
            return json.dumps({"schemaVersion": 1, "variants": {"webp": [{"width": 1280, "height": 720, "key": "site/hero/hero.webp"}]}}).encode()
        if path.endswith("video/manifest.json"):
            return None
        if name.endswith((".m3u8", ".ts", ".mp4")):
            return video_files().get(name)
        if name == "hero.webp":
            return (Path(__file__).resolve().parents[2] / "public" / "images" / "heroes" / "photo-1280.webp").read_bytes()
        if name.endswith(".png"):
            seed = sum(name[:24].encode()) % 97
            return png(seed, 240, 360) if "thumb" not in path and seed % 7 == 0 else png(seed, 360, 240)
        return None


if __name__ == "__main__":
    Site(int(sys.argv[1])).serve_forever()
