#!/bin/bash
# Makes the onion site's server in Oracle Cloud and waits until the site answers.
# For Oracle's Cloud Shell, as one line. Safe to run again at any point: it looks
# for the server first, and carries on from whatever is there.
set -euo pipefail

FILES=https://raw.githubusercontent.com/iant4093/photographywebsite/main/onion
NAME=onion-site-1
KEY="$HOME/onion-site-key"
WAIT="${ONION_WAIT:-300}"  # Seconds between tries for a free server.
POLL="${ONION_POLL:-30}"   # Seconds between looks at the new server.

said=""
fail() { said=yes; printf '\nNOT WORKING YET: %s\n' "$*" >&2; exit 1; }
value() { # Like a command's answer, with Oracle's "null" and "None" as nothing. Errors still stop the script.
  local answer
  answer="$("$@" --raw-output)" || return 1
  [[ "$answer" == null || "$answer" == None ]] || printf '%s' "$answer"
}
o() { oci --region "$region" "$@"; }

work="$(mktemp -d)"
# shellcheck disable=SC2317,SC2329  # The trap below runs it.
finish() {
  local status=$?
  rm -rf -- "${work:?}"
  [[ "$status" == 0 || "$status" == 130 || -n "$said" ]] || printf '\nNOT WORKING YET: Oracle gave the error above. Run the line again, and send Claude this output if it repeats.\n' >&2
}
trap finish EXIT

main() {
tenancy="${OCI_TENANCY:-$(grep -m1 '^tenancy' /etc/oci/config 2>/dev/null | cut -d= -f2 | tr -d ' ' || true)}"
[[ -n "$tenancy" ]] || fail "run this in Oracle's Cloud Shell."
region="$(value oci iam region-subscription list --tenancy-id "$tenancy" --query 'data[?"is-home-region"]."region-name" | [0]')"
[[ -n "$region" ]] || fail "Oracle didn't say which region is yours."
curl -fsS --retry 3 --max-time 60 -o "$work/first-boot.sh" "$FILES/oracle/first-boot.sh" \
  || fail "Cloud Shell can't reach GitHub. In the bar above, set Network to Public network, then run the line again."

echo "1/4 Checking your limits and network"
quota="$(value o limits quota list --compartment-id "$tenancy" --name free-only-core --query 'data[0].id')"
[[ -n "$quota" ]] || fail "the free-only limits aren't set. Run this first: bash ~/free-only.sh"
compartment="$(value o iam compartment list --compartment-id "$tenancy" --name onion-site --lifecycle-state ACTIVE --query 'data[0].id')"
[[ -n "$compartment" ]] || fail "the onion-site compartment is missing."
network="$(value o network vcn list --compartment-id "$compartment" --display-name onion-vcn --query 'data[0].id')"
[[ -n "$network" ]] || fail "the onion-vcn network is missing."
subnet="$(value o network subnet list --compartment-id "$compartment" --vcn-id "$network" --query 'data[?!("prohibit-public-ip-on-vnic")].id | [0]')"
[[ -n "$subnet" ]] || fail "the onion-vcn network has no public subnet."
[[ -s "$KEY.pub" ]] || fail "the login key onion-site-key isn't in your Cloud Shell home folder."

disk_limit() { # Keep the 200 GB, either anywhere or only where the server is.
  o limits quota get --quota-id "$quota" --query 'data.statements' > "$work/now.json" 2> "$work/quota.txt" || return 1
  python3 - "$work" "${1:-}" <<'PY' || return 1
import json, sys
folder, place = sys.argv[1], sys.argv[2]
now = json.load(open(f"{folder}/now.json"))
size = "block-storage quota total-storage-gb"
rules = [f"zero {size} in tenancy", f"set {size} to 200 in tenancy where request.ad = '{place}'"] if place else [f"set {size} to 200 in tenancy"]
kept, added = [], False
for rule in now:
    if " ".join(rule.split()).startswith((f"zero {size} ", f"set {size} ")):
        kept += [] if added else rules
        added = True
    else:
        kept.append(rule)
if not added:
    kept += rules
if kept != now:
    json.dump(kept, open(f"{folder}/new.json", "w"))
PY
  [[ -s "$work/new.json" ]] || return 0
  o limits quota update --quota-id "$quota" --statements "file://$work/new.json" --force > /dev/null 2> "$work/quota.txt" || return 1
  rm "$work/new.json"
}

# shellcheck disable=SC2016  # Oracle's own quotes.
find_server() {
  value o compute instance list --compartment-id "$compartment" --display-name "$NAME" \
    --query 'data[?"lifecycle-state"!=`TERMINATED` && "lifecycle-state"!=`TERMINATING`].id | [0]'
}

echo "2/4 Server"
server="$(find_server)"
if [[ -z "$server" ]]; then
  # An older server's place must not stand in the way of a new one.
  disk_limit || { cat "$work/quota.txt" >&2; fail "Oracle refused the disk limit. Nothing was made."; }
  image="$(value o compute image list --compartment-id "$tenancy" --operating-system "Canonical Ubuntu" --operating-system-version 24.04 \
    --shape VM.Standard.A1.Flex --sort-by TIMECREATED --sort-order DESC --query 'data[0].id')"
  [[ -n "$image" ]] || fail "Oracle lists no Ubuntu 24.04 for this server."
  places="$(o iam availability-domain list --compartment-id "$tenancy" --query 'data[].name' | tr -d '[]",')"
fi
while [[ -z "$server" ]]; do
  for place in $places; do
    echo "    Trying $place"
    if made="$(o --no-retry compute instance launch --compartment-id "$compartment" --availability-domain "$place" \
      --display-name "$NAME" --hostname-label "$NAME" --shape VM.Standard.A1.Flex --shape-config '{"ocpus":1,"memoryInGBs":1}' \
      --image-id "$image" --boot-volume-size-in-gbs 200 --subnet-id "$subnet" --assign-public-ip true \
      --ssh-authorized-keys-file "$KEY.pub" --user-data-file "$work/first-boot.sh" --query 'data.id' --raw-output 2> "$work/error.txt")"; then
      server="$made"
      break
    fi
    # A lost answer can still have made one. Look before trying anywhere else.
    sleep "${ONION_SETTLE:-10}"
    server="$(find_server)"
    [[ -z "$server" ]] || break
    if ! grep -qiE 'out of( host)? capacity|TooManyRequests' "$work/error.txt"; then
      cat "$work/error.txt" >&2
      fail "Oracle refused for another reason, shown above. No server was made."
    fi
  done
  [[ -z "$server" ]] || break
  echo "    Oracle has NO FREE SERVER right now. Trying again in $((WAIT / 60)) minutes. You can close this and run the line again later."
  sleep "$WAIT"
done

state="" looked=0
until [[ "$state" == RUNNING ]]; do
  state="$(value o compute instance get --instance-id "$server" --query 'data."lifecycle-state"')"
  case "$state" in
    TERMINAT*) fail "Oracle removed the new server. Run the line again to make another." ;;
    STOPPED) o compute instance action --instance-id "$server" --action START > /dev/null ;;
  esac
  if [[ "$state" != RUNNING ]]; then
    (( ++looked < 60 )) || fail "the server is still $state. Run the line again in a few minutes."
    sleep "${ONION_SETTLE:-10}"
  fi
