import json, os, sys, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
sys.path.insert(0, "onion")
from onion_site import config, report
class Own(BaseHTTPRequestHandler):
    def do_GET(self): self.send_response(200); self.end_headers(); self.wfile.write(os.environ["LIVE"].encode() + b"\n")
    def log_message(self, *_): pass
own = ThreadingHTTPServer(("127.0.0.1", 0), Own); threading.Thread(target=own.serve_forever, daemon=True).start()
config.FRONT_URL = f"http://127.0.0.1:{own.server_port}"
config.DATA = Path(tempfile.mkdtemp())
ask = report.ask_onion
def told(*a):
    try: return ask(*a)
    except OSError as e: print("     one try failed:", type(e).__name__, e, flush=True); raise
report.ask_onion = told
end, all_, up = time.monotonic() + 8 * 60, 0, 0
while time.monotonic() < end:
    begun = time.monotonic(); found = report.look(); all_ += 1; up += found["up"] is True
    print(f"{all_}: up={found['up']} {found['reason']} ms={found['ms']} in {time.monotonic() - begun:.1f} s", flush=True)
    time.sleep(5)
print("UP", up, "of", all_)
# A real onion address that isn't ours must be a wrong answer, and a dead one no answer.
report.onion_address = lambda: "2gzyxa5ihm7nsggfxnu52rck2vv4rvmdlkiu3zzui5du4xyclen53wid.onion"
print("other site:", report.look())
