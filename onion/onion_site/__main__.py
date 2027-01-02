"""Commands: sync, build, check, serve, update, first-install, status, full-quality."""

import hashlib
import logging
import shutil
import sys
import time
from pathlib import Path

from . import build, check, config, render, report, store, sync, traffic, update, web

SYSTEM_MARK = Path("/etc/onion/system-files")  # Written by the setup command.


def status():
    """What the owner sees from `sudo onion status`. Nothing in it is secret."""
    files, usage = store.read_json("files.json", {}), store.read_json("usage.json", {})
    built, synced, updated = (store.read_json(name, {}) for name in ("built.json", "sync.json", "update.json"))
    plan = sync.wanted_files(store.read_json("catalog.json", {}))
    full = [files.get(key, {}) for key, _address, kind, _how in plan if kind == "full"]
    web_size = [files.get(key, {}) for key, _address, kind, _how in plan if kind == "web"]
    disk, limit = shutil.disk_usage(config.DATA), config.full_quality_limit()
    used = usage if usage.get("month") == store.month() else {}

    def copied(records):
        return f"{sum('file' in record for record in records):,} of {sum('missing' not in record for record in records):,}"

    lines = [
        ("Pages", f"{built.get('albums', 0)} albums, {built.get('photos', 0):,} photos and videos, built {built.get('at', 'never')}"),
        ("Last look at your site", synced.get("finished", "never") + (f" (problem: {synced['problem']})" if synced.get("problem") else "")),
        ("Web-size copies", copied(web_size)),
        ("Full-quality copies", copied(full) + ("" if limit else ". Copying is off")),
        ("Full-quality files that had a location", f"{sum(bool(record.get('located')) for record in full):,}, removed from the copies here"),
        ("Copied from AWS this month", f"{render.file_size(used.get('web', 0))} web size, {render.file_size(used.get('full', 0))} full quality"
                                       f" (limits {render.file_size(config.WEB_COPY_LIMIT)} and {render.file_size(limit)})"),
        ("Sent out this month", f"{render.file_size(traffic.sent())}. Full-quality downloads stop at {render.file_size(config.DOWNLOADS_STOP)}, and the whole site at {render.file_size(config.SITE_STOP)}"),
        ("Free disk", f"{render.file_size(disk.free)} of {render.file_size(disk.total)}"),
        ("Version", f"{updated.get('release', 'none')[:7]}, installed {updated.get('installed', 'never')}, last checked {updated.get('checked', 'never')}"),
    ]
    if updated.get("failed"):
        lines.append(("Update not installed", f"{updated['failed'][:7]}: {updated.get('reason')}"))
    if (config.DATA / "site-off").exists():
        lines.append(("Stopped", "this month's limit is reached. The site comes back by itself next month"))
    try:
        if SYSTEM_MARK.read_text().strip() != system_mark():
            lines.append(("Needs you", "the server's own settings changed. Run the setup command again"))
    except OSError:
        pass
    return "\n".join(f"{name}: {value}" for name, value in lines)


def system_mark():
    """Identifies the nginx, Tor and systemd files, which only the setup command installs."""
    folder = config.RELEASE / "onion" / "system"
    digest = hashlib.sha256()
    for path in sorted(folder.iterdir()):
        digest.update(path.name.encode() + b"\0" + path.read_bytes() + b"\0")
    return digest.hexdigest()


def full_quality(arguments):
    """Show the size of the full-quality files, or set how many GB a month may be copied."""
    if arguments:
        if not arguments[0].isdigit() or int(arguments[0]) > 1000:
            print("Give a whole number of GB from 0 to 1000.")
            return 2
        store.write_json("settings.json", {"full_quality_gb": int(arguments[0])})
        print("Full-quality copying is off." if arguments[0] == "0" else f"Up to {arguments[0]} GB a month may be copied. It starts within half an hour.")
        return 0
    print("Measuring, without downloading anything. This takes about ten minutes.")
    count, total, unknown = sync.measure()
    print(f"{count:,} files still to copy, {render.file_size(total)} in total." + (f" {unknown:,} did not give a size." if unknown else ""))
    print("Check CloudFront on the AWS Free Tier page first: 1 TB a month is free, and your normal site's visitors use it too.")
    print("Then run: sudo onion full-quality <GB a month>")
    return 0


def main(arguments):
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    command, rest = (arguments[0], arguments[1:]) if arguments else ("", [])
    if command == "sync":
        return sync.run()
    if command == "build":
        build.publish(store.read_json("catalog.json", {"albums": {}}), store.read_json("files.json", {}), force=True)
        return 0
    if command == "check":
        print("%d albums and %d photos and videos built, and every link works" % check.run())
        return 0
    if command == "serve":
        return web.run()
    if command in ("update", "first-install"):
        # The web server starts after the first install, so there is no front page to ask yet.
        started = time.time()
        code = update.run(check_front=command == "update")
        if command == "update" and config.release_id() != "development":
            report.run(update.run, started)
        return code
    if command == "system-mark":
        print(system_mark())
        return 0
    if command == "status":
        print(status())
        return 0
    if command == "full-quality":
        return full_quality(rest)
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
