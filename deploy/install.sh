#!/usr/bin/env bash
# Installs Whitmore on a fresh Ubuntu 24.04+ or Debian 12+ server. Safe to run again.
# Use: sudo bash deploy/install.sh whitmoredigitalcapital.com
set -euo pipefail
NODE_VERSION=22.24.0
APP=/opt/whitmore/app
DOMAIN=${1:-whitmoredigitalcapital.com}

stop() { echo; echo "STOPPED: $1" >&2; exit 1; }
step() { echo; echo "== $1"; }

[ "$(id -u)" = 0 ] || stop "Put sudo in front of the command."
[[ $DOMAIN =~ ^[a-z0-9.-]+\.[a-z]{2,}$ ]] || stop "'$DOMAIN' is not a valid domain name."
. /etc/os-release
case "$ID" in
  ubuntu) [ "${VERSION_ID%%.*}" -ge 24 ] || stop "This needs Ubuntu 24.04 or newer. This server has $PRETTY_NAME." ;;
  debian) [ "${VERSION_ID%%.*}" -ge 12 ] || stop "This needs Debian 12 or newer. This server has $PRETTY_NAME." ;;
  *) stop "This needs Ubuntu or Debian. This server has $PRETTY_NAME." ;;
esac
[ -f "$APP/package-lock.json" ] || stop "The code is not in $APP. Follow deploy/README.md from step 3."
command -v ss >/dev/null || { apt-get update -q; apt-get install -yq iproute2; }
if ss -Hltnp '( sport = :80 or sport = :443 )' | grep -qv caddy; then
  stop "Another website or web server is already using this server. Nothing was changed. Use an empty server, or ask for help."
fi

step "Installing system packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -yq caddy ufw curl xz-utils ca-certificates unattended-upgrades

step "Installing Node $NODE_VERSION"
if [ "$(/opt/whitmore/node/bin/node -v 2>/dev/null || true)" != "v$NODE_VERSION" ]; then
  case "$(uname -m)" in x86_64) ARCH=x64 ;; aarch64) ARCH=arm64 ;; *) stop "Unsupported processor $(uname -m)." ;; esac
  FILE=node-v$NODE_VERSION-linux-$ARCH.tar.xz
  TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
  curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/$FILE" -o "$TMP/$FILE"
  curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/SHASUMS256.txt" -o "$TMP/sums"
  (cd "$TMP" && grep " $FILE\$" sums | sha256sum -c -) || stop "The Node download was damaged."
  rm -rf /opt/whitmore/node && mkdir -p /opt/whitmore/node
  tar -xJf "$TMP/$FILE" -C /opt/whitmore/node --strip-components=1
fi
export PATH=/opt/whitmore/node/bin:$PATH

step "Installing the app"
id whitmore >/dev/null 2>&1 || useradd --system --home-dir /var/lib/whitmore --shell /usr/sbin/nologin whitmore
(cd "$APP" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund)
install -d -o whitmore -g whitmore -m 700 /var/lib/whitmore /var/backups/whitmore

step "Creating the secrets file"
install -d -m 755 /etc/whitmore
if [ ! -f /etc/whitmore/env ]; then
  umask 077
  cat > /etc/whitmore/env <<ENV
NODE_ENV=production
HOST=127.0.0.1
PORT=3000
SITE_URL=https://$DOMAIN
DATA_DIR=/var/lib/whitmore
TRUST_PROXY=1
APP_SECRET=$(head -c 48 /dev/urandom | base64 -w0)
ENV
  umask 022
else
  echo "Kept the existing one."
  grep -qx "SITE_URL=https://$DOMAIN" /etc/whitmore/env || stop "/etc/whitmore/env is set up for a different domain."
fi

step "Setting up the services"
install -m 644 "$APP"/deploy/whitmore.service "$APP"/deploy/whitmore-backup.service "$APP"/deploy/whitmore-backup.timer /etc/systemd/system/
sed "s/__DOMAIN__/$DOMAIN/g" "$APP/deploy/Caddyfile" > /etc/caddy/Caddyfile
systemctl daemon-reload
systemctl enable -q whitmore whitmore-backup.timer caddy
systemctl restart whitmore whitmore-backup.timer
systemctl reload-or-restart caddy

step "Turning on the firewall"
# Keep every port that remote login uses now, so this cannot lock anyone out.
for p in $( (sshd -T 2>/dev/null || true) | awk '$1=="port"{print $2}') ${SSH_CONNECTION:+$(echo "$SSH_CONNECTION" | awk '{print $4}')} 22; do ufw allow "$p/tcp" >/dev/null; done
ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null

step "Checking"
for _ in $(seq 20); do curl -fs http://127.0.0.1:3000/healthz >/dev/null && OK=1 && break; sleep 1; done
[ "${OK:-}" = 1 ] || stop "The app did not start. See why with: sudo journalctl -u whitmore -n 50"
echo "The app is running on this server."
if curl -fs --max-time 40 "https://$DOMAIN/healthz" >/dev/null; then echo "https://$DOMAIN is live."
else echo "https://$DOMAIN is not reachable yet. Check the domain record and that your hosting company allows ports 80 and 443. The security certificate is then added by itself."; fi
echo
echo "Next: sudo bash $APP/deploy/create-admin.sh you@example.com \"Your Name\""
