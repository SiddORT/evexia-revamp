#!/bin/sh
# Run protected portal preview regressions against an isolated synthetic API.
# The private PostgreSQL instance uses a local socket only and is removed on exit.
set -eu
[ "${1:-}" != "--" ] || shift

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
. "$ROOT/scripts/release-timing.sh"
PREVIEW_SETUP_START=
if [ -n "${EVEXIA_RELEASE_PROFILE:-}" ]; then
  PREVIEW_SETUP_START=$(python3 -c 'import time; print(time.monotonic())')
fi
node --test "$ROOT/scripts/test-auth-preview-bootstrap.mjs"
if [ "${EVEXIA_ROLES_LAYOUT_ONLY:-}" = "1" ]; then
  if [ "$#" -ne 1 ] || [ "$1" != "artifacts/evexia-portal/tests/roles-permissions.preview.spec.mjs" ]; then
    echo "EVEXIA_ROLES_LAYOUT_ONLY is diagnostic-only and requires the single Roles and Permissions spec." >&2
    exit 1
  fi
fi
if [ "${EVEXIA_SALES_TARGET_LAYOUT_ONLY:-}" = "1" ]; then
  if [ "$#" -ne 1 ] || [ "$1" != "artifacts/evexia-portal/tests/sales-targets-backend.preview.spec.mjs" ]; then
    echo "EVEXIA_SALES_TARGET_LAYOUT_ONLY requires the single Sales Target spec." >&2
    exit 1
  fi
fi
for tool in initdb pg_ctl createdb python3 curl node pnpm; do
  command -v "$tool" >/dev/null || { echo "Missing authenticated-preview prerequisite: $tool" >&2; exit 1; }
done
if [ "${EVEXIA_NIX_DOWNLOAD_ENGINES:-}" = "1" ]; then
  case "$*" in
    ""|*download-logs.preview.spec.mjs*|*patients-layout.preview.spec.mjs*|*roles-permissions.preview.spec.mjs*|*sales-targets-backend.preview.spec.mjs*|*portal-responsive.preview.spec.mjs*|*opening-stock.preview.spec.mjs*)
      (cd "$ROOT" && node scripts/prepare-nix-download-browsers.mjs) ;;
  esac
fi

