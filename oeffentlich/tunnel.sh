#!/bin/zsh
# Läuft unter launchd (de.kaan.nevertwice.tunnel): Tunnel zum Server auf Port 4300 auf, neue Adresse in den Worker "nevertwice" eintragen, dann beim Tunnel bleiben.
# Stirbt der Tunnel, startet launchd dieses Skript neu und der Worker bekommt die neue Adresse. Der Link für Handy und NFC bleibt gleich.
# shortcut: Schnelltunnel (trycloudflare), weil der Token keine festen Tunnel anlegen darf; mit Tunnel-Recht auf einen festen umstellen.
LOG=~/Library/Logs/nevertwice/tunnel.log
: > $LOG
/opt/homebrew/bin/cloudflared tunnel --no-autoupdate --url http://localhost:4300 >> $LOG 2>&1 &
CF=$!
for i in {1..60}; do
  U=$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' $LOG | head -1)
  [ -n "$U" ] && break
  sleep 1
done
[ -z "$U" ] && { kill $CF; exit 1; }

# Kopie aus der iCloud-Zugangsdatei, weil launchd iCloud nicht lesen darf.
source ~/.brc/nevertwice-cloudflare.env || echo "Zugangsdatei nicht lesbar" >> $LOG
for versuch in {1..10}; do
  curl -s -X PUT "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/workers/scripts/nevertwice" -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" \
    -F "metadata={\"main_module\":\"weiter.js\",\"compatibility_date\":\"2026-11-01\",\"bindings\":[{\"type\":\"plain_text\",\"name\":\"ZIEL\",\"text\":\"$U\"}],\"keep_bindings\":[\"secret_text\"]};type=application/json" \
    -F "weiter.js=@$HOME/bbh-arbio/oeffentlich/weiter.js;type=application/javascript+module" | tee -a $LOG | grep -q '"success": *true' && { echo "Worker zeigt auf $U" >> $LOG; break; }
  sleep 10
done
wait $CF
