"""Explicit development-only singleton recovery. Never imported by app startup."""
import argparse
import hashlib
import json
import logging
import os
from pathlib import Path
import re
import stat
import sys

from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from app.core.config import get_settings
from app.schemas.pr_batches import PRBatchPolicy
from app.services.purchase_received_crypto import PRError, ReceiptCrypto

TABLES = ("pr_batch_settings", "pr_batch_counters", "pr_batch_allocations")
MAX_EVIDENCE_BYTES = 32768


class RecoveryBlocked(Exception):
    """Only fixed, non-sensitive messages may reach the operator."""


def require(condition, message):
    if not condition:
        raise RecoveryBlocked(message)


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, "Duplicate recovery evidence fields.")
        result[key] = value
    return result


def read_evidence(filename, approved_sha256):
    require(bool(re.fullmatch(r"[0-9a-f]{64}", approved_sha256)),
            "An independently reviewed evidence SHA256 is required.")
    path = Path(filename)
    require(path.is_absolute() and path == path.resolve(),
            "Use a canonical absolute private evidence path.")
    parent = path.parent.stat()
    require(parent.st_uid == os.geteuid() and not parent.st_mode & 0o077,
            "Evidence requires a private operator-owned directory.")
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        info = os.fstat(fd)
        require(stat.S_ISREG(info.st_mode) and info.st_uid == os.geteuid()
                and not info.st_mode & 0o077 and 0 < info.st_size <= MAX_EVIDENCE_BYTES,
                "Evidence must be a bounded private operator-owned regular file.")
        with os.fdopen(fd, "rb", closefd=False) as source:
            raw = source.read(MAX_EVIDENCE_BYTES + 1)
        require(len(raw) <= MAX_EVIDENCE_BYTES
                and hashlib.sha256(raw).hexdigest() == approved_sha256,
                "Evidence does not match the independently approved bytes.")
        return json.loads(raw, object_pairs_hook=unique_object)
    finally:
        os.close(fd)


def validate_evidence(evidence):
    require(isinstance(evidence, dict) and set(evidence) == {
        "format", "target", "source_reference", "history_review_complete",
        "latest_state_confirmed", "kind", "row",
    }, "Exact reviewed recovery evidence is required.")
    require(type(evidence["format"]) is int and evidence["format"] == 1,
            "Unsupported recovery evidence format.")
    target = evidence["target"]
    require(isinstance(target, dict) and set(target) == {
        "workspace_id", "host", "port", "database", "cluster", "oid", "revision",
    }, "Complete independently confirmed development target required.")
    require(all(isinstance(target[k], str) and target[k] and len(target[k]) <= 200
                for k in ("workspace_id", "host", "database", "cluster", "revision"))
            and target["cluster"].isdigit()
            and type(target["port"]) is int and 0 < target["port"] < 65536
            and type(target["oid"]) is int and target["oid"] > 0,
            "Invalid reviewed target identity.")
    require(isinstance(evidence["source_reference"], str)
            and 0 < len(evidence["source_reference"].strip()) <= 400
            and evidence["history_review_complete"] is True
            and evidence["latest_state_confirmed"] is True,
            "Authoritative source and complete latest-state review required; absence is not proof.")
    require(evidence["kind"] in ("proven_uninitialized", "authoritative_snapshot"),
            "Use proven initialization history or an authoritative settings snapshot.")
    row = evidence["row"]
    require(isinstance(row, dict) and set(row) == {"id", "version", "payload_ciphertext"}
            and type(row["id"]) is int and row["id"] == 1
            and type(row["version"]) is int and 1 <= row["version"] < 2147483647,
            "Exact saved singleton identity and usable version required.")
    payload = row["payload_ciphertext"]
    require((payload is None and row["version"] == 1)
            or (isinstance(payload, str) and payload.startswith("v1:")
                and len(payload) <= 8192 and row["version"] >= 2),
            "Invalid saved settings envelope/version; plaintext policy input is not accepted.")
    if evidence["kind"] == "proven_uninitialized":
        require(row == {"id": 1, "version": 1, "payload_ciphertext": None},
                "Proven uninitialized history permits only the canonical initial marker.")
    return target, row


def validate_policy(row, crypto):
    if row["payload_ciphertext"] is None:
        require(row["version"] == 1, "Saved initial marker is invalid; no changes applied.")
    else:
        # Authenticate the original owner/purpose; never print or re-seal it.
        try:
            PRBatchPolicy.model_validate(crypto.open(1, "batch-settings", row["payload_ciphertext"]))
        except (PRError, ValueError, TypeError):
            raise RecoveryBlocked(
                "Saved batch policy is unreadable; matching PR keys and authoritative settings "
                "are required. No changes applied.") from None


