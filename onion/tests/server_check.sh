#!/bin/bash
# Used by the automatic checks on a throwaway Ubuntu 24.04 machine, never on the
# real server. It installs the real nginx and systemd settings, copies the
# stand-in site with them, and looks at the pages in Firefox with scripts off.
# Tor's settings are only verified: no onion address is made here.
set -euo pipefail

[[ "${GITHUB_ACTIONS:-}" == true ]] || { echo "This is only for the automatic checks." >&2; exit 1; }
source_dir="$(cd "$(dirname "$0")/../.." && pwd)"
pictures="$1"
commit="$(git -C "$source_dir" rev-parse HEAD)"

sudo systemctl mask --quiet tor.service tor@default.service
sudo env ONION_SETUP_ONLY_FILES=yes ONION_SOURCE_DIR="$source_dir" bash "$source_dir/onion/system/setup.sh"
systemd-analyze verify /etc/systemd/system/onion-*.service /etc/systemd/system/onion-*.timer

# An "older version" first, so that a real update can replace it further down.
older=0000000000000000000000000000000000000000
sudo install -d -o onion -g onion /opt/onion/releases "/opt/onion/releases/$older"
sudo cp -R "$source_dir"/{onion,public,src,backend} "/opt/onion/releases/$older/"
sudo ln -sfn "/opt/onion/releases/$older" /opt/onion/current
sudo chown -R onion:onion /opt/onion
for unit in onion-web onion-sync onion-update onion-traffic; do
  sudo mkdir -p "/etc/systemd/system/$unit.service.d"
  printf '[Service]\nEnvironment=ONION_SOURCE_SITE=http://127.0.0.1:9900\n' | sudo tee "/etc/systemd/system/$unit.service.d/check.conf" >/dev/null
done
(cd "$source_dir/onion" && exec python3 -m tests.fixture 9900) &
trap 'kill %1' EXIT
sleep 2

sudo runuser -u onion -- sh -c 'cd /opt/onion/current/onion && python3 -m onion_site full-quality 1'
# A stand-in for Tor, with the real condition on it. It makes no onion address.
sudo systemctl unmask --quiet tor@default.service
printf '[Service]\nExecStart=/usr/bin/sleep infinity\n[Install]\nWantedBy=multi-user.target\n' | sudo tee /etc/systemd/system/tor@default.service >/dev/null
sudo systemctl daemon-reload
sudo systemctl start onion-sync.service || { journalctl --no-pager -u onion-sync; exit 1; }
sudo systemctl restart onion-web.service nginx

# The real update, in its real sandbox, with this commit's real download.
printf "ExecStart=\nExecStart=/usr/bin/python3 -c 'from onion_site import update; update.install(\"%s\")'\n" "$commit" \
  | sudo tee -a /etc/systemd/system/onion-update.service.d/check.conf >/dev/null
sudo systemctl daemon-reload
sudo systemctl start onion-update.service || { journalctl --no-pager -u onion-update -u onion-web; exit 1; }
[[ "$(readlink -f /opt/onion/current)" == "/opt/onion/releases/$commit" ]]
sudo onion status
systemctl show onion-web onion-sync onion-update nginx -p Id -p MemoryPeak

front=http://127.0.0.1:8080
expect() { # address, status, text
  answer="$(curl -s -o /tmp/answer -w '%{http_code}' "$front$1")"
  if [[ "$answer" != "$2" ]] || ! grep -aq -- "$3" /tmp/answer; then
    echo "$1 gave $answer, without: $3" >&2
    exit 1
  fi
}
expect / 200 'Smith Rock'
expect /album/smith-rock 200 'Download All'
expect /album/smith-rock/2 200 'rel="prev"'
expect '/search?q=geese' 200 'Snow geese'
expect /zip/smith-rock.zip 200 'PK'
expect /version.txt 200 "$commit"
expect /nothing-here 404 'Page not found'
expect /../data/search.json 404 'Page not found'
expect /m/ 403 '403'
[[ "$(curl -s -o /dev/null -w '%{redirect_url}' "$front/random")" == "$front/album/"* ]]
curl -sI "$front/" | grep -i "content-security-policy: default-src 'none'" > /dev/null
[[ "$(curl -s -o /dev/null -w '%{redirect_url}' "$front/random?section=wildlife")" =~ /album/(snow-geese-cranes|herons-of-the-delta)/ ]]
curl -sI "$front/" | grep -i '^cache-control: no-cache' > /dev/null