# Runs share synthetic identities and mutation budgets; MR/Doctor still replace
# sessions. Fixed ports could accidentally connect a check to another run's API.
# Bind both candidates together to choose distinct free ports, also validating
# explicit overrides before creating a database or launching any services.
PORTS=$(python3 - <<'PY'
import os
import socket

with socket.socket() as api, socket.socket() as web:
    api.bind(("127.0.0.1", int(os.environ.get("EVEXIA_TEST_API_PORT") or 0)))
    web.bind(("127.0.0.1", int(os.environ.get("EVEXIA_TEST_PORT") or 0)))
    print(api.getsockname()[1], web.getsockname()[1])
PY
)
API_PORT=${PORTS% *}
PORT=${PORTS#* }

PGROOT=$(mktemp -d /tmp/evexia-auth-preview.XXXXXX)
chmod 700 "$PGROOT"
mkdir "$PGROOT/socket"
# Keep simultaneous task validations from clearing each other's diagnostics.
RESULTS="$ROOT/test-results/$(basename "$PGROOT")"
API_PID=
VITE_PID=
cleanup() {
  result=$?
  if [ "$result" -ne 0 ]; then
    mkdir -p "$RESULTS/fixture-logs"
    for log in api vite postgres; do
      if [ -f "$PGROOT/$log.log" ]; then
        cp "$PGROOT/$log.log" "$RESULTS/fixture-logs/$log.log"
      fi
    done
    echo "Failed preview diagnostics: $RESULTS" >&2
  fi
  if [ -n "$VITE_PID" ]; then kill "$VITE_PID" >/dev/null 2>&1 || true; wait "$VITE_PID" 2>/dev/null || true; fi
  if [ -n "$API_PID" ]; then kill "$API_PID" >/dev/null 2>&1 || true; wait "$API_PID" 2>/dev/null || true; fi
  pg_ctl -D "$PGROOT/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$PGROOT"
}
trap cleanup EXIT HUP INT TERM

# Replace any ambient DB/auth settings so this fixture cannot reach a configured database.
export DATABASE_URL="postgresql+psycopg://$(id -un)@/evexia_auth_preview_test?host=$PGROOT/socket&port=5432"
export TEST_DATABASE_URL="$DATABASE_URL"
export APP_ENV=test
export PORTAL_BOOTSTRAP_HOSTS= TRUSTED_PROXY_PEERS=
export STAFF_ENCRYPTION_KEYS='{"primary":"QUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUE="}'
export STAFF_ENCRYPTION_KEY_ID=primary
export STAFF_EMAIL_INDEX_KEY=QkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkI=
export DIRECTORY_ENCRYPTION_KEYS='{"primary":"Q0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0M="}'
export DIRECTORY_ENCRYPTION_KEY_ID=primary
export PR_ENCRYPTION_KEYS='{"primary":"R0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0c="}'
export PR_ENCRYPTION_KEY_ID=primary
export DIRECTORY_INDEX_KEY=RUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUU=
# Synthetic and independent; the disposable API must not inherit operator keys.
export COMMUNICATION_ENCRYPTION_KEYS='{"primary":"RkZGRkZGRkZGRkZGRkZGRkZGRkZGRkZGRkZGRkZGRkY="}'
export COMMUNICATION_ENCRYPTION_KEY_ID=primary
export JWT_SECRET=synthetic-isolated-preview-only-signing-key-145
export SESSION_SECRET=synthetic-isolated-preview-only-session-key-145
export SUPER_ADMIN_INITIAL_PASSWORD=Synthetic-preview-only-password-145
export CORS_ORIGINS=
export SCANNER_BACKEND=unavailable
export STORAGE_BACKEND=local
export LOCAL_STORAGE_ROOT="$PGROOT/storage"
export PYTHONPATH="$ROOT/artifacts/api-server/backend${PYTHONPATH:+:$PYTHONPATH}"
# A preview must never inherit an operator's live email-delivery configuration.
export PASSWORD_RECOVERY_URL= SMTP_HOST= SMTP_USERNAME= SMTP_PASSWORD= SMTP_FROM=
export SMTP_PORT=587 SMTP_IMPLICIT_TLS=false

export EVEXIA_TEST_ADMIN_PASSWORD="$SUPER_ADMIN_INITIAL_PASSWORD"
export EVEXIA_ISOLATED_AUTH_PREVIEW=1
export EVEXIA_PREVIEW_BASE_URL="http://127.0.0.1:$PORT"
export EVEXIA_TEST_API_PROXY_TARGET="http://127.0.0.1:$API_PORT"

CACHE=disabled
if [ -n "${EVEXIA_TEST_CACHE_ROOT:-}" ]; then
  CACHE=$(timed preview:cache-restore python3 "$ROOT/scripts/test-fixture-cache.py" restore "$PGROOT" evexia_auth_preview_test)
fi
if [ "$CACHE" != "hit" ]; then
  timed preview:initdb initdb -D "$PGROOT/data" -A trust --no-locale --encoding=UTF8 >/dev/null
fi
# No TCP listener: trust authentication is limited to this private test socket.
timed preview:postgres pg_ctl -D "$PGROOT/data" -l "$PGROOT/postgres.log" \
  -o "-k $PGROOT/socket -p 5432 -c listen_addresses=''" start >/dev/null
if [ "$CACHE" != "hit" ]; then
  createdb -h "$PGROOT/socket" -p 5432 -U "$(id -un)" evexia_auth_preview_test
fi
cd "$ROOT/artifacts/api-server/backend"
# Production initialization deliberately requires operator evidence. This is a
# newly created private test database, not a production/operator invocation.
if [ "$CACHE" != "hit" ]; then
timed preview:migrate python3 -B - "$PGROOT/socket" <<'PY_PREVIEW_INITIALIZE'
import os
import sys
from pathlib import Path
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, inspect
from sqlalchemy.engine import make_url
from app.core.schema import SCHEMA_REVISION

url = make_url(os.environ["DATABASE_URL"])
socket = Path(sys.argv[1])
if (os.environ.get("APP_ENV") != "test"
        or url.drivername != "postgresql+psycopg"
        or url.database != "evexia_auth_preview_test"
        or url.host not in (None, "")
        or url.query.get("host") != str(socket)
        or not str(socket).startswith("/tmp/evexia-auth-preview.")
        or not socket.is_dir()
        or socket.is_symlink()):
    raise RuntimeError("Preview initialization requires its private socket-only fixture.")
config = Config("alembic.ini")
heads = ScriptDirectory.from_config(config).get_heads()
# Approved application pins deliberately exclude separately staged ancestry.
# Test the exact pin, never activate a later feature merely to run auth checks.
history_pair = ((SCHEMA_REVISION == "0116_achievement_history" and heads == ["0117_history_staged_merge"])
                or (SCHEMA_REVISION == "0118_patient_doctor_mapping" and heads == ["0119_patient_mapping_merge"])
                or (SCHEMA_REVISION == "0124_it_order_documents" and heads == ["0128_allergy_scheduling"])
                or (SCHEMA_REVISION == "0124_it_order_documents" and heads == ["0131_it_abroad_letter"]))
if heads != [SCHEMA_REVISION] and not history_pair:
    raise RuntimeError("Preview application revision must match the single repository head.")
with create_engine(url, hide_parameters=True).connect() as connection:
    if inspect(connection).get_table_names():
        raise RuntimeError("Preview initialization requires a newly created empty database.")
# Exact application revision; no stamp, recovery/approval arguments or bypasses.
command.upgrade(config, SCHEMA_REVISION)
PY_PREVIEW_INITIALIZE
  if [ "$CACHE" = "miss" ]; then
    timed preview:cache-save python3 "$ROOT/scripts/test-fixture-cache.py" save "$PGROOT" evexia_auth_preview_test
  fi
fi
timed preview:bootstrap python3 -B -m app.bootstrap
API_APP=app.main:app
case "$*" in
""|*role-urls.preview.spec.mjs*)
  export PYTHONPATH="$ROOT/artifacts/api-server/backend/tests:$PYTHONPATH"
  export TRUSTED_PROXY_PEERS=127.0.0.1
  export EVEXIA_DEV_HOSTS=admin-browser.allergyevexia.com,mr-browser.allergyevexia.com,doctor-browser.allergyevexia.com,unknown-browser.allergyevexia.com,auth-admin-browser.allergyevexia.com,auth-mr-browser.allergyevexia.com
  API_APP=domain_preview_app:app
  ;;
