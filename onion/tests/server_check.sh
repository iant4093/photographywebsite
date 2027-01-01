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
for unit in onion-web onion-sync onion-update; do
  sudo mkdir -p "/etc/systemd/system/$unit.service.d"
  printf '[Service]\nEnvironment=ONION_SOURCE_SITE=http://127.0.0.1:9900\n' | sudo tee "/etc/systemd/system/$unit.service.d/check.conf" >/dev/null
done
(cd "$source_dir/onion" && exec python3 -m tests.fixture 9900) &
trap 'kill %1' EXIT
sleep 2

sudo runuser -u onion -- sh -c 'cd /opt/onion/current/onion && python3 -m onion_site full-quality 1'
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
expect /album/smith-rock 200 'Download album'
expect /album/smith-rock/2 200 'rel="prev"'
expect '/search?q=geese' 200 'Snow geese'
expect /zip/smith-rock.zip 200 'PK'
expect /version.txt 200 "$commit"
expect /nothing-here 404 'Page not found'
expect /../data/search.json 404 'Page not found'
expect /m/ 403 '403'
[[ "$(curl -s -o /dev/null -w '%{redirect_url}' "$front/random")" == "$front/album/"* ]]
curl -sI "$front/" | grep -qi "content-security-policy: default-src 'none'"
video="$(curl -s "$front/video/coast-road" | grep -o '/m/[a-z0-9-]*\.mp4' | head -1)"
[[ "$(curl -s -o /dev/null -w '%{http_code}' -H 'Range: bytes=100-199' "$front$video")" == 206 ]]
photo="$(curl -s "$front/album/prague-2026" | grep -o '/album/prague-2026/[0-9a-f]\{24\}' | sed -n 5p)"
full="$(curl -s "$front$photo" | grep -o '/full/[a-z0-9.-]*' | head -1)"
expect "$full" 200 'IHDR'
sudo -u onion touch /var/lib/onion/downloads-off
expect "$full" 503 'Busy right now'
expect /zip/smith-rock.zip 503 'Busy right now'
sudo rm /var/lib/onion/downloads-off
sudo runuser -u onion -- test ! -r /var/lib/tor

mkdir -p "$pictures"
profile="$(mktemp -d)"
printf 'user_pref("javascript.enabled", false);\nuser_pref("ui.systemUsesDarkTheme", 0);\n' > "$profile/user.js"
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
picture video 1280 /video/coast-road
picture search 1280 '/search?q=a'
picture explore 1280 /explore
picture lens 1280 /explore/lenses
picture quiz 1280 /explore/guess-settings
picture stats 1280 /stats
picture apps 1280 /apps
picture app 1280 /apps/truongphoto
picture section 1280 /sections/photo/wildlife
picture about 1280 /about
printf 'user_pref("ui.systemUsesDarkTheme", 1);\nuser_pref("layout.css.prefers-color-scheme.content-override", 0);\n' >> "$profile/user.js"
picture home-dark 1280 /
echo "The server settings, pages, downloads and limits all work."
