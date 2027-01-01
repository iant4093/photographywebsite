"""Tell the admin dashboard how this server is, and check at once when it asks.

Nothing can connect to this server except through Tor, so it connects out: to
the status desk in the gallery's Cloudflare Worker (multiplayer/src/statusDesk.js),
which sends it a word when someone presses "Check now" on the dashboard.

A check opens this site the way a new visitor does: a second, short-lived Tor
looks up the onion address that the normal site's footer links to, and asks for
one small file. The Tor that serves the site can't do that, and isn't trusted to.

It runs inside the update service, which already may use the network, so the
server needed no new settings. It holds one random key that it made itself.
"""

import base64
import hashlib
import http.client
import json
import logging
import os
import re
import secrets
import select
import shutil
import socket
import ssl
import struct
import subprocess
import threading
import time
import urllib.request
from urllib.parse import urlsplit

from . import config

logger = logging.getLogger("onion.report")

EVERY = 5 * 60
AGAIN = 60  # After a check that didn't find the site up, so a hiccup doesn't stay on the dashboard.
UPDATE_EVERY = 10 * 60
QUIET = 45  # Seconds without a word before asking whether the connection still works.
TOR_START, TOR_ANSWER = 45, 40  # Twice both stays under the three minutes that the dashboard waits.
RUN = 100 * 60  # The update service may run for two hours, and its timer starts it again.
TAKEN = 4403
ACCEPT = b"258EAFA5-E914-47DA-95CA-C5AB0DC85B11"


class Closed(Exception):
    """The connection to the status desk ended."""

    def __init__(self, code=None):
        super().__init__(f"closed ({code})")
        self.code = code


def encrypted(raw, name):
    context = ssl.create_default_context()
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    return context.wrap_socket(raw, server_hostname=name)


class Line:
    """One WebSocket connection to the status desk."""

    def __init__(self, address, key):
        parts = urlsplit(address)
        secure = parts.scheme == "wss"
        raw = socket.create_connection((parts.hostname, parts.port or (443 if secure else 80)), timeout=20)
        self.socket = encrypted(raw, parts.hostname) if secure else raw
        self.buffer, self.heard, self.asked = b"", time.monotonic(), None
        nonce = base64.b64encode(secrets.token_bytes(16))
        try:
            self.socket.sendall((f"GET {parts.path} HTTP/1.1\r\nHost: {parts.netloc}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                                 f"Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: {nonce.decode()}\r\nAuthorization: Bearer {key}\r\n"
                                 "User-Agent: onion-edition/1\r\n\r\n").encode())
            while b"\r\n\r\n" not in self.buffer:
                self._more()
                if len(self.buffer) > 32768:
                    raise Closed
            head, self.buffer = self.buffer.split(b"\r\n\r\n", 1)
            accept = base64.b64encode(hashlib.sha1(nonce + ACCEPT).digest())
            if not head.startswith(b"HTTP/1.1 101") or accept not in head:
                raise Closed(head[9:12].decode("latin-1"))
        except BaseException:
            self.close()
            raise

    def _more(self):
        chunk = self.socket.recv(65536)
        if not chunk:
            raise Closed
        self.buffer += chunk
        self.heard, self.asked = time.monotonic(), None

    def _frame(self, kind, body=b""):
        mask = secrets.token_bytes(4)
        size = struct.pack("!B", 0x80 | len(body)) if len(body) < 126 else struct.pack("!BH", 0x80 | 126, len(body))
        self.socket.sendall(bytes([0x80 | kind]) + size + mask + bytes(byte ^ mask[index % 4] for index, byte in enumerate(body)))

    def send(self, message):
        self._frame(1, json.dumps(message).encode())

    def _take(self):
        """The next whole frame as (kind, body), or None. The desk's messages are short and unmasked."""
        if len(self.buffer) < 2:
            return None
        kind, size, start = self.buffer[0] & 15, self.buffer[1] & 127, 2
        if size == 127:
            raise Closed
        if size == 126:
            if len(self.buffer) < 4:
                return None
            size, start = struct.unpack("!H", self.buffer[2:4])[0], 4
        if len(self.buffer) < start + size:
            return None
        body, self.buffer = self.buffer[start:start + size], self.buffer[start + size:]
        return kind, body

    def wait(self, seconds):
        """The type of the next message, or None after this many seconds."""
        deadline = time.monotonic() + seconds
        while True:
            while frame := self._take():
                kind, body = frame
                if kind == 8:
                    raise Closed(struct.unpack("!H", body[:2])[0] if len(body) >= 2 else None)
                if kind == 9:
                    self._frame(10, body)
                if kind == 1:
                    try:
                        return json.loads(body).get("type")
                    except (ValueError, AttributeError):
                        raise Closed from None
            now = time.monotonic()
            if now >= deadline:
                return None
            if self.asked and now - self.asked >= 20:
                raise Closed
            if not self.asked and now - self.heard >= QUIET:
                self._frame(9)
                self.asked = now
            pending = getattr(self.socket, "pending", lambda: 0)()
            if pending or select.select([self.socket], [], [], min(deadline - now, 5))[0]:
                self._more()

    def close(self):
        try:
            self.socket.close()
        except OSError:
            pass


