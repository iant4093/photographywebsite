"""Album downloads as an uncompressed ZIP that is never stored.

Every size is known before the first byte, so a download shows its progress
and can resume where it broke off, which matters over Tor.
"""

import struct
from datetime import datetime

LIMIT32 = 0xFFFFFFFF
CHUNK = 256 * 1024


def _dos_time(when):
    when = max(when, datetime(1980, 1, 1))
    return (when.hour << 11 | when.minute << 5 | when.second // 2), ((when.year - 1980) << 9 | when.month << 5 | when.day)


class ZipStream:
    """``entries`` is [(name, path, size, crc32)]."""

    def __init__(self, entries, when=datetime(1980, 1, 1)):
        clock, day = _dos_time(when)
        self.parts = []  # (start, length, bytes or path)
        offset, directory = 0, []
        for name, path, size, crc in entries:
            encoded = name.encode("utf-8")
            big = size >= LIMIT32
            extra = struct.pack("<HHQQ", 1, 16, size, size) if big else b""
            short = LIMIT32 if big else size
            header = struct.pack(
                "<4s5H3I2H", b"PK\x03\x04", 45 if big else 20, 0x0800, 0, clock, day, crc, short, short, len(encoded), len(extra),
            ) + encoded + extra
            wide = (struct.pack("<QQ", size, size) if big else b"") + (struct.pack("<Q", offset) if offset >= LIMIT32 else b"")
            wide = struct.pack("<HH", 1, len(wide)) + wide if wide else b""
            directory.append(struct.pack(
                "<4s6H3I5H2I", b"PK\x01\x02", 0x032D, 45 if wide else 20, 0x0800, 0, clock, day, crc, short, short,
                len(encoded), len(wide), 0, 0, 0, 0o100644 << 16, min(offset, LIMIT32),
            ) + encoded + wide)
            for body, length in ((header, len(header)), (path, size)):
                self.parts.append((offset, length, body))
                offset += length
        listing = b"".join(directory)
        count, start = len(directory), offset
        tail = b""
        if count >= 0xFFFF or start >= LIMIT32 or len(listing) >= LIMIT32:
            tail = struct.pack("<4sQ2H2I4Q", b"PK\x06\x06", 44, 0x032D, 45, 0, 0, count, count, len(listing), start)
            tail += struct.pack("<4sIQI", b"PK\x06\x07", 0, start + len(listing), 1)
        tail += struct.pack("<4s4H2IH", b"PK\x05\x06", 0, 0, min(count, 0xFFFF), min(count, 0xFFFF), min(len(listing), LIMIT32), min(start, LIMIT32), 0)
        self.parts.append((offset, len(listing) + len(tail), listing + tail))
        self.size = offset + len(listing) + len(tail)

    def read(self, start=0, end=None):
        """Yield the bytes from ``start`` up to, not including, ``end``."""
        end = self.size if end is None else end
        for offset, length, body in self.parts:
            first, last = max(start - offset, 0), min(end - offset, length)
            if first >= last:
                continue
            if isinstance(body, bytes):
                yield body[first:last]
                continue
            with open(body, "rb") as handle:
                handle.seek(first)
                left = last - first
                while left:
                    chunk = handle.read(min(CHUNK, left))
                    if not chunk:
                        raise OSError("file is shorter than expected")
                    left -= len(chunk)
                    yield chunk
