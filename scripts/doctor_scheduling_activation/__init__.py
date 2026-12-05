"""Fixed development scheduling activation contract; never imported by startup."""
import hashlib
import importlib.util
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
BACKEND = ROOT / "artifacts/api-server/backend"
WORKSPACE = "9bd1d1ea-b7fe-4e8b-8aa6-02e5591a96a0"
PREDECESSOR = "0124_it_order_documents"
TARGET = "0128_allergy_scheduling"
BINDING = dict(version=1, host="helium", port=5432, database="heliumdb",
               cluster="7689828272860483604", oid=16384)
HELD = {
    "0121_doctor_release_merge",
    "0126_it_bottle_labels",
    "0127_order_cancellation",
}
PARENTS = {
    "0091_low_stock_alerts": ("0089_it_material_pricing",),
    "0092_low_stock_cron": ("0091_low_stock_alerts",),
    "0094_language_low_stock_merge": ("0092_low_stock_cron", "0093_language_status"),
    "0093_designation_short_name": ("0094_language_low_stock_merge",),
    "0095_quantity_staged_merge": ("0092_quantity_hundredths", "0093_designation_short_name"),
    "0097_hsn_staged_merge": ("0096_hsn_master", "0095_quantity_staged_merge"),
    "0099_opening_staged_merge": ("0098_opening_corrections", "0097_hsn_staged_merge"),
    "0101_gst_staged_merge": ("0100_applicable_gst", "0099_opening_staged_merge"),
    "0103_tariff_staged_merge": ("0102_category_count_tariffs", "0101_gst_staged_merge"),
    "0105_combination_staged_merge": ("0104_combination_pricing", "0103_tariff_staged_merge"),
    "0107_combination_status_merge": ("0106_combination_rule_status", "0105_combination_staged_merge"),
    "0107_territory_staged_merge": ("0106_territory_assignments", "0107_combination_status_merge"),
    "0109_mapping_staged_merge": ("0108_doctor_mr_mapping", "0107_territory_staged_merge"),
    "0111_pricing_retirement_merge": ("0110_retire_legacy_pricing", "0109_mapping_staged_merge"),
    "0113_credits_staged_merge": ("0112_settlement_credits", "0111_pricing_retirement_merge"),
    "0115_free_kit_staged_merge": ("0114_free_kit_limits", "0113_credits_staged_merge"),
    "0117_history_staged_merge": ("0116_achievement_history", "0115_free_kit_staged_merge"),
    "0119_doctor_staged_merge": ("0118_doctor_invitations", "0117_history_staged_merge"),
    "0119_patient_mapping_merge": ("0118_patient_doctor_mapping", "0119_doctor_staged_merge"),
    "0121_doctor_release_merge": ("0120_doctor_email_release", "0119_patient_mapping_merge"),
    "0123_finished_staged_merge": ("0122_it_finished_inventory", "0121_doctor_release_merge"),
    "0125_document_staged_merge": ("0124_it_order_documents", "0123_finished_staged_merge"),
    "0126_it_bottle_labels": ("0125_document_staged_merge",),
    "0124_order_correction_grants": ("0126_it_bottle_labels",),
    "0125_admin_workflow_grants": ("0124_order_correction_grants",),
    "0126_admin_inventory_pricing": ("0125_admin_workflow_grants",),
    "0127_order_cancellation": ("0126_admin_inventory_pricing", "0126_it_bottle_labels"),
    "0128_allergy_scheduling": ("0127_order_cancellation",),
}
PENDING = set(PARENTS)
NEW_TABLES = {
    "low_stock_settings", "low_stock_settings_requests", "low_stock_weeks",
    "low_stock_deliveries", "low_stock_schedule", "low_stock_occurrences",
    "low_stock_occurrence_deliveries", "order_cancellation_requests",
    "allergy_appointments", "allergy_appointment_events",
}
SEED_IDS = ("e7e80000-0000-4000-8000-000000000006",
            "e7e80000-0000-4000-8000-000000000007")
EVENTS = ("allergy_test_scheduled", "allergy_test_confirmed")


class Blocked(Exception):
    """Only fixed source-owned messages, never database exceptions or values."""


def require(condition, message):
    if not condition:
        raise Blocked(message)


def load_module(name, relative):
    spec = importlib.util.spec_from_file_location(name, ROOT / relative)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def source_digest():
    """Reviewed relative path/byte digest; no secrets, caches or generated data."""
    files = {
        ROOT / name for name in (
            "development-contract.json", "pyproject.toml", "uv.lock",
            "scripts/migration-policy.json", "scripts/development-database.json",
            "scripts/development-schema-review.json",
            "artifacts/api-server/backend/alembic.ini",
        )
    }
    for directory in ("scripts", "artifacts/api-server/backend/app",
                      "artifacts/api-server/backend/alembic"):
        files.update((ROOT / directory).rglob("*.py"))
    digest = hashlib.sha256()
    for path in sorted(files, key=lambda p: p.relative_to(ROOT).as_posix()):
        require(path.is_file() and not path.is_symlink(), "SOURCE_FILE_UNAVAILABLE")
        digest.update(path.relative_to(ROOT).as_posix().encode() + b"\0")
        digest.update(hashlib.sha256(path.read_bytes()).digest())
    return digest.hexdigest()


def reviewed_plan(sync):
    """Use normal complete-graph/source review, preserving explicit holds."""
    runner, graph, policy, target, _ = sync.source_review(ROOT)
    require(target == TARGET, "COORDINATED_0128_SOURCE_REQUIRED")
    plan = runner.plan(graph, policy, [PREDECESSOR], TARGET)
    require(len(plan["pending"]) == len(PENDING) and set(plan["pending"]) == PENDING
            and set(plan["operator_only"]) == HELD, "EXACT_APPROVED_ANCESTRY_REQUIRED")
    require(all(graph[revision].down_revision == parents and not graph[revision].depends_on
                for revision, parents in PARENTS.items()),
            "APPROVED_MIGRATION_PARENT_LINKS_CHANGED")
    require(json.loads((ROOT / "scripts/development-database.json").read_text())
            == BINDING, "REVIEWED_DATABASE_BINDING_CHANGED")
    return plan