def own_key():
    """This server's name at the status desk: random, made once, readable by nobody else."""
    path = config.DATA / "report-key"
    try:
        return path.read_text().strip()
    except FileNotFoundError:
        key = secrets.token_urlsafe(32)
        with open(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as handle:
            handle.write(key)
        return key


def onion_address():
    """The address the normal site's footer links to, or None before it has one."""
    try:
        text = (config.RELEASE / "src" / "utils" / "onionAddress.js").read_text(encoding="utf-8")
    except OSError:
        return None
    found = re.search(r"ONION_ADDRESS = '([a-z2-7]{56}\.onion)'", text)
    return found[1] if found else None


def tor_command(folder):
    """A visitor's Tor: it offers nothing, and only this program can use it."""
    folder.mkdir(mode=0o700, exist_ok=True)
    settings = folder / "torrc"
    settings.write_text(f"SocksPort unix:{folder}/socks\nDataDirectory {folder}/data\nLog notice stdout\nClientOnly 1\nAvoidDiskWrites 1\n")
    return ["tor", "-f", str(settings), "--defaults-torrc", "/dev/null"]


def start_tor(folder):
    """Returns the running program once it can connect, or None."""
    tor = subprocess.Popen(tor_command(folder), stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                           stdin=subprocess.DEVNULL, text=True, errors="replace")
    ready = threading.Event()

    def read():  # To the end, so Tor never waits for someone to read what it says.
        with tor.stdout:
            for line in tor.stdout:
                if "Bootstrapped 100%" in line:
                    ready.set()

    threading.Thread(target=read, daemon=True).start()
    if ready.wait(TOR_START):
        return tor
    stop_tor(tor)
    return None


def stop_tor(tor):
    tor.terminate()
    try:
        tor.wait(10)
    except subprocess.TimeoutExpired:
        tor.kill()
        tor.wait()


def socks_connect(line, name):
    """Have Tor connect this line to port 80 of that address. Reads Tor's whole answer, so the site's starts right after it."""
    def read(size):
        data = b""
        while len(data) < size:
            chunk = line.recv(size - len(data))
            if not chunk:
                raise OSError("Tor hung up")
            data += chunk
        return data

    line.sendall(b"\x05\x01\x00")
    if read(2) != b"\x05\x00":
        raise OSError("Tor refused")
    line.sendall(b"\x05\x01\x00\x03" + bytes([len(name)]) + name + struct.pack("!H", 80))
    _, problem, _, kind = read(4)
    if problem:
        raise OSError("no answer")
    # An address nobody needs, in one of three lengths, and a port. Tor gives an IPv6 one for onion sites.
    read({1: 4, 4: 16}.get(kind) or read(1)[0])
    read(2)


def ask_onion(folder, address):
    """(answer, milliseconds) for the site's version file, through Tor. Raises OSError when nothing answers."""
    started = time.monotonic()
    with socket.socket(socket.AF_UNIX) as line:
        line.settimeout(TOR_ANSWER)
        line.connect(f"{folder}/socks")
        socks_connect(line, address.encode())
        connection = http.client.HTTPConnection(address, timeout=TOR_ANSWER)
        connection.sock = line
        try:
            connection.request("GET", "/version.txt")
            response = connection.getresponse()
            body = response.read(200).decode("latin-1").strip()
        except http.client.HTTPException as error:
            raise OSError("no answer") from error
    return (body if response.status == 200 else ""), round((time.monotonic() - started) * 1000)


def look():
    """One full check, as the message the status desk takes."""
    def result(up, reason=None, ms=None):
        return {"type": "report", "up": up, "reason": reason, "ms": ms, "albums": albums}

    albums = None
    try:
        albums = json.loads((config.DATA / "built.json").read_text()).get("albums")
    except (OSError, ValueError, AttributeError):
        pass
    if (config.DATA / "site-off").exists():
        return result(False, "limit")
    address = onion_address()
    if not address:
        return result(None, "no_address")
    try:
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        expected = opener.open(f"{config.FRONT_URL}/version.txt", timeout=10).read(200).decode("latin-1").strip()
    except OSError:
        return result(False, "pages")
    folder, tor, failed = config.DATA / "checker", None, []
    try:
        # Now and then one Tor can't reach a site that is fine, so the second try is a whole new visitor.
        for again in (False, True):
            if again:
                shutil.rmtree(folder, ignore_errors=True)
            tor = start_tor(folder)
            if not tor:
                continue
            try:
                answer, ms = ask_onion(folder, address)
                if answer == expected:
                    return result(True, ms=ms)
                failed.append("wrong_answer")
            except OSError:
                failed.append("no_answer")
            stop_tor(tor)
            tor = None
        # Down takes two visitors who both got through to Tor and both found no site.
        return result(False, max(failed)) if len(failed) == 2 else result(None, "checker")
    except OSError:
        return result(None, "checker")
    finally:
        if tor:
            stop_tor(tor)


def replaced():
    """Whether an update put a newer release in place of this one."""
    return os.path.realpath(config.INSTALL / "current") != str(config.RELEASE)


def serve(line, until, update):
    """Report on time and when asked, until this run or this release is over."""
    check_at, update_at = float("inf"), time.monotonic() + UPDATE_EVERY  # The desk asks for the first report.
    while time.time() < until:
        now = time.monotonic()
        if now >= check_at:
            found = look()
            line.send(found)
            check_at = time.monotonic() + (EVERY if found["up"] else AGAIN)
        elif now >= update_at:
            update()
            update_at = time.monotonic() + UPDATE_EVERY
            if replaced():
                return
        else:
            word = line.wait(max(0, min(check_at - now, update_at - now, until - time.time())))
            if word == "check":
                check_at = 0


def run(update, started):
    """Stay connected until shortly before one of the update timer's turns, about 100 minutes after the start."""
    # The timer starts on whole ten minutes, so stopping just before one leaves the shortest gap.
    until = (started + RUN) // 600 * 600 + 600 - 10
    pause, said = 15, None
    while time.time() < until and not replaced():
        connected = time.monotonic()
        line = None
        try:
            line = Line(config.STATUS_DESK, own_key())
            serve(line, until, update)
            continue
        except (OSError, Closed) as error:
            problem = type(error).__name__ if isinstance(error, OSError) else str(error)
            if problem != said:  # Once per problem, so an outage doesn't fill the log.
                logger.warning("no connection to the status desk: %s", problem)
                said = problem
            if time.monotonic() - connected > 60:
                pause = 15
            if getattr(error, "code", None) == TAKEN:
                pause = 300
        finally:
            if line:
                line.close()
        time.sleep(max(0, min(pause, until - time.time())))
        pause = min(pause * 2, 300)
