#!/bin/bash
# Installe (ou réinstalle) le serveur de synchro sur le Mac mini : service launchd permanent,
# relancé s'il s'arrête, puis publication sur le tailnet seulement (tailscale serve, port HTTPS 10000).
# Usage : bash serveur/installer.sh [--dry]   (--dry : affiche le plist sans rien installer)
set -euo pipefail
LABEL=fr.potato.food4seasons
DEPOT="$(cd "$(dirname "$0")/.." && pwd)"
# Lien stable de Homebrew, pas le chemin de la version (Cellar/node/X.Y.Z), qui disparaît à chaque mise à jour
NODE=/opt/homebrew/bin/node
[ -x "$NODE" ] || NODE="$(command -v node)"
DONNEES="$HOME/Library/Application Support/Food4Seasons"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
TAILSCALE=/Applications/Tailscale.app/Contents/MacOS/Tailscale
PORT=4318
# Copie quotidienne restaurable depuis le site, dans Proton Drive s'il est là (même dossier que l'Arbre)
PROTON=$(ls -d "$HOME"/Library/CloudStorage/ProtonDrive-*-folder 2>/dev/null | head -1 || true)
COPIE="${PROTON:+$PROTON/Sauvegardes-Food4Seasons}"

CONTENU="<?xml version=\"1.0\" encoding=\"UTF-8\"?>
<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">
<plist version=\"1.0\">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$NODE</string>
    <string>$DEPOT/serveur/serveur.mjs</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>F4S_PORT</key><string>$PORT</string>
    <key>F4S_DONNEES</key><string>$DONNEES</string>
    <key>F4S_COPIE</key><string>$COPIE</string>
    <key>NODE_NO_WARNINGS</key><string>1</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>$DONNEES/serveur.log</string>
  <key>StandardErrorPath</key><string>$DONNEES/serveur.log</string>
</dict>
</plist>"

if [ "${1:-}" = --dry ]; then echo "$CONTENU"; exit 0; fi

mkdir -p "$DONNEES"
echo "$CONTENU" > "$PLIST"
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
"$TAILSCALE" serve --bg --https=10000 "http://127.0.0.1:$PORT"
sleep 2
curl -fsS "http://127.0.0.1:$PORT/sante" && echo
"$TAILSCALE" serve status
