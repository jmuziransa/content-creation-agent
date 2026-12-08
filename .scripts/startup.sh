#!/usr/bin/env bash
# One-command startup: prerequisites → .env bootstrap → build (if needed) → serve.
#
# Usage: ./.scripts/startup.sh [--detach] [--restart] [--seed] [--tunnel]
#   --detach   keep the stack running after this terminal/agent session ends
#   --tunnel   also open the public Cloudflare link (needs --detach)
#   (other flags are passed straight to run.sh)
set -Eeuo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

with_tunnel=0
pass_args=()
for arg in "$@"; do
  case "$arg" in
    --tunnel) with_tunnel=1 ;;
    *) pass_args+=("$arg") ;;
  esac
done

log() { printf '[startup %s] %s\n' "$(date '+%H:%M:%S')" "$*"; }
fail() { log "ERROR: $*"; exit 1; }

# ── prerequisites ──────────────────────────────────────────────────────────
for tool in node npm curl openssl; do
  command -v "$tool" >/dev/null 2>&1 || fail "$tool is required but was not found on PATH."
done
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)' \
  || fail "node >= 20 is required (found $(node --version))."

if command -v ffmpeg >/dev/null 2>&1; then
  log "ffmpeg: $(ffmpeg -version 2>/dev/null | head -1 | cut -d' ' -f1-3)"
else
  log "WARNING: ffmpeg not found — video rendering will fail (install it with your OS package manager)."
fi
if [[ -x "$ROOT/.venv/bin/edge-tts" ]]; then
  log "edge-tts: $("$ROOT/.venv/bin/edge-tts" --version 2>&1 | head -1) (project .venv)"
elif command -v edge-tts >/dev/null 2>&1; then
  log "edge-tts: $(edge-tts --version 2>&1 | head -1)"
else
  log "WARNING: edge-tts not found — narration will fail."
  log "         Create the project venv: python3 -m venv .venv && .venv/bin/pip install edge-tts"
fi
# Clip Studio needs yt-dlp to pull YouTube video + subtitles.
if command -v yt-dlp >/dev/null 2>&1; then
  log "yt-dlp: $(yt-dlp --version 2>&1 | head -1)"
else
  log "WARNING: yt-dlp not found — Clip Studio imports will fail."
  log "         pip install -U yt-dlp"
fi

# ── .env bootstrap (never overwrite an existing file) ──────────────────────
if [[ ! -f "$ROOT/.env" ]]; then
  cp "$ROOT/.env.example" "$ROOT/.env"
  log "created .env from .env.example"
fi
if ! grep -qE '^APP_ENCRYPTION_KEY=.+' "$ROOT/.env"; then
  key="$(openssl rand -base64 32)"
  if grep -qE '^APP_ENCRYPTION_KEY=' "$ROOT/.env"; then
    # portable in-place edit (no GNU-only `sed -i` variants)
    tmp="$(mktemp)"; awk -v k="$key" '/^APP_ENCRYPTION_KEY=/ { print "APP_ENCRYPTION_KEY=" k; next } { print }' "$ROOT/.env" > "$tmp"
    cat "$tmp" > "$ROOT/.env"; rm -f "$tmp"
  else
    printf '\nAPP_ENCRYPTION_KEY=%s\n' "$key" >> "$ROOT/.env"
  fi
  log "generated a fresh APP_ENCRYPTION_KEY in .env"
fi

# ── build when missing or stale ────────────────────────────────────────────
stamp="$ROOT/.scripts/.build-stamp"
if [[ ! -f "$stamp" || ! -f "$ROOT/apps/web/.next/BUILD_ID" ]]; then
  log "no build found — building now (first run takes a few minutes)"
  bash "$ROOT/.scripts/build.sh"
elif [[ -n "$(find "$ROOT/apps/web/app" "$ROOT/apps/web/components" "$ROOT/packages" \
            -type f -newer "$stamp" -print -quit 2>/dev/null)" ]]; then
  log "sources changed since the last build — rebuilding"
  bash "$ROOT/.scripts/build.sh"
else
  log "reusing the existing build ($stamp)"
fi

if [[ "$with_tunnel" -eq 1 && " ${pass_args[*]-} " != *" --detach "* ]]; then
  log "ERROR: --tunnel needs --detach (a foreground stack would never reach the tunnel step)"
  exit 1
fi

bash "$ROOT/.scripts/run.sh" "${pass_args[@]-}"

if [[ "$with_tunnel" -eq 1 ]]; then
  exec bash "$ROOT/.scripts/tunnel.sh" --detach
fi