# Light and dark, with scripts off: a link, one cookie and every page after it.
expect / 200 '<html lang="en" data-theme="light"'
curl -si "$front/theme/dark/album/smith-rock/2" > /tmp/theme
grep -q '^HTTP/1.1 302' /tmp/theme
grep -qi '^location: /album/smith-rock/2.$' /tmp/theme
grep -qi '^set-cookie: theme=dark; Max-Age=31536000; Path=/; SameSite=Lax; HttpOnly' /tmp/theme
[[ "$(curl -s -o /dev/null -w '%{redirect_url}' "$front/theme/light/search?q=a&sort=title")" == "$front/search?q=a&sort=title" ]]
[[ "$(curl -s -o /dev/null -w '%{redirect_url}' "$front/theme/dark//elsewhere.example/")" == "$front/elsewhere.example/" ]]
for address in / '/search?q=geese' /stats /nothing-here; do
  dark="$(curl -s -b theme=dark "$front$address")"
  if ! grep -q '<html lang="en" data-theme="dark"' <<< "$dark" || grep -q 'data-theme="light"' <<< "$dark"; then
    echo "$address is not dark" >&2
    exit 1
  fi
done
curl -s -b 'theme=dark"><script>' "$front/" | grep '<html lang="en" data-theme="light"' > /dev/null

film="$(curl -s "$front/video/coast-road" | grep -o '/video/coast-road/[0-9a-f]\{24\}' | head -1)"
video="$(curl -s "$front$film" | grep -o '/m/[a-z0-9-]*\.mp4' | head -1)"
[[ "$(curl -s -o /dev/null -w '%{http_code}' -H 'Range: bytes=100-199' "$front$video")" == 206 ]]
photo="$(curl -s "$front/album/prague-2026" | grep -o '/album/prague-2026/[0-9a-f]\{24\}' | sed -n 5p)"
full="$(curl -s "$front$photo" | grep -o '/full/[a-z0-9.-]*' | head -1)"
expect "$full" 200 'IHDR'
sudo -u onion touch /var/lib/onion/downloads-off
expect "$full" 503 'Busy right now'
expect /zip/smith-rock.zip 503 'Busy right now'
sudo rm /var/lib/onion/downloads-off
sudo runuser -u onion -- test ! -r /var/lib/tor
# Tor accepts the settings of the dashboard's check. Nothing connects to Tor's network here.
sudo runuser -u onion -- sh -c 'cd /opt/onion/current/onion && PYTHONDONTWRITEBYTECODE=1 python3 -c "
import subprocess
from onion_site import config, report
subprocess.run([*report.tor_command(config.DATA / \"checker\"), \"--verify-config\"], check=True)"' | grep 'Configuration was valid' > /dev/null

# The monthly stop. Sent data is counted on a real network connection, sent by
# Tor's own account, so it covers what Tor sends and not only what nginx serves.
sudo ip link add onion-out type veth peer name onion-in
sudo ip address add 10.99.0.1/24 dev onion-out
sudo ip link set onion-out up
sudo ip link set onion-in up
sudo ip neighbour add 10.99.0.2 lladdr 02:00:00:00:00:02 dev onion-out
send() { # MB
  sudo runuser -u debian-tor -- python3 -c "
import socket
out = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
for _ in range($1 * 1000):
    out.sendto(bytes(1000), ('10.99.0.2', 9))"
}
sent() { python3 -c "import json; print(json.load(open('/var/lib/onion/sent.json'))['bytes'])"; }
count() { sudo systemctl start onion-traffic.service || true; sleep 2; }
pretend() { # change what the last count saved
  sudo runuser -u onion -- python3 -c "
import json
path = '/var/lib/onion/sent.json'
saved = json.load(open(path))
saved.update($1)
json.dump(saved, open(path, 'w'))"
}
tor_is() { [[ "$(systemctl is-active tor@default)" == "$1" ]] || { echo "Tor is not $1: $2" >&2; journalctl --no-pager -u onion-traffic -u tor@default | tail -20; exit 1; }; }

count
tor_is active "under the limit"
before="$(sent)"
send 30
curl -s "$front/" >/dev/null
count
(( $(sent) - before > 30000000 )) || { echo "What Tor's account sent was not counted" >&2; exit 1; }
pretend "{'bytes': 1000 * 1000**3 - 20000000}"
count
[[ -e /var/lib/onion/downloads-off ]]
tor_is active "20 MB under the limit"
send 30
count
tor_is inactive "the limit is reached"
# A restart of the computer: new counters, a new start, and Tor asked to start by itself.
pretend "{'boot': 'before the restart', 'counter': 10**15}"
sudo systemctl daemon-reexec
sudo systemctl start tor@default
tor_is inactive "right after a restart, before the first count"
count
tor_is inactive "after a restart and a count"
(( $(sent) > 1000 * 1000**3 )) || { echo "The restart lowered the total" >&2; exit 1; }
sudo onion status | grep 'limit is reached'
pretend "{'month': '2020-01'}"
count
tor_is active "a new month"
[[ ! -e /var/lib/onion/downloads-off ]]
# A count that fails stops Tor too.
printf 'ExecStart=\nExecStart=/bin/false\n' | sudo tee -a /etc/systemd/system/onion-traffic.service.d/check.conf >/dev/null
sudo systemctl daemon-reload
count
tor_is inactive "the count failed"
echo "The monthly stop covers Tor's traffic, holds after a restart and lifts in a new month."

if command -v firefox >/dev/null; then
  mkdir -p "$pictures"
  profile="$(mktemp -d)"
  printf 'user_pref("javascript.enabled", false);\nuser_pref("ui.systemUsesDarkTheme", 0);\nuser_pref("privacy.clearOnShutdown.cookies", false);\n' > "$profile/user.js"
  picture() { # name, width, address
    timeout 60 firefox --headless --profile "$profile" --window-size "$2" --screenshot "$pictures/$1.png" "$front$3" 2>/dev/null
    [[ -s "$pictures/$1.png" ]]
  }
  picture home 1280 /
  picture home-phone 420 /
  picture album 1280 /album/smith-rock
  picture photo 1280 "$photo"
  picture photo-phone 420 "$photo"
  picture videos 1280 /videos
  picture video 1280 "$film"
  picture search 1280 '/search?q=a'
  picture explore 1280 /explore
  picture lens 1280 /explore/lenses
  picture quiz 1280 /explore/guess-settings
  picture stats 1280 /stats
  picture apps 1280 /apps
  picture app 1280 /apps/truongphoto
  picture section 1280 /sections/photo/wildlife
  picture about 1280 /about
  # One visit to the dark link, and the pages after it stay dark.
  picture home-dark 1280 /theme/dark/
  picture album-dark 1280 /album/smith-rock
  picture stats-dark 1280 /stats
fi

# The first start of a new server, as Oracle runs it: with the memory of the real
# one, while the server's own updates hold the installer, and cut off once.
console="$(mktemp -p "$HOME")"
printf '[Service]\nEnvironment=ONION_SOURCE_SITE=http://127.0.0.1:9900\n' | sudo tee /etc/systemd/system/onion-traffic.service.d/check.conf >/dev/null
sudo systemctl unmask --quiet tor.service
printf '%s\n' '[Service]' "ExecStart=/bin/sh -c 'mkdir -p /var/lib/tor/photography; echo a-made-up-address-for-the-tests.onion > /var/lib/tor/photography/hostname; echo Bootstrapped 100%% \"(done): Done\"; exec sleep infinity'" \
  '[Install]' 'WantedBy=multi-user.target' | sudo tee /etc/systemd/system/tor@default.service >/dev/null
sudo mkdir -p /etc/systemd/system/onion-first-boot.service.d
printf '%s\n' '[Service]' 'RestartSec=2' 'MemoryMax=600M' 'MemorySwapMax=2G' "Environment=ONION_SETUP_URL=file://$source_dir/onion/system/setup.sh ONION_SOURCE_DIR=$source_dir ONION_CONSOLES=$console ONION_REPEAT=1" \
  | sudo tee /etc/systemd/system/onion-first-boot.service.d/check.conf >/dev/null
sudo python3 -c "
import fcntl, time
lock = open('/var/lib/dpkg/lock-frontend', 'w')
fcntl.lockf(lock, fcntl.LOCK_EX)
time.sleep(25)" &
sleep 1
sudo bash "$source_dir/onion/oracle/first-boot.sh"
sleep 8
sudo systemctl kill --signal=KILL onion-first-boot.service
for _ in $(seq 60); do
  ! grep -q '^ONION-SITE: READY' "$console" || break
  sleep 5
done
cat "$console"
if ! grep -qE '^ONION-SITE: READY http://[a-z0-9.-]+\.onion It has 8 albums' "$console"; then
  sudo journalctl --no-pager -u onion-first-boot | tail -80
  exit 1
fi
[[ "$(grep -c 'Started installing' "$console")" == 2 ]]
sudo journalctl --no-pager -q -u onion-first-boot | grep "Waiting for the server's other installs" >/dev/null
systemctl show onion-first-boot -p MemoryPeak
systemctl is-active nginx onion-web tor@default onion-sync.timer onion-update.timer onion-traffic.timer
echo "The server settings, pages, downloads and limits all work."
