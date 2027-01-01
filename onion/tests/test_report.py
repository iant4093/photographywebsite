import base64
import hashlib
import json
import os
import socket
import stat
import struct
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

from onion_site import config, report

ADDRESS = "a2" * 28 + ".onion"
VERSION = "c" * 40

# A stand-in for Tor: it starts like Tor and passes connections on to one local port.
TOR = f"#!{sys.executable}\n" + r'''
import os, re, socket, sys, threading, time
settings = open(sys.argv[sys.argv.index("-f") + 1]).read()
if os.environ.get("FAKE_TOR") == "stuck":
    time.sleep(60)
path = re.search(r"SocksPort unix:(\S+)", settings)[1]
if os.path.exists(path): os.unlink(path)
server = socket.socket(socket.AF_UNIX)
server.bind(path)
server.listen()
print("Bootstrapped 100% (done): Done", flush=True)
def pump(one, two):
    while data := one.recv(4096): two.sendall(data)
    two.shutdown(socket.SHUT_RDWR)
while True:
    line, _ = server.accept()
    line.recv(3); line.sendall(b"\x05\x00")
    asked = line.recv(300)
    with open(os.environ["FAKE_TOR_LOG"], "a") as log: log.write(asked[5:-2].decode() + "\n")
    with open(os.environ["FAKE_TOR_LOG"]) as log: first = len(log.readlines()) == 1
    if os.environ.get("FAKE_TOR") == "unreachable" or os.environ.get("FAKE_TOR") == "hiccup" and first:
        line.sendall(b"\x05\x04\x00\x01" + bytes(6)); line.close(); continue
    # Tor 0.4.9 answers with an IPv6 address for onion sites. Other forms are allowed.
    line.sendall({"ipv4": b"\x05\x00\x00\x01" + bytes(6), "name": b"\x05\x00\x00\x03\x02ab" + bytes(2)}.get(
        os.environ.get("FAKE_TOR"), b"\x05\x00\x00\x04" + bytes(18)))
    site = socket.create_connection(("127.0.0.1", int(os.environ["FAKE_TOR_SITE"])))
    threading.Thread(target=pump, args=(line, site), daemon=True).start()
    threading.Thread(target=pump, args=(site, line), daemon=True).start()
'''


def serve(version):
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(200)
            self.end_headers()
            self.wfile.write(version.encode())

        def log_message(self, *_arguments):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


