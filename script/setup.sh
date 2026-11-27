#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NO_INSTALL=0
for arg in "$@"; do
  case "$arg" in
    --no-install) NO_INSTALL=1 ;;
    --skip-env) : ;;
    *) echo "Usage: bash script/setup.sh [--no-install] [--skip-env]" >&2; exit 1 ;;
  esac
done
if [[ "$NO_INSTALL" -eq 0 ]]; then
  (cd "$ROOT_DIR" && npm ci --ignore-scripts --no-audit --no-fund && npm run package)
fi
if [[ ! -f "$ROOT_DIR/.env" ]]; then
  cp "$ROOT_DIR/.env.example" "$ROOT_DIR/.env"
fi
chmod 600 "$ROOT_DIR/.env"
echo "Edit the private .env locally, then run npm run check."
echo "Discord is disabled. No Python packages, services or scheduled jobs were installed."