esac
# Explicit single-spec fixture only; no test route or delivery sink in the real app.
if [ "$#" -eq 1 ] && [ "$1" = "artifacts/evexia-portal/tests/password-recovery.preview.spec.mjs" ]; then
  export PASSWORD_RECOVERY_URL=https://portal.example.com/reset-password
  export SMTP_HOST=smtp.example.com SMTP_FROM=recovery@example.com
  export EVEXIA_RECOVERY_FIXTURE="$PGROOT/recovery-fixture.json"
  export EVEXIA_RECOVERY_OUTBOX="$PGROOT/recovery-outbox.jsonl"
  export PYTHONPATH="$ROOT/artifacts/api-server/backend/tests:$PYTHONPATH"
  python3 -B -m recovery_preview_app
  API_APP=recovery_preview_app:app
fi
if [ "$#" -eq 1 ] && [ "$1" = "artifacts/evexia-portal/tests/email-invitations.preview.spec.mjs" ]; then
  export PASSWORD_RECOVERY_URL=https://portal.example.com/reset-password
  export SMTP_HOST=smtp.example.com SMTP_FROM=recovery@example.com
  export EVEXIA_INVITATION_OUTBOX="$PGROOT/invitation-outbox.jsonl"
  export PYTHONPATH="$ROOT/artifacts/api-server/backend/tests:$PYTHONPATH"
  python3 -B -m invitation_preview_app
  API_APP=invitation_preview_app:app
