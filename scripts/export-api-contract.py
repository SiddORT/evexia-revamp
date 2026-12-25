#!/usr/bin/env python3
"""Export the FastAPI OpenAPI contract without loading deployment credentials."""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "artifacts" / "api-server" / "backend"
OUTPUT = ROOT / "lib" / "api-spec" / "openapi.yaml"

# Pin every setting that can affect app construction to synthetic values. In
# particular, do not consult Replit Secrets or inherit live DB/signing values.
os.environ.update(
    {
        "APP_ENV": "development",
        "DATABASE_URL": "postgresql+psycopg://contract-export:contract-export-only@127.0.0.1/contract_export",
        "JWT_SECRET": "openapi-contract-export-only-not-a-deployment-secret",
        "SESSION_SECRET": "",
        "JWT_ISSUER": "evexia-contract-export",
        "JWT_AUDIENCE": "evexia-contract-export",
        "SESSION_REFRESH_HOURS": "12",
        "SUPER_ADMIN_INITIAL_PASSWORD": "",
        "STAFF_ENCRYPTION_KEYS": "",
        "STAFF_EMAIL_INDEX_KEY": "",
        "STAFF_ENCRYPTION_KEY_ID": "primary",
        "CORS_ORIGINS": "",
        "ALLOW_PUBLIC_REGISTRATION": "false",
        "STORAGE_BACKEND": "local",
        "LOCAL_STORAGE_ROOT": "/tmp/evexia-contract-export-unused",
        "SCANNER_BACKEND": "unavailable",
        "S3_BUCKET": "",
        "S3_ENDPOINT_URL": "",
        "S3_REGION": "",
        "AWS_ACCESS_KEY_ID": "",
        "AWS_SECRET_ACCESS_KEY": "",
    }
)
sys.path.insert(0, str(BACKEND))

from app.main import app  # noqa: E402


OPERATION_IDS = {
    ("get", "/v1/admin/staff"): "listStaff",
    ("post", "/v1/admin/staff"): "createStaff",
    ("post", "/v1/admin/staff/search"): "searchStaffDirectory",
    ("get", "/v1/admin/staff/{staff_id}"): "getStaff",
    ("post", "/v1/admin/staff/{staff_id}/edit"): "editStaff",
    ("post", "/v1/admin/staff/{staff_id}/status"): "setStaffStatus",
    ("get", "/healthz"): "getHealthCheck",
    ("get", "/v1/health"): "getHealthStatus",
    ("get", "/v1/version"): "getVersion",
    ("get", "/v1/health/readiness"): "getReadiness",
    ("get", "/v1/health/scanner"): "getScannerReadiness",
    ("post", "/v1/auth/register"): "register",
    ("post", "/v1/auth/login"): "login",
    ("post", "/v1/auth/refresh"): "refresh",
    ("post", "/v1/auth/logout"): "logout",
    ("get", "/v1/auth/me"): "getCurrentUser",
    ("get", "/v1/auth/session"): "getCurrentSession",
    ("get", "/v1/auth/sessions"): "listOwnSessions",
    ("post", "/v1/auth/change-password"): "changePassword",
    ("post", "/v1/domain/mrs"): "provisionMR",
    ("post", "/v1/domain/mrs/{user_id}/mapping"): "mapUserToMR",
    ("post", "/v1/domain/patients"): "createPatient",
    ("post", "/v1/domain/patients/{patient_id}/assignment"): "assignPatient",
    ("post", "/v1/files"): "uploadFile",
    ("get", "/v1/files/grants/{token}"): "redeemDownloadGrant",
    ("get", "/v1/files/{file_id}"): "getFileMetadata",
    ("get", "/v1/files/{file_id}/download"): "downloadFile",
    ("post", "/v1/files/{file_id}/download-url"): "createDownloadURL",
    ("delete", "/v1/files/{file_id}"): "deleteFile",
    ("post", "/v1/files/{file_id}/replacement"): "replaceFile",
    ("post", "/v1/files/{file_id}/reconcile"): "reconcileFile",
}

