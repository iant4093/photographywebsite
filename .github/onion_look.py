import os, sys, tempfile, threading, time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
sys.path.insert(0, "onion")
from onion_site import config, report
NEW = os.environ["LIVE"]
class Own(BaseHTTPRequestHandler):
    def do_GET(self): self.send_response(200); self.end_headers(); self.wfile.write(NEW.encode() + b"\n")
    def log_message(self, *_): pass
own = ThreadingHTTPServer(("127.0.0.1", 0), Own); threading.Thread(target=own.serve_forever, daemon=True).start()
config.FRONT_URL = f"http://127.0.0.1:{own.server_port}"
config.DATA = Path(tempfile.mkdtemp())
address, folder, last = report.onion_address(), config.DATA / "checker", None
clock = lambda: datetime.now(timezone.utc).strftime("%H:%M:%S")
end = time.monotonic() + 12 * 60
while time.monotonic() < end and last != NEW:
    tor = report.start_tor(folder)
    if not tor: print(clock(), "Tor didn't start", flush=True); continue
    try: last = report.ask_onion(folder, address)[0]; print(clock(), "the live onion site runs", last[:7], flush=True)
    except OSError as e: print(clock(), "no answer", e, flush=True)
    report.stop_tor(tor)
    if last != NEW: time.sleep(30)
for _ in range(3): print(clock(), report.look(), flush=True)