def recover(connection, evidence, crypto):
    """Caller owns the transaction. No counter, receipt, auth or draft writes."""
    target, candidate = validate_evidence(evidence)
    connection.execute(text("SET LOCAL search_path = pg_catalog, public"))
    connection.execute(text("SET LOCAL lock_timeout = '3s'"))
    connection.execute(text("SET LOCAL statement_timeout = '5s'"))
    identity = connection.execute(text("""
        SELECT current_database(), (SELECT system_identifier::text FROM pg_control_system()),
               (SELECT oid FROM pg_database WHERE datname=current_database()), pg_is_in_recovery()
    """)).one()
    require(tuple(identity) == (target["database"], target["cluster"], target["oid"], False),
            "Approved development database identity mismatch; zero changes applied.")
    require(connection.scalar(text("SELECT pg_try_advisory_xact_lock(145002)")),
            "Another operator is active; zero changes applied.")
    require(all(connection.scalar(text("SELECT to_regclass(:name) IS NOT NULL"),
                                  {"name": "public." + table})
                for table in (*TABLES, "alembic_version")),
            "Batch schema is unavailable; recovery does not create tables or migrate.")
    # These locks exclude ordinary INSERT/UPDATE/DELETE, including non-cooperating
    # writers. Plain reads remain possible; NOWAIT avoids waiting behind live work.
    connection.execute(text(
        "LOCK TABLE public.alembic_version IN SHARE MODE NOWAIT"))
    connection.execute(text(
        "LOCK TABLE public.pr_batch_settings, public.pr_batch_counters, "
        "public.pr_batch_allocations IN EXCLUSIVE MODE NOWAIT"))
    require(connection.execute(text(
        "SELECT version_num FROM public.alembic_version LIMIT 2")).scalars().all()
        == [target["revision"]],
        "Reviewed development revision mismatch; zero changes applied.")
    existing = connection.execute(text(
        "SELECT id, version, payload_ciphertext FROM public.pr_batch_settings LIMIT 2"
    )).mappings().all()
    if existing:
        require(len(existing) == 1 and existing[0]["id"] == 1
                and existing[0]["version"] >= 1,
                "Unexpected settings rows; no changes applied.")
        validate_policy(existing[0], crypto)
        return "EXISTING_VALID_CONFIGURATION_UNCHANGED"
    validate_policy(candidate, crypto)
    if candidate["payload_ciphertext"] is None:
        require(not connection.scalar(text("SELECT EXISTS(SELECT 1 FROM public.pr_batch_counters)"))
                and not connection.scalar(text("SELECT EXISTS(SELECT 1 FROM public.pr_batch_allocations)")),
                "Allocation evidence prevents initial-marker recovery; authoritative saved policy required.")
    # No upsert: a conflicting record must never be overwritten. Locks and one
    # transaction serialize concurrent recoveries and normal settings writes.
    connection.execute(text("""
        INSERT INTO public.pr_batch_settings (id, version, payload_ciphertext)
        VALUES (1, :version, :payload_ciphertext)
    """), {"version": candidate["version"], "payload_ciphertext": candidate["payload_ciphertext"]})
    return "MISSING_CONFIGURATION_RESTORED"


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--evidence", required=True)
    parser.add_argument("--approve-evidence-sha256", required=True,
                        help="Human approval of independently reviewed target/history/snapshot bytes.")
    parser.add_argument("--apply", required=True, action="store_true")
    args = parser.parse_args(argv)
    engine = None
    try:
        evidence = read_evidence(args.evidence, args.approve_evidence_sha256)
        target, _ = validate_evidence(evidence)
        settings = get_settings()
        require(settings.app_env == "development" and os.environ.get("APP_ENV") == "development",
                "Explicit APP_ENV=development is required; production is unsupported.")
        require(os.environ.get("REPL_ID") == target["workspace_id"],
                "Approved original workspace required; copied target metadata does not authorize a fork.")
        require(not any(logging.getLogger(name).isEnabledFor(logging.INFO)
                        for name in ("sqlalchemy.engine", "sqlalchemy.engine.Engine")),
                "SQL parameter logging must be disabled.")
        url = make_url(settings.database_url)
        require(url.drivername in ("postgresql", "postgresql+psycopg")
                and (url.host, url.port or 5432, url.database)
                == (target["host"], target["port"], target["database"])
                and set(url.query) <= {"sslmode", "sslrootcert", "sslcert", "sslkey", "channel_binding"},
                "Configured endpoint differs from independently approved development target.")
        crypto = ReceiptCrypto(settings)
        engine = create_engine(url.set(drivername="postgresql+psycopg"),
                               hide_parameters=True, echo=False,
                               connect_args={"connect_timeout": 5})
        with engine.begin() as connection:
            result = recover(connection, evidence, crypto)
        print("BATCH_RECOVERY: " + result)
        return 0
    except RecoveryBlocked as exc:
        print("BATCH_RECOVERY_BLOCKED: " + str(exc), file=sys.stderr)
        return 1
    except Exception:
        # Never print DB errors, evidence, ciphertext, decrypted policy or config.
        print("BATCH_RECOVERY_BLOCKED: Evidence, encryption or database operation unavailable; "
              "transaction not confirmed. Reinspect the singleton before retrying.", file=sys.stderr)
        return 1
    finally:
        if engine is not None:
            engine.dispose()


if __name__ == "__main__":
    sys.exit(main())