def normalize_spec(source: dict[str, Any]) -> dict[str, Any]:
    spec = source
    spec["info"]["title"] = "Api"
    spec["info"]["description"] = (
        "Generated from the FastAPI application. Paths are relative to the /api "
        "mount used by this workspace."
    )
    spec["servers"] = [{"url": "/api", "description": "API artifact mount"}]

    paths: dict[str, Any] = {}
    for original_path, path_item in spec["paths"].items():
        path = original_path.removeprefix("/api") if original_path.startswith("/api/") else original_path
        paths[path] = path_item
    spec["paths"] = paths

    schemas = spec.get("components", {}).get("schemas", {})
    # FastAPI/Pydantic can omit nullable defaults from the exported schema.
    # Retain the existing procurement validator's null-default contract when
    # regenerating an unrelated order feature; omission must not change its
    # parsed payload shape.
    for schema_name, fields in (
        ("POLineInput", ("gst", "lineId", "unitPrice")),
        ("POLineResponse", ("concentration",)),
    ):
        for field in fields:
            schemas[schema_name]["properties"][field]["default"] = None
    missing_schemas = {"ErrorEnvelope", "HealthStatus"} - schemas.keys()
    if missing_schemas:
        missing = ", ".join(sorted(missing_schemas))
        raise RuntimeError(
            f"FastAPI OpenAPI is missing authoritative schema(s): {missing}; "
            "integrate backend response models before exporting."
        )

    for path, path_item in paths.items():
        for method, operation in path_item.items():
            if method not in {"get", "post", "put", "patch", "delete", "options", "head"}:
                continue
            operation_id = OPERATION_IDS.get((method, path))
            if operation_id:
                operation["operationId"] = operation_id
            responses = operation.setdefault("responses", {})
            response_headers = {
                "X-Request-ID": {
                    "description": "Server-generated request correlation ID.",
                    "schema": {"type": "string", "format": "uuid"},
                }
            }
            if method == "post" and path == "/v1/admin/immunotherapy-orders/{record_id}/approve":
                response_headers["X-Immunotherapy-Outcome"] = {
                    "description": "rejected only when this actor-bound approval attempt has a committed rejection; retry the identical body after an uncertain response.",
                    "schema": {"type": "string", "enum": ["rejected"]},
                }
            if operation_id in {"uploadFile", "replaceFile"}:
                response_headers["X-File-ID"] = {
                    "description": (
                        "New immutable file record ID, present after reservation even "
                        "when later upload processing fails."
                    ),
                    "schema": {"type": "string", "format": "uuid"},
                }
            for response in responses.values():
                if isinstance(response, dict):
                    response.setdefault("headers", {}).update(response_headers)

    return spec


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--scope", choices=["role-corrections", "it-box-labels", "finished-inventory", "order-consumption", "it-batches", "admin-dashboard", "reporting-accounts", "patient-mapping", "doctor-invitations", "achievement-history", "pricing-scope", "pricing-controls", "extract-bulk", "free-kits", "mr-dashboard", "low-stock", "languages", "hsn-allergens", "catalogue-prices", "gst-kits", "count-tariffs", "combination-pricing", "combination-groups", "pricing-retirement", "territories", "doctor-mapping", "unified-drafts", "deferred-order-review", "kits-contributions", "settlement-credits", "order-irns", "mr-email"], help="Merge only the selected contract, retaining unrelated refinements.")
    parser.add_argument("--base-contract", type=Path, help="Existing contract to retain for a scoped export.")
    # Source-only cancellation scope deliberately uses no build/check wrapper.
    parser._option_string_actions["--scope"].choices.append("order-cancellation")
    parser._option_string_actions["--scope"].choices.append("doctor-recovery")
    parser._option_string_actions["--scope"].choices.append("doctor-patients")
    parser._option_string_actions["--scope"].choices.append("stellergo")
    parser._option_string_actions["--scope"].choices.append("allergy-results")
    parser._option_string_actions["--scope"].choices.append("doctor-episodes")
    parser._option_string_actions["--scope"].choices.append("patient360")
    args = parser.parse_args()

    contract = normalize_spec(app.openapi())
    if args.scope:
        original = (args.base_contract or args.output).read_text(encoding="utf-8")
        existing = json.loads(original)
        if args.scope == "pricing-retirement":
            # Remove only retired pricing routes/schemas. Preserve every
            # unrelated handwritten contract value, including refined uploads.
            prefix = "/v1/admin/pricing-rules"
            existing["paths"] = {p: v for p, v in existing["paths"].items()
                                 if p != prefix and (not p.startswith(prefix + "/")
                                                     or p.startswith(prefix + "/combinations/"))}
            existing["paths"].update({p: v for p, v in contract["paths"].items()
                                      if p.startswith(prefix + "/combinations/")})
            obsolete = ("ItPricingRule", "ItPricingAllergenReference", "ItPricingReferencePage", "CategoryCountTariff")
            existing["components"]["schemas"] = {
                k: v for k, v in existing["components"]["schemas"].items()
                if not k.startswith(obsolete)}
            existing["components"]["schemas"].update({
                k: v for k, v in contract["components"]["schemas"].items()
                if k.startswith("Combination") or k == "ItPricingReference"})
            args.output.write_text(json.dumps(existing, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            return
        selected = {path: item for path, item in contract["paths"].items()
                     if (args.scope == "patient360" and path.startswith("/v1/patient-360/"))
                     or (args.scope == "doctor-episodes" and (
                         path == "/v1/doctor/episodes" or path.startswith("/v1/doctor/episodes/")
                         or path == "/v1/admin/symptoms" or path.startswith("/v1/admin/symptoms/")))
                     or (args.scope == "allergy-results" and path.startswith("/v1/allergy-tests/{appointment_id}"))
                     or (args.scope == "stellergo" and (path == "/v1/admin/stellergo" or path.startswith("/v1/admin/stellergo/")))
                     or (args.scope == "order-cancellation" and path.startswith("/v1/admin/order-cancellations/"))
                     or (args.scope == "doctor-patients" and path == "/v1/doctor/patients")
                     or (args.scope == "doctor-recovery" and path in (
                         "/v1/auth/forgot-password", "/v1/auth/reset-password"))
                     or (args.scope == "role-corrections" and (path in (
                         "/v1/admin/reporting/documents/preview", "/v1/admin/gst-settings/reference") or any(
                         path == prefix or path.startswith(prefix + "/") for prefix in (
                             "/v1/admin/roles", "/v1/admin/kits-orders", "/v1/admin/lupin-orders",
                             "/v1/admin/spt-orders", "/v1/admin/immunotherapy-orders"))))
                     or (args.scope == "it-box-labels" and (
                         path.startswith("/v1/admin/immunotherapy-orders/{record_id}/box-labels")
                         or path.startswith("/v1/admin/immunotherapy-orders/{record_id}/bottle-labels")
                         or path.startswith("/v1/admin/immunotherapy-orders/{record_id}/shipping-address")
                         or path.startswith("/v1/admin/immunotherapy-orders/{record_id}/abroad-letter")
                         or path == "/v1/admin/immunotherapy-orders/prescriptions/{patient_id}"))
                     or (args.scope == "finished-inventory" and (
                         path.startswith("/v1/admin/inventory/expiry")
                         or path == "/v1/admin/immunotherapy-orders/finished-matches"))
                    or (args.scope == "order-consumption" and path == "/v1/admin/inventory/consumption")
                    or (args.scope == "it-batches" and path in (
                         "/v1/admin/immunotherapy-orders/{record_id}/batch-review",
                         "/v1/admin/immunotherapy-orders/{record_id}/approve",
                         "/v1/admin/immunotherapy-orders/stock-shortages"))
                    or (args.scope == "reporting-accounts" and path in (
                         "/v1/admin/reporting/users", "/v1/admin/reporting/sessions",
                         "/v1/admin/reporting/events", "/v1/admin/reporting/sessions/export",
                         "/v1/admin/reporting/events/export"))
                    or (args.scope == "doctor-invitations" and (
                         path in ("/v1/auth/login", "/v1/auth/me", "/v1/auth/refresh", "/v1/auth/set-password",
                                  "/v1/admin/reporting/invitations/{kind}/{record_id}",
                                  "/v1/admin/reporting/activity", "/v1/admin/reporting/emails",
                                  "/v1/admin/reporting/sessions", "/v1/admin/reporting/events",
                                  "/v1/admin/reporting/sessions/export", "/v1/admin/reporting/events/export")
                         or path == "/v1/admin/email-templates" or path.startswith("/v1/admin/email-templates/")))
                    or (args.scope == "patient-mapping" and
                        (path == "/v1/admin/patients" or path.startswith("/v1/admin/patients/")))
                    or (args.scope == "pricing-controls" and path in (
                        "/v1/admin/pricing-rules/combinations/generate",
                        "/v1/admin/pricing-rules/combinations/save",
                        "/v1/admin/pricing-rules/combinations/bulk-generate",
                        "/v1/admin/pricing-rules/combinations/bulk-save",
                        "/v1/admin/pricing-rules/combinations/allergens/{category_id}",
                        "/v1/admin/pricing-rules/combinations/groups",
                        "/v1/admin/pricing-rules/combinations/saved-categories"))
                    or (args.scope == "mr-email" and path == "/v1/admin/mrs/email-availability")
                    or (args.scope == "extract-bulk" and path.startswith("/v1/admin/immunotherapy-extract-settings/"))
                    or (args.scope == "pricing-scope" and path in (
                        "/v1/admin/pricing-rules/combinations/scope-categories",
                        "/v1/admin/pricing-rules/combinations/bulk-generate",
                        "/v1/admin/pricing-rules/combinations/bulk-save"))
                    or (args.scope == "achievement-history" and path.startswith("/v1/admin/sales-targets/") and path.endswith("/history"))
                    or (args.scope == "free-kits" and path.startswith("/v1/admin/kits-orders/") and
                        (path.endswith("/free-kit-settings") or path.endswith("/free-kit-preview") or path.endswith("/mark-free-kit")))
                    or (args.scope == "admin-dashboard" and path.startswith("/v1/admin/dashboard/"))
                    or (args.scope == "mr-dashboard" and path in (
                        "/v1/mr/sales-achievement/dashboard", "/v1/mr/sales-achievement/doctor-payments",
                        "/v1/mr/sales-achievement/direct-reports",
                        "/v1/mr/sales-achievement/direct-reports/availability",
                        "/v1/mr/sales-achievement/direct-reports/{report_mr_id}/orders"))
                    or (args.scope == "combination-groups" and path in (
                        "/v1/admin/pricing-rules/combinations/groups",
                        "/v1/admin/pricing-rules/combinations/groups/{category_id}/{dosage}",
                        "/v1/admin/pricing-rules/combinations/saved-categories",
                        "/v1/admin/pricing-rules/combinations/saved-allergens",
                        "/v1/admin/pricing-rules/combinations/export"))
                    or (args.scope == "order-irns" and path.endswith(("/irn", "/irn/correct")) and
                        any(path.startswith(f"/v1/admin/{kind}-orders/") for kind in
                            ("kits", "spt", "lupin", "immunotherapy")))
                    or (args.scope == "unified-drafts" and path == "/v1/admin/order-drafts")
                    or (args.scope == "settlement-credits" and
                        (path == "/v1/admin/settlements" or path.startswith("/v1/admin/settlements/")))
                    or (args.scope == "deferred-order-review" and
                        (path.endswith("/financial-review") or path.endswith("/mr-financial-summary")
                         or path == "/v1/admin/settlements"))
                    or (args.scope == "territories" and
                        (path == "/v1/admin/mrs" or path.startswith("/v1/admin/mrs/")
                         or path == "/v1/admin/doctors" or path.startswith("/v1/admin/doctors/")))
                    or (args.scope == "low-stock" and
                        (path.startswith("/v1/admin/low-stock-settings") or path.endswith("/low-stock-alerts")))
                    or (args.scope == "languages" and
                        (path == "/v1/admin/languages" or path.startswith("/v1/admin/languages/")))
                    or (args.scope == "hsn-allergens" and
                        (path == "/v1/admin/hsn" or path.startswith("/v1/admin/hsn/")
                         or path == "/v1/admin/allergens" or path.startswith("/v1/admin/allergens/")))
                    or (args.scope == "catalogue-prices" and
                        (path == "/v1/admin/product-categories" or path.startswith("/v1/admin/product-categories/")
                         or path == "/v1/admin/allergens" or path.startswith("/v1/admin/allergens/")))
                    or (args.scope == "count-tariffs" and path.startswith("/v1/admin/pricing-rules/count-tariffs"))
                    or (args.scope in ("combination-pricing", "pricing-retirement") and path.startswith("/v1/admin/pricing-rules/combinations/"))
                    or (args.scope == "doctor-mapping" and
                        (path == "/v1/admin/doctors" or path.startswith("/v1/admin/doctors/")))
                    or (args.scope == "gst-kits" and
                        (path == "/v1/admin/gst-settings" or path.startswith("/v1/admin/gst-settings/")
                         or path == "/v1/admin/kits-orders" or path.startswith("/v1/admin/kits-orders/")))}
        if args.scope == "role-corrections":
            # Only narrow added operations are replaced. Existing paths retain reviewed
            # descriptions, upload shapes and unrelated hand-authored refinements.
            selected = {
                path: item for path, item in selected.items()
                if path.endswith("/business-parking") or path in (
                    "/v1/admin/reporting/documents/preview", "/v1/admin/gst-settings/reference")
            }
            for path in ("/v1/admin/spt-orders", "/v1/admin/spt-orders/export"):
                item = json.loads(json.dumps(existing["paths"][path]))
                fresh = contract["paths"][path]["get"]["parameters"]
                replacement = next(p for p in fresh if p["name"] == "status")
                item["get"]["parameters"] = [
                    replacement if p["name"] == "status" else p for p in item["get"]["parameters"]]
                selected[path] = item
        needed = set()

        def collect(value):
            if isinstance(value, dict):
                ref = value.get("$ref", "")
                if ref.startswith("#/components/schemas/"):
                    name = ref.rsplit("/", 1)[1]
                    if name not in needed:
                        needed.add(name)
                        collect(contract["components"]["schemas"][name])
                for item in value.values():
                    collect(item)
            elif isinstance(value, list):
                for item in value:
                    collect(item)

        collect(selected)
        if args.scope == "order-cancellation":
            needed.update(("ImmRecord", "KitsRecord", "SptRecord", "LupinRecord", "FinishedCandidate", "SettlementRecord"))
            # Add only Cancelled to the existing directory/export status filter.
            for family in ("immunotherapy", "kits", "spt", "lupin"):
                for suffix in ("", "/export"):
                    path = f"/v1/admin/{family}-orders{suffix}"
                    item = json.loads(json.dumps(existing["paths"][path]))
                    fresh = contract["paths"][path]["get"]["parameters"]
                    status_parameter = next(p for p in fresh if p["name"] == "status")
                    item["get"]["parameters"] = [
                        status_parameter if p["name"] == "status" else p for p in item["get"]["parameters"]]
                    selected[path] = item
        if args.scope == "free-kits":
            collect(contract["components"]["schemas"]["KitsRecord"]["properties"]["freeKit"])
        if args.scope == "settlement-credits":
            for name in ("FinancialReview", "KitsRecord"):
                # Only new response members; retain all unrelated refinements.
                for field in (("committedTargetCredits", "creditRevision") if name == "FinancialReview"
                              else ("ledgerCredited", "ledgerPaid")):
                    collect(contract["components"]["schemas"][name]["properties"][field])
        if args.scope == "kits-contributions":
            # Response-only addition: retain every existing route and unrelated
            # refined schema. Collect only the new response field dependencies.
            collect(contract["components"]["schemas"]["KitsRecord"]["properties"]["financialContribution"])
        if args.scope in ("deferred-order-review", "free-kits"):
            # Kits payment filters are inline query schemas. Keep every other
            # reviewed query/response property byte-equivalent after JSON parsing.
            for path in ("/v1/admin/kits-orders", "/v1/admin/kits-orders/export"):
                item = json.loads(json.dumps(existing["paths"][path]))
                fresh = contract["paths"][path]["get"]["parameters"]
                replacement = next(p for p in fresh if p["name"] == "payment_status")
                item["get"]["parameters"] = [
                    replacement if p["name"] == "payment_status" else p for p in item["get"]["parameters"]]
                selected[path] = item
        schema_updates = {}
        deferred_fields = {
            **{name: ("status", "cancellation") for name in ("ImmRecord", "SptRecord", "LupinRecord")},
            "KitsRecord": ("status", "cancellation", "ledgerPaymentStatus"),
            "SettlementRecord": ("paymentStatus",),
            "FinishedCandidate": ("returnedAt",),
        } if args.scope == "order-cancellation" else {
            "ImmInput": ("finishedSelections",), "ImmWrite": ("finishedSelections",),
            "ImmRecord": ("finishedSelections",), "ImmBatchReview": ("finishedUses",),
            "InventoryExpiryRow": ("sourceKind", "costTargetKind", "finishedVersion", "costState", "businessDate", "disposalMode"),
        } if args.scope == "finished-inventory" else {
            "SalesTargetResponse": ("hasHistory",),
            "MRSalesReport": ("portalSales", "historicalSales", "historicalReturns", "historicalNet", "hasHistory"),
            "MRDashboardAchievement": ("portalSales", "historicalSales", "historicalReturns", "historicalNet", "hasHistory"),
        } if args.scope == "achievement-history" else {
            "KitsRecord": ("freeKit", "ledgerPaymentStatus"),
            "MRSalesOrder": ("classification",),
            "MRDashboardRecentOrder": ("classification",),
        } if args.scope == "free-kits" else {
            name: ("irn", "irnCanRecord", "irnCanCorrect")
            for name in ("KitsRecord", "SptRecord", "LupinRecord", "ImmRecord")
        } if args.scope == "order-irns" else {
            "DoctorChoice": ("doctorDaysLimit",),
            "DoctorResponse": ("daysLimit",), "MRDoctorRead": ("daysLimit",),
            "KitsRecord": ("pricingState", "ledgerPaymentStatus"),
            "LupinInput": ("price",), "LupinWrite": ("price",), "LupinUpdate": ("price",),
            "LupinRecord": ("price", "total", "pricingState"),
            "SptRecord": ("total", "pricingState"),
            "OrderApproval": ("reason", "financialReviewToken"),
            "OrderRejection": ("financialReviewToken",),
            "EligibilityPreview": ("financialReview",),
            "SettlementRecord": ("paymentStatus",),
        } if args.scope == "deferred-order-review" else {
            "KitsRecord": ("financialContribution", "financialHistory"),
        } if args.scope == "kits-contributions" else {
            "FinancialReview": ("committedTargetCredits", "creditRevision"),
            "KitsRecord": ("ledgerCredited", "ledgerPaid"),
            "SettlementRecord": ("credited", "credits", "invoiceReference"),
            "SettlementAllocation": ("expected_credited",),
        } if args.scope == "settlement-credits" else {
            # Dashboard additions must update the existing report reference,
            # not only append its previously unseen dependency schemas.
            "MRDashboardReport": ("financial",),
        } if args.scope == "mr-dashboard" else {
            "KitsRecord": ("adminEditable", "parkingEditable"),
            "ImmRecord": ("adminEditable",),
            "LupinRecord": ("adminEditable",),
            "SptRecord": ("adminEditable", "status"),
            "SptInput": ("status",),
            "SptWrite": ("status",),
            "RolePermissions": ("permissions",),
            "RoleResponse": ("permissions",),
        } if args.scope == "role-corrections" else {}
        if args.scope == "doctor-episodes":
            deferred_fields.update({name: ("permissions",) for name in ("RolePermissions", "RoleResponse")})
        needed.update(deferred_fields)
        if args.scope == "finished-inventory":
            collect(contract["components"]["schemas"]["ImmInput"]["properties"]["finishedSelections"])
        for name in needed:
            if args.scope == "doctor-recovery":
                if name == "RecoveryRequest":
                    schema_updates[name] = contract["components"]["schemas"][name]
                continue
            if args.scope == "doctor-invitations":
                if name.startswith(("Email", "BrowserActivity")) or name in (
                        "CurrentUser", "LoginRequest", "ResetPasswordResponse") or name not in existing["components"]["schemas"]:
                    schema_updates[name] = contract["components"]["schemas"][name]
                continue
            if name in deferred_fields:
                # Only these additive/nullable fields change. Preserve unrelated
                # reviewed mapping, upload and approval contract refinements.
                saved = json.loads(json.dumps(existing["components"]["schemas"][name]))
                source = contract["components"]["schemas"][name]
                required = saved.get("required", [])
                for field in deferred_fields[name]:
                    if args.scope == "doctor-episodes" and field == "permissions":
                        # Append only the new master grants. Other staged role
                        # catalogue synchronization remains independently owned.
                        original_permissions = existing["components"]["schemas"][name]["properties"][field]
                        value = json.loads(json.dumps(original_permissions))
                        old_values = original_permissions["items"]["enum"]
                        value["items"]["enum"] = sorted(set(old_values) | {
                            "symptom.view", "symptom.add", "symptom.edit"})
                        value["maxItems"] = len(value["items"]["enum"])
                        saved["properties"][field] = value
                    else:
                        saved["properties"][field] = source["properties"][field]
                    required = [key for key in required if key != field]
                    if field in source.get("required", []):
                        required.append(field)
                if required:
                    saved["required"] = required
                else:
                    saved.pop("required", None)
                schema_updates[name] = saved
                continue
            prefixes = (("ImmBatch",) if args.scope == "it-batches" else ("AdminDashboard",) if args.scope == "admin-dashboard" else ("Patient",) if args.scope == "patient-mapping" else ("ImmExtract",) if args.scope == "extract-bulk" else () if args.scope in ("free-kits", "deferred-order-review", "settlement-credits", "order-irns") else ("UnifiedDraft",) if args.scope == "unified-drafts"
                        else ("ProductCategory", "Allergen", "DilutionMaterialSetup") if args.scope == "catalogue-prices"
                        else ("Allergen", "Hsn", "DilutionMaterialSetup") if args.scope == "hsn-allergens"
                        else ("MR", "Doctor") if args.scope == "territories"
                        else ("Language",) if args.scope == "languages"
                        else ("Combination",) if args.scope in ("combination-pricing", "pricing-retirement", "pricing-controls")
                        else ("GST", "Kits") if args.scope == "gst-kits" else ("LowStock",))
            if args.scope == "stellergo":
                prefixes = ("Stellergo",)
            if args.scope == "allergy-results":
                prefixes = ("AllergyResult", "AllergyReview", "AllergyConduct", "AllergyTemplate", "AllergyEntryTemplate", "ResultAllergen", "ResultMeasurements", "ResultHistamineControl")
            if args.scope == "doctor-episodes":
                prefixes = ("Episode", "Symptom")
            if args.scope == "patient360":
                prefixes = ("P360",)
            if name.startswith(prefixes) or name not in existing["components"]["schemas"]:
                schema_updates[name] = contract["components"]["schemas"][name]
        if args.scope == "territories":
            # Nullable compatibility HQ projection must not hide saved targets
            # after an MR explicitly adopts whole-Zone responsibility.
            for name in ("SalesTargetResponse", "SalesTargetMRChoice"):
                value = json.loads(json.dumps(existing["components"]["schemas"][name]))
                value["properties"]["headquarterId"] = contract["components"]["schemas"][name]["properties"]["headquarterId"]
                schema_updates[name] = value
        # Preserve handwritten contract formatting and unrelated refinements,
        # not just their parsed values. Only scoped member values are replaced.
        decoder = json.JSONDecoder()

        def members(source, start):
            pos = start + 1
            result = {}
            while True:
                while source[pos].isspace() or source[pos] == ",":
                    pos += 1
                if source[pos] == "}":
                    return result, pos
                key, end = decoder.raw_decode(source, pos)
                pos = end
                while source[pos].isspace() or source[pos] == ":":
                    pos += 1
                _, end = decoder.raw_decode(source, pos)
                result[key] = (pos, end)
                pos = end

        def merge(source, keys, updates):
            start = source.index("{")
            for key in keys:
                entries, _ = members(source, start)
                start = entries[key][0]
            entries, closing = members(source, start)
            edits, additions = [], []
            indent = "  " * (len(keys) + 1)

            def encoded(value):
                return json.dumps(value, ensure_ascii=False, indent=2, sort_keys=True).replace("\n", "\n" + indent)

            for name, value in sorted(updates.items()):
                if name in entries:
                    begin, end = entries[name]
                    if json.loads(source[begin:end]) != value:
                        edits.append((begin, end, encoded(value)))
                else:
                    additions.append(indent + json.dumps(name) + ": " + encoded(value))
            if additions:
                # Insert after the final member, before the original whitespace.
                at = max(end for _, end in entries.values()) if entries else start + 1
                edits.append((at, at, ("," if entries else "") + "\n" + ",\n".join(additions)))
            for begin, end, value in sorted(edits, reverse=True):
                source = source[:begin] + value + source[end:]
            return source

        def remove_members(source, keys, names):
            start = source.index("{")
            for key in keys:
                entries, _ = members(source, start)
                start = entries[key][0]
            entries, end = members(source, start)
            fragments, previous = [], start
            for name, (_, value_end) in entries.items():
                if name not in names:
                    fragments.append(source[previous + 1:value_end])
                previous = value_end
            return source[:start + 1] + ",".join(fragments) + source[previous:end] + source[end:]

        content = original
        if args.scope == "stellergo":
            # Retire template-draft photo upload; library uploads have their
            # own deliberate authorization. Keep unrelated contract bytes.
            removed = {p for p in existing["paths"]
                       if (p == "/v1/admin/stellergo" or p.startswith("/v1/admin/stellergo/"))
                       and p not in selected}
            content = remove_members(content, ["paths"], removed)
        if args.scope == "pricing-retirement":
            prefix = "/v1/admin/pricing-rules"
            removed = {p for p in existing["paths"] if (p == prefix or p.startswith(prefix + "/"))
                       and not p.startswith(prefix + "/combinations/")}
            content = remove_members(content, ["paths"], removed)
            obsolete = ("ItPricingRule", "ItPricingAllergenReference", "ItPricingReferencePage", "CategoryCountTariff")
            removed = {n for n in existing["components"]["schemas"] if n.startswith(obsolete)}
            content = remove_members(content, ["components", "schemas"], removed)
        content = merge(content, ["components", "schemas"], schema_updates)
        content = merge(content, ["paths"], selected)
    else:
        content = json.dumps(contract, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(content, encoding="utf-8")


if __name__ == "__main__":
    main()
