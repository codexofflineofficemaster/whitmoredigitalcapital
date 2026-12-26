#!/usr/bin/env bash
# Brings back the database from an off-site backup. Use: sudo bash deploy/restore-offsite.sh
# Nothing is replaced until the copy has been downloaded, opened and checked.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Put sudo in front of the command."; exit 1; }
DATA=/var/lib/whitmore
NEW=$DATA/restored.db
KEEP=/root/whitmore-before-restore-$(date -u +%Y%m%dT%H%M%SZ)
rm -f "$NEW" "$NEW.wdc"
runuser -u whitmore -- /opt/whitmore/node/bin/node --disable-warning=ExperimentalWarning /opt/whitmore/app/scripts/offsite-restore.js "$NEW"
read -r -p "Replace the database on this server with this copy? Type yes: " SURE
[ "$SURE" = yes ] || { rm -f "$NEW"; echo "Nothing was changed."; exit 1; }
systemctl stop whitmore
mkdir -m 700 "$KEEP"
for f in "$DATA"/whitmore.db*; do [ -e "$f" ] && mv "$f" "$KEEP/"; done
mv "$NEW" "$DATA/whitmore.db"
systemctl start whitmore
for _ in $(seq 20); do curl -fs http://127.0.0.1:3000/healthz >/dev/null && { echo "Restored. The website is running. The old database is in $KEEP."; exit 0; }; sleep 1; done
echo "Restored, but the website did not start. See: sudo journalctl -u whitmore -n 50. The old database is in $KEEP."
exit 1
