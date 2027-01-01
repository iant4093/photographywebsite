#!/bin/bash
# Sets up the onion site on a fresh Ubuntu 24.04 server. Safe to run again: it
# updates the server's own settings and never replaces an existing onion key.
set -euo pipefail

REPOSITORY=iant4093/photographywebsite
TOR_KEY=A3C4F0F979CAA22CDBA8F512EE8CBC9E886DDD89
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_SUSPEND=1

say() { printf '\n== %s\n' "$*"; }
fail() { printf '\nSetup stopped: %s\n' "$*" >&2; exit 1; }

apt() { # A new server installs its own updates at first, so this waits for its turn.
  for _ in $(seq 40); do
    dpkg --configure -a && apt-get -o DPkg::Lock::Timeout=300 -o APT::Update::Error-Mode=any "$@" && return 0
    echo "Waiting for the server's other installs, or for the network"
    sleep 15
  done
  fail "couldn't install from Ubuntu or the Tor Project."
}

[[ $EUID -eq 0 ]] || fail "run it with sudo."
# shellcheck source=/dev/null
. /etc/os-release
[[ "$ID" == ubuntu && "$VERSION_ID" == 24.04 ]] || fail "this needs Ubuntu 24.04, and this is $PRETTY_NAME."

work="$(mktemp -d)"
trap 'rm -rf -- "${work:?}"' EXIT

say "Adding 2 GB of swap, because the server has little memory"
if ! swapon --show=NAME --noheadings | grep . > /dev/null; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

say "Installing nginx, ffmpeg and Tor"
apt update -q
apt install -qy ca-certificates curl gnupg python3 nginx ffmpeg unattended-upgrades
if [[ ! -s /usr/share/keyrings/deb.torproject.org-keyring.gpg ]]; then
  curl -fsS --retry 3 -o "$work/tor.asc" "https://deb.torproject.org/torproject.org/$TOR_KEY.asc"
  GNUPGHOME="$work" gpg --batch --quiet --show-keys --with-colons "$work/tor.asc" | grep "^fpr:::::::::$TOR_KEY:" > /dev/null \
    || fail "the Tor Project's signing key isn't the expected one."
  gpg --batch --dearmor < "$work/tor.asc" > /usr/share/keyrings/deb.torproject.org-keyring.gpg
fi
cat > /etc/apt/sources.list.d/tor.sources <<EOF
Types: deb
URIs: https://deb.torproject.org/torproject.org/
Suites: $VERSION_CODENAME
Components: main
Signed-By: /usr/share/keyrings/deb.torproject.org-keyring.gpg
EOF
apt update -q
apt install -qy tor deb.torproject.org-keyring

say "Getting the onion site"
mkdir "$work/source"
if [[ -n "${ONION_SOURCE_DIR:-}" ]]; then
  # The automatic checks test the files they were given, not the live ones.
  cp -R "$ONION_SOURCE_DIR/." "$work/source"
else
  curl -fsSL --retry 3 -o "$work/source.tar.gz" "https://codeload.github.com/$REPOSITORY/tar.gz/refs/heads/main"
  tar -xzf "$work/source.tar.gz" -C "$work/source" --strip-components=1
fi
files="$work/source/onion/system"
[[ -f "$files/nginx.conf" ]] || fail "the onion site isn't on the main branch yet."

say "Installing its settings"
id onion >/dev/null 2>&1 || useradd --system --home-dir /var/lib/onion --shell /usr/sbin/nologin onion
install -d -o onion -g onion -m 755 /var/lib/onion /var/lib/onion/media /var/lib/onion/originals /opt/onion
install -d -m 755 /etc/onion /etc/systemd/journald.conf.d /etc/systemd/system/tor@default.service.d
install -m 755 "$files/onion" /usr/local/sbin/onion
install -m 644 "$files"/onion-*.service "$files"/onion-*.timer /etc/systemd/system/
install -m 644 "$files/tor-limit.conf" /etc/systemd/system/tor@default.service.d/onion.conf
printf '[Journal]\nSystemMaxUse=100M\n' > /etc/systemd/journald.conf.d/onion.conf
cat > /etc/apt/apt.conf.d/52onion <<'EOF'
// Security updates for Ubuntu and Tor, with a restart at night only when one needs it.
Unattended-Upgrade::Origins-Pattern { "origin=TorProject"; };
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "10:30";
Unattended-Upgrade::Remove-Unused-Dependencies "true";
EOF

rm -f /etc/nginx/sites-enabled/default
install -m 644 "$files/nginx.conf" /etc/nginx/conf.d/onion.conf
nginx -t -q

install -m 644 "$files/torrc" "$work/torrc"
if tor --list-modules 2>/dev/null | grep '^pow: yes' > /dev/null; then
  # Visitors solve a small puzzle only while the site is under attack.
  printf 'HiddenServicePoWDefensesEnabled 1\n' >> "$work/torrc"
fi
install -m 644 "$work/torrc" /etc/tor/torrc
tor --defaults-torrc /usr/share/tor/tor-service-defaults-torrc -f /etc/tor/torrc --RunAsDaemon 0 --verify-config >/dev/null \
  || fail "Tor didn't accept its settings."

if [[ "${ONION_SETUP_ONLY_FILES:-}" == yes ]]; then
  say "Settings are in place"
  exit 0
fi

systemctl daemon-reload
systemctl restart systemd-journald
systemctl enable -q nginx tor

if [[ ! -e /opt/onion/current ]]; then
  say "Installing the newest version that passed its checks"
  cp -R "$work/source" "$work/first"
  chown -R onion:onion "$work/first"
  chmod 755 "$work"
  (cd "$work/first/onion" && runuser -u onion -- python3 -m onion_site first-install)
  [[ -e /opt/onion/current ]] || fail "no version has passed its checks yet. Try again in a few minutes."
fi
(cd /opt/onion/current/onion && runuser -u onion -- env PYTHONDONTWRITEBYTECODE=1 python3 -m onion_site system-mark) > /etc/onion/system-files

say "Starting everything"
systemctl enable -q --now onion-web.service onion-sync.timer onion-update.timer onion-traffic.timer
systemctl restart nginx onion-web tor@default
systemctl start onion-traffic.service
systemctl start --no-block onion-sync.service
for _ in $(seq 30); do
  [[ -s /var/lib/tor/photography/hostname ]] && break
  sleep 1
done
[[ -s /var/lib/tor/photography/hostname ]] || fail "Tor didn't make an address. Look with: sudo onion logs"

cat <<EOF

Your onion address:

  http://$(cat /var/lib/tor/photography/hostname)

The first copy of your photos has started and takes a while.
  See how it's going:          sudo onion status
  Back up the secret key now:  sudo onion show-key
EOF
