#!/usr/bin/env bash
# Prints a private link to set a new password for an existing admin. Use: sudo bash deploy/reset-admin.sh you@example.com
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Put sudo in front of the command."; exit 1; }
[ $# = 1 ] || { echo 'Use: sudo bash reset-admin.sh you@example.com'; exit 1; }
systemd-run --quiet --pipe --wait --uid=whitmore --gid=whitmore -p EnvironmentFile=/etc/whitmore/env -p WorkingDirectory=/opt/whitmore/app \
  /opt/whitmore/node/bin/node --disable-warning=ExperimentalWarning scripts/reset-admin.js "$1"
