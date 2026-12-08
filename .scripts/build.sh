#!/usr/bin/env bash
# Production build for Content Creation Agent: Next.js web app (+ shared packages).
#
# Usage: ./.scripts/build.sh [--fresh]
#   --fresh   reinstall node_modules from scratch before building
#
# Dependencies are installed with --ignore-scripts: npm 11 on Node 26 runs
# sharp's install check before the platform binaries (@img/sharp-*) are linked,
# which makes the install abort. The prebuilt binaries are installed anyway, so
# sharp works fine afterwards (see the check at the end of this script).
set -Eeuo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

LOG_DIR="$ROOT/.scripts/logs"
STAMP="$ROOT/.scripts/.build-stamp"
mkdir -p "$LOG_DIR"

log() { printf '[build %s] %s\n' "$(date '+%H:%M:%S')" "$*"; }
fail() { log "ERROR: $*"; exit 1; }

fresh=0
for arg in "$@"; do
  case "$arg" in
    --fresh) fresh=1 ;;
    -h|--help) sed -n '2,12p' "$0"; exit 0 ;;
    *) fail "unknown argument: $arg (use --help)" ;;
  esac
done

command -v node >/dev/null 2>&1 || fail "node is required (>= 20)."
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)' \
  || fail "node >= 20 is required (found $(node --version))."
command -v npm >/dev/null 2>&1 || fail "npm is required."

if [[ "$fresh" -eq 1 ]]; then
  log "removing node_modules and .next for a clean build"
  rm -rf node_modules apps/web/.next apps/web/node_modules apps/api/node_modules
fi

# Install when the tree is missing, and also when package.json/package-lock changed
# since the last install — otherwise a newly declared dependency never lands.
needs_install=0
if [[ ! -d "$ROOT/node_modules/next" ]]; then
  needs_install=1
elif { [[ "$ROOT/package.json" -nt "$ROOT/node_modules" ]] || [[ "$ROOT/package-lock.json" -nt "$ROOT/node_modules" ]]; }; then
  needs_install=1
fi

if [[ "$needs_install" -eq 1 ]]; then
  log "installing workspace dependencies"
  npm install --ignore-scripts --no-audit --no-fund || fail "npm install failed"
fi

log "verifying sharp (image pipeline)"
node -e 'require("sharp"); console.log("  sharp ok (libvips " + require("sharp").versions.vips + ")")' \
  || fail "sharp cannot load — run: npm rebuild sharp"

export NEXT_TELEMETRY_DISABLED=1
log "building web app (turbo run build)"
npm run build 2>&1 | tee "$LOG_DIR/build.log"
[[ -f "$ROOT/apps/web/.next/BUILD_ID" ]] || fail "Next.js build output is missing (see $LOG_DIR/build.log)"

date -u '+%Y-%m-%dT%H:%M:%SZ' > "$STAMP"
log "build complete → apps/web/.next (stamp: $STAMP)"
