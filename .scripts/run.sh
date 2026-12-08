#!/usr/bin/env bash
# Run the Content Creation Agent production stack on the host.
#
#   :3000  web app (Next.js production server) + /api + /health proxy
#   :4000  Express API (internal — reached through the web app)
#   :5433  embedded Postgres (PGlite, wire-compatible; data in ./.data/pglite)
#
# Requires a build: ./.scripts/build.sh (or use ./.scripts/startup.sh).
# Logs and pid files live in ./.scripts/logs/.
#
# Usage: ./.scripts/run.sh [--seed] [--restart] [--detach]
#   --seed     load the demo data even if the database already has users
#   --restart  stop anything this script started earlier, then start fresh
#   --detach   run the stack outside this process tree (systemd user unit, or
#              setsid as a fallback) so it survives closing the terminal, the
#              editor or the agent session that launched it
#   --status   show what is running and on which ports
#   --stop     stop the stack (detached supervisor and every service)
set -Eeuo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

LOG_DIR="$ROOT/.scripts/logs"
mkdir -p "$LOG_DIR"

log() { printf '[run %s] %s\n' "$(date '+%H:%M:%S')" "$*"; }
fail() { log "ERROR: $*"; exit 1; }

seed_force=0
restart=0
detach=0
stop=0
status=0
for arg in "$@"; do
  case "$arg" in
    --seed) seed_force=1 ;;
    --restart) restart=1 ;;
    --detach) detach=1 ;;
    --stop) stop=1 ;;
    --status) status=1 ;;
    -h|--help) sed -n '2,18p' "$0"; exit 0 ;;
    *) fail "unknown argument: $arg (use --help)" ;;
  esac
done

