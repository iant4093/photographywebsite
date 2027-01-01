import struct
import subprocess
import tempfile
import unittest
import zipfile
import zlib
from pathlib import Path
from unittest import mock

from onion_site import media, zipstream
from tests.fixture import png, tiff


def decoded(data):
    """The picture itself, as a viewer would show it."""
    return subprocess.run(["ffmpeg", "-loglevel", "error", "-i", "-", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], input=data, capture_output=True, check=True).stdout


def segment(marker, body):
    return bytes([0xFF, marker]) + struct.pack(">H", len(body) + 2) + body


class JpegTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.plain = subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=96x64:duration=1", "-frames:v", "1", "-f", "mjpeg", "-"],
                                   capture_output=True, check=True).stdout

    def dressed(self, orientation=1, location=True):
        hidden = (segment(0xE1, b"Exif\0\0" + tiff(orientation, location)) + segment(0xE1, b"http://ns.adobe.com/xap/1.0/\0<x/>")
                  + segment(0xED, b"Photoshop 3.0\0city") + segment(0xE2, b"MPF\0extra") + segment(0xE2, b"ICC_PROFILE\0\x01\x01profile") + segment(0xFE, b"a note"))
        return self.plain[:2] + hidden + self.plain[2:] + b"a second picture after the end"

    def test_hidden_data_goes_and_the_picture_stays(self):
        cleaned, extension, location = media.clean_image(self.dressed())
        self.assertEqual((extension, location), (".jpg", True))
        for secret in (b"Exif", b"adobe", b"Photoshop", b"MPF", b"a note", b"second picture"):
            self.assertNotIn(secret, cleaned)
        self.assertIn(b"ICC_PROFILE", cleaned)
        self.assertTrue(cleaned.endswith(b"\xff\xd9"))
        self.assertEqual(decoded(cleaned), decoded(self.plain))

    def test_a_turned_photo_keeps_only_its_orientation(self):
        cleaned, _, location = media.clean_image(self.dressed(orientation=6))
        start = cleaned.index(b"Exif\0\0") + 6
        self.assertTrue(location)
        self.assertEqual(media._tiff_facts(cleaned[start:]), (6, False))

    def test_a_photo_without_a_place_is_not_counted(self):
        self.assertFalse(media.clean_image(self.dressed(location=False))[2])
        self.assertFalse(media.clean_image(self.plain)[2])

    def test_damaged_and_unknown_files_are_refused(self):
        for data in (self.plain[:40], self.plain[:-2], b"II*\0raw photo", b""):
            with self.assertRaises(media.UnsupportedMedia):
                media.clean_image(data)


class OtherImageTest(unittest.TestCase):
    def test_png(self):
        original = png(3, 24, 16)
        cleaned, extension, location = media.clean_image(original + b"trailer")
        self.assertEqual((extension, location), (".png", True))
        self.assertNotIn(b"secret", cleaned)
        self.assertNotIn(b"eXIf", cleaned)
        self.assertEqual(decoded(cleaned), decoded(original))

    def test_webp(self):
        def chunk(kind, body):
            return kind + struct.pack("<I", len(body)) + body + b"\0" * (len(body) & 1)
        body = b"WEBP" + chunk(b"VP8X", bytes([0x2C]) + bytes(9)) + chunk(b"VP8 ", b"pixels") + chunk(b"EXIF", b"Exif\0\0" + tiff(1, True)) + chunk(b"XMP ", b"<x/>")
        cleaned, extension, location = media.clean_image(b"RIFF" + struct.pack("<I", len(body)) + body)
        self.assertEqual((extension, location), (".webp", True))
        self.assertNotIn(b"EXIF", cleaned)
        self.assertNotIn(b"XMP", cleaned)
        self.assertEqual(cleaned[20], 0x20)
        self.assertEqual(struct.unpack("<I", cleaned[4:8])[0], len(cleaned) - 8)


class ZipTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder, self.entries = Path(folder.name), []
        for index, size in enumerate((0, 10, 300_000)):
            data = bytes((index * 7 + position) % 251 for position in range(size))
            path = self.folder / str(index)
            path.write_bytes(data)
            self.entries.append((f"photo é {index}.jpg", path, size, zlib.crc32(data)))

    def check(self, archive):
        whole = b"".join(archive.read())
        self.assertEqual(len(whole), archive.size)
        path = self.folder / "album.zip"
        path.write_bytes(whole)
        with zipfile.ZipFile(path) as opened:
            self.assertIsNone(opened.testzip())
            self.assertEqual(opened.namelist(), [entry[0] for entry in self.entries])
            self.assertEqual(opened.read(self.entries[2][0]), self.entries[2][1].read_bytes())
        for cut in (0, 1, 57, 150_000, archive.size - 1, archive.size):
            self.assertEqual(b"".join(archive.read(0, cut)) + b"".join(archive.read(cut)), whole)

    def test_archive_opens_and_resumes_anywhere(self):
        self.check(zipstream.ZipStream(self.entries))

    def test_very_large_albums_use_the_wide_format(self):
        with mock.patch.object(zipstream, "LIMIT32", 200_000):
            archive = zipstream.ZipStream(self.entries + [("last.jpg", self.entries[1][1], 10, self.entries[1][3])])
        self.assertIn(b"PK\x06\x06", b"".join(archive.read()))
