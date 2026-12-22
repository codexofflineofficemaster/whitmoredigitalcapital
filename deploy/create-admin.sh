#!/usr/bin/env bash
# Prints a private link for setting up a super admin. Use: sudo bash deploy/create-admin.sh you@example.com "Your Name"
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Put sudo in front of the command."; exit 1; }
[ $# = 2 ] || { echo 'Use: sudo bash create-admin.sh you@example.com "Your Name"'; exit 1; }
systemd-run --quiet --pipe --wait --uid=whitmore --gid=whitmore -p EnvironmentFile=/etc/whitmore/env -p WorkingDirectory=/opt/whitmore/app \
  /opt/whitmore/node/bin/node --disable-warning=ExperimentalWarning scripts/create-admin.js "$1" "$2"
