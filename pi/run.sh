#!/usr/bin/env bash
# Holt die Preise auf dem Raspberry Pi und lädt sie zu GitHub hoch.
#   pi/run.sh         -> alle Getränke (morgens)
#   pi/run.sh --new   -> neu eingetragene Getränke (alle 30 Minuten), tagsüber etwa stündlich alle Preise
set -uo pipefail
export PATH="/usr/local/bin:/usr/bin:/bin:$PATH"
cd "$(dirname "$0")/.."
exec 9>/tmp/getraenke-preise.lock
flock -n 9 || { echo "Läuft schon."; exit 0; }

LOGFILE=data/last-run.log
mkdir -p data
git pull -q --rebase --autostash || { echo "git pull fehlgeschlagen"; exit 1; }
cp "$LOGFILE" /tmp/getraenke-log.bak 2>/dev/null || : > /tmp/getraenke-log.bak
exec > >(tee -a "$LOGFILE") 2>&1
echo "=== $(date '+%d.%m.%Y %H:%M') $* ==="
[ package-lock.json -nt node_modules/.stamp ] 2>/dev/null && { PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm ci --silent && touch node_modules/.stamp; }

CHROMIUM_PATH="$(command -v chromium || command -v chromium-browser)" node scripts/update.mjs "$@"; rc=$?
node scripts/notify.mjs; nrc=$?   # Benachrichtigung übers Handy (nur in Home Assistant)
if [ $rc -eq 3 ] && [ $nrc -eq 3 ]; then cp /tmp/getraenke-log.bak "$LOGFILE"; exit 0; fi   # nichts Neues: kein Eintrag, kein Upload

tail -n 1500 "$LOGFILE" > "$LOGFILE.tmp" && mv "$LOGFILE.tmp" "$LOGFILE"
git add data drinks.json
if ! git diff --cached --quiet; then
  git commit -q -m "Preise $(date +%d.%m.%Y) (Pi)"
  for i in 1 2 3; do git pull -q --rebase && git push -q && break; sleep 10; done
  echo "Hochgeladen."
fi
