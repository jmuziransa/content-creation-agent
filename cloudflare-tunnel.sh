#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# cloudflare-tunnel.sh — temporary public URL for the local dashboard.
#
# Uses Cloudflare's free temporary (quick) tunnel: no account, no token, no
# config file. Every restart generates a brand-new random trycloudflare.com
# URL, which is valid for as long as this script keeps running.
#
# Usage (run this in a second terminal while the server is up via ./run.sh):
#   ./cloudflare-tunnel.sh                 # auto-detects the port (PORT env,
#                                         # .env, then falls back to 3456)
#   ./cloudflare-tunnel.sh --port 8080     # tunnel a specific local port
#   ./cloudflare-tunnel.sh --install       # install cloudflared if missing
#   ./cloudflare-tunnel.sh --help
#
# Requirements: cloudflared (https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)
# This script does NOT modify the application; it only forwards traffic to
# the already-running local server.
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEFAULT_PORT=3456
PORT=""
AUTO_INSTALL=0
TUNNEL_PID=""

# ── helpers ──────────────────────────────────────────────────────────────────
bold()  { printf '\033[1m%s\033[0m\n' "$*"; }
dim()   { printf '\033[2m%s\033[0m\n' "$*"; }
green() { printf '\033[1;32m%s\033[0m\n' "$*"; }
red()   { printf '\033[1;31m%s\033[0m\n' "$*"; }

usage() {
  cat <<EOF
cloudflare-tunnel.sh — expose the local YouTube Automation Agent dashboard
through a free, temporary public Cloudflare URL (no account required).

Usage:
  ./cloudflare-tunnel.sh [--port PORT] [--install] [--help]

Options:
  --port, -p PORT   Local port to expose (default: \$PORT, then PORT in .env,
                    then 3456).
  --install         Install cloudflared automatically if it is not found
                    (brew on macOS, apt/direct-binary on Linux).
  --help, -h        Show this help.

Notes:
  * The public URL is temporary and regenerates every time the script runs.
  * Stop the tunnel with Ctrl+C; the URL stops working immediately after.
  * The first request to the URL can take a few seconds to wake the tunnel.
EOF
}

# ── parse arguments ──────────────────────────────────────────────────────────
while [ $# -gt 0 ]; do
  case "$1" in
    --port|-p)
      [ "${2:-}" != "" ] || { red "Error: --port needs a value."; exit 1; }
      PORT="$2"; shift 2 ;;
    --port=*)
      PORT="${1#*=}"; shift ;;
    --install) AUTO_INSTALL=1; shift ;;
    --help|-h) usage; exit 0 ;;
    *) red "Unknown option: $1"; usage; exit 1 ;;
  esac
done

# ── resolve the local port ───────────────────────────────────────────────────
if [ -z "$PORT" ]; then
  PORT="${PORT:-}"
  if [ -z "$PORT" ] && [ -f "$SCRIPT_DIR/.env" ]; then
    PORT="$(grep -E '^[[:space:]]*PORT=' "$SCRIPT_DIR/.env" | tail -n1 | cut -d= -f2 | tr -d '[:space:]"'"'"'')"
  fi
  if [ -z "$PORT" ]; then PORT="$DEFAULT_PORT"; fi
fi
case "$PORT" in
  ''|*[!0-9]*) red "Error: port must be a number (got '$PORT')."; exit 1 ;;
esac

LOCAL_URL="http://127.0.0.1:${PORT}"

# ── make sure the server is actually running ──────────────────────────────────
if command -v curl >/dev/null 2>&1 && curl -fsS --max-time 3 "$LOCAL_URL/health" >/dev/null 2>&1; then
  green "Local server detected at $LOCAL_URL (health check passed)."
elif command -v curl >/dev/null 2>&1 && curl -fsS --max-time 3 "$LOCAL_URL" >/dev/null 2>&1; then
  green "Local server detected at $LOCAL_URL."
else
  echo ""
  red "Warning: nothing seems to be listening on $LOCAL_URL."
  echo "  Start the app first, e.g.:  ./run.sh"
  echo "  Or point this script at another port:  ./cloudflare-tunnel.sh --port <PORT>"
  echo "  Continuing anyway — the tunnel will show an error page until the server is up."
fi

# ── locate (or install) cloudflared ───────────────────────────────────────────
find_cloudflared() {
  if command -v cloudflared >/dev/null 2>&1; then command -v cloudflared; return 0; fi
  local candidate
  for candidate in /usr/local/bin/cloudflared /opt/homebrew/bin/cloudflared \
                   "$HOME/.cloudflared/cloudflared" "$SCRIPT_DIR/bin/cloudflared"; do
    if [ -x "$candidate" ]; then echo "$candidate"; return 0; fi
  done
  return 1
}