fi
python3 -m uvicorn "$API_APP" --host 127.0.0.1 --port "$API_PORT" --no-access-log --no-proxy-headers \
  >"$PGROOT/api.log" 2>&1 &
API_PID=$!

# With the release context, launch independent Vite setup while Uvicorn starts.
# Baseline mode retains the original serial startup for timing comparisons.
start_vite() {
  (cd "$ROOT" && exec env PORT="$PORT" pnpm --filter @workspace/evexia-portal run dev) >"$PGROOT/vite.log" 2>&1 &
  VITE_PID=$!
}
if [ -n "${EVEXIA_TEST_CACHE_ROOT:-}" ] && [ "${EVEXIA_DISABLE_FIXTURE_CACHE:-}" != "1" ]; then
  start_vite
fi

ready=0
for _ in $(seq 1 60); do
  if ! kill -0 "$API_PID" 2>/dev/null; then break; fi
  # curl alone may succeed against another process that won a bind race.
  if grep -q "Uvicorn running on http://127.0.0.1:$API_PORT " "$PGROOT/api.log" &&
    curl -fsS -H "X-Forwarded-For: 127.0.0.1" "http://127.0.0.1:$API_PORT/api/healthz" >/dev/null; then ready=1; break; fi
  sleep 1
done
if [ "$ready" -ne 1 ]; then
  echo "Isolated API did not become ready; startup details follow (synthetic test environment only):" >&2
  tail -n 80 "$PGROOT/api.log" >&2 || true
  exit 1
fi

cd "$ROOT"
if [ -z "$VITE_PID" ]; then start_vite; fi
ready=0
for _ in $(seq 1 60); do
  if ! kill -0 "$VITE_PID" 2>/dev/null; then break; fi
  if grep -q "http://localhost:$PORT/" "$PGROOT/vite.log" &&
    curl -fsS "$EVEXIA_PREVIEW_BASE_URL/" >/dev/null; then ready=1; break; fi
  sleep 1
done
if [ "$ready" -ne 1 ]; then
  echo "Isolated portal preview did not become ready; startup details follow:" >&2
  tail -n 80 "$PGROOT/vite.log" >&2 || true
  exit 1
fi
if ! curl -fsS "$EVEXIA_PREVIEW_BASE_URL/api/healthz" >/dev/null; then
  echo "The portal's same-origin /api proxy did not reach the isolated API." >&2
  tail -n 80 "$PGROOT/vite.log" >&2 || true
  exit 1
fi
node "$ROOT/scripts/check-portal-hostname.mjs" "$EVEXIA_PREVIEW_BASE_URL"
if [ -n "$PREVIEW_SETUP_START" ]; then
  python3 "$ROOT/scripts/profile-release-command.py" --output "$EVEXIA_RELEASE_PROFILE" \
    --label preview:startup --elapsed-since "$PREVIEW_SETUP_START"
fi

if [ -z "${EVEXIA_CHROMIUM_PATH:-}" ]; then
  EVEXIA_CHROMIUM_PATH=$(command -v chromium || command -v chromium-browser || true)
fi
export EVEXIA_CHROMIUM_PATH

if [ "$#" -gt 0 ]; then
  SPECS="$*"
else
  SPECS="artifacts/evexia-portal/tests/entry-theme.preview.spec.mjs artifacts/evexia-portal/tests/settings-layout.preview.spec.mjs artifacts/evexia-portal/tests/template-preferences.preview.spec.mjs artifacts/evexia-portal/tests/communication.preview.spec.mjs artifacts/evexia-portal/tests/message-templates.preview.spec.mjs artifacts/evexia-portal/tests/admin-auth.preview.spec.mjs artifacts/evexia-portal/tests/roles-permissions.preview.spec.mjs artifacts/evexia-portal/tests/activity-logs.preview.spec.mjs artifacts/evexia-portal/tests/staff-backend.preview.spec.mjs artifacts/evexia-portal/tests/zones-backend.preview.spec.mjs artifacts/evexia-portal/tests/couriers-backend.preview.spec.mjs artifacts/evexia-portal/tests/locations-backend.preview.spec.mjs artifacts/evexia-portal/tests/designations-backend.preview.spec.mjs artifacts/evexia-portal/tests/courier-transfers.preview.spec.mjs artifacts/evexia-portal/tests/role-lifecycle.preview.spec.mjs"