done
ip="$(value o compute instance list-vnics --instance-id "$server" --query 'data[0]."public-ip"')"
echo "    $NAME is running."

echo "3/4 Keeping your free disk to where the server is"
disk_limit "$(value o compute instance get --instance-id "$server" --query 'data."availability-domain"')" \
  || echo "    Oracle didn't take the tighter rule. The 200 GB limit still holds."

on_pc="ssh -i \$HOME\\Downloads\\onion-site-key ubuntu@$ip"
if [[ -z "$(value o compute instance get --instance-id "$server" --query 'data.metadata.user_data')" ]]; then
  fail "this server was made by the older script, so it can't install the site by itself. On your PC, run:
  $on_pc \"curl -fsSL $FILES/system/setup.sh | sudo bash\""
fi

echo "4/4 The server is installing the site. This takes 10 to 20 minutes."
echo "    You can close this. The same line picks up where it is."
shown=0 quiet=0
for _ in $(seq "${ONION_LOOKS:-120}"); do
  sleep "$POLL"
  capture="$(value o compute console-history capture --instance-id "$server" --query 'data.id' 2> /dev/null)" || continue
  for _ in $(seq 20); do
    state="$(value o compute console-history get --instance-console-history-id "$capture" --query 'data."lifecycle-state"' 2> /dev/null)" || state=""
    [[ "$state" != SUCCEEDED && "$state" != FAILED ]] || break
    sleep "${ONION_SETTLE:-3}"
  done
  o compute console-history get-content --instance-console-history-id "$capture" --length 1048576 --file "$work/console" > /dev/null 2>&1 || : > "$work/console"
  o compute console-history delete --instance-console-history-id "$capture" --force > /dev/null 2>&1 || true
  # Only the site's own lines, without the control characters a boot screen holds.
  tr -cd '\n\40-\176' < "$work/console" | sed -n 's/.*ONION-SITE: //p' | uniq > "$work/lines"
  total="$(wc -l < "$work/lines")"
  (( total >= shown )) || shown=0
  tail -n "+$((shown + 1))" "$work/lines" | grep -v '^READY' | sed 's/^/    /' || true
  shown="$total"
  ready="$(grep '^READY' "$work/lines" | tail -1 || true)"
  if [[ "$ready" =~ ^READY\ (http://[a-z0-9.-]+\.onion)\ (.*)$ ]]; then
    printf '\nWORKING. %s\n\nYour onion address:\n\n  %s\n\nOpen it in Tor Browser, and send Claude the address.\n' "${BASH_REMATCH[2]}" "${BASH_REMATCH[1]}"
    printf 'Back up its secret key from your PC, and keep it private: %s -t sudo onion show-key\n' "$on_pc"
    exit 0
  fi
  (( total > 0 )) && quiet=0 || quiet=$((quiet + 1))
  if (( quiet == 20 )); then
    echo "    Oracle's console shows nothing from the server yet. To look from your PC: $on_pc sudo onion status"
  fi
done
fail "the server hasn't finished. Run the line again to keep looking. If a step above keeps repeating, send Claude this output."
}

# Nothing runs until the whole file has arrived.
main
