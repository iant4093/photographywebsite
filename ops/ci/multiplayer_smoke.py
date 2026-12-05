#!/usr/bin/env python3
"""Credential-free post-deploy smoke for the museum multiplayer Worker.

Checks, in order:
1. GET /health is the museum worker and (optionally) reports the expected
   artifact digest, proving the edge serves the release just deployed.
2. A WebSocket upgrade from a hostile Origin is refused with HTTP 403.
3. A WebSocket from the site Origin completes the handshake, receives a
   `welcome` for a protocol `hello`, and answers a `ping` with `pong`.

Uses only the standard library (a minimal RFC 6455 client) so the release job
needs no extra dependency. Output is aggregate status only; visitor IDs and
tokens from the welcome are never printed.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import socket
import ssl
import struct
import sys
import time
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from ops.ci.multiplayer_release import ReleaseError, endpoint, fetch_health  # noqa: E402

GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
HOSTILE_ORIGIN = "https://smoke-hostile.invalid"
MAX_FRAME_BYTES = 1 << 20
RETRYABLE = (OSError, TimeoutError, ConnectionError)


class SmokeError(RuntimeError):
    """The deployed room is not healthy."""


def accept_key(key: str) -> str:
    return base64.b64encode(hashlib.sha1((key + GUID).encode()).digest()).decode()


def encode_frame(opcode: int, payload: bytes, mask: bytes | None = None) -> bytes:
    mask = os.urandom(4) if mask is None else mask
    length = len(payload)
    if length < 126:
        header = struct.pack("!BB", 0x80 | opcode, 0x80 | length)
    elif length < 1 << 16:
        header = struct.pack("!BBH", 0x80 | opcode, 0x80 | 126, length)
    else:
        header = struct.pack("!BBQ", 0x80 | opcode, 0x80 | 127, length)
    masked = bytes(byte ^ mask[index % 4] for index, byte in enumerate(payload))
    return header + mask + masked


class Connection:
    """Blocking WebSocket client connection over an already-open socket."""

    def __init__(self, sock, buffer: bytes = b""):
        self.sock = sock
        self.buffer = buffer

    def _read(self, count: int) -> bytes:
        while len(self.buffer) < count:
            chunk = self.sock.recv(65_536)
            if not chunk:
                raise SmokeError("room closed the connection unexpectedly")
            self.buffer += chunk
        data, self.buffer = self.buffer[:count], self.buffer[count:]
        return data

    def read_frame(self) -> tuple[int, bytes]:
        first, second = self._read(2)
        opcode = first & 0x0F
        length = second & 0x7F
        if length == 126:
            (length,) = struct.unpack("!H", self._read(2))
        elif length == 127:
            (length,) = struct.unpack("!Q", self._read(8))
        if length > MAX_FRAME_BYTES:
            raise SmokeError("room sent an oversized frame")
        mask = self._read(4) if second & 0x80 else None
        payload = self._read(length)
        if mask:
            payload = bytes(byte ^ mask[index % 4] for index, byte in enumerate(payload))
        return opcode, payload

    def send_text(self, text: str) -> None:
        self.sock.sendall(encode_frame(0x1, text.encode("utf-8")))

    def receive_json(self) -> dict:
        fragments = b""
        while True:
            opcode, payload = self.read_frame()
            if opcode == 0x9:
                self.sock.sendall(encode_frame(0xA, payload))
                continue
            if opcode == 0xA:
                continue
            if opcode == 0x8:
                code = struct.unpack("!H", payload[:2])[0] if len(payload) >= 2 else 1005
                raise SmokeError(f"room closed the socket with code {code}")
            if opcode in {0x1, 0x0}:
                fragments += payload
                try:
                    return json.loads(fragments.decode("utf-8"))
                except ValueError:
                    if len(fragments) > MAX_FRAME_BYTES:
                        raise SmokeError("room sent an unreadable message") from None
                    continue
            raise SmokeError("room sent an unexpected frame type")

    def close(self) -> None:
        try:
            self.sock.sendall(encode_frame(0x8, struct.pack("!H", 1000)))
        except OSError:
            pass
        finally:
            self.sock.close()


def tls_context() -> ssl.SSLContext:
    """Verified TLS 1.2 or newer: never fall back to TLS 1.0 or 1.1."""
    context = ssl.create_default_context()
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    return context


def handshake(url: str, origin: str, *, timeout: float = 10.0, connect=socket.create_connection,
              context: ssl.SSLContext | None = None, key: str | None = None):
    """Return (status, Connection or None). The socket is closed unless status is 101."""
    endpoint(url, "/health")  # validates the URL shape
    parts = urlsplit(url)
    secure = parts.scheme == "wss"
    port = parts.port or (443 if secure else 80)
    raw = connect((parts.hostname, port), timeout=timeout)
    sock = (context or tls_context()).wrap_socket(raw, server_hostname=parts.hostname) if secure else raw
    sock.settimeout(timeout)
    key = key or base64.b64encode(os.urandom(16)).decode()
    request = (
        f"GET {parts.path} HTTP/1.1\r\nHost: {parts.netloc}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
        f"Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\nOrigin: {origin}\r\n"
        "User-Agent: ian-photography-multiplayer-smoke\r\n\r\n"
    )
    sock.sendall(request.encode("ascii"))
    response = b""
    while b"\r\n\r\n" not in response:
        chunk = sock.recv(4096)
        if not chunk or len(response) > 16_384:
            sock.close()
            raise SmokeError("room handshake response was incomplete")
        response += chunk
    head, rest = response.split(b"\r\n\r\n", 1)
    lines = head.decode("latin-1").split("\r\n")
    try:
        status = int(lines[0].split(" ", 2)[1])
    except (IndexError, ValueError):
        sock.close()
        raise SmokeError("room handshake response was malformed") from None
    headers = {name.strip().lower(): value.strip() for name, _, value in (line.partition(":") for line in lines[1:])}
    if status != 101:
        sock.close()
        return status, None
    if headers.get("sec-websocket-accept") != accept_key(key) or headers.get("upgrade", "").lower() != "websocket":
        sock.close()
        raise SmokeError("room handshake did not echo a valid accept key")
    return status, Connection(sock, rest)


def turned_away(message: dict, now_ms: int) -> str | None:
    """A room that is up but correctly not admitting anyone right now.

    It rests once the free daily allowance is nearly used (until the next UTC
    midnight), or every room is full. A release must not fail because of
    either, so both count as healthy when well formed.
    """
    kind = message.get("type")
    until = message.get("until")
    if kind == "resting" and isinstance(until, int) and not isinstance(until, bool) \
            and now_ms < until <= now_ms + 26 * 60 * 60 * 1000:
        return "resting"
    visitors = message.get("maxVisitors")
    if kind == "full" and isinstance(visitors, int) and not isinstance(visitors, bool) and visitors >= 1:
        return "full"
    return None


def check_room(url: str, origin: str, protocol_version: int, *, open_socket=handshake, now=time.time) -> str:
    status, _ = open_socket(url, HOSTILE_ORIGIN)
    if status != 403:
        raise SmokeError("room did not refuse a hostile origin")
    status, connection = open_socket(url, origin)
    if status != 101 or connection is None:
        raise SmokeError(f"room refused the site origin with HTTP {status}")
    try:
        connection.send_text(json.dumps({"type": "hello", "version": protocol_version}))
        welcome = connection.receive_json()
        outcome = turned_away(welcome, int(now() * 1000))
        if outcome:
            return outcome
        if welcome.get("type") != "welcome" or welcome.get("version") != protocol_version:
            raise SmokeError("room did not welcome the hello")
        connection.send_text(json.dumps({"type": "ping", "n": 1, "t": int(time.time() * 1000)}))
        for _ in range(8):
            if connection.receive_json().get("type") == "pong":
                break
        else:
            raise SmokeError("room did not answer ping")
    finally:
        connection.close()
    return "welcomed"


def smoke(url: str, origin: str, expected_artifact: str | None, *, health=fetch_health, room=check_room) -> dict:
    body = health(url)
    if expected_artifact and body.get("artifact") != expected_artifact:
        raise SmokeError("live worker does not report the expected artifact")
    version = body.get("protocol")
    if not isinstance(version, int) or isinstance(version, bool) or version < 1:
        raise SmokeError("live worker reports no protocol version")
    outcome = room(url, origin, version)
    # "resting" or "full": the Worker is live and turning visitors away as designed.
    return {"health": "ok", "originGuard": "ok", "room": outcome or "welcomed", "protocol": version}


def main(argv: list[str] | None = None, *, run=smoke, sleep=time.sleep) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--url", required=True, help="wss://host/room")
    parser.add_argument("--origin", required=True, help="Allowed site origin, e.g. https://example.com")
    parser.add_argument("--expected-artifact", help="Artifact digest the live worker must report")
    parser.add_argument("--attempts", type=int, default=3)
    parser.add_argument("--retry-delay", type=float, default=5.0)
    args = parser.parse_args(argv)
    origin = args.origin.rstrip("/")
    for attempt in range(1, max(1, args.attempts) + 1):
        try:
            print(json.dumps(run(args.url, origin, args.expected_artifact), sort_keys=True))
            return 0
        except (ReleaseError, SmokeError, ValueError) as error:
            # Includes an artifact mismatch, which edge propagation can briefly cause.
            failure = str(error)
        except RETRYABLE:
            failure = "transport error reaching the room"
        print(f"multiplayer smoke attempt {attempt} failed: {failure}", file=sys.stderr)
        if attempt < args.attempts:
            sleep(args.retry_delay)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
