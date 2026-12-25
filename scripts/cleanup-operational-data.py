#!/usr/bin/env python3
"""Guarded operational data cleanup script for Development and UAT environments.

Defaults to a read-only dry run. When executed with explicit confirmation flags,
clears all operational data, master records, MR/Doctor/Patient directories and
clinical/scheduling/spotlight/target records, orders/drafts/shipments/settlements,
procurement/inventory ledgers, non-Super-Admin staff and custom roles, and
audit/activity/notification logs in a single atomic PostgreSQL transaction.

Preserves ONLY:
- The protected Super Admin account (and its identifier reservations)
- System settings (communication/SMTP configs, email/notification templates,
  GST/invoice/low-stock/free-kit/PR-batch/precision singleton settings,
  domain/hostname policies, crypto state, schema version, and Stellergo library)

Operational uploaded files are deleted from the configured local or S3 storage
backend AFTER the database transaction commits, while Stellergo library assets
and invoice-settings objects are explicitly excluded and untouched.
"""

from __future__ import annotations

import argparse
from collections import defaultdict, deque
from dataclasses import dataclass, field
import json
from pathlib import Path
import sys
from typing import Any

BACKEND_ROOT = Path(__file__).resolve().parents[1] / "artifacts" / "api-server" / "backend"
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.db.session import session_factory
from app.services.storage import StorageService, get_storage

CLEANUP_LOCK_ID = 2437001

FINGERPRINT_SQL = """
SELECT md5(current_database() || ':' ||
  (SELECT oid::text FROM pg_database WHERE datname = current_database()) || ':' ||
  (SELECT id::text FROM users WHERE is_protected_system_admin))
"""

# ---------------------------------------------------------------------------
# Exhaustive public-schema classification
# Every table in `public` must appear in exactly ONE of the three sets below.
# Any unclassified table causes a fail-closed abort before any write occurs.
# ---------------------------------------------------------------------------

PRESERVE_TABLES: frozenset[str] = frozenset({
    # Schema & cryptographic/runtime singletons
    "alembic_version",
    "account_crypto_state",
    "directory_crypto_stage",
    "doctor_download_history_epoch",
    # Communication & notification templates
    "communication_channels",
    "communication_configurations",
    "email_templates",
    "order_event_templates",
    "inventory_expiry_templates",
    # Domain & hostname policies
    "domain_policies",
    "role_hostnames",
    # Financial, invoice, quota, batch, low-stock & precision settings
    "gst_settings",
    "gst_policy_revisions",
    "invoice_settings_revisions",
    "invoice_settings_requests",
    "free_kit_policy",
    "low_stock_settings",
    "low_stock_schedule",
    "low_stock_settings_requests",
    "pr_batch_settings",
    "quantity_precision_boundary",
    # Stellergo library assets
    "stellergo_allergens",
    "stellergo_templates",
    "stellergo_template_visibility",
})

# Tables cleared except for rows belonging to the protected Super Admin account.
PARTIAL_DELETE_TABLES: frozenset[str] = frozenset({
    "users",
    "account_identifier_reservations",
})

