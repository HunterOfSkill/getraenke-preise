#!/usr/bin/env bash
# Einrichtung der Getränke-Preis-App auf dem Raspberry Pi.
# Aufruf:  curl -fsSL https://raw.githubusercontent.com/HunterOfSkill/getraenke-preise/main/pi/setup.sh | bash
set -euo pipefail
REPO="HunterOfSkill/getraenke-preise"
DIR="$HOME/getraenke-preise"
KEY="$HOME/.ssh/getraenke_deploy"
say() { printf '\n\033[1;32m▶ %s\033[0m\n' "$*"; }

say "1/6 Pakete installieren (git, Chromium) – dauert ein paar Minuten"
sudo apt-get update -qq
sudo apt-get install -y -qq git curl ca-certificates xz-utils >/dev/null
sudo apt-get install -y -qq chromium >/dev/null 2>&1 || sudo apt-get install -y -qq chromium-browser >/dev/null

say "2/6 Node.js prüfen"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  case "$(uname -m)" in aarch64) ARCH=arm64 ;; armv7l) ARCH=armv7l ;; x86_64) ARCH=x64 ;; *) echo "Unbekannte Architektur $(uname -m)"; exit 1 ;; esac
  VER=$(curl -fsSL https://nodejs.org/dist/index.json | grep -o '"version":"v22[^"]*"' | head -1 | cut -d'"' -f4)
  curl -fsSL "https://nodejs.org/dist/$VER/node-$VER-linux-$ARCH.tar.xz" | sudo tar -xJ -C /usr/local --strip-components=1
fi
echo "Node $(node -v)"

say "3/6 Zugangsschlüssel für GitHub"
mkdir -p ~/.ssh && chmod 700 ~/.ssh
[ -f "$KEY" ] || ssh-keygen -q -t ed25519 -N "" -C "getraenke-pi" -f "$KEY"
grep -q "Host github-getraenke" ~/.ssh/config 2>/dev/null || cat >> ~/.ssh/config <<CFG

Host github-getraenke
  HostName github.com
  User git
  IdentityFile $KEY
  IdentitiesOnly yes
CFG
chmod 600 ~/.ssh/config
ssh-keyscan -q github.com >> ~/.ssh/known_hosts 2>/dev/null
until ssh -o BatchMode=yes -T github-getraenke 2>&1 | grep -q "successfully authenticated"; do
  echo
  echo "Bitte diesen Schlüssel bei GitHub eintragen:"
  echo "  1. Öffne: https://github.com/$REPO/settings/keys/new"
  echo "  2. Title: Raspberry Pi"
  echo "  3. Key: die folgende Zeile komplett kopieren und einfügen:"
  echo
  cat "$KEY.pub"
  echo
  echo "  4. Haken bei »Allow write access« setzen → »Add key«"
  read -rp "Wenn erledigt, hier Enter drücken … " _ </dev/tty
done
echo "Verbindung zu GitHub klappt."

say "4/6 App herunterladen"
if [ -d "$DIR/.git" ]; then git -C "$DIR" pull -q --rebase
else git clone -q "github-getraenke:$REPO.git" "$DIR"; fi
cd "$DIR"
git config user.name "preis-pi"
git config user.email "preis-pi@users.noreply.github.com"
PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm ci --silent && touch node_modules/.stamp

say "5/6 Zeitplan einrichten"
LOG="$HOME/getraenke-preise.log"
( crontab -l 2>/dev/null | grep -v getraenke-preise/pi/run.sh
  echo "23 6 * * * $DIR/pi/run.sh >> $LOG 2>&1"
  echo "*/30 * * * * $DIR/pi/run.sh --new >> $LOG 2>&1"
) | crontab -
echo "Täglich 6:23 Uhr alle Preise, alle 30 Minuten neue Getränke."

say "6/6 Erster Lauf (dauert ca. 5–10 Minuten)"
"$DIR/pi/run.sh" 2>&1 | tee -a "$LOG"

say "Fertig! Protokoll ansehen: tail -50 $LOG"