fi
if [ "$#" -eq 0 ]; then
  SPECS="$SPECS artifacts/evexia-portal/tests/concurrent-staff-sessions.preview.spec.mjs"
  SPECS="$SPECS artifacts/evexia-portal/tests/doctor-demo.preview.spec.mjs"
  SPECS="$SPECS artifacts/evexia-portal/tests/role-urls-presentation.preview.spec.mjs"
  SPECS="$SPECS artifacts/evexia-portal/tests/role-urls.preview.spec.mjs"
   SPECS="$SPECS artifacts/evexia-portal/tests/masters-directory-import.preview.spec.mjs"
  SPECS="$SPECS artifacts/evexia-portal/tests/orders-navigation.preview.spec.mjs"
  SPECS="$SPECS artifacts/evexia-portal/tests/spt-orders.preview.spec.mjs"
  SPECS="$SPECS artifacts/evexia-portal/tests/kits-orders.preview.spec.mjs"
  SPECS="$SPECS artifacts/evexia-portal/tests/order-entry-layout.preview.spec.mjs"
  SPECS="$SPECS artifacts/evexia-portal/tests/immunotherapy.preview.spec.mjs"
  SPECS="$SPECS artifacts/evexia-portal/tests/headquarters-backend.preview.spec.mjs"
  SPECS="$SPECS artifacts/evexia-portal/tests/vendors-backend.preview.spec.mjs"
  SPECS="$SPECS artifacts/evexia-portal/tests/sales-targets-backend.preview.spec.mjs"
  SPECS="$SPECS artifacts/evexia-portal/tests/product-categories-backend.preview.spec.mjs"
  SPECS="$SPECS artifacts/evexia-portal/tests/allergens-backend.preview.spec.mjs"
  SPECS="$SPECS artifacts/evexia-portal/tests/product-members.preview.spec.mjs"
  SPECS="$SPECS artifacts/evexia-portal/tests/master-listing-notices.preview.spec.mjs"
  SPECS="$SPECS artifacts/evexia-portal/tests/opening-balances-backend.preview.spec.mjs"
  SPECS="$SPECS artifacts/evexia-portal/tests/mrs-backend.preview.spec.mjs"
  SPECS="$SPECS artifacts/evexia-portal/tests/mr-workspace.preview.spec.mjs"
  SPECS="$SPECS artifacts/evexia-portal/tests/doctors-backend.preview.spec.mjs"
  SPECS="$SPECS artifacts/evexia-portal/tests/patients-backend.preview.spec.mjs"
  SPECS="$SPECS artifacts/evexia-portal/tests/shared-phone-country-mr-patient.preview.spec.mjs"
  SPECS="$SPECS artifacts/evexia-portal/tests/doctor-patient-dropdowns.preview.spec.mjs"
  SPECS="$SPECS artifacts/evexia-portal/tests/directory-deletion.preview.spec.mjs"
  SPECS="$SPECS artifacts/evexia-portal/tests/patients-layout.preview.spec.mjs"
  SPECS="$SPECS artifacts/evexia-portal/tests/download-logs.preview.spec.mjs artifacts/evexia-portal/tests/staff-permissions.preview.spec.mjs artifacts/evexia-portal/tests/master-staff-permissions.preview.spec.mjs"
