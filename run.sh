#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# run.sh — start the YouTube Automation Agent dashboard (local server).
#
# Usage:
#   ./run.sh            # install dependencies if needed, then start the server
#   ./run.sh --demo     # start in isolated interactive demo sandbox mode
#
# The dashboard listens on 127.0.0.1:3456 by default. Override with PORT / HOST
# in the environment or in .env (see .env.example). Combine with
# ./cloudflare-tunnel.sh in a second terminal to get a temporary public URL.
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

DEMO_FLAG=""
if [ "${1:-}" = "--demo" ]; then
  DEMO_FLAG="--demo"
fi

# Load .env into the environment if it exists (the app also loads it via
# dotenv; exporting here keeps PORT/HOST consistent for this shell).
if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

if [ ! -d node_modules ]; then
  echo "Installing dependencies (first run)…"
  npm install
fi

# Production mode (same as the Docker runtime, which sets NODE_ENV=production).
# This is a plain Express server, so there is no dev-mode "compiling pages"
# step — NODE_ENV=production just tells Express and its dependencies to run
# with production behavior (cached views, terse error pages).
export NODE_ENV=production

if [ -n "$DEMO_FLAG" ]; then
  exec npm run demo
else
  exec npm start
fi
