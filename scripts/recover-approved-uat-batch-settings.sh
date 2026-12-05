#!/bin/sh
# One approved UAT operation only. No deploy, startup, migration or test runner.
# Execute, never source. See docs/pr-batch-number-settings.md for provenance.
set -eu

if [ "$#" -ne 1 ] || [ "$1" != "--approve-initial-marker-recovery" ]; then
  echo "UAT_BATCH_RECOVERY_BLOCKED: Explicit approved initial-marker operation required." >&2
  exit 1
fi
if [ "$(pwd -P)" != "/var/www/admin-uat.allergyevexia.in" ]; then
  echo "UAT_BATCH_RECOVERY_BLOCKED: Run only from the approved UAT checkout." >&2
  exit 1
fi

# Pin the container ID before inspecting/executing: a replacement under the
# same friendly name must not redirect this operation to a different image.
container=$(docker inspect --format '{{.Id}}' evexia-backend)
identity=$(docker inspect --format '{{.Name}}|{{.Image}}|{{.State.Running}}|{{range $name, $_ := .NetworkSettings.Networks}}{{$name}};{{end}}' "$container")
expected='/evexia-backend|sha256:ece648cda212a7c3a181b23e3ec30d45c2ae5972c8b016208033b5fa9b23781e|true|newuatallergyevexiain_default;'
if [ "$identity" != "$expected" ]; then
  echo "UAT_BATCH_RECOVERY_BLOCKED: Approved running backend identity changed." >&2
  exit 1
fi

docker exec -i "$container" /workspace/.venv/bin/python -B - <<'PY'
import hashlib
import logging
import os
from pathlib import Path
import sys

# Suppress all SQL/import logging before loading the existing operator library.
logging.disable(logging.CRITICAL)
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from app.core.config import get_settings
from app.services.purchase_received_crypto import ReceiptCrypto
from app import pr_batch_recovery as recovery

engine = None
try:
    recovery.require(
        hashlib.sha256(Path(recovery.__file__).read_bytes()).hexdigest()
        == "86fa8cb3463d1ae096a0deb3b081a9e3ebaa98bfc05bdbc32d51920df2508f71",
        "Reviewed recovery library differs; stop for source review.")
    settings = get_settings()
    recovery.require(settings.app_env == "production"
                     and os.environ.get("APP_ENV") == "production"
                     and not os.environ.get("REPL_ID"),
                     "Only the approved non-Replit production-designated UAT is eligible.")
    url = make_url(settings.database_url)
    recovery.require(
        url.drivername in ("postgresql", "postgresql+psycopg")
        and (url.host, url.port or 5432, url.database)
        == ("postgres", 5432, "newevexia_db")
        and set(url.query) <= {
            "sslmode", "sslrootcert", "sslcert", "sslkey", "channel_binding"},
        "Approved UAT database endpoint differs; zero changes applied.")

    # The shared transaction's legacy envelope calls its deployment-scope
    # field workspace_id. Here it truthfully names the operator's UAT checkout,
    # NOT a fabricated REPL_ID. This separate production-only entry point never
    # calls the development CLI, changes APP_ENV or relaxes its fork checks.
    evidence = {
        "format": 1,
        "target": {
            "workspace_id": "/var/www/admin-uat.allergyevexia.in",
            "host": "postgres", "port": 5432, "database": "newevexia_db",
            "cluster": "7695689362652876835", "oid": 16389,
            "revision": "0131_it_abroad_letter",
        },
        "source_reference": (
            "2026-12-05 UAT owner confirmed fresh database, never-saved batch "
            "policy and explicitly approved this initial-row restoration; "
            "operator confirmed the endpoint, cluster, OID, revision and keys."),
        "history_review_complete": True,
        "latest_state_confirmed": True,
        "kind": "proven_uninitialized",
        "row": {"id": 1, "version": 1, "payload_ciphertext": None},
    }
    crypto = ReceiptCrypto(settings)
    engine = create_engine(
        url.set(drivername="postgresql+psycopg"),
        echo=False, hide_parameters=True,
        connect_args={"connect_timeout": 5},
    )
    with engine.begin() as connection:
        # Existing shared operation rechecks primary cluster/OID, exact revision,
        # locks schema/settings/counters/allocations, preserves valid records,
        # and inserts the marker only when operational tables are still empty.
        result = recovery.recover(connection, evidence, crypto)
    # Only print success after the enclosing transaction has committed.
    print("UAT_BATCH_RECOVERY: " + result)
except recovery.RecoveryBlocked as exc:
    print("UAT_BATCH_RECOVERY_BLOCKED: " + str(exc), file=sys.stderr)
    sys.exit(1)
except Exception:
    print("UAT_BATCH_RECOVERY_BLOCKED: Operation outcome not confirmed. "
          "Reinspect the settings row before retrying; do not reseed.",
          file=sys.stderr)
    sys.exit(1)
finally:
    if engine is not None:
        engine.dispose()
PY
