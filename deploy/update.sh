#!/usr/bin/env bash
# Backs up, then installs the newest code. Goes back to the old code if the new one does not start.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Put sudo in front of the command."; exit 1; }
export PATH=/opt/whitmore/node/bin:$PATH
cd /opt/whitmore/app
healthy() { for _ in $(seq 20); do curl -fs http://127.0.0.1:3000/healthz >/dev/null && return 0; sleep 1; done; return 1; }
apply() { npm ci --omit=dev --ignore-scripts --no-audit --no-fund && systemctl restart whitmore && healthy; }
OLD=$(git rev-parse HEAD)
systemctl start whitmore-backup.service
git pull --ff-only
if [ "$(git rev-parse HEAD)" = "$OLD" ]; then echo "Already up to date."; exit 0; fi
if apply; then echo "Updated."; exit 0; fi
echo "The new version did not start. Going back to the old one."
git reset -q --hard "$OLD"
if apply; then echo "The old version is running again."; else echo "The app is not running. See: sudo journalctl -u whitmore -n 50"; fi
exit 1