install_cloudflared() {
  echo ""
  bold "cloudflared was not found — installing it now (--install)."
  case "$(uname -s)" in
    Darwin)
      if command -v brew >/dev/null 2>&1; then
        brew install cloudflared
      else
        red "Homebrew is not installed. Install cloudflared from:"
        echo "  https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/"
        exit 1
      fi
      ;;
    Linux)
      ARCH="$(uname -m)"
      case "$ARCH" in
        x86_64)  DL_ARCH="amd64" ;;
        aarch64|arm64) DL_ARCH="arm64" ;;
        *) red "Unsupported architecture: $ARCH"; exit 1 ;;
      esac
      DOWNLOAD_DIR="$SCRIPT_DIR/bin"
      mkdir -p "$DOWNLOAD_DIR"
      DL_URL="https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${DL_ARCH}"
      echo "Downloading $DL_URL ..."
      if command -v curl >/dev/null 2>&1; then
        curl -fL --retry 3 -o "$DOWNLOAD_DIR/cloudflared" "$DL_URL"
      else
        wget -O "$DOWNLOAD_DIR/cloudflared" "$DL_URL"
      fi
      chmod +x "$DOWNLOAD_DIR/cloudflared"
      ;;
    *)
      red "Unsupported OS: $(uname -s). Install cloudflared manually:"
      echo "  https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/"
      exit 1
      ;;
  esac
}

CLOUDFLARED="$(find_cloudflared || true)"
if [ -z "$CLOUDFLARED" ]; then
  if [ "$AUTO_INSTALL" -eq 1 ]; then
    install_cloudflared
    CLOUDFLARED="$(find_cloudflared)" || { red "Installation finished but cloudflared still not found."; exit 1; }
  else
    echo ""
    red "Error: cloudflared is not installed."
    echo ""
    bold "Install it with one of:"
    echo "  macOS:   brew install cloudflared"
    echo "  Debian: curl -L --output cloudflared.deb https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb"
    echo "           sudo dpkg -i cloudflared.deb"
    echo "  Any OS:  https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/"
    echo ""
    echo "Or let this script install it for you:  ./cloudflare-tunnel.sh --install"
    exit 1
  fi
fi

# ── cleanup on exit (Ctrl+C or script exit) ───────────────────────────────────
cleanup() {
  if [ -n "$TUNNEL_PID" ] && kill -0 "$TUNNEL_PID" 2>/dev/null; then
    kill "$TUNNEL_PID" 2>/dev/null || true
    wait "$TUNNEL_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

# ── start the temporary (quick) tunnel ───────────────────────────────────────
echo ""
bold "Starting Cloudflare temporary tunnel to $LOCAL_URL …"
LOG_FILE="$(mktemp -t cloudflared-tunnel-XXXXXX.log)"
"$CLOUDFLARED" tunnel --no-autoupdate --url "$LOCAL_URL" >"$LOG_FILE" 2>&1 &
TUNNEL_PID=$!

PUBLIC_URL=""
WAITED=0
while [ "$WAITED" -lt 60 ]; do
  if ! kill -0 "$TUNNEL_PID" 2>/dev/null; then
    echo ""
    red "cloudflared exited unexpectedly. Its last output was:"
    tail -n 20 "$LOG_FILE" || true
    exit 1
  fi
  PUBLIC_URL="$(grep -Eo 'https://[a-zA-Z0-9-]+\.trycloudflare\.com' "$LOG_FILE" | head -n1 || true)"
  [ -n "$PUBLIC_URL" ] && break
  sleep 1
  WAITED=$((WAITED + 1))
done

if [ -z "$PUBLIC_URL" ]; then
  echo ""
  red "Could not find the public URL in cloudflared output within 60s."
  echo "Last output:"
  tail -n 20 "$LOG_FILE" || true
  exit 1
fi

# ── print the URL, big and unmissable ─────────────────────────────────────────
URL_LINE="  $PUBLIC_URL  "
LINE="$(printf '%*s' "${#URL_LINE}" '' | tr ' ' '═')"
echo ""
echo ""
printf '\033[1;32m╔%s╗\033[0m\n' "$LINE"
printf '\033[1;32m║%s║\033[0m\n' "$URL_LINE"
printf '\033[1;32m╚%s╝\033[0m\n' "$LINE"
echo ""
bold "  Your temporary public Cloudflare URL (copy it):"
echo ""
echo "      $PUBLIC_URL"
echo ""
dim "  * The dashboard is now reachable from anywhere at this URL."
dim "  * The URL is TEMPORARY — a new random one is generated every restart."
dim "  * It stays live only while this script runs. Stop it with Ctrl+C."
echo ""

# Give the tunnel a moment to finish registering the route, then show logs.
sleep 1
bold "Tunnel is live. Streaming cloudflared logs (Ctrl+C to stop)…"
tail -f "$LOG_FILE"
