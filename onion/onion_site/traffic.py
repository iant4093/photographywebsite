"""Count everything this server sends out, and stop before it could cost money.

Oracle includes 10 TB a month and has no limit to set, so the limit is here.
The kernel's own counters cover every program: Tor, pages, downloads and all.
Near the limit the large downloads stop first. At the limit Tor itself stops,
and with it the whole site, until the next month. onion-traffic.service does
that, also right after a restart, and also when this count fails.
"""

from . import config, store

COUNTERS = "/proc/net/dev"
BOOT = "/proc/sys/kernel/random/boot_id"


def counted():
    """Bytes sent since the computer started, on every connection that leaves it."""
    total = 0
    with open(COUNTERS, encoding="ascii") as handle:
        for line in handle.readlines()[2:]:
            name, counters = line.split(":", 1)
            if name.strip() != "lo":
                total += int(counters.split()[8])
    return total


def sent():
    """Bytes sent this month, as last counted."""
    known = store.read_json("sent.json", {})
    return known.get("bytes", 0) if known.get("month") == store.month() else 0


def run():
    """Add what was sent since the last count, then set or clear both stops."""
    with open(BOOT, encoding="ascii") as handle:
        boot = handle.read().strip()
    total, known = counted(), store.read_json("sent.json", {})
    # The counters start again at zero with the computer, and the month's total doesn't.
    same = known.get("boot") == boot and known.get("counter", 0) <= total
    used = sent() + (total - known["counter"] if same else total)
    store.write_json("sent.json", {"month": store.month(), "boot": boot, "counter": total, "bytes": used})
    for name, limit in (("downloads-off", config.DOWNLOADS_STOP), ("site-off", config.SITE_STOP)):
        flag = config.DATA / name
        if used >= limit:
            flag.touch()
        else:
            flag.unlink(missing_ok=True)
    return used


if __name__ == "__main__":
    run()
