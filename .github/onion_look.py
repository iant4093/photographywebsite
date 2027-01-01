import os, re, subprocess, sys, tempfile, threading, time, socket, struct, http.client
from pathlib import Path
sys.path.insert(0, "onion")
from onion_site import report
ours = re.search(r"'([a-z2-7]{56}\.onion)'", Path("src/utils/onionAddress.js").read_text())[1]
others = ["2gzyxa5ihm7nsggfxnu52rck2vv4rvmdlkiu3zzui5du4xyclen53wid.onion",  # Tor Project
          "duckduckgogg42xjoc72x3sjasowoarfbgcmvfimaftt6twagswzczad.onion"]
NAMES = {0: "ok", 1: "general", 4: "host unreachable", 5: "refused", 6: "ttl expired", 0xF0: "F0 descriptor not found",
         0xF1: "F1 descriptor invalid", 0xF2: "F2 introduction failed", 0xF3: "F3 rendezvous failed", 0xF4: "F4 needs client auth",
         0xF5: "F5 bad client auth", 0xF6: "F6 bad address", 0xF7: "F7 introduction timed out"}

def start():
    folder = Path(tempfile.mkdtemp())
    (folder / "torrc").write_text(f"SocksPort unix:{folder}/socks ExtendedErrors\nDataDirectory {folder}/data\nLog notice stdout\nLog [rend]info file {folder}/info.log\nClientOnly 1\n")
    begun = time.monotonic()
    tor = subprocess.Popen(["tor", "-f", str(folder / "torrc"), "--defaults-torrc", "/dev/null"], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    ready = threading.Event()
    def read():
        for line in tor.stdout:
            if "Bootstrapped 100%" in line: ready.set()
            if "warn" in line or "100%" in line: print("   tor:", line.strip())
    threading.Thread(target=read, daemon=True).start()
    print("   started:", ready.wait(120), round(time.monotonic() - begun, 1), "s")
    return folder, tor

def ask(folder, address, path="/version.txt", wait=130):
    begun = time.monotonic()
    line = socket.socket(socket.AF_UNIX); line.settimeout(wait)
    try:
        line.connect(f"{folder}/socks"); line.sendall(b"\x05\x01\x00"); line.recv(2)
        line.sendall(b"\x05\x01\x00\x03" + bytes([len(address)]) + address.encode() + struct.pack("!H", 80))
        head = line.recv(4); code = (head + b"??")[1]
        rest = b""
        if len(head) == 4:
            size = {1: 4, 4: 16}.get(head[3]) or line.recv(1)[0]
            while len(rest) < size + 2: rest += line.recv(size + 2 - len(rest))
        connected = round(time.monotonic() - begun, 1)
        if code: return f"{NAMES.get(code, hex(code))} after {connected} s"
        c = http.client.HTTPConnection(address, timeout=wait); c.sock = line
        c.request("GET", path); r = c.getresponse(); body = r.read()
        title = re.search(rb"<title>(.*?)</title>", body)
        return f"reply {len(head) + len(rest)} bytes type {head[3]}, connected {connected} s, HTTP {r.status}, {len(body)} bytes, done {time.monotonic()-begun:.1f} s, {title[1] if title else body[:60]}"
    except (OSError, http.client.HTTPException) as error:
        return f"{type(error).__name__} after {time.monotonic()-begun:.1f} s"
    finally: line.close()

for turn in range(3):
    print("== fresh Tor", turn + 1, flush=True)
    folder, tor = start()
    for address in others: print("  ", address[:8], ask(folder, address, "/"), flush=True)
    for path in ("/version.txt", "/version.txt", "/"):
        print("   OURS", path, ask(folder, ours, path), flush=True)
        time.sleep(2)
    log = (folder / "info.log").read_text().splitlines()
    print("   last rend lines:"); print("\n".join("     " + l[:230] for l in log[-25:]))
    tor.terminate(); tor.wait()
print("== the site's own checker, exactly as the server runs it")
folder = Path(tempfile.mkdtemp()) / "checker"
for turn in range(3):
    begun = time.monotonic(); tor = report.start_tor(folder); print("   tor", bool(tor), round(time.monotonic() - begun, 1), flush=True)
    for _ in range(2):
        begun = time.monotonic()
        try: print("   ", report.ask_onion(folder, ours), flush=True)
        except OSError as error: print("   ", type(error).__name__, error, round(time.monotonic() - begun, 1), flush=True)
    if tor: report.stop_tor(tor)