# Operational, master, directory, clinical, order, financial, inventory, staff,
# custom role, session, and log tables completely cleared during cleanup.
DELETE_TABLES: frozenset[str] = frozenset({
    # Talk to Data chats and usage log
    "talk_exchanges",
    "talk_chats",
    # Master-dependent settings tied to deleted categories / allergens / locations
    "immunotherapy_dilution_material",
    "immunotherapy_extract_settings",
    "it_combination_requests",
    "it_combination_rule_status",
    "it_combination_tariffs",
    "quantity_precision_locations",
    "quantity_precision_snapshots",
    "quantity_precision_thresholds",
    # Batch counters & allocations
    "immunotherapy_batch_counters",
    "pr_batch_allocations",
    "pr_batch_counters",
    # Master catalogues
    "zones",
    "headquarters",
    "headquarter_areas",
    "storage_locations",
    "product_categories",
    "product_category_tags",
    "product_category_tag_assignments",
    "allergen_products",
    "combo_products",
    "combo_product_revisions",
    "combo_product_members",
    "product_requests",
    "vendors",
    "courier_partners",
    "designations",
    "hsn_mappings",
    "hsn_changes",
    "languages",
    "language_changes",
    "symptoms",
    "custom_symptom_decisions",
    # Non-Super-Admin staff & custom roles
    "custom_roles",
    "staff_login_identifiers",
    "staff_profiles",
    # MR, Doctor & Patient directories, accounts, assignments & targets
    "mr_directory",
    "mr_profiles",
    "mr_zone_assignments",
    "doctor_accounts",
    "doctor_assignment_events",
    "doctor_directory",
    "doctor_staff_email_releases",
    "patient_assignment_events",
    "patient_directory",
    "patients",
    "opening_balances",
    "opening_balance_import_reviews",
    "sales_targets",
    "sales_achievement_history",
    "doctor_follow_ups",
    "doctor_patient_engagement",
    # Allergy scheduling, clinical results, episodes & Doctor Spotlight
    "allergy_appointment_events",
    "allergy_appointments",
    "allergy_clinical_reviews",
    "allergy_conducted",
    "allergy_reports",
    "allergy_result_revisions",
    "doctor_download_bindings",
    "doctor_episode_images",
    "doctor_episodes",
    "doctor_testimonial_images",
    "doctor_testimonials",
    "spotlight_consent_batches",
    "spotlight_consent_decisions",
    "spotlight_consent_events",
    "spotlight_consent_groups",
    "spotlight_consent_items",
    "spotlight_deletions",
    "spotlight_disclosures",
    "spotlight_edit_receipts",
    "spotlight_presentations",
    "spotlight_revisions",
    # Orders, drafts, documents, attachments, cancellations & free-kit usage
    "imm_document_objects",
    "imm_document_scopes",
    "imm_label_states",
    "immunotherapy_attachments",
    "immunotherapy_items",
    "immunotherapy_orders",
    "immunotherapy_requests",
    "kits_attachments",
    "kits_orders",
    "kits_requests",
    "free_kit_use",
    "lupin_attachments",
    "lupin_order_patients",
    "lupin_orders",
    "lupin_requests",
    "spt_order_patients",
    "spt_orders",
    "spt_patients",
    "spt_requests",
    "order_cancellation_requests",
    "order_draft_attachments",
    "order_draft_requests",
    "order_drafts",
    # Settlements & credit notes
    "settlement_batches",
    "settlement_credit_notes",
    "settlement_credit_requests",
    "settlement_credit_reversals",
    "settlement_entries",
    "settlement_rejections",
    # Procurement (Purchase Orders & Receipts)
    "procurement_documents",
    "purchase_order_audit",
    "purchase_order_lines",
    "purchase_order_requests",
    "purchase_orders",
    "purchase_receipt_history",
    "purchase_receipt_requests",
    "purchase_receipt_sources",
    "purchase_receipts",
    # Inventory, opening stock, in-house stock, expiry & finished units
    "in_house_postings",
    "in_house_stock",
    "in_house_stock_requests",
    "inventory_adjustment_requests",
    "inventory_adjustments",
    "inventory_balances",
    "inventory_batch_costs",
    "inventory_expiry_digests",
    "inventory_expiry_disposals",
    "inventory_expiry_requests",
    "inventory_expiry_scans",
    "inventory_expiry_separations",
    "inventory_finished_events",
    "inventory_finished_returns",
    "inventory_finished_units",
    "inventory_lots",
    "inventory_manual_consumptions",
    "inventory_movements",
    "inventory_postings",
    "inventory_receipt_states",
    "inventory_requests",
    "opening_stock",
    "opening_stock_requests",
    "opening_stock_revisions",
    "product_assemblies",
    # Files, download grants, sessions, audit/activity & notification logs
    "files",
    "download_grants",
    "download_logs",
    "audit_events",
    "auth_sessions",
    "refresh_sessions",
    "login_attempts",
    "email_attempts",
    "order_notification_alerts",
    "order_notification_deliveries",
    "order_notification_events",
    "order_notification_origins",
    "low_stock_deliveries",
    "low_stock_occurrence_deliveries",
    "low_stock_occurrences",
    "low_stock_weeks",
})

# Actor FK columns on preserved settings tables reassigned to the protected
# Super Admin account (only where currently non-NULL and != super_admin_id).
PRESERVED_ACTOR_RECONCILIATIONS: tuple[tuple[str, str], ...] = (
    ("communication_configurations", "created_by"),
    ("communication_configurations", "updated_by"),
    ("domain_policies", "created_by"),
    ("domain_policies", "updated_by"),
    ("role_hostnames", "created_by"),
    ("role_hostnames", "updated_by"),
    ("email_templates", "created_by"),
    ("email_templates", "updated_by"),
    ("order_event_templates", "created_by"),
    ("order_event_templates", "updated_by"),
    ("gst_policy_revisions", "actor_id"),
    ("invoice_settings_revisions", "actor_id"),
    ("invoice_settings_requests", "actor_id"),
    ("free_kit_policy", "actor_id"),
    ("low_stock_settings_requests", "actor_id"),
)

# Exhaustive public-sequence classification
RESET_SEQUENCES: frozenset[str] = frozenset({
    "allergen_number_seq",
    "doctor_number_seq",
    "immunotherapy_dilution_material_id_seq",
    "immunotherapy_order_number_seq",
    "kits_order_number_seq",
    "lupin_order_number_seq",
    "mr_login_number_seq",
    "patient_number_seq",
    "purchase_order_number_seq",
    "purchase_receipt_number_seq",
    "settlement_credit_number_seq",
    "spt_order_number_seq",
    "spt_patient_number_seq",
    "staff_account_number_seq",
    "staff_employee_number_seq",
})

PRESERVE_SEQUENCES: frozenset[str] = frozenset({
    "account_crypto_state_id_seq",
    "directory_crypto_stage_id_seq",
    "free_kit_policy_version_seq",
    "gst_policy_revisions_version_seq",
    "gst_settings_id_seq",
    "invoice_settings_revisions_version_seq",
    "low_stock_schedule_id_seq",
    "low_stock_settings_id_seq",
    "pr_batch_settings_id_seq",
    "quantity_precision_boundary_id_seq",
})

# Storage namespace allowlist and explicit preserved exclusions
OPERATIONAL_STORAGE_PREFIXES: tuple[str, ...] = (
    "patients/",
    "mrs/",
    "kits/",
    "lupin/",
    "orders/immunotherapy/",
    "staging/immunotherapy/",
    "episodes/",
    "spotlight/",
    "allergy/",
)
PRESERVED_STORAGE_PREFIXES: tuple[str, ...] = (
    "stellergo/",
    "invoice-settings/",
)

# Self-consistency assertions at import time
assert not (PRESERVE_TABLES & PARTIAL_DELETE_TABLES)
assert not (PRESERVE_TABLES & DELETE_TABLES)
assert not (PARTIAL_DELETE_TABLES & DELETE_TABLES)
assert not (RESET_SEQUENCES & PRESERVE_SEQUENCES)


class CleanupBlocked(Exception):
    """Raised when a safety guard, schema check, or precondition fails."""


@dataclass
class CleanupPlan:
    database_name: str
    fingerprint: str
    app_env: str
    alembic_revisions: list[str]
    super_admin_id: str
    delete_counts: dict[str, int]
    partial_delete_counts: dict[str, dict[str, int]]
    preserve_counts: dict[str, int]
    reconciliation_counts: dict[str, int]
    sequences_to_reset: list[dict[str, Any]]
    storage_keys: list[str]
    storage_backend: str
    storage_configured: bool
    deletion_order: list[str] = field(default_factory=list)


def _quote_ident(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def _classify_and_validate_schema(db: Session) -> tuple[set[str], dict[str, dict[str, Any]]]:
    """Fail closed if any unclassified table or sequence exists in public."""
    tables = set(db.scalars(text(
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public'"
    )))
    known_tables = PRESERVE_TABLES | PARTIAL_DELETE_TABLES | DELETE_TABLES
    unclassified_tables = sorted(tables - known_tables)
    if unclassified_tables:
        raise CleanupBlocked(
            "Unclassified public table(s) detected; update cleanup classification before running: "
            + ", ".join(unclassified_tables)
        )
    missing_preserved = sorted({"users", "alembic_version"} - tables)
    if missing_preserved:
        raise CleanupBlocked(
            "Required core table(s) missing from target database: " + ", ".join(missing_preserved)
        )

    seq_rows = db.execute(text(
        "SELECT sequencename, start_value, min_value, last_value "
        "FROM pg_sequences WHERE schemaname = 'public' ORDER BY sequencename"
    )).all()
    sequences = {
        row.sequencename: {
            "name": row.sequencename,
            "start_value": int(row.start_value),
            "min_value": int(row.min_value),
            "last_value": int(row.last_value) if row.last_value is not None else None,
        }
        for row in seq_rows
    }
    known_sequences = RESET_SEQUENCES | PRESERVE_SEQUENCES
    unclassified_sequences = sorted(set(sequences) - known_sequences)
    if unclassified_sequences:
        raise CleanupBlocked(
            "Unclassified public sequence(s) detected; update cleanup classification before running: "
            + ", ".join(unclassified_sequences)
        )
    return tables, sequences


def _verify_protected_super_admin(db: Session, *, lock: bool = False) -> str:
    sql = (
        "SELECT id::text, system_role, is_active "
        "FROM users WHERE is_protected_system_admin IS TRUE"
        + (" FOR UPDATE" if lock else "")
    )
    rows = db.execute(text(sql)).all()
    if len(rows) != 1:
        raise CleanupBlocked(
            f"Expected exactly 1 protected Super Admin account, found {len(rows)}."
        )
    row = rows[0]
    if row.system_role != "super_admin" or not row.is_active:
        raise CleanupBlocked(
            "Protected Super Admin account must be active with system_role='super_admin'."
        )
    return row.id


def _load_fk_edges(db: Session) -> list[tuple[str, str]]:
    """Return (child_table, parent_table) pairs for all non-self public FKs."""
    rows = db.execute(text("""
        SELECT DISTINCT src.relname AS child_table, dst.relname AS parent_table
        FROM pg_constraint c
        JOIN pg_class src ON src.oid = c.conrelid
        JOIN pg_class dst ON dst.oid = c.confrelid
        JOIN pg_namespace n ON n.oid = src.relnamespace
        WHERE c.contype = 'f' AND n.nspname = 'public' AND src.relname <> dst.relname
        ORDER BY src.relname, dst.relname
    """)).all()
    return [(r.child_table, r.parent_table) for r in rows]


def _compute_deletion_order(target_tables: set[str], fk_edges: list[tuple[str, str]]) -> list[str]:
    """Topological sort so child tables are always deleted before parent tables."""
    # Ensure no preserved table references a table slated for full deletion.
    bad_refs = [
        f"{child} -> {parent}"
        for child, parent in fk_edges
        if child in PRESERVE_TABLES and parent in DELETE_TABLES
    ]
    if bad_refs:
        raise CleanupBlocked(
            "Preserved table(s) have foreign keys to deleted table(s): " + ", ".join(sorted(bad_refs))
        )

    dependents: dict[str, set[str]] = defaultdict(set)
    in_degree: dict[str, int] = {t: 0 for t in target_tables}
    for child, parent in fk_edges:
        if child in target_tables and parent in target_tables:
            # child must be deleted BEFORE parent => edge child -> parent
            if parent not in dependents[child]:
                dependents[child].add(parent)
                in_degree[parent] += 1

    queue = deque(sorted(t for t, deg in in_degree.items() if deg == 0))
    order: list[str] = []
    while queue:
        node = queue.popleft()
        order.append(node)
        for nxt in sorted(dependents.get(node, ())):
            in_degree[nxt] -= 1
            if in_degree[nxt] == 0:
                queue.append(nxt)

    if len(order) != len(target_tables):
        remaining = sorted(target_tables - set(order))
        raise CleanupBlocked(
            "Foreign key cycle detected among target tables: " + ", ".join(remaining)
        )
    return order


def is_operational_storage_key(key: str) -> bool:
    if not isinstance(key, str) or not key:
        return False
    if key.startswith(PRESERVED_STORAGE_PREFIXES):
        return False
    return key.startswith(OPERATIONAL_STORAGE_PREFIXES)


def _collect_operational_storage_keys(db: Session, present_tables: set[str]) -> list[str]:
    keys: set[str] = set()

    if "files" in present_tables:
        for key in db.scalars(text("SELECT object_key FROM files WHERE object_key IS NOT NULL")):
            keys.add(key)
    if "imm_document_objects" in present_tables:
        for key in db.scalars(text("SELECT key FROM imm_document_objects WHERE key IS NOT NULL")):
            keys.add(key)
    if "doctor_episode_images" in present_tables:
        for key in db.scalars(text("SELECT object_key FROM doctor_episode_images WHERE object_key IS NOT NULL")):
            keys.add(key)
    if "doctor_testimonial_images" in present_tables:
        for key in db.scalars(text("SELECT object_key FROM doctor_testimonial_images WHERE object_key IS NOT NULL")):
            keys.add(key)
    if "allergy_reports" in present_tables:
        for row in db.execute(text("SELECT appointment_id::text, id::text FROM allergy_reports")).all():
            keys.add(f"allergy/{row[0]}/reports/{row[1]}.pdf")

    preserved_hits = sorted(k for k in keys if k.startswith(PRESERVED_STORAGE_PREFIXES))
    if preserved_hits:
        raise CleanupBlocked(
            "Refusing to delete preserved storage namespace key(s): " + ", ".join(preserved_hits[:5])
        )
    unexpected = sorted(k for k in keys if not is_operational_storage_key(k))
    if unexpected:
        raise CleanupBlocked(
            "Unexpected storage key namespace(s) encountered: " + ", ".join(unexpected[:5])
        )
    return sorted(keys)


def _storage_is_configured(settings: Settings) -> bool:
    if settings.storage_backend == "local":
        return bool(settings.local_storage_root)
    if settings.storage_backend == "s3":
        return bool(settings.s3_bucket and settings.s3_region)
    return False


def build_plan(db: Session, settings: Settings, *, lock: bool = False) -> CleanupPlan:
    present_tables, sequences = _classify_and_validate_schema(db)
    super_admin_id = _verify_protected_super_admin(db, lock=lock)
    database_name = str(db.scalar(text("SELECT current_database()")))
    fingerprint = str(db.scalar(text(FINGERPRINT_SQL)))
    alembic_revisions = list(db.scalars(text("SELECT version_num FROM alembic_version")))

    fk_edges = _load_fk_edges(db)
    present_delete = DELETE_TABLES & present_tables
    present_partial = PARTIAL_DELETE_TABLES & present_tables
    present_preserve = PRESERVE_TABLES & present_tables
    deletion_order = _compute_deletion_order(present_delete | present_partial, fk_edges)

    delete_counts: dict[str, int] = {}
    for table in sorted(present_delete):
        delete_counts[table] = int(db.scalar(text(f"SELECT count(*) FROM public.{_quote_ident(table)}")))

    partial_delete_counts: dict[str, dict[str, int]] = {}
    if "users" in present_partial:
        to_delete = int(db.scalar(text("SELECT count(*) FROM public.users WHERE NOT is_protected_system_admin")))
        to_keep = int(db.scalar(text("SELECT count(*) FROM public.users WHERE is_protected_system_admin")))
        partial_delete_counts["users"] = {"delete": to_delete, "preserve": to_keep}
    if "account_identifier_reservations" in present_partial:
        to_delete = int(db.scalar(
            text("SELECT count(*) FROM public.account_identifier_reservations WHERE user_id <> CAST(:sa AS uuid)"),
            {"sa": super_admin_id},
        ))
        to_keep = int(db.scalar(
            text("SELECT count(*) FROM public.account_identifier_reservations WHERE user_id = CAST(:sa AS uuid)"),
            {"sa": super_admin_id},
        ))
        partial_delete_counts["account_identifier_reservations"] = {"delete": to_delete, "preserve": to_keep}

    preserve_counts: dict[str, int] = {}
    for table in sorted(present_preserve):
        preserve_counts[table] = int(db.scalar(text(f"SELECT count(*) FROM public.{_quote_ident(table)}")))

    reconciliation_counts: dict[str, int] = {}
    for table, col in PRESERVED_ACTOR_RECONCILIATIONS:
        if table not in present_preserve:
            continue
        cnt = int(db.scalar(
            text(
                f"SELECT count(*) FROM public.{_quote_ident(table)} "
                f"WHERE {_quote_ident(col)} IS NOT NULL AND {_quote_ident(col)} <> CAST(:sa AS uuid)"
            ),
            {"sa": super_admin_id},
        ))
        if cnt:
            reconciliation_counts[f"{table}.{col}"] = cnt

    sequences_to_reset = [
        sequences[name] for name in sorted(RESET_SEQUENCES & set(sequences))
    ]
    storage_keys = _collect_operational_storage_keys(db, present_tables)

    return CleanupPlan(
        database_name=database_name,
        fingerprint=fingerprint,
        app_env=settings.app_env,
        alembic_revisions=alembic_revisions,
        super_admin_id=super_admin_id,
        delete_counts=delete_counts,
        partial_delete_counts=partial_delete_counts,
        preserve_counts=preserve_counts,
        reconciliation_counts=reconciliation_counts,
        sequences_to_reset=sequences_to_reset,
        storage_keys=storage_keys,
        storage_backend=settings.storage_backend,
        storage_configured=_storage_is_configured(settings),
        deletion_order=deletion_order,
    )


def validate_execution_guards(
    settings: Settings,
    plan: CleanupPlan,
    *,
    confirm_fingerprint: str | None,
    allow_uat: bool,
    confirm_uat_target: str | None,
) -> None:
    if not confirm_fingerprint or confirm_fingerprint != plan.fingerprint:
        raise CleanupBlocked(
            "Database fingerprint confirmation is required and must match the target database. "
            f"Run without --execute first to inspect target fingerprint ({plan.fingerprint})."
        )
    if settings.app_env == "production":
        if not allow_uat or not confirm_uat_target:
            raise CleanupBlocked(
                "APP_ENV=production is blocked by default. For UAT environments running with "
                "APP_ENV=production, pass BOTH --allow-uat and --confirm-uat-target <database_name>."
            )
        if confirm_uat_target != plan.database_name:
            raise CleanupBlocked(
                "UAT confirmation target does not match the connected database name."
            )
    elif settings.app_env not in ("development", "test"):
        raise CleanupBlocked(f"Unsupported APP_ENV for cleanup: {settings.app_env}")


def _delete_storage_objects(
    storage: StorageService | None, keys: list[str]
) -> dict[str, Any]:
    if not keys:
        return {"deleted": 0, "missing": 0, "failed": []}
    assert storage is not None
    deleted = 0
    missing = 0
    failed: list[dict[str, str]] = []
    for key in keys:
        if not is_operational_storage_key(key):
            failed.append({"key": key, "error": "blocked_non_operational_namespace"})
            continue
        try:
            if not storage.exists(key):
                missing += 1
                continue
            storage.delete(key)
            deleted += 1
        except Exception as exc:
            failed.append({"key": key, "error": type(exc).__name__})
    return {"deleted": deleted, "missing": missing, "failed": failed}


def execute_cleanup(
    settings: Settings,
    *,
    confirm_fingerprint: str | None,
    allow_uat: bool,
    confirm_uat_target: str | None,
    storage: StorageService | None = None,
) -> dict[str, Any]:
    factory = session_factory()
    # Preflight read-only check before opening write transaction or initializing storage
    with factory() as db:
        db.execute(text("SET TRANSACTION READ ONLY"))
        preflight = build_plan(db, settings, lock=False)
        validate_execution_guards(
            settings,
            preflight,
            confirm_fingerprint=confirm_fingerprint,
            allow_uat=allow_uat,
            confirm_uat_target=confirm_uat_target,
        )

    # Validate storage backend BEFORE committing DB deletions if operational files exist.
    resolved_storage = storage
    if resolved_storage is None and preflight.storage_keys:
        if not preflight.storage_configured:
            raise CleanupBlocked(
                f"Found {len(preflight.storage_keys)} operational storage object(s) to delete, "
                f"but storage backend '{settings.storage_backend}' is not configured."
            )
        resolved_storage = get_storage(settings)

    with factory() as db, db.begin():
        db.execute(text("SET LOCAL lock_timeout = '15s'"))
        db.execute(text("SET LOCAL statement_timeout = '120s'"))
        db.execute(text("SELECT pg_advisory_xact_lock(:lock_id)"), {"lock_id": CLEANUP_LOCK_ID})

        plan = build_plan(db, settings, lock=True)
        validate_execution_guards(
            settings,
            plan,
            confirm_fingerprint=confirm_fingerprint,
            allow_uat=allow_uat,
            confirm_uat_target=confirm_uat_target,
        )

        if resolved_storage is None and plan.storage_keys:
            if not plan.storage_configured:
                raise CleanupBlocked(
                    f"Found {len(plan.storage_keys)} operational storage object(s) to delete, "
                    f"but storage backend '{settings.storage_backend}' is not configured."
                )
            resolved_storage = get_storage(settings)

        # Determine which tables actually have user triggers to disable/re-enable.
        reconcile_tables = {
            table for table, _ in PRESERVED_ACTOR_RECONCILIATIONS
            if table in plan.preserve_counts
        }
        trigger_scope = sorted(set(plan.deletion_order) | reconcile_tables)
        tables_with_user_triggers = sorted(db.scalars(text("""
            SELECT DISTINCT c.relname
            FROM pg_trigger t
            JOIN pg_class c ON c.oid = t.tgrelid
            JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND NOT t.tgisinternal AND t.tgenabled <> 'D'
              AND c.relname = ANY(:tables)
        """), {"tables": trigger_scope}))

        for table in tables_with_user_triggers:
            db.execute(text(f"ALTER TABLE public.{_quote_ident(table)} DISABLE TRIGGER USER"))

        # 1. Reconcile actor foreign keys on preserved settings tables.
        reconciled: dict[str, int] = {}
        for table, col in PRESERVED_ACTOR_RECONCILIATIONS:
            if table not in plan.preserve_counts:
                continue
            res = db.execute(
                text(
                    f"UPDATE public.{_quote_ident(table)} "
                    f"SET {_quote_ident(col)} = CAST(:sa AS uuid) "
                    f"WHERE {_quote_ident(col)} IS NOT NULL "
                    f"AND {_quote_ident(col)} <> CAST(:sa AS uuid)"
                ),
                {"sa": plan.super_admin_id},
            )
            if res.rowcount:
                reconciled[f"{table}.{col}"] = res.rowcount

        # 2. Delete operational, master, directory, and non-Super-Admin rows in FK order.
        deleted_rows: dict[str, int] = {}
        for table in plan.deletion_order:
            if table == "users":
                res = db.execute(text("DELETE FROM public.users WHERE NOT is_protected_system_admin"))
            elif table == "account_identifier_reservations":
                res = db.execute(
                    text(
                        "DELETE FROM public.account_identifier_reservations "
                        "WHERE user_id <> CAST(:sa AS uuid)"
                    ),
                    {"sa": plan.super_admin_id},
                )
            else:
                res = db.execute(text(f"DELETE FROM public.{_quote_ident(table)}"))
            deleted_rows[table] = res.rowcount

        # 3. Re-enable every user trigger we disabled and verify none remain disabled.
        for table in tables_with_user_triggers:
            db.execute(text(f"ALTER TABLE public.{_quote_ident(table)} ENABLE TRIGGER USER"))

        still_disabled = list(db.scalars(text("""
            SELECT c.relname || '.' || t.tgname
            FROM pg_trigger t
            JOIN pg_class c ON c.oid = t.tgrelid
            JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND NOT t.tgisinternal AND t.tgenabled = 'D'
              AND c.relname = ANY(:tables)
        """), {"tables": trigger_scope}))
        if still_disabled:
            raise CleanupBlocked(
                "User trigger(s) remained disabled after cleanup: " + ", ".join(still_disabled)
            )

        # 4. Reset operational and master numbering sequences to their start values.
        sequences_reset: list[dict[str, Any]] = []
        for seq in plan.sequences_to_reset:
            db.execute(
                text("SELECT setval(:seq_name, :start_val, false)"),
                {"seq_name": f"public.{_quote_ident(seq['name'])}", "start_val": seq["start_value"]},
            )
            sequences_reset.append({"name": seq["name"], "reset_to": seq["start_value"]})

        # 5. Final invariant check before commit: Super Admin still exists and is unique.
        _verify_protected_super_admin(db, lock=False)

    # Post-commit: remove operational storage files (never Stellergo or invoice-settings).
    storage_report = _delete_storage_objects(resolved_storage, plan.storage_keys)

    return {
        "mode": "execute",
        "database": plan.database_name,
        "fingerprint": plan.fingerprint,
        "app_env": plan.app_env,
        "alembic_revisions": plan.alembic_revisions,
        "super_admin_id": plan.super_admin_id,
        "reconciled_references": reconciled,
        "deleted_rows_total": sum(deleted_rows.values()),
        "deleted_tables_with_rows": {k: v for k, v in deleted_rows.items() if v > 0},
        "preserved_tables": plan.preserve_counts,
        "sequences_reset": sequences_reset,
        "storage": {
            "backend": plan.storage_backend,
            "configured": plan.storage_configured,
            "targeted_keys": len(plan.storage_keys),
            **storage_report,
        },
    }


def format_dry_run_report(plan: CleanupPlan) -> str:
    lines = [
        "=== OPERATIONAL DATA CLEANUP DRY RUN (READ-ONLY) ===",
        f"Database:           {plan.database_name}",
        f"Fingerprint:        {plan.fingerprint}",
        f"APP_ENV:            {plan.app_env}",
        f"Alembic revision:   {', '.join(plan.alembic_revisions) or '(none)'}",
        f"Protected Admin ID: {plan.super_admin_id}",
        f"Storage backend:    {plan.storage_backend} ({'configured' if plan.storage_configured else 'not configured'})",
        "",
        f"Tables to clear ({len(plan.delete_counts)} tables, {sum(plan.delete_counts.values())} total rows):",
    ]
    for table, count in plan.delete_counts.items():
        lines.append(f"  - {table}: {count}")

    lines.append("")
    lines.append("Partial-delete tables (keeping protected Super Admin only):")
    for table, info in plan.partial_delete_counts.items():
        lines.append(f"  - {table}: delete {info['delete']}, preserve {info['preserve']}")

    lines.append("")
    lines.append(f"Preserved system/settings tables ({len(plan.preserve_counts)} tables):")
    for table, count in plan.preserve_counts.items():
        lines.append(f"  - {table}: {count}")

    lines.append("")
    lines.append("Preserved settings actor-FK reconciliations to Super Admin:")
    if plan.reconciliation_counts:
        for ref, count in plan.reconciliation_counts.items():
            lines.append(f"  - {ref}: {count} row(s)")
    else:
        lines.append("  (none needed)")

    lines.append("")
    lines.append(f"Sequences to reset ({len(plan.sequences_to_reset)}):")
    for seq in plan.sequences_to_reset:
        lines.append(f"  - {seq['name']}: current={seq['last_value']} -> reset to {seq['start_value']}")

    lines.append("")
    lines.append(f"Operational storage objects to delete post-commit ({len(plan.storage_keys)}):")
    for key in plan.storage_keys[:50]:
        lines.append(f"  - {key}")
    if len(plan.storage_keys) > 50:
        lines.append(f"  ... and {len(plan.storage_keys) - 50} more")

    lines.append("")
    if plan.app_env == "production":
        lines.append(
            "To execute against UAT (APP_ENV=production), run with:\n"
            f"  --execute --confirm-database-fingerprint {plan.fingerprint} "
            f"--allow-uat --confirm-uat-target {plan.database_name}"
        )
    else:
        lines.append(
            "To execute, run with:\n"
            f"  --execute --confirm-database-fingerprint {plan.fingerprint}"
        )
    return "\n".join(lines)


def format_execute_report(result: dict[str, Any]) -> str:
    storage = result["storage"]
    lines = [
        "=== OPERATIONAL DATA CLEANUP COMPLETED ===",
        f"Database:           {result['database']}",
        f"Fingerprint:        {result['fingerprint']}",
        f"APP_ENV:            {result['app_env']}",
        f"Alembic revision:   {', '.join(result['alembic_revisions']) or '(none)'}",
        f"Protected Admin ID: {result['super_admin_id']}",
        f"Deleted rows total: {result['deleted_rows_total']}",
        f"Sequences reset:    {len(result['sequences_reset'])}",
        f"Storage ({storage['backend']}): deleted={storage['deleted']}, missing={storage['missing']}, failed={len(storage['failed'])}",
    ]
    if result["deleted_tables_with_rows"]:
        lines.append("")
        lines.append("Cleared non-empty tables:")
        for table, count in result["deleted_tables_with_rows"].items():
            lines.append(f"  - {table}: {count}")
    return "\n".join(lines)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "Guarded operational data cleanup for Development and UAT environments. "
            "Defaults to a read-only dry run."
        )
    )
    parser.add_argument(
        "--execute",
        action="store_true",
        help="Execute cleanup transaction and post-commit operational storage deletion. "
             "Omit for a read-only dry run.",
    )
    parser.add_argument(
        "--confirm-database-fingerprint",
        default=None,
        help="Required with --execute. Must match the target database fingerprint from dry run.",
    )
    parser.add_argument(
        "--allow-uat",
        action="store_true",
        help="Required with --execute when APP_ENV=production to authorize a UAT cleanup.",
    )
    parser.add_argument(
        "--confirm-uat-target",
        default=None,
        help="Required with --allow-uat when APP_ENV=production. Must match current_database().",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        dest="json_output",
        help="Emit machine-readable JSON output.",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    settings = get_settings()

    if not args.execute:
        factory = session_factory()
        with factory() as db:
            db.execute(text("SET TRANSACTION READ ONLY"))
            plan = build_plan(db, settings, lock=False)
        if args.json_output:
            print(json.dumps({
                "mode": "dry_run",
                "database": plan.database_name,
                "fingerprint": plan.fingerprint,
                "app_env": plan.app_env,
                "alembic_revisions": plan.alembic_revisions,
                "super_admin_id": plan.super_admin_id,
                "delete_counts": plan.delete_counts,
                "partial_delete_counts": plan.partial_delete_counts,
                "preserve_counts": plan.preserve_counts,
                "reconciliation_counts": plan.reconciliation_counts,
                "sequences_to_reset": plan.sequences_to_reset,
                "storage": {
                    "backend": plan.storage_backend,
                    "configured": plan.storage_configured,
                    "targeted_keys": len(plan.storage_keys),
                    "keys": plan.storage_keys,
                },
            }, indent=2))
        else:
            print(format_dry_run_report(plan))
        return 0

    result = execute_cleanup(
        settings,
        confirm_fingerprint=args.confirm_database_fingerprint,
        allow_uat=args.allow_uat,
        confirm_uat_target=args.confirm_uat_target,
    )
    if args.json_output:
        print(json.dumps(result, indent=2))
    else:
        print(format_execute_report(result))
    if result["storage"]["failed"]:
        print(
            f"WARNING: Database cleanup committed, but {len(result['storage']['failed'])} "
            "storage object(s) failed to delete.",
            file=sys.stderr,
        )
        return 2
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except CleanupBlocked as exc:
        print("BLOCKED: " + str(exc), file=sys.stderr)
        sys.exit(1)
    except IntegrityError as exc:
        diagnostic = getattr(exc.orig, "diag", None)
        print(
            "BLOCKED: database integrity constraint: "
            + str(getattr(diagnostic, "constraint_name", None))
            + "; table: " + str(getattr(diagnostic, "table_name", None))
            + ". Cleanup transaction rolled back.",
            file=sys.stderr,
        )
        sys.exit(1)
    except Exception as exc:
        print(
            f"BLOCKED: {type(exc).__name__}; cleanup did not complete. "
            "Any uncommitted database writes were rolled back. Details suppressed.",
            file=sys.stderr,
        )
        sys.exit(1)
