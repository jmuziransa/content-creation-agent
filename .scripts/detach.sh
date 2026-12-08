#!/usr/bin/env bash
# Detached execution helper.
#
# Anything started through here keeps running when the terminal closes, the
# editor quits, or the coding agent that launched it restarts. Prefers a
# transient systemd *user* unit (independent of this process tree, survives
# logind session teardown because lingering is enabled); falls back to
# setsid+nohup, which already puts the child in its own session and process
# group so a killpg aimed at the caller cannot reach it.
#
#   detach_spawn <unit-name> <log-basename> <command...>   → prints how it ran
#   detach_stop  <unit-name> <log-basename>                → stops it again
#
# The command's stdout/stderr land in .scripts/logs/<log-basename>.out.

detach_have_systemd() {
  command -v systemd-run >/dev/null 2>&1 \
    && systemctl --user show-environment >/dev/null 2>&1
}

detach_spawn() {
  local unit="$1" logbase="$2"
  shift 2

  local log_dir="$ROOT/.scripts/logs"
  mkdir -p "$log_dir"
  local out="$log_dir/$logbase.out"

  if detach_have_systemd; then
    # A leftover unit with the same name would block the new one.
    systemctl --user stop "$unit" >/dev/null 2>&1 || true
    if systemd-run --user --unit="$unit" --collect --quiet \
        --working-directory="$ROOT" \
        --property=StandardOutput="append:$out" \
        --property=StandardError="append:$out" \
        --property=Environment="PATH=$PATH" \
        -- "$@" >/dev/null 2>&1; then
      printf 'systemd-user-unit:%s' "$unit"
      return 0
    fi
  fi

  setsid nohup "$@" >>"$out" 2>&1 </dev/null &
  printf 'pid-%s' "$!"
}

detach_stop() {
  local unit="$1" logbase="$2"
  if detach_have_systemd; then
    systemctl --user stop "$unit" >/dev/null 2>&1 || true
  fi
  local pidfile="$ROOT/.scripts/logs/$logbase.pid"
  if [[ -f "$pidfile" ]]; then
    kill "$(cat "$pidfile" 2>/dev/null || echo 0)" 2>/dev/null || true
    rm -f "$pidfile"
  fi
}
