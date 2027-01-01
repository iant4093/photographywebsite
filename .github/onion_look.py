import json, os, re, shutil, sys, tempfile, time
from pathlib import Path
sys.path.insert(0, "onion")
from onion_site import report
ours = re.search(r"'([a-z2-7]{56}\.onion)'", Path("src/utils/onionAddress.js").read_text())[1]
other = "2gzyxa5ihm7nsggfxnu52rck2vv4rvmdlkiu3zzui5du4xyclen53wid.onion"
plain = report.tor_command
def command(folder):
    made = plain(folder)
    with open(folder / "torrc", "a") as f: f.write(f"Log [rend,circ,guard]info file {folder}/info.log\n")
    (folder / "info.log").unlink(missing_ok=True)
    return made
report.tor_command = command
def ask(folder, address):
    begun = time.monotonic()
    try: report.ask_onion(folder, address); return f"ok {time.monotonic() - begun:.1f}"
    except OSError as e: return f"{type(e).__name__} {e} {time.monotonic() - begun:.1f}"
folder = Path(tempfile.mkdtemp()) / "checker"
bad = dumped = 0
end = time.monotonic() + 9 * 60
turn = 0
while time.monotonic() < end:
    turn += 1
    begun = time.monotonic(); tor = report.start_tor(folder); started = time.monotonic() - begun
    if not tor: print(f"{turn}: NO START"); continue
    first = ask(folder, ours)
    line = f"{turn}: start {started:.1f}, ours {first}"
    if not first.startswith("ok"):
        bad += 1
        line += f" | then other {ask(folder, other)} | ours again {ask(folder, ours)}"
    print(line, flush=True)
    if not first.startswith("ok") and dumped < 2:
        dumped += 1
        for l in (folder / "info.log").read_text().splitlines()[:140]: print("     ", re.sub(r"\$?[0-9A-F]{40}", "ID", l)[11:240])
    report.stop_tor(tor)
print("TURNS", turn, "BAD", bad)
