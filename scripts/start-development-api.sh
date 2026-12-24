#!/bin/sh
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
export APP_ENV=development
export EVEXIA_MANAGED_PREVIEW=1
# Uvicorn's --app-dir adjusts only its own sys.path. Explicit diagnostics can
# launch Python children from the managed service's artifact directory.
export PYTHONPATH="$ROOT/artifacts/api-server/backend${PYTHONPATH:+:$PYTHONPATH}"
lifespan=auto
if [ "${EVEXIA_PREVIEW_ONLY:-0}" = 1 ]; then
  # Explicit preview recovery: source was coordinated separately against the
  # existing database. Keep request/authentication gates, but run no schema
  # synchronizer. The lifespan starts only the Immunotherapy document worker;
  # delivery, expiry and low-stock workers stay disabled.
  printf '%s\n' 'PREVIEW_ONLY: schema synchronization skipped; only the Immunotherapy document worker runs.'
else
  # Refresh generated source integrity metadata without a separate approval.
  python -B "$ROOT/scripts/review-development-schema.py" --refresh
  # Automatic database sync, not compatibility preflight or ingress verification.
  python -B "$ROOT/scripts/development-sync.py"
fi
# A workflow restart can leave the previous API holding the port. Stop only this
# checkout's own API listener; any other process on the port is left alone.
is_own_api() {
  cmdline=$(tr '\0' ' ' 2>/dev/null < "/proc/$1/cmdline") || return 1
  case "$cmdline" in
    *"uvicorn app.main:app"*"--app-dir $ROOT/artifacts/api-server/backend "*) return 0 ;;
  esac
  return 1
}
stale_pids=
for pid in $(lsof -nP -iTCP:"${PORT:-8080}" -sTCP:LISTEN -t 2>/dev/null || true); do
  if is_own_api "$pid"; then
    printf '%s\n' "Stopping stale EVEXIA API process $pid." >&2
    kill -TERM "$pid" 2>/dev/null || true
    stale_pids="$stale_pids $pid"
  fi
done
for pid in $stale_pids; do
  attempts=0
  while [ "$attempts" -lt 25 ] && is_own_api "$pid"; do
    sleep 0.2
    attempts=$((attempts + 1))
  done
  if is_own_api "$pid"; then kill -KILL "$pid" 2>/dev/null || true; fi
done
# Give a previous launcher time to stop its scanner before a new one starts.
if [ -n "$stale_pids" ]; then sleep 2; fi
# Compatibility diagnostics are manual-only; normal startup does not run them.
if [ "${EVEXIA_DEVELOPMENT_LOCAL_UPLOADS:-0}" = 1 ]; then
  # Own both children, including shutdown. A scanner failure leaves uploads
  # fail-closed without taking unrelated API features offline.
  scanner_pid=
  api_pid=
  cleanup() {
    trap - 0
    if [ -n "$api_pid" ]; then kill -TERM "$api_pid" 2>/dev/null || true; fi
    if [ -n "$scanner_pid" ]; then kill -TERM "$scanner_pid" 2>/dev/null || true; fi
    if [ -n "$api_pid" ]; then wait "$api_pid" 2>/dev/null || true; fi
    if [ -n "$scanner_pid" ]; then wait "$scanner_pid" 2>/dev/null || true; fi
  }
  trap cleanup 0
  trap 'exit 143' TERM
  trap 'exit 130' INT
  bash "$ROOT/scripts/start-development-scanner.sh" &
  scanner_pid=$!
  python -m uvicorn app.main:app --no-proxy-headers --app-dir "$ROOT/artifacts/api-server/backend" --host 0.0.0.0 --port "${PORT:-8080}" --lifespan "$lifespan" &
  api_pid=$!
  wait "$api_pid"
  exit 0
fi
exec python -m uvicorn app.main:app --no-proxy-headers --app-dir "$ROOT/artifacts/api-server/backend" --host 0.0.0.0 --port "${PORT:-8080}" --lifespan "$lifespan"