class ReportCase(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.data, self.release = self.root / "data", self.root / "release"
        (self.release / "src" / "utils").mkdir(parents=True)
        self.data.mkdir()
        self.link(ADDRESS)
        (self.data / "built.json").write_text('{"albums": 104}')
        (self.root / "bin").mkdir()
        (self.root / "bin" / "tor").write_text(TOR)
        (self.root / "bin" / "tor").chmod(0o755)
        self.site = self.serve(VERSION)
        self.patch(config, DATA=self.data, RELEASE=self.release, FRONT_URL=f"http://127.0.0.1:{self.site.server_port}")
        environment = mock.patch.dict(os.environ, {"PATH": f"{self.root / 'bin'}:{os.environ['PATH']}", "FAKE_TOR_SITE": str(self.site.server_port),
                                                   "FAKE_TOR_LOG": str(self.root / "asked"), "FAKE_TOR": ""})
        environment.start()
        self.addCleanup(environment.stop)

    def serve(self, version):
        server = serve(version)
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return server

    def patch(self, target, **values):
        for name, value in values.items():
            patch = mock.patch.object(target, name, value)
            patch.start()
            self.addCleanup(patch.stop)

    def link(self, address):
        (self.release / "src" / "utils" / "onionAddress.js").write_text(f"// a comment\nexport const ONION_ADDRESS = '{address}'\n")


class LookTest(ReportCase):
    def answer(self):
        found = report.look()
        self.assertEqual(found["type"], "report")
        return found["up"], found["reason"]

    def test_up_means_the_linked_address_gave_this_servers_own_file_through_tor(self):
        found = report.look()
        self.assertEqual((found["up"], found["reason"], found["albums"]), (True, None, 104))
        self.assertGreaterEqual(found["ms"], 0)
        self.assertEqual((self.root / "asked").read_text(), f"{ADDRESS}\n")

    def test_every_form_of_tors_answer_is_read_to_its_end(self):
        for form in ("ipv4", "name"):
            os.environ["FAKE_TOR"] = form
            self.assertEqual(self.answer(), (True, None))

    def test_an_address_that_does_not_open_is_down_after_two_tries(self):
        os.environ["FAKE_TOR"] = "unreachable"
        self.assertEqual(self.answer(), (False, "no_answer"))
        self.assertEqual((self.root / "asked").read_text().count(ADDRESS), 2)

    def test_a_tor_that_cannot_reach_a_working_site_is_replaced_by_a_new_one(self):
        os.environ["FAKE_TOR"] = "hiccup"
        (self.data / "checker").mkdir()
        (self.data / "checker" / "left-from-before").touch()
        self.assertEqual(self.answer(), (True, None))
        self.assertFalse((self.data / "checker" / "left-from-before").exists())

    def test_one_visitor_without_an_answer_is_not_enough_for_down(self):
        os.environ["FAKE_TOR"] = "unreachable"
        start = report.start_tor
        self.patch(report, start_tor=mock.Mock(side_effect=[start(self.data / "checker"), None]))
        self.assertEqual(self.answer(), (None, "checker"))

    def test_another_answer_is_down(self):
        os.environ["FAKE_TOR_SITE"] = str(self.serve("d" * 40).server_port)
        self.assertEqual(self.answer(), (False, "wrong_answer"))

    def test_a_dead_web_server_and_the_monthly_stop_are_down_without_tor(self):
        self.patch(config, FRONT_URL="http://127.0.0.1:9")
        self.assertEqual(self.answer(), (False, "pages"))
        (self.data / "site-off").touch()
        self.assertEqual(self.answer(), (False, "limit"))
        self.assertFalse((self.root / "asked").exists())

    def test_a_check_that_could_not_run_says_neither_up_nor_down(self):
        self.patch(report, TOR_START=0.3)
        os.environ["FAKE_TOR"] = "stuck"
        self.assertEqual(self.answer(), (None, "checker"))
        os.environ["PATH"] = str(self.root / "nowhere")
        self.assertEqual(self.answer(), (None, "checker"))
        self.link("")
        self.assertEqual(self.answer(), (None, "no_address"))

    def test_the_key_is_made_once_and_only_its_owner_can_read_it(self):
        key = report.own_key()
        self.assertRegex(key, r"^[A-Za-z0-9_-]{43}$")
        self.assertEqual(report.own_key(), key)
        self.assertEqual(stat.S_IMODE((self.data / "report-key").stat().st_mode), 0o600)


class Desk:
    """The other end of the connection: accepts one server at a time and keeps what it says."""

    def __init__(self, script):
        self.listener = socket.create_server(("127.0.0.1", 0))
        self.address = f"ws://127.0.0.1:{self.listener.getsockname()[1]}/status/server"
        self.script, self.heard, self.heads = script, [], []
        threading.Thread(target=self.run, daemon=True).start()

    def run(self):
        for steps in self.script:
            line, _ = self.listener.accept()
            head = b""
            while b"\r\n\r\n" not in head:
                head += line.recv(4096)
            self.heads.append(head.decode())
            key = next(row.split(": ")[1] for row in head.decode().split("\r\n") if row.startswith("Sec-WebSocket-Key"))
            accept = base64.b64encode(hashlib.sha1(key.encode() + report.ACCEPT).digest()).decode()
            line.sendall(f"HTTP/1.1 101 Switching Protocols\r\nsec-websocket-accept: {accept}\r\n\r\n".encode())
            for step in steps:
                if step == "read":
                    self.heard.append(self.read(line))
                elif step == "hold":
                    line.recv(4096)
                else:
                    line.sendall(step)
            line.close()

    @staticmethod
    def read(line):
        first, second = line.recv(1, socket.MSG_WAITALL)[0], line.recv(1, socket.MSG_WAITALL)[0]
        size = second & 127
        if size == 126:
            size = struct.unpack("!H", line.recv(2, socket.MSG_WAITALL))[0]
        mask, body = line.recv(4, socket.MSG_WAITALL), line.recv(size, socket.MSG_WAITALL) if size else b""
        return first & 15, bytes(byte ^ mask[index % 4] for index, byte in enumerate(body))


def frame(kind, body):
    return bytes([0x80 | kind, len(body)]) + body


CHECK = frame(1, b'{"type":"check"}')


class ConnectionTest(ReportCase):
    def setUp(self):
        super().setUp()
        self.patch(report, look=lambda: {"type": "report", "up": True, "padding": "x" * 200})
        self.patch(report.time, sleep=lambda _seconds: None)
        self.turns = 0
        self.updates = 0

    def run_it(self, script, turns=1):
        """Runs until the server has reported often enough, or moved on to a newer release."""
        desk = Desk(script)
        self.addCleanup(desk.listener.close)
        self.patch(config, STATUS_DESK=desk.address)
        self.patch(report, replaced=lambda: len([1 for kind, _ in desk.heard if kind == 1]) >= turns)
        report.run(self.update, report.time.time())
        return desk

    def update(self):
        self.updates += 1

    def test_it_reports_when_the_desk_asks_and_answers_a_ping(self):
        with self.assertLogs("onion.report"):
            desk = self.run_it([[frame(9, b"hi"), "read", CHECK, "read"]])
        self.assertEqual(desk.heard[0], (10, b"hi"))
        self.assertEqual(json.loads(desk.heard[1][1])["up"], True)
        self.assertIn(f"Authorization: Bearer {report.own_key()}", desk.heads[0])

    def test_it_says_nothing_before_it_is_let_in_and_connects_again_after_a_lost_connection(self):
        with self.assertLogs("onion.report") as logs:
            desk = self.run_it([[], [frame(8, struct.pack("!H", 1001))], [CHECK[:5], CHECK[5:], "read"]])
        self.assertEqual(len(desk.heads), 3)
        self.assertEqual([kind for kind, _ in desk.heard], [1])
        self.assertLessEqual(len(logs.output), 3)

    def test_it_reports_on_its_own_every_few_minutes_and_looks_for_updates(self):
        self.patch(report, EVERY=0.05, UPDATE_EVERY=0.01)
        with self.assertLogs("onion.report"):
            self.run_it([[CHECK, "read", "read", "read"]], turns=3)
        self.assertGreater(self.updates, 0)

    def test_it_looks_again_soon_while_the_site_is_not_up(self):
        self.patch(report, AGAIN=0.01, look=lambda: {"type": "report", "up": False})
        with self.assertLogs("onion.report"):
            desk = self.run_it([[CHECK, "read", "read", "read"]], turns=3)
        self.assertEqual(len(desk.heard), 3)

    def test_a_silent_connection_is_given_up(self):
        self.patch(report, QUIET=0)
        line = report.Line(Desk([["hold", "hold"]]).address, "k")
        self.addCleanup(line.close)
        self.assertIsNone(line.wait(0.2))
        line.asked = report.time.monotonic() - 21
        with self.assertRaises(report.Closed):
            line.wait(1)

    def test_it_stops_just_before_the_timer_starts_it_again(self):
        clock = iter([0, 10 ** 9])
        with mock.patch.object(report.time, "time", lambda: 6590 + next(clock)), mock.patch.object(report, "Line") as line:
            report.run(self.update, 30)
        line.assert_not_called()


if __name__ == "__main__":
    unittest.main()
