import json, os, re, subprocess, sys, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
sys.path.insert(0, "onion")
from onion_site import config, report
# The server compares with its own copy. This stand-in says what the live server's pages say: main's commit.
class Own(BaseHTTPRequestHandler):
    def do_GET(self): self.send_response(200); self.end_headers(); self.wfile.write(os.environ["LIVE"].encode() + b"\n")
    def log_message(self, *_): pass
own = ThreadingHTTPServer(("127.0.0.1", 0), Own); threading.Thread(target=own.serve_forever, daemon=True).start()
config.FRONT_URL = f"http://127.0.0.1:{own.server_port}"
real = subprocess.Popen
def popen(command, **rest):  # Show what Tor says, with the time since it started.
    if command[0] != "tor": return real(command, **rest)
    begun = time.monotonic(); tor = real(command, **rest); inner = tor.stdout
    class Tee:
        def __enter__(self): return self
        def __exit__(self, *_): inner.close()
        def __iter__(self):
            for line in inner:
                if re.search(r"Bootstrapped|warn|err", line): print(f"      {time.monotonic() - begun:5.1f}s", line.strip()[20:170], flush=True)
                yield line
    tor.stdout = Tee(); return tor
report.subprocess.Popen = popen
ups = 0
for fresh in range(4):
    config.DATA = Path(tempfile.mkdtemp())
    for turn in range(3):
        begun = time.monotonic(); found = report.look(); ups += found["up"] is True
        print(f"== new folder {fresh + 1}, check {turn + 1}: {json.dumps(found)} in {time.monotonic() - begun:.1f} s", flush=True)
print("UP", ups, "of 12")