# ── environment ────────────────────────────────────────────────────────────
if [[ -f "$ROOT/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT/.env"
  set +a
fi

export NODE_ENV=production
export NEXT_TELEMETRY_DISABLED=1
export DATABASE_URL="${DATABASE_URL:-postgres://postgres:postgres@localhost:5433/postgres}"
export DATABASE_POOL_MAX="${DATABASE_POOL_MAX:-4}"
export API_PORT="${API_PORT:-4000}"
export WEB_PORT="${WEB_PORT:-3000}"
export DATA_DIR="${DATA_DIR:-$ROOT/data}"
# A relative DATA_DIR from .env would otherwise resolve against each service's
# cwd — pin every process to the same absolute directory.
case "$DATA_DIR" in
  /*) ;;
  *) DATA_DIR="$ROOT/${DATA_DIR#./}" ;;
esac
export DATA_DIR

# Narration needs the edge-tts CLI; prefer the project venv when it exists.
[[ -x "$ROOT/.venv/bin/edge-tts" ]] && export PATH="$ROOT/.venv/bin:$PATH"

[[ -n "${APP_ENCRYPTION_KEY:-}" ]] \
  || fail "APP_ENCRYPTION_KEY is not set — run ./.scripts/startup.sh to bootstrap .env"
[[ -f "$ROOT/apps/web/.next/BUILD_ID" ]] \
  || fail "no production build found — run ./.scripts/build.sh first"

mkdir -p "$DATA_DIR" "$DATA_DIR/media"

pids=()
cleanup() {
  local status=$? pid
  trap - EXIT INT TERM
  [[ -n "${tail_pid:-}" ]] && kill "$tail_pid" 2>/dev/null || true
  for pid in "${pids[@]:-}"; do
    [[ -n "${pid:-}" ]] && kill "$pid" 2>/dev/null || true
  done
  for _ in $(seq 1 15); do
    local alive=0
    for pid in "${pids[@]:-}"; do
      [[ -n "${pid:-}" ]] && kill -0 "$pid" 2>/dev/null && alive=1
    done
    [[ "$alive" -eq 0 ]] && break
    sleep 0.2
  done
  for pid in "${pids[@]:-}"; do
    [[ -n "${pid:-}" ]] && kill -9 "$pid" 2>/dev/null || true
  done
  for name in db api web; do rm -f "$LOG_DIR/$name.pid"; done
  exit "$status"
}
trap cleanup EXIT INT TERM

http_ok() { curl --silent --fail --max-time 3 --output /dev/null "$1" 2>/dev/null; }

pid_alive() {
  local file="$LOG_DIR/$1.pid" pid
  pid="$(cat "$file" 2>/dev/null || true)"
  [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null && printf '%s' "$pid" && return 0
  rm -f "$file"
  return 1
}

port_busy() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

stop_pidfile() {
  local name="$1" pid
  if pid="$(pid_alive "$name")"; then
    log "stopping previous $name (pid $pid)"
    kill "$pid" 2>/dev/null || true
    for _ in $(seq 1 20); do kill -0 "$pid" 2>/dev/null || break; sleep 0.25; done
    kill -9 "$pid" 2>/dev/null || true
  fi
  rm -f "$LOG_DIR/$name.pid"
}

if [[ "$stop" -eq 1 ]]; then
  trap - EXIT INT TERM
  # shellcheck disable=SC1091
  source "$ROOT/.scripts/detach.sh"
  detach_stop cca-stack stack
  for name in web api db; do stop_pidfile "$name"; done
  log "stack stopped"
  exit 0
fi

if [[ "$status" -eq 1 ]]; then
  trap - EXIT INT TERM
  for name in db api web; do
    if pid="$(pid_alive "$name")"; then
      printf '  %-4s running  pid %s  %s\n' "$name" "$pid" "$(ps -o args= -p "$pid" 2>/dev/null | cut -c1-60)"
    else
      printf '  %-4s stopped\n' "$name"
    fi
  done
  command -v systemctl >/dev/null 2>&1 \
    && systemctl --user is-active cca-stack >/dev/null 2>&1 \
    && printf '  supervisor: systemd user unit cca-stack (active)\n' \
    || printf '  supervisor: not a systemd unit (foreground or setsid)\n'
  exit 0
fi

# ── detached mode ──────────────────────────────────────────────────────────
# Re-exec outside the caller's process tree, then wait until the stack answers
# so the caller still gets a usable result instead of a background pid.
if [[ "$detach" -eq 1 && -z "${CC_AGENT_DETACHED:-}" ]]; then
  trap - EXIT INT TERM
  # shellcheck disable=SC1091
  source "$ROOT/.scripts/detach.sh"

  forward=(--restart)
  [[ "$seed_force" -eq 1 ]] && forward+=(--seed)

  how="$(detach_spawn cca-stack stack env CC_AGENT_DETACHED=1 CC_AGENT_NO_TAIL=1 \
    "$ROOT/.scripts/run.sh" "${forward[@]}")"
  log "stack started detached ($how) — it outlives this terminal and agent session"

  ready=0
  for _ in $(seq 1 180); do
    if http_ok "http://127.0.0.1:${API_PORT}/health" && http_ok "http://127.0.0.1:${WEB_PORT}/"; then
      ready=1
      break
    fi
    sleep 1
  done
  if [[ "$ready" -ne 1 ]]; then
    log "ERROR: the detached stack never became healthy — last output:"
    tail -n 40 "$LOG_DIR/stack.out" 2>/dev/null || true
    exit 1
  fi

  cat <<EOF

  Content Creation Agent is running (detached)

    http://localhost:${WEB_PORT}          web app (also proxies /api and /health)
    http://127.0.0.1:${API_PORT}/health   API health (internal)
    postgres://localhost:5433            embedded Postgres (PGlite)

    supervisor:  $how
    logs:        ./.scripts/logs/{stack.out,db.log,api.log,web.log}
    status:      ./.scripts/run.sh --status
    stop:        ./.scripts/run.sh --stop

  Public link:  ./.scripts/tunnel.sh --detach

EOF
  exit 0
fi

if [[ "$restart" -eq 1 ]]; then
  for name in web api db; do stop_pidfile "$name"; done
  sleep 1
fi

start_process() {
  local name="$1" dir="$2"
  shift 2
  log "starting $name → $LOG_DIR/$name.log"
  # exec so the recorded pid *is* the service (no wrapper shell to orphan it)
  ( cd "$dir" && exec "$@" ) >> "$LOG_DIR/$name.log" 2>&1 &
  echo "$!" > "$LOG_DIR/$name.pid"
  pids+=("$!")
}

wait_for() {
  local url="$1" label="$2" tries="${3:-60}"
  for _ in $(seq 1 "$tries"); do
    http_ok "$url" && { log "$label is up ($url)"; return 0; }
    sleep 1
  done
  return 1
}

# ── database (embedded Postgres) ───────────────────────────────────────────
if pid="$(pid_alive db)"; then
  log "reusing embedded Postgres already running (pid $pid)"
  pids+=("$pid")
elif port_busy 5433; then
  log "port 5433 is already serving Postgres — using it"
else
  start_process db "$ROOT" node scripts/dev-db.mjs
fi

for _ in $(seq 1 40); do port_busy 5433 && break; sleep 0.5; done
port_busy 5433 || { tail -n 30 "$LOG_DIR/db.log" >&2 || true; fail "embedded Postgres did not start on :5433"; }

log "applying migrations"
( cd "$ROOT/apps/api" && node scripts/migrate.mjs ) || fail "database migrations failed"

user_count() {
  ( cd "$ROOT/apps/api" && node --input-type=module -e '
      import { one } from "./src/db/pool.mjs";
      const r = await one({ text: "SELECT COUNT(*)::int AS n FROM users" }).catch(() => null);
      process.stdout.write(String(r?.n ?? 0));
      process.exit(0);
    ' 2>/dev/null || printf '0' )
}

if [[ "$seed_force" -eq 1 ]] || [[ "$(user_count)" == "0" ]]; then
  log "seeding demo data (first run)"
  ( cd "$ROOT/apps/api" && node scripts/seed.mjs ) || log "WARNING: seeding failed — continuing"
fi

# ── API ────────────────────────────────────────────────────────────────────
if pid="$(pid_alive api)"; then
  log "reusing API already running (pid $pid)"
  pids+=("$pid")
elif port_busy "$API_PORT"; then
  fail "port $API_PORT is already in use by another process"
else
  start_process api "$ROOT/apps/api" node src/app.mjs
fi

wait_for "http://127.0.0.1:${API_PORT}/health" "API" 60 \
  || { tail -n 40 "$LOG_DIR/api.log" >&2 || true; fail "API did not become healthy on :$API_PORT"; }

# ── web ────────────────────────────────────────────────────────────────────
if pid="$(pid_alive web)"; then
  log "reusing web app already running (pid $pid)"
  pids+=("$pid")
elif port_busy "$WEB_PORT"; then
  fail "port $WEB_PORT is already in use by another process"
else
  start_process web "$ROOT/apps/web" \
    "$ROOT/node_modules/.bin/next" start -p "$WEB_PORT" -H 0.0.0.0
fi

wait_for "http://127.0.0.1:${WEB_PORT}/" "web app" 90 \
  || { tail -n 40 "$LOG_DIR/web.log" >&2 || true; fail "web app did not become ready on :$WEB_PORT"; }

cat <<EOF

  Content Creation Agent is running

    http://localhost:${WEB_PORT}          web app (also proxies /api and /health)
    http://127.0.0.1:${API_PORT}/health   API health (internal)
    postgres://localhost:5433            embedded Postgres (PGlite)

    logs:  ./.scripts/logs/{db,api,web}.log
    stop:  Ctrl-C   (or ./.scripts/run.sh --restart)

  Public link:  ./.scripts/tunnel.sh

EOF

if [[ -n "${CC_AGENT_NO_TAIL:-}" ]]; then
  wait "${pids[@]}" 2>/dev/null || true
else
  tail -n 0 -F "$LOG_DIR/db.log" "$LOG_DIR/api.log" "$LOG_DIR/web.log" 2>/dev/null &
  tail_pid=$!
  # Stay alive until one of the services exits.
  while :; do
    for pid in "${pids[@]}"; do
      if ! kill -0 "$pid" 2>/dev/null; then
        log "a service exited (pid $pid) — shutting the stack down"
        exit 1
      fi
    done
    sleep 2
  done
fi
