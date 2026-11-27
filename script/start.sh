#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ "$#" -gt 1 || ( "$#" -eq 1 && "$1" != "--check" ) ]]; then
  echo "Usage: bash script/start.sh [--check]" >&2
  exit 1
fi
node "$ROOT_DIR/script/run-local.mjs" --check
if [[ "${1:-}" == "--check" ]]; then exit 0; fi
PYTHON_BIN=""
for candidate in python3 python py; do
  if command -v "$candidate" >/dev/null 2>&1; then PYTHON_BIN="$candidate"; break; fi
done
if [[ -z "$PYTHON_BIN" ]]; then echo "Python 3 is needed for scheduling. Use npm run update for one local update." >&2; exit 1; fi
"$PYTHON_BIN" "$ROOT_DIR/scheduler/scheduler.py" generate
echo "Schedule generation finished. Inspect the output for cron availability. Discord is disabled."
