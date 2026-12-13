#!/usr/bin/env bash
# Home-Assistant-Add-on: holt die Preise und lädt sie zu GitHub hoch.
set -uo pipefail
opt() { node -e "process.stdout.write(String(require('/data/options.json')['$1'] ?? ''))"; }
REPO="$(opt repo)"; UHRZEIT="$(opt uhrzeit)"
export TZ="${TZ:-Europe/Berlin}"
KEY=/data/ssh/id_ed25519
DIR=/data/repo
export GIT_SSH_COMMAND="ssh -i $KEY -o ConnectTimeout=20 -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=/data/ssh/known_hosts"

mkdir -p /data/ssh && chmod 700 /data/ssh
[ -f "$KEY" ] || ssh-keygen -q -t ed25519 -N "" -C "getraenke-homeassistant" -f "$KEY"

until ssh -i "$KEY" -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=/data/ssh/known_hosts \
        -o BatchMode=yes -o ConnectTimeout=15 -T git@github.com 2>&1 | grep -q "successfully authenticated"; do
  echo "================================================================"
  echo " EINMALIG: Diesen Schlüssel bei GitHub eintragen"
  echo " 1. Öffne https://github.com/$REPO/settings/keys/new"
  echo " 2. Title: Home Assistant"
  echo " 3. Key: die folgende Zeile komplett kopieren und einfügen:"
  echo
  cat "$KEY.pub"
  echo
  echo " 4. Haken bei »Allow write access« → »Add key«"
  echo " Danach geht es hier innerhalb von 1 Minute automatisch weiter."
  echo "================================================================"
  sleep 60
done
echo "Verbindung zu GitHub klappt."

if [ ! -d "$DIR/.git" ]; then
  git clone -q "git@github.com:$REPO.git" "$DIR" || { echo "Klonen fehlgeschlagen"; sleep 300; exit 1; }
fi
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
