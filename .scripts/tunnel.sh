#!/usr/bin/env bash
# Temporary public link for the Content Creation Agent.
#
# Opens a free Cloudflare Quick Tunnel to the web app on :3000. That single
# origin already serves the UI, the /api proxy and the /health proxy, so no
# extra gateway is needed.
#
# Usage:
#   ./.scripts/tunnel.sh              # tunnel the web app on :3000
#   ./.scripts/tunnel.sh --port 4000  # tunnel another local port directly
#
# The public https://<name>.trycloudflare.com URL is printed in this terminal.
# It is temporary: it lives as long as this process, and changes on restart.
set -Eeuo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
LOG_DIR="$ROOT/.scripts/logs"
BIN_DIR="${XDG_CACHE_HOME:-$HOME/.cache}/content-creation-agent/bin"
TARGET_PORT="3000"
URL_FILE="$LOG_DIR/public-url.txt"
TUNNEL_LOG="$LOG_DIR/tunnel.log"

mkdir -p "$LOG_DIR" "$BIN_DIR"

log() { printf '[tunnel %s] %s\n' "$(date '+%H:%M:%S')" "$*" >&2; }
fail() { log "ERROR: $*"; exit 1; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --port) TARGET_PORT="${2:-}"; [[ -n "$TARGET_PORT" ]] || fail "--port needs a value"; shift 2 ;;
    -h|--help) sed -n '2,17p' "$0"; exit 0 ;;
    *) fail "unknown argument: $1 (use --help)" ;;
  esac
done

http_ok() { curl --silent --fail --max-time 3 --output /dev/null "$1" 2>/dev/null; }

case "$(uname -m)" in
  x86_64|amd64) cf_arch="amd64" ;;
  aarch64|arm64) cf_arch="arm64" ;;
  *) fail "unsupported architecture: $(uname -m)" ;;
esac

ensure_cloudflared() {
  if command -v cloudflared >/dev/null 2>&1; then command -v cloudflared; return; fi
  if [[ -x /tmp/cloudflared ]]; then printf '%s' /tmp/cloudflared; return; fi
  if [[ -x "$BIN_DIR/cloudflared" ]]; then printf '%s' "$BIN_DIR/cloudflared"; return; fi
  log "downloading cloudflared (cached in $BIN_DIR)"
  curl -fsSL "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${cf_arch}" \
    -o "$BIN_DIR/cloudflared" || fail "cloudflared download failed"
  chmod +x "$BIN_DIR/cloudflared"
  printf '%s' "$BIN_DIR/cloudflared"
}

origin="http://127.0.0.1:${TARGET_PORT}"
http_ok "$origin/" || fail "nothing is answering on $origin — start the stack with ./.scripts/run.sh first"

cloudflared_bin="$(ensure_cloudflared)"
: > "$TUNNEL_LOG"
: > "$URL_FILE"

log "opening a Cloudflare Quick Tunnel to $origin"
"$cloudflared_bin" tunnel --url "$origin" --no-autoupdate >> "$TUNNEL_LOG" 2>&1 &
cfd_pid=$!

cleanup() {
  local status=$?
  trap - EXIT INT TERM
  kill "$cfd_pid" 2>/dev/null || true
  [[ -n "${tail_pid:-}" ]] && kill "$tail_pid" 2>/dev/null || true
  exit "$status"
}
trap cleanup EXIT INT TERM

public_url=""
for _ in $(seq 1 60); do
  public_url="$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$TUNNEL_LOG" 2>/dev/null | head -1 || true)"
  [[ -n "$public_url" ]] && break
  if ! kill -0 "$cfd_pid" 2>/dev/null; then
    cat "$TUNNEL_LOG" >&2
    fail "cloudflared exited before publishing a URL"
  fi
  sleep 1
done
[[ -n "$public_url" ]] || fail "no public URL was published (see $TUNNEL_LOG)"

printf '%s\n' "$public_url" > "$URL_FILE"
printf '\n  PUBLIC URL: %s\n\n' "$public_url"
printf '  (temporary — changes on every restart; Ctrl-C to stop)\n\n'

tail -n 0 -f "$TUNNEL_LOG" &
tail_pid=$!
wait "$cfd_pid"
