"""Remove hidden data from media files without re-encoding them."""

import re
import struct
import subprocess
from pathlib import Path

ORIENTATION = 0x0112
GPS_INFO = 0x8825


class UnsupportedMedia(ValueError):
    """The file cannot be cleaned here, so it must not be published."""


def _tiff_facts(tiff):
    """(orientation, has_location) from an EXIF block's TIFF body."""
    order = {b"II": "<", b"MM": ">"}.get(bytes(tiff[:2]))
    if not order:
        return 1, False

    def entries(offset):
        try:
            count = struct.unpack_from(f"{order}H", tiff, offset)[0]
            return [struct.unpack_from(f"{order}HHI4s", tiff, offset + 2 + 12 * index) for index in range(count)]
        except struct.error:
            return []

    orientation, location = 1, False
    try:
        first = struct.unpack_from(f"{order}I", tiff, 4)[0]
    except struct.error:
        return orientation, location
    for tag, _kind, _count, value in entries(first):
        if tag == ORIENTATION:
            found = struct.unpack(f"{order}H", value[:2])[0]
            orientation = found if 1 <= found <= 8 else 1
        elif tag == GPS_INFO:
            offset = struct.unpack(f"{order}I", value)[0]
            # A GPS block with only a version or a clock is not a place.
            location = any(entry[0] in (2, 4) for entry in entries(offset))
    return orientation, location


def _orientation_segment(orientation):
    tiff = struct.pack("<2sHIHHHIHHI", b"II", 42, 8, 1, ORIENTATION, 3, 1, orientation, 0, 0)
    body = b"Exif\0\0" + tiff
    return b"\xff\xe1" + struct.pack(">H", len(body) + 2) + body


def _clean_jpeg(data):
    output = [b"\xff\xd8"]
    orientation, location, position = 1, False, 2
    while True:
        if position + 2 > len(data) or data[position] != 0xFF:
            raise UnsupportedMedia("damaged JPEG")
        marker = data[position + 1]
        if marker == 0xFF:
            position += 1
            continue
        if marker == 0xD9:
            break
        if position + 4 > len(data):
            raise UnsupportedMedia("damaged JPEG")
        length = struct.unpack_from(">H", data, position + 2)[0]
        end = position + 2 + length
        if length < 2 or end > len(data):
            raise UnsupportedMedia("damaged JPEG")
        body = data[position + 4:end]
        if marker == 0xE1 and body.startswith(b"Exif\0\0"):
            orientation, place = _tiff_facts(body[6:])
            location = location or place
            keep = False
        elif marker == 0xE1:
            location = location or b"GPSLatitude" in body
            keep = False
        elif 0xE0 <= marker <= 0xEF:
            # JFIF, the color profile and Adobe's color transform change how the
            # picture looks. Every other application block is hidden data.
            keep = (marker == 0xE0 and body.startswith(b"JFIF\0")) \
                or (marker == 0xE2 and body.startswith(b"ICC_PROFILE\0")) \
                or (marker == 0xEE and body.startswith(b"Adobe"))
        else:
            keep = marker != 0xFE
        if keep:
            output.append(data[position:end])
        position = end
        if marker == 0xDA:
            start = position
            while True:
                position = data.find(b"\xff", position)
                if position < 0 or position + 1 >= len(data):
                    raise UnsupportedMedia("JPEG has no end")
                following = data[position + 1]
                if following == 0 or 0xD0 <= following <= 0xD7:
                    position += 2
                elif following == 0xFF:
                    position += 1
                else:
                    break
            output.append(data[start:position])
    output.append(b"\xff\xd9")
    if orientation != 1:
        # After JFIF when present, because readers expect JFIF first.
        place = 2 if len(output) > 1 and output[1][1:2] == b"\xe0" else 1
        output.insert(place, _orientation_segment(orientation))
    return b"".join(output), location


def _clean_png(data):
    output, position, location = [data[:8]], 8, False
    while position + 12 <= len(data):
        length = struct.unpack_from(">I", data, position)[0]
        kind = data[position + 4:position + 8]
        end = position + 12 + length
        if end > len(data):
            raise UnsupportedMedia("damaged PNG")
        if kind == b"eXIf":
            location = location or _tiff_facts(data[position + 8:end - 4])[1]
        elif kind not in (b"tEXt", b"zTXt", b"iTXt", b"tIME"):
            output.append(data[position:end])
        position = end
        if kind == b"IEND":
            return b"".join(output), location
    raise UnsupportedMedia("PNG has no end")


def _clean_webp(data):
    output, position, location = [], 12, False
    while position + 8 <= len(data):
        kind, length = struct.unpack_from("<4sI", data, position)
        end = position + 8 + length + (length & 1)
        if position + 8 + length > len(data):
            raise UnsupportedMedia("damaged WebP")
        chunk = bytearray(data[position:end])
        if kind == b"EXIF":
            body = bytes(chunk[8:])
            location = location or _tiff_facts(body.removeprefix(b"Exif\0\0"))[1]
        elif kind != b"XMP ":
            if kind == b"VP8X":
                chunk[8] &= ~0x0C
            output.append(bytes(chunk))
        position = end
    body = b"WEBP" + b"".join(output)
    return b"RIFF" + struct.pack("<I", len(body)) + body, location


def clean_image(data):
    """Return (cleaned bytes, extension, whether it carried a location)."""
    if data[:3] == b"\xff\xd8\xff":
        clean, extension = _clean_jpeg, ".jpg"
    elif data[:8] == b"\x89PNG\r\n\x1a\n":
        clean, extension = _clean_png, ".png"
    elif data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        clean, extension = _clean_webp, ".webp"
    else:
        raise UnsupportedMedia("not a JPEG, PNG or WebP file")
    cleaned, location = clean(data)
    return cleaned, extension, location


def clean_video(source, destination, *, playlist=False):
    """Copy the picture and sound into an MP4 with no metadata. Nothing is re-encoded."""
    inputs = ["-protocol_whitelist", "file", "-allowed_extensions", "ALL"] if playlist else ["-protocol_whitelist", "file"]
    subprocess.run(
        ["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-y", *inputs, "-i", str(source),
         "-map", "0:v:0", "-map", "0:a:0?", "-c", "copy", "-map_metadata", "-1", "-map_chapters", "-1",
         "-fflags", "+bitexact", "-movflags", "+faststart", "-f", "mp4", str(destination)],
        check=True, timeout=1800,
    )


def video_has_location(path):
    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-protocol_whitelist", "file", "-show_entries", "format_tags:stream_tags", "-of", "default", str(path)],
        check=True, capture_output=True, text=True, timeout=120,
    )
    return bool(re.search(r"location|GPS", probe.stdout, re.IGNORECASE))


def parse_master_playlist(text):
    """[(height, relative address)] for the renditions in an HLS master playlist."""
    renditions = []
    lines = [line.strip() for line in text.splitlines()]
    for line, following in zip(lines, lines[1:]):
        size = re.search(r"RESOLUTION=(\d+)x(\d+)", line) if line.startswith("#EXT-X-STREAM-INF:") else None
        if size and following and not following.startswith("#"):
            # A portrait video's "1080p" is 1080 wide, so name it by its short side.
            renditions.append((min(int(size[1]), int(size[2])), following))
    return sorted(renditions)


def write_local_playlist(text, folder, names):
    """Rewrite a media playlist so it names the segment files already in ``folder``."""
    remaining = iter(names)
    lines = [line if not line.strip() or line.startswith("#") else next(remaining) for line in text.splitlines()]
    path = Path(folder) / "local.m3u8"
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return path
