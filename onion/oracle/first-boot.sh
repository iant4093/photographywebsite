#!/bin/bash
# Oracle runs this when the server first starts. It installs the onion site, tries
# again after a failure or a restart, and writes how it goes to the server's
# serial console, where create-server.sh reads it. Nothing secret is written there.
set -uo pipefail

SELF=/usr/local/sbin/onion-first-boot
SETUP=https://raw.githubusercontent.com/iant4093/photographywebsite/main/onion/system/setup.sh
DONE=/etc/onion/first-boot-done
CONSOLES="${ONION_CONSOLES:-/dev/ttyAMA0 /dev/ttyS0}"
KEYS=/var/lib/tor/photography

tell() {
  local console
  echo "$*"
  for console in $CONSOLES; do
    # Oracle's Arm servers use the first name, others the second.
    [[ -e "$console" ]] && { printf '\nONION-SITE: %s\n' "$*" >> "$console"; } 2>/dev/null
  done
  return 0
}

if [[ "$(readlink -f "$0")" != "$SELF" ]]; then
  install -m 755 "$0" "$SELF"
  cat > /etc/systemd/system/onion-first-boot.service <<UNIT
[Unit]
Description=Install the onion site, and say how it goes on the serial console
Wants=network-online.target
After=network-online.target
StartLimitIntervalSec=0

[Service]
ExecStart=$SELF
Restart=on-failure
RestartSec=60

[Install]
WantedBy=multi-user.target
UNIT
  systemctl daemon-reload
  systemctl enable -q onion-first-boot.service
  exec systemctl start --no-block onion-first-boot.service
fi

if [[ ! -e "$DONE" ]]; then
  tell "Started installing"
  script="$(mktemp)"
  trap 'rm -f -- "${script:?}"' EXIT
  curl -fsSL --retry 10 --retry-all-errors --retry-delay 10 --connect-timeout 20 -o "$script" "${ONION_SETUP_URL:-$SETUP}" \
    || { tell "Couldn't reach GitHub. Trying again in a minute"; exit 1; }
  bash "$script" 2>&1 | while IFS= read -r line; do
    case "$line" in
      "== "*) tell "${line#== }" ;;
      "Setup stopped: "*) tell "$line" ;;
      *) printf '%s\n' "$line" ;;
    esac
  done
  if [[ "${PIPESTATUS[0]}" != 0 ]]; then
    tell "A step failed. Trying again in a minute"
    exit 1
  fi
  touch "$DONE"
fi

address="$(cat "$KEYS/hostname")" || { tell "The onion address is missing"; exit 1; }
tell "Waiting for Tor and the first album pages"
for _ in $(seq 360); do
  status="$(onion status 2>/dev/null)"
  albums="$(sed -n 's/^Pages: \([0-9]*\) albums.*/\1/p' <<< "$status")"
  copied="$(sed -n 's/^Web-size copies: //p' <<< "$status")"
  if [[ "${albums:-0}" != 0 ]] && curl -fsS --max-time 10 http://127.0.0.1:8080/ 2>/dev/null | grep '/album/' > /dev/null \
    && journalctl -b -q -u tor@default -o cat | grep 'Bootstrapped 100%' > /dev/null; then
    # A few times, in case another message lands in the middle of one.
    for _ in 1 2 3; do
      tell "READY http://$address It has $albums albums, and $copied photo and video files are copied so far. The rest arrive by themselves over a few hours."
      sleep "${ONION_REPEAT:-45}"
    done
    exit 0
  fi
  sleep 10
done
tell "The site is installed, but Tor or the first pages aren't ready after an hour"
exit 1
