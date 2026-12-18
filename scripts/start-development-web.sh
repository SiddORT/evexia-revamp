#!/bin/sh
# Normal development access never runs compatibility or ingress diagnostics.
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
PORTAL_DIR="$ROOT/artifacts/evexia-portal"
TARGET_PORT="${PORT:-5173}"

is_evexia_portal_vite() {
  pid="$1"
  [ -n "$pid" ] || return 1
  [ "$pid" != "$$" ] || return 1
  [ -r "/proc/$pid/cmdline" ] || return 1
  cwd=$(readlink "/proc/$pid/cwd" 2>/dev/null || true)
  cmdline=$(cat "/proc/$pid/cmdline" 2>/dev/null | tr '\0' ' ')
  case " $cmdline " in
    *"vite/bin/vite.js"*|*"/vite "*|*" vite "*) ;;
    *) return 1 ;;
  esac
  if [ "$cwd" = "$PORTAL_DIR" ]; then
    return 0
  fi
  case "$cmdline" in
    *"$PORTAL_DIR"*) return 0 ;;
  esac
  return 1
}

list_port_listeners() {
  lsof -nP -iTCP:"$TARGET_PORT" -sTCP:LISTEN -t 2>/dev/null | sort -u
}

reclaim_stale_portal_port() {
  case "$TARGET_PORT" in
    ''|*[!0-9]*) return 0 ;;
  esac
  if [ "$TARGET_PORT" -lt 1 ] || [ "$TARGET_PORT" -gt 65535 ]; then
    return 0
  fi
  if ! command -v lsof >/dev/null 2>&1; then
    return 0
  fi

  stale_pids=""
  for pid in $(list_port_listeners); do
    if is_evexia_portal_vite "$pid"; then
      stale_pids="${stale_pids:+$stale_pids }$pid"
    fi
  done

  [ -n "$stale_pids" ] || return 0

  for pid in $stale_pids; do
    if is_evexia_portal_vite "$pid"; then
      printf '%s\n' "Stopping stale EVEXIA Portal Vite process $pid on port $TARGET_PORT." >&2
      kill -TERM "$pid" 2>/dev/null || true
    fi
  done

  attempts=0
  while [ "$attempts" -lt 25 ]; do
    still_alive=""
    for pid in $stale_pids; do
      if kill -0 "$pid" 2>/dev/null && is_evexia_portal_vite "$pid"; then
        still_alive="${still_alive:+$still_alive }$pid"
      fi
    done
    if [ -z "$still_alive" ] && [ -z "$(list_port_listeners)" ]; then
      return 0
    fi
    sleep 0.2
    attempts=$((attempts + 1))
  done

  forced=0
  for pid in $stale_pids; do
    if kill -0 "$pid" 2>/dev/null && is_evexia_portal_vite "$pid"; then
      printf '%s\n' "Force-stopping stale EVEXIA Portal Vite process $pid on port $TARGET_PORT." >&2
      kill -KILL "$pid" 2>/dev/null || true
      forced=1
    fi
  done

  if [ "$forced" -eq 1 ]; then
    attempts=0
    while [ "$attempts" -lt 15 ]; do
      if [ -z "$(list_port_listeners)" ]; then
        return 0
      fi
      sleep 0.2
      attempts=$((attempts + 1))
    done
  fi
}

reclaim_stale_portal_port
cd "$PORTAL_DIR"
exec pnpm exec vite --config vite.config.js --host 0.0.0.0