fi
echo "Running authenticated browser previews against an isolated synthetic PostgreSQL/API fixture (API $API_PORT, portal $PORT)."
# Intentional word splitting: callers may supply one or more Playwright spec paths.
# Download regressions must run in all three engines, including on the default
# release path. Keep unrelated specs in their existing Chromium configuration.
# Run sequentially: fixtures share mutation budgets, cookies and MR/Doctor policy.
OTHER_SPECS=
OPENING_STOCK=0
RESPONSIVE=0
DOWNLOADS=0
PATIENT_LAYOUT=0
ROLE_LAYOUT=0
SALES_TARGET_LAYOUT=0
ISOLATE_MR=0
ISOLATE_MR_WORKSPACE=0
ISOLATE_SALES_TARGET=0
ISOLATE_OPENING_BALANCE=0
ISOLATE_MASTER_STAFF=0
ISOLATE_ORDERS=0
ISOLATE_DIRECTORY_DELETION=0
ISOLATE_ROLE_LIFECYCLE=0
ISOLATE_PATIENT=0
ISOLATE_CONCURRENT_STAFF=0
ISOLATE_PRODUCT_MEMBERS=0
SPEC_COUNT=0
for spec in $SPECS; do
  case "$spec" in *.preview.spec.mjs) SPEC_COUNT=$((SPEC_COUNT + 1)) ;; esac
done
for spec in $SPECS; do
  case "$spec" in
    */product-members.preview.spec.mjs)
      # Synthetic 55-choice catalogue assertions require their own database.
      if [ "$SPEC_COUNT" -gt 1 ]; then ISOLATE_PRODUCT_MEMBERS=1; else OTHER_SPECS="$OTHER_SPECS $spec"; fi ;;
    */concurrent-staff-sessions.preview.spec.mjs)
      # Retained Staff/role fixtures must not contaminate empty-directory checks.
      if [ "$SPEC_COUNT" -gt 1 ]; then ISOLATE_CONCURRENT_STAFF=1; else OTHER_SPECS="$OTHER_SPECS $spec"; fi ;;
    */opening-stock.preview.spec.mjs) OPENING_STOCK=1 ;;
    */role-lifecycle.preview.spec.mjs)
      # This fixture intentionally retains a Staff identity and role history.
      # Never contaminate Roles' empty-state baseline or Staff batch counts.
      if [ "$SPEC_COUNT" -gt 1 ]; then ISOLATE_ROLE_LIFECYCLE=1; else OTHER_SPECS="$OTHER_SPECS $spec"; fi ;;
    */portal-responsive.preview.spec.mjs) RESPONSIVE=1 ;;
    */download-logs.preview.spec.mjs) DOWNLOADS=1 ;;
    */patients-layout.preview.spec.mjs) PATIENT_LAYOUT=1 ;;
    */roles-permissions.preview.spec.mjs)
      ROLE_LAYOUT=1
      OTHER_SPECS="$OTHER_SPECS $spec" ;;
    */mrs-backend.preview.spec.mjs)
      # Doctor fixtures legitimately provision MR accounts too. Do not consume
      # the MR password-reset test's ten-per-hour actor budget with other suites,
      # disable production limits, or erase the protected credential audit.
      if [ "$SPEC_COUNT" -gt 1 ]; then ISOLATE_MR=1; else OTHER_SPECS="$OTHER_SPECS $spec"; fi ;;
    */mr-workspace.preview.spec.mjs)
      # Real synthetic MR login needs its own session/provisioning budget.
      # Business state remains fictional; never reuse managed identities.
      if [ "$SPEC_COUNT" -gt 1 ]; then ISOLATE_MR_WORKSPACE=1; else OTHER_SPECS="$OTHER_SPECS $spec"; fi ;;
    */sales-targets-backend.preview.spec.mjs)
      # Targets need real MR identities. Keep their credential-hashing actor
      # budget and reference rows out of other directory baseline suites.
      if [ "$SPEC_COUNT" -gt 1 ]; then ISOLATE_SALES_TARGET=1; else
        OTHER_SPECS="$OTHER_SPECS $spec"
        SALES_TARGET_LAYOUT=1
      fi ;;
    */opening-balances-backend.preview.spec.mjs)
      # This consuming workflow also legitimately creates MR-backed Doctors.
      # Preserve the real credential budget and history; do not combine its
      # seven reference-producing scenarios with the Doctor/Patient ledger.
      if [ "$SPEC_COUNT" -gt 1 ]; then ISOLATE_OPENING_BALANCE=1; else OTHER_SPECS="$OTHER_SPECS $spec"; fi ;;
    */master-staff-permissions.preview.spec.mjs)
      # Staff soft deletion retains identities and role references. Keep matrix
      # provisioning out of empty-directory and role-reference baselines.
      if [ "$SPEC_COUNT" -gt 1 ]; then ISOLATE_MASTER_STAFF=1; else OTHER_SPECS="$OTHER_SPECS $spec"; fi ;;
    */directory-deletion.preview.spec.mjs)
      # Independent credential ledger: deletion preserves identities rather
      # than freeing MR provisioning budget for the following suites.
      if [ "$SPEC_COUNT" -gt 1 ]; then ISOLATE_DIRECTORY_DELETION=1; else OTHER_SPECS="$OTHER_SPECS $spec"; fi ;;
    */patients-backend.preview.spec.mjs)
      # Patient workflows need real MR-backed Doctors too. Their reference
      # creation must not exhaust the shared Doctor/Patient actor budget.
      if [ "$SPEC_COUNT" -gt 1 ]; then ISOLATE_PATIENT=1; else OTHER_SPECS="$OTHER_SPECS $spec"; fi ;;
    */orders-navigation.preview.spec.mjs)
      # Restricted navigation provisions staff with an assigned custom role.
      # Do not contaminate role deletion or empty staff-directory baselines.
      if [ "$SPEC_COUNT" -gt 1 ]; then ISOLATE_ORDERS=1; else OTHER_SPECS="$OTHER_SPECS $spec"; fi ;;
    *) OTHER_SPECS="$OTHER_SPECS $spec" ;;
  esac
