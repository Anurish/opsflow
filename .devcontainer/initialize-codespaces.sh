#!/usr/bin/env bash
set -eu
umask 077
# Keep credentials paired with existing persistent volumes across rebuilds.
if [ -f .env ]; then
  chmod 600 .env
  exit 0
fi
: "${CODESPACE_NAME:?Run this setup from GitHub Codespaces}"
: "${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:=app.github.dev}"
cat > .env <<EOF
POSTGRES_PASSWORD=$(openssl rand -hex 24)
SIMULATOR_WEBHOOK_SECRET=$(openssl rand -hex 32)
DEMO_PASSWORD=$(openssl rand -hex 24)
GRAFANA_ADMIN_PASSWORD=$(openssl rand -hex 24)
APP_ORIGIN=https://${CODESPACE_NAME}-3000.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}
COOKIE_SECURE=true
METRICS_ENABLED=false
API_PORT_PUBLISH=4000
WEB_PORT_PUBLISH=3000
MAIL_PORT_PUBLISH=8025
GOOGLE_CLIENT_ID=${GOOGLE_CLIENT_ID:-}
GOOGLE_CLIENT_SECRET=${GOOGLE_CLIENT_SECRET:-}
SMTP_HOST=${SMTP_HOST:-mail}
SMTP_PORT=${SMTP_PORT:-1025}
SMTP_SECURE=${SMTP_SECURE:-false}
SMTP_USER=${SMTP_USER:-}
SMTP_PASSWORD=${SMTP_PASSWORD:-}
MAIL_FROM=${MAIL_FROM:-OpsFlow <workspace@opsflow.local>}
EOF
