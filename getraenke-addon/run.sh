#!/usr/bin/env bash
# Home-Assistant-Add-on: holt die Preise und lädt sie zu GitHub hoch.
set -uo pipefail
opt() { node -e "process.stdout.write(String(require('/data/options.json')['$1'] ?? ''))"; }
REPO="$(opt repo)"; UHRZEIT="$(opt uhrzeit)"
export TZ="${TZ:-Europe/Berlin}"
KEY=/data/ssh/id_ed25519
DIR=/data/repo
SSH_OPTS="-i $KEY -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=/data/ssh/known_hosts -o ConnectTimeout=20"

mkdir -p /data/ssh && chmod 700 /data/ssh
[ -f "$KEY" ] || ssh-keygen -q -t ed25519 -N "" -C "getraenke-homeassistant" -f "$KEY"

# GitHub über Port 22 oder – falls der blockiert ist – über Port 443 erreichen
try_ssh() { ssh $SSH_OPTS -o BatchMode=yes -p "$2" -T "git@$1" 2>&1; }
n=0
while true; do
  for hp in "github.com 22" "ssh.github.com 443"; do
    set -- $hp
    OUT="$(try_ssh "$1" "$2")"
    if echo "$OUT" | grep -q "successfully authenticated"; then GH_HOST=$1; GH_PORT=$2; break 2; fi
    echo "[$(date +%H:%M)] GitHub über $1:$2 → $(echo "$OUT" | tail -1)"
  done
  if [ $((n % 10)) -eq 0 ]; then
    echo "================================================================"
    echo " EINMALIG: Diesen Schlüssel bei GitHub eintragen"
    echo " 1. Öffne https://github.com/$REPO/settings/keys/new"
    echo " 2. Title: Home Assistant"
    echo " 3. Key: die folgende Zeile komplett kopieren und einfügen:"
    echo
    cat "$KEY.pub"
    echo
    echo " 4. Haken bei »Allow write access« → »Add key«"
    echo " Fingerabdruck (muss bei GitHub gleich aussehen): $(ssh-keygen -lf "$KEY.pub" | cut -d' ' -f2)"
    echo "================================================================"
  fi
  n=$((n + 1)); sleep 60
done
export GIT_SSH_COMMAND="ssh $SSH_OPTS -p $GH_PORT"
REMOTE="ssh://git@$GH_HOST:$GH_PORT/$REPO.git"
echo "Verbindung zu GitHub klappt (über $GH_HOST:$GH_PORT)."

if [ ! -d "$DIR/.git" ]; then
  git clone -q "$REMOTE" "$DIR" || { echo "Klonen fehlgeschlagen"; sleep 300; exit 1; }
fi
git -C "$DIR" remote set-url origin "$REMOTE"
git -C "$DIR" config user.name "preis-homeassistant"
git -C "$DIR" config user.email "preis-homeassistant@users.noreply.github.com"
git -C "$DIR" pull -q --rebase --autostash || true

run() { "$DIR/pi/run.sh" "$@"; }
LAST_FILE=/data/last_full_run
echo "Bereit. Volle Aktualisierung täglich um $UHRZEIT Uhr, neue Getränke alle 30 Minuten."
[ -f "$LAST_FILE" ] || { run; date +%F > "$LAST_FILE"; }   # erster Start: sofort alles holen

while true; do
  now=$(date +%H:%M); today=$(date +%F)
  if [[ "$now" > "$UHRZEIT" || "$now" == "$UHRZEIT" ]] && [ "$(cat "$LAST_FILE" 2>/dev/null)" != "$today" ]; then
    run && date +%F > "$LAST_FILE"
  else
    run --new
  fi
  sleep 1800
done