done
if [ "$RESPONSIVE" -eq 1 ]; then
  EVEXIA_RESPONSIVE_RESULT="$RESULTS/responsive-summary.json" timed preview:responsive pnpm exec playwright test --config=playwright.responsive.config.mjs --workers=1 --output="$RESULTS/portal-responsive"
fi
if [ "$OPENING_STOCK" -eq 1 ]; then
  echo "Opening Stock focused gate: Chromium, Firefox and WebKit; disposable server data, no original-target migration."
  timed preview:opening-stock-matrix pnpm exec playwright test --config=playwright.opening-stock.config.mjs --workers=1 --output="$RESULTS/opening-stock-matrix"
fi
if [ -n "$OTHER_SPECS" ] && [ "${EVEXIA_ROLES_LAYOUT_ONLY:-}" != "1" ] && [ "${EVEXIA_SALES_TARGET_LAYOUT_ONLY:-}" != "1" ]; then
  # shellcheck disable=SC2086
  timed preview:chromium pnpm exec playwright test $OTHER_SPECS --grep-invert='@roles-layout|@sales-target-layout' --workers=1 --output="$RESULTS/chromium-previews"
fi
if [ "$SALES_TARGET_LAYOUT" -eq 1 ]; then
  echo "Sales Target enlarged-text gate: Chromium, Firefox and WebKit (not native Safari). Missing engines are failures."
  timed preview:sales-target-matrix pnpm exec playwright test --config=playwright.sales-targets.config.mjs --workers=1 --output="$RESULTS/sales-target-matrix"
fi
if [ "$ROLE_LAYOUT" -eq 1 ]; then
  echo "Roles and Permissions focused gate: Chromium, Firefox and WebKit (not native Safari). Missing engines are failures."
  timed preview:roles-permissions-matrix pnpm exec playwright test --config=playwright.roles-permissions.config.mjs --workers=1 --output="$RESULTS/roles-permissions-matrix"
fi
if [ "$DOWNLOADS" -eq 1 ]; then
  echo "Download gate: Chromium, Firefox and WebKit (Safari engine, not native Safari). Missing engines are failures."
  timed preview:download-matrix pnpm exec playwright test --config=playwright.downloads.config.mjs --workers=1 --output="$RESULTS/download-matrix"
