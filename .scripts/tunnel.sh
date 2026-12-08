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
#   ./.scripts/tunnel.sh --detach     # keep the tunnel alive without this shell
#   ./.scripts/tunnel.sh --stop       # close the detached tunnel
#
# The public https://<name>.trycloudflare.com URL is printed in this terminal.
# It is temporary: it lives as long as the tunnel process, and changes when the
# tunnel is restarted.
set -Eeuo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
LOG_DIR="$ROOT/.scripts/logs"
BIN_DIR="${XDG_CACHE_HOME:-$HOME/.cache}/content-creation-agent/bin"
TARGET_PORT="3000"
URL_FILE="$LOG_DIR/public-url.txt"
TUNNEL_LOG="$LOG_DIR/tunnel.log"
detach=0
stop=0

mkdir -p "$LOG_DIR" "$BIN_DIR"

log() { printf '[tunnel %s] %s\n' "$(date '+%H:%M:%S')" "$*" >&2; }
fail() { log "ERROR: $*"; exit 1; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --port) TARGET_PORT="${2:-}"; [[ -n "$TARGET_PORT" ]] || fail "--port needs a value"; shift 2 ;;
    --detach) detach=1; shift ;;
    --stop) stop=1; shift ;;
    -h|--help) sed -n '2,19p' "$0"; exit 0 ;;
    *) fail "unknown argument: $1 (use --help)" ;;
  esac
done

# shellcheck disable=SC1091
source "$ROOT/.scripts/detach.sh"

if [[ "$stop" -eq 1 ]]; then
  detach_stop cca-tunnel tunnel
  rm -f "$URL_FILE"
  log "tunnel closed"
  exit 0
fi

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

extract_url() {
  # cloudflared announces the quick tunnel inside a box:
  #   |  https://random-words.trycloudflare.com  |
  # Error lines mention https://api.trycloudflare.com, which must not match.
  grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$TUNNEL_LOG" 2>/dev/null \
    | grep -vxE 'https://(api|www|blog|developers|community)\.trycloudflare\.com' \
    | head -1 || true
}

wait_for_url() {
  local pid="${1:-}" public_url=""
  for _ in $(seq 1 90); do
    public_url="$(extract_url)"
    # Only claim success once the public origin actually answers — a published
    # hostname that 502s is not a working link.
    if [[ -n "$public_url" ]] && http_ok "$public_url/health"; then
      printf '%s' "$public_url"
      return 0
    fi
    if [[ -n "$pid" ]] && ! kill -0 "$pid" 2>/dev/null; then return 1; fi
    sleep 1
  done
  return 1
}

publish() {
  printf '%s\n' "$1" > "$URL_FILE"
  printf '\n  PUBLIC URL: %s\n\n' "$1"
}

log "opening a Cloudflare Quick Tunnel to $origin"

if [[ "$detach" -eq 1 ]]; then
  # Quick Tunnel creation occasionally times out upstream; retry rather than
  # leaving the user with a dead link.
  public_url=""
  for attempt in 1 2 3 4 5; do
    [[ "$attempt" -gt 1 ]] && { detach_stop cca-tunnel tunnel; sleep 5; }
    : > "$TUNNEL_LOG"
    how="$(detach_spawn cca-tunnel tunnel bash -c 'log="$1"; shift; exec "$@" >>"$log" 2>&1' \
      bash "$TUNNEL_LOG" "$cloudflared_bin" tunnel --url "$origin" --no-autoupdate)"
    if public_url="$(wait_for_url)"; then break; fi
    public_url=""
    log "attempt $attempt did not produce a working URL (see $TUNNEL_LOG)"
  done
  [[ -n "$public_url" ]] \
    || { tail -n 30 "$TUNNEL_LOG" >&2 || true; fail "could not open a Cloudflare Quick Tunnel"; }

  publish "$public_url"
  printf '  (temporary — keeps running after this shell exits)\n'
  printf '  supervisor: %s\n' "$how"
  printf '  stop:       ./.scripts/tunnel.sh --stop\n\n'
  exit 0
fi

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

public_url="$(wait_for_url "$cfd_pid")" \
  || { cat "$TUNNEL_LOG" >&2; fail "cloudflared exited before publishing a URL (see $TUNNEL_LOG)"; }

publish "$public_url"
printf '  (temporary — changes on every restart; Ctrl-C to stop)\n\n'

tail -n 0 -f "$TUNNEL_LOG" &
tail_pid=$!
wait "$cfd_pid"
