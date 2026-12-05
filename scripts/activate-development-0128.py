#!/usr/bin/env python3
"""Explicit original-development-only 0124 -> 0128 operator. Never run by startup.

Requires separately authorized execution, independently reviewed source/recovery
digests and an existing archive. Does not generate evidence, back up, restore,
start services, send mail or run test/release/preflight commands.
"""
import argparse
from contextlib import ExitStack
from contextvars import ContextVar
import json
import os
from pathlib import Path
import re
import sys

from doctor_scheduling_activation import (
    BACKEND, BINDING, PREDECESSOR, ROOT, TARGET, WORKSPACE,
    Blocked, load_module, require, reviewed_plan, source_digest,
)
from doctor_scheduling_activation import catalog, evidence

sys.path.insert(0, str(BACKEND))

_stage = ContextVar("development_0128_diagnostic_stage", default="operator_entry")


def failure_diagnostic(error):
    """Source-owned stage and bounded exception identifiers, never error text."""
    types = []
    states = set()
    seen = set()
    current = error
    while isinstance(current, BaseException) and id(current) not in seen and len(seen) < 8:
        seen.add(id(current))
        name = type(current).__name__
        types.append(name if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,79}", name)
                     else "Exception")
        state = getattr(current, "sqlstate", None)
        if isinstance(state, str) and re.fullmatch(r"[0-9A-Z]{5}", state):
            states.add(state)
        original = getattr(current, "orig", None)
        current = (current.__cause__ or
                   (original if isinstance(original, BaseException) else None) or
                   current.__context__)
    return dict(stage=_stage.get(), exception_types=types, sqlstates=sorted(states))


def parser():
    result = argparse.ArgumentParser(description=__doc__)
    result.add_argument("--execute-approved-0124-to-0128", action="store_true", required=True)
    result.add_argument("--attest-original-route-and-stopped-writers", action="store_true", required=True)
    result.add_argument("--attest-workflows-and-delivery-workers-stopped", action="store_true", required=True)
    result.add_argument("--attest-independent-key-recovery", action="store_true", required=True)
    result.add_argument("--approved-source-sha256", required=True)
    result.add_argument("--recovery-receipt", required=True)
    result.add_argument("--approved-receipt-sha256", required=True)
    result.add_argument("--archive", required=True)
    result.add_argument("--report", required=True)
    return result


def exact_revision(connection, revision):
    require(list(connection.exec_driver_sql(
        "SELECT version_num FROM public.alembic_version").scalars()) == [revision],
        "EXACT_SINGLE_REVISION_REQUIRED_NO_REPLAY")


def local_processes_stopped():
    """Reject known local runners; independent original-route attestation remains required."""
    forbidden = {"uvicorn", "uvicorn.exe", "vite", "vite.js", "local-release-checks.py",
                 "start-development-api.sh", "start-development-web.sh",
                 "start-development-scanner.sh", "post-merge.sh"}
    for process in Path("/proc").iterdir():
        if not process.name.isdigit() or process.name == str(os.getpid()):
            continue
        try:
            if process.stat().st_uid != os.geteuid():
                continue
            arguments = (process / "cmdline").read_bytes().split(b"\0")
        except (FileNotFoundError, ProcessLookupError):
            continue
        require(not any(Path(arg.decode(errors="replace")).name in forbidden
                        for arg in arguments if arg), "LOCAL_SERVICES_OR_RELEASE_RUNNERS_ACTIVE")


def source_unchanged(args, sync):
    require(source_digest() == args.approved_source_sha256, "REVIEWED_SOURCE_BYTES_CHANGED")
    return reviewed_plan(sync)


def migrate(connection):
    """No injectable readiness or target; retain every runtime predecessor probe."""
    _stage.set("migration_and_readiness_imports")
    from alembic import command
    from alembic.config import Config
    from sqlalchemy.orm import Session
    from app.api.v1.system import readiness
    from app.services.low_stock_settings import ready as low_stock_ready
    _stage.set("alembic_configuration")
    config = Config(str(BACKEND / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND / "alembic"))
    config.attributes["connection"] = connection
    _stage.set("alembic_upgrade_to_0128")
    command.upgrade(config, TARGET)
    _stage.set("runtime_readiness")
    with Session(bind=connection, join_transaction_mode="create_savepoint") as db:
        readiness(db)
        _stage.set("low_stock_readiness")
        low_stock_ready(db)


def activate(args):
    # Refuse a task fork before application configuration, database connection,
    # archive inspection or importing a migration module.
    _stage.set("original_workspace_and_execution_attestations")
    require(os.environ.get("REPL_ID") == WORKSPACE
            and os.environ.get("APP_ENV") == "development",
            "ORIGINAL_DEVELOPMENT_WORKSPACE_REQUIRED")
    require(args.execute_approved_0124_to_0128
            and args.attest_original_route_and_stopped_writers
            and args.attest_workflows_and_delivery_workers_stopped
            and args.attest_independent_key_recovery, "EXPLICIT_EXECUTION_ATTESTATIONS_REQUIRED")
    _stage.set("local_process_isolation")
    local_processes_stopped()
    _stage.set("approved_source_digest")
    require(evidence.sha(args.approved_source_sha256)
            and source_digest() == args.approved_source_sha256, "INDEPENDENT_SOURCE_REVIEW_REQUIRED")
    _stage.set("approved_recovery_receipt")
    receipt = evidence.receipt(args.recovery_receipt, args.approved_receipt_sha256,
                               args.approved_source_sha256)
    _stage.set("private_report_paths")
    prepared = evidence.report_path(args.report)
    committed_report = evidence.report_path(str(prepared) + ".committed")
    failed_report = evidence.report_path(str(prepared) + ".failed")
    require(prepared not in {evidence.private_path(args.recovery_receipt),
                             evidence.private_path(args.archive)},
            "REPORT_MUST_NOT_REPLACE_RECOVERY_INPUT")
    _stage.set("retained_archive_digest")
    evidence.verify_archive(args.archive, receipt["archive"]["sha256"])
    _stage.set("development_guard_imports")
    sync = load_module("scheduling_development_sync", "scripts/development-sync.py")
    review = load_module("scheduling_development_review", "scripts/review-development-schema.py")

    _stage.set("development_database_configuration")
    from app.core.config import get_settings
    from sqlalchemy import create_engine
    from psycopg import sql
    settings = get_settings()
    require(settings.app_env == "development", "DEVELOPMENT_CONFIGURATION_REQUIRED")
    engine = create_engine(settings.database_url.replace("postgresql://", "postgresql+psycopg://", 1),
                           hide_parameters=True)
    commit_started = False
    commit_acknowledged = False
    try:
        with ExitStack() as stack:
            # Exclude the normal source refresher through final commit evidence.
            _stage.set("source_metadata_lock")
            stack.enter_context(review.metadata_lock(ROOT))
            _stage.set("reviewed_migration_plan")
            plan = source_unchanged(args, sync)
            _stage.set("frozen_scheduling_defaults")
            seed_module = load_module("scheduling_frozen_defaults",
                "artifacts/api-server/backend/alembic/versions/0128_allergy_scheduling.py")
            _stage.set("original_database_connection")
            with engine.connect() as connection:
                with connection.begin():
                    _stage.set("transaction_configuration")
                    connection.exec_driver_sql("SET LOCAL search_path=pg_catalog,public")
                    connection.exec_driver_sql("SET LOCAL lock_timeout='10s'")
                    connection.exec_driver_sql("SET LOCAL statement_timeout='120s'")
                    connection.exec_driver_sql("SET LOCAL TIME ZONE 'UTC'")
                    _stage.set("original_target_and_operator_lock")
                    sync.target_matches(settings, connection, BINDING)
                    require(connection.exec_driver_sql(
                        "SELECT pg_try_advisory_xact_lock(145002)").scalar_one(),
                        "ANOTHER_DEVELOPMENT_OPERATOR_ACTIVE")
                    _stage.set("exact_predecessor_and_writer_locks")
                    exact_revision(connection, PREDECESSOR)
                    raw = connection.connection.driver_connection
                    table_names = catalog.tables(raw)
                    require(table_names, "PREDECESSOR_TABLES_REQUIRED")
                    raw.execute(sql.SQL("LOCK TABLE {} IN SHARE MODE").format(
                        sql.SQL(",").join(sql.Identifier(*t) for t in table_names)))
                    _stage.set("locked_target_source_and_predecessor")
                    sync.target_matches(settings, connection, BINDING)
                    exact_revision(connection, PREDECESSOR)
                    source_unchanged(args, sync)
                    catalog.predecessor(raw)
                    _stage.set("existing_document_capabilities")
                    documents = catalog.document_fingerprint(connection)
                    _stage.set("locked_recovery_baseline")
                    baseline = dict(tables=catalog.inventory(raw),
                                    catalog_sha256=catalog.catalog_digest(raw),
                                    sequences_sha256=catalog.sequences_digest(raw))
                    require(baseline == receipt["baseline"], "RECOVERY_DOES_NOT_COVER_CURRENT_PREDECESSOR")
                    # Re-read approved private evidence and archive after waiting
                    # for locks. Never mint a receipt from the observed live DB.
                    _stage.set("locked_recovery_input_revalidation")
                    require(evidence.receipt(args.recovery_receipt,
                            args.approved_receipt_sha256, args.approved_source_sha256) == receipt,
                            "REVIEWED_RECOVERY_EVIDENCE_CHANGED")
                    evidence.verify_archive(args.archive, receipt["archive"]["sha256"])
                    source_unchanged(args, sync)
                    local_processes_stopped()
                    migrate(connection)
                    _stage.set("target_revision_and_preservation_guards")
                    exact_revision(connection, TARGET)
                    catalog.postconditions(connection, baseline["tables"],
                        baseline["sequences_sha256"], documents, seed_module.SEEDS)
                    _stage.set("final_source_target_and_process_guards")
                    source_unchanged(args, sync)
                    sync.target_matches(settings, connection, BINDING)
                    local_processes_stopped()
                    report = dict(format=1, status="precommit_verified_not_committed",
                        target=TARGET, predecessor=PREDECESSOR, workspace=WORKSPACE,
                        source_sha256=args.approved_source_sha256,
                        receipt_sha256=args.approved_receipt_sha256,
                        archive_sha256=receipt["archive"]["sha256"],
                        pending=plan["pending"], scheduling_availability="unverified",
                        services_started=False, delivery_authorized=False)
                    _stage.set("precommit_report")
                    evidence.write_report(prepared, report)
                    _stage.set("transaction_commit")
                    commit_started = True
                commit_acknowledged = True
                # Independent postcommit transaction, never an automatic replay.
                _stage.set("postcommit_revision_reconciliation")
                with connection.begin():
                    sync.target_matches(settings, connection, BINDING)
                    exact_revision(connection, TARGET)
                _stage.set("committed_report")
                evidence.write_report(committed_report, dict(report, status="schema_activation_committed"))
        print(json.dumps(dict(result="SCHEMA_ACTIVATED", schema=TARGET,
                              scheduling_availability="UNVERIFIED", services_started=False)))
        return 0
    except BaseException as error:
        diagnostic = failure_diagnostic(error)
        failure = dict(result="ACTIVATION_NOT_CONFIRMED",
            commit_started=commit_started, commit_acknowledged=commit_acknowledged,
            diagnostic=diagnostic,
            action="Keep services stopped; reconcile target, revision and private reports read-only. "
                   "Do not replay, stamp, downgrade or restore automatically.")
        try:
            evidence.write_report(failed_report, dict(
                format=1, target=TARGET,
                source_sha256=args.approved_source_sha256,
                receipt_sha256=args.approved_receipt_sha256,
                **failure,
            ))
            failure["private_failure_report_written"] = True
        except Exception:
            # Never replace the original failure or overwrite existing evidence.
            failure["private_failure_report_written"] = False
        print(json.dumps(failure), file=sys.stderr)
        raise
    finally:
        engine.dispose()


if __name__ == "__main__":
    try:
        raise SystemExit(activate(parser().parse_args()))
    except Blocked as exc:
        print("DEVELOPMENT_0128_BLOCKED: " + str(exc), file=sys.stderr)
        print(json.dumps(failure_diagnostic(exc)), file=sys.stderr)
        raise SystemExit(1)
    except KeyboardInterrupt:
        print("DEVELOPMENT_0128_INTERRUPTED: keep services stopped and reconcile privately.",
              file=sys.stderr)
        raise SystemExit(130)
    except Exception as exc:
        # No SQL, parameters, credentials, paths, business data or traceback.
        print("DEVELOPMENT_0128_BLOCKED: unexpected failure; reconcile privately before retry.",
              file=sys.stderr)
        print(json.dumps(failure_diagnostic(exc)), file=sys.stderr)
        raise SystemExit(1)