fi
if [ "$PATIENT_LAYOUT" -eq 1 ]; then
  echo "Patient enlarged-text gate: Chromium, Firefox and WebKit (Safari engine, not native Safari). Missing engines are failures."
  if [ "$#" -eq 0 ]; then
    # Reference setup legitimately provisions MR credentials. Keep its actor
    # budget separate from the larger Doctor/Patient baseline release suite.
    sh "$ROOT/scripts/run-authenticated-previews.sh" artifacts/evexia-portal/tests/patients-layout.preview.spec.mjs
  else
    timed preview:patient-layout-matrix pnpm exec playwright test --config=playwright.patients.config.mjs --workers=1 --output="$RESULTS/patient-layout-matrix"
  fi
fi
if [ "$ISOLATE_MR" -eq 1 ]; then
  echo "MR credential flows: separate private database, listeners and audit budget."
  sh "$ROOT/scripts/run-authenticated-previews.sh" artifacts/evexia-portal/tests/mrs-backend.preview.spec.mjs
fi
if [ "$ISOLATE_CONCURRENT_STAFF" -eq 1 ]; then
  sh "$ROOT/scripts/run-authenticated-previews.sh" artifacts/evexia-portal/tests/concurrent-staff-sessions.preview.spec.mjs
fi
if [ "$ISOLATE_MR_WORKSPACE" -eq 1 ]; then
  sh "$ROOT/scripts/run-authenticated-previews.sh" artifacts/evexia-portal/tests/mr-workspace.preview.spec.mjs
fi
if [ "$ISOLATE_PRODUCT_MEMBERS" -eq 1 ]; then
  sh "$ROOT/scripts/run-authenticated-previews.sh" artifacts/evexia-portal/tests/product-members.preview.spec.mjs
fi
if [ "$ISOLATE_SALES_TARGET" -eq 1 ]; then
  echo "Sales Target flows: separate private database, listeners and MR credential budget."
  sh "$ROOT/scripts/run-authenticated-previews.sh" artifacts/evexia-portal/tests/sales-targets-backend.preview.spec.mjs
fi
if [ "$ISOLATE_OPENING_BALANCE" -eq 1 ]; then
  echo "Opening Balance reference fixtures: separate private database, listeners and credential audit budget."
  sh "$ROOT/scripts/run-authenticated-previews.sh" artifacts/evexia-portal/tests/opening-balances-backend.preview.spec.mjs
fi
if [ "$ISOLATE_MASTER_STAFF" -eq 1 ]; then
  echo "Staff master matrix: separate private database, listeners and directory."
  sh "$ROOT/scripts/run-authenticated-previews.sh" artifacts/evexia-portal/tests/master-staff-permissions.preview.spec.mjs
fi
if [ "$ISOLATE_ORDERS" -eq 1 ]; then
  echo "Orders navigation: separate private database, staff directory and role assignments."
  sh "$ROOT/scripts/run-authenticated-previews.sh" artifacts/evexia-portal/tests/orders-navigation.preview.spec.mjs
fi
if [ "$ISOLATE_DIRECTORY_DELETION" -eq 1 ]; then
  echo "Directory deletion: separate private database, credential ledger and result directory."
  sh "$ROOT/scripts/run-authenticated-previews.sh" artifacts/evexia-portal/tests/directory-deletion.preview.spec.mjs
fi
if [ "$ISOLATE_ROLE_LIFECYCLE" -eq 1 ]; then
  echo "Role lifecycle remediation: separate private database, listeners and history."
  sh "$ROOT/scripts/run-authenticated-previews.sh" artifacts/evexia-portal/tests/role-lifecycle.preview.spec.mjs
fi
if [ "$ISOLATE_PATIENT" -eq 1 ]; then
  echo "Patient reference workflows: separate private database and credential budget."
  sh "$ROOT/scripts/run-authenticated-previews.sh" artifacts/evexia-portal/tests/patients-backend.preview.spec.mjs
fi