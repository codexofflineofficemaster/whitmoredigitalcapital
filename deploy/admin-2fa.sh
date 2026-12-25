#!/usr/bin/env bash
# Turns the admin two-step login off or on. Use: sudo bash deploy/admin-2fa.sh off  (or: on)
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Put sudo in front of the command."; exit 1; }
[ $# = 1 ] && { [ "$1" = off ] || [ "$1" = on ]; } || { echo 'Use: sudo bash admin-2fa.sh off   (or: on)'; exit 1; }
systemd-run --quiet --pipe --wait --uid=whitmore --gid=whitmore -p EnvironmentFile=/etc/whitmore/env -p WorkingDirectory=/opt/whitmore/app \
  /opt/whitmore/node/bin/node --disable-warning=ExperimentalWarning scripts/admin-2fa.js "$1"
