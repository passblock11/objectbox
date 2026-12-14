#!/usr/bin/env bash
# One-time prep: creates .env with fresh secrets, detects your LAN, prepares the storage folder.
set -euo pipefail
cd "$(dirname "$0")"

command -v openssl >/dev/null || { echo "openssl is required"; exit 1; }
command -v docker  >/dev/null || { echo "Docker is required: https://docs.docker.com/engine/install/"; exit 1; }
docker compose version >/dev/null 2>&1 || { echo "Docker Compose v2 is required (the 'docker compose' command)"; exit 1; }

# portable in-place sed (GNU and BSD/macOS)
setenv() { local k="$1" v="$2"; if sed --version >/dev/null 2>&1; then sed -i "s|^$k=.*|$k=$v|" .env; else sed -i '' "s|^$k=.*|$k=$v|" .env; fi; }

if [ ! -f .env ]; then
  cp .env.example .env
  setenv MASTER_KEY "$(openssl rand -hex 32)"
  setenv SETUP_TOKEN "$(openssl rand -hex 12)"
  chmod 600 .env
  # Lock access to the LAN this machine is on (works on Linux; skip silently elsewhere)
  ip4="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
  if [[ "$ip4" =~ ^([0-9]+\.[0-9]+\.[0-9]+)\.[0-9]+$ ]]; then
    setenv ALLOWED_IPS "${BASH_REMATCH[1]}.0/24,127.0.0.1/32"
    echo "Detected LAN ${BASH_REMATCH[1]}.0/24 -> ALLOWED_IPS (edit .env to change)."
  fi
  echo "Created .env with a fresh MASTER_KEY and SETUP_TOKEN."
else
  echo ".env already exists - leaving it alone."
fi

STORAGE=$(grep -E '^STORAGE_PATH=' .env | cut -d= -f2 | cut -d' ' -f1)
STORAGE=${STORAGE:-./storage}
mkdir -p "$STORAGE"
if [ "$(id -u)" -eq 0 ]; then chown -R 1000:1000 "$STORAGE"; else sudo chown -R 1000:1000 "$STORAGE"; fi  # the backend runs as uid 1000
chmod 700 "$STORAGE"

echo
echo "Next:   docker compose up -d --build"
echo "Open:   http://<this-machine-ip>:$(grep -E '^HOST_PORT=' .env | cut -d= -f2 | cut -d' ' -f1)"
echo "First visit asks for your SETUP_TOKEN:  $(grep ^SETUP_TOKEN= .env | cut -d= -f2)"
echo
echo "IMPORTANT: back up MASTER_KEY (in .env) somewhere safe and offline. Without it your files cannot be decrypted."
