"""Allowlisted initiation evidence; no filenames, record references or content."""
import uuid
from datetime import timedelta
from fastapi import HTTPException
from sqlalchemy import func, select
from app.core.report_capabilities import REPORT_SOURCES
from app.core.security import utcnow
from app.db.download_models import DownloadLog
from app.services.auth import revalidate_identity, AuthError
from app.services.zone_policy import lock_policy
from app.services.master_policy import MASTERS, master_allowed

MODULES = {
    "doctor_testimonial": "Customer Spotlight",
    "doctor_allergy_report": "Allergy Test Scheduling",
    "stellergo": "Stellergo Kit Test",
    "pricing_rules": "Pricing Rules",
    "shipments": "Shipments",
    "dosage_report": "Upcoming Dosage Notifications",
    "booster_report": "Booster Conversion Report",
    "in_house_stock": "In-house stock",
    "kits_orders": "Kits & Consumables",
    "spt_orders": "SPT",
    "lupin_orders": "Lupin",
    "product": "Product Master",
    "opening_stock": "Opening Stock",
    "symptom": "Symptom Master",
    "language": "Language Master",
    "zone": "Zone Master", "courier": "Courier Partner Master",
    "storage_location": "Storage Location Master", "mr": "MR Master",
    "doctor": "Doctor Master", "patient": "Patient Master",
    "designation": "Designation Master", "vendor": "Vendor Master",
    "allergen": "Allergen Master", "hsn": "HSN Master", "opening_balance": "Opening Balance Master",
    "headquarter": "Headquarter Master", "product_category": "Allergen Category Master",
    "sales_target": "Sales Target Master", "staff": "Staff Management",
    "stock_status": "Stock Status", "purchase_received": "Purchase Received",
    "order_consumption": "Consumption", "manual_adjustment": "Manual Adjustment",
    "purchase_order": "Purchase Orders",
    "po_invoice": "Purchase Orders", "pr_receipt": "Purchase Received",
    "documents": "Documents",
    "order_details": "Order Details",
    "mr_report": "MR Report",
    "sales_target_report": "Sales Target Report",
    "transaction_report": "Transaction Report",
    "doctors_report": "Doctors Report",
    "doctor_ledger": "Doctor Ledger Report",
    "mr_ledger": "MR Ledger Report",
    "profit_loss_report": "Profit & Loss Report",
    "inventory_allergen_purchases": "Allergen Purchases Report",
    "inventory_in_house": "In-House Inventory Report",
    "inventory_finished_floor": "Finished Floor Report",
    "inventory_expired_disposed": "Expired & Disposed Report",
    "inventory_expiry_forecast": "Expiry Forecast Report",
    "inventory_consumption": "Allergen Consumption Report",
    "inventory_pending_orders": "Pending Purchase Orders Report",
    "inventory_demand_outlook": "Stock Demand Outlook Report",
    "outstanding_payments": "Outstanding Payments",
    "mr_discount_report": "MR Discount Report",
    "gst_report": "GST Report",
    "kit_report": "KIT Report",
    "territory_sales_report": "Territory Sales Summary",
    "allergen_demand_report": "Monthly Allergen Demand Report",
    "mr_mini_dashboard": "MR Mini Dashboard",
    "sessions": "Sessions", "activity": "Activity Logs", "private_attachment": "Private Files",
}
# Metadata combinations represent actual supported actions, not arbitrary extensions.
BROWSER = {
    "stellergo": {"template": {"PDF"}, "export": {"CSV", "XLSX"}, "sample": {"CSV", "XLSX"}},
    "shipments": {"export": {"CSV", "XLSX"}},
    "in_house_stock": {"export": {"CSV", "XLSX"}},
    "kits_orders": {"export": {"CSV", "XLSX"}, "template": {"CSV", "XLSX"}},
    "spt_orders": {"export": {"CSV", "XLSX"}, "template": {"CSV", "XLSX"}},
    "lupin_orders": {"export": {"CSV", "XLSX"}, "template": {"CSV", "XLSX"}},
    **{s: {"export": {"CSV"}, "template": {"CSV"}} for s in (
        "designation", "vendor", "allergen", "opening_balance", "headquarter",
        "product_category", "sales_target")},
    "mr": {"export": {"CSV"}, "sample": {"XLSX"}},
    "doctor": {"export": {"CSV"}, "sample": {"XLSX"}},
    "patient": {"export": {"CSV"}, "template": {"CSV"}},
    "zone": {"sample": {"CSV", "XLSX"}},
    "courier": {"sample": {"CSV", "XLSX"}},
    "storage_location": {"template": {"CSV", "XLSX"}},
    "staff": {"export": {"CSV"}},
    "stock_status": {"export": {"CSV"}},
    "purchase_received": {"export": {"CSV"}},
    "purchase_order": {"export": {"CSV"}},
    "po_invoice": {"invoice": {"PDF"}},
    "documents": {"guide": {"PDF"}},
    "pr_receipt": {"searchable": {"PDF"}, "image": {"PDF"}},
    "sessions": {"export": {"CSV"}}, "activity": {"export": {"CSV"}},
}
SERVER = {s: {"export": {"CSV", "XLSX"}} for s in ("zone", "courier", "storage_location", "designation", "headquarter", "product_category")}
SERVER["designation"]["template"] = {"CSV", "XLSX"}
SERVER["language"] = {"export": {"CSV", "XLSX"}, "template": {"CSV", "XLSX"}}
SERVER["symptom"] = {"export": {"CSV", "XLSX"}, "template": {"CSV", "XLSX"}}
SERVER["product"] = {"export": {"CSV", "XLSX"}, "template": {"CSV", "XLSX"}}
SERVER["opening_stock"] = {"export": {"CSV", "XLSX"}, "template": {"CSV", "XLSX"}}
SERVER["vendor"] = {"export": {"CSV", "XLSX"}, "template": {"CSV", "XLSX"}}
SERVER["sales_target"] = {"export": {"CSV", "XLSX"}, "template": {"CSV", "XLSX"}}
SERVER["headquarter"]["template"] = {"CSV", "XLSX"}
SERVER["mr"] = {"export": {"CSV", "XLSX"}, "template": {"CSV", "XLSX"}}
SERVER["doctor"] = {"export": {"CSV", "XLSX"}, "template": {"CSV", "XLSX"}}
SERVER["patient"] = {"export": {"CSV", "XLSX"}, "template": {"CSV", "XLSX"}}
SERVER["product_category"]["template"] = {"CSV", "XLSX"}
SERVER["allergen"] = {"export": {"CSV", "XLSX"}, "template": {"CSV", "XLSX"}}
SERVER["hsn"] = {"export": {"CSV", "XLSX"}, "template": {"CSV", "XLSX"}}
SERVER["opening_balance"] = {"export": {"CSV", "XLSX"}, "template": {"CSV", "XLSX"}}
SERVER["private_attachment"] = {"attachment": {"PDF"}, "issuance": {"PDF"}}
SERVER["pricing_rules"] = {"export": {"CSV"}, "template": {"CSV", "XLSX"}}
SERVER["order_consumption"] = {"export": {"XLSX"}}
SERVER["dosage_report"] = {"export": {"CSV", "XLSX", "PDF"}}
SERVER["booster_report"] = {"export": {"XLSX", "PDF"}}
SERVER["manual_adjustment"] = {"export": {"XLSX"}, "template": {"XLSX"}}
SERVER["order_details"] = {"export": {"CSV", "XLSX", "PDF"}}
SERVER["mr_report"] = {"export": {"CSV", "XLSX", "PDF"}}
SERVER["sales_target_report"] = {"export": {"CSV", "XLSX", "PDF"}}
SERVER["transaction_report"] = {"export": {"CSV", "XLSX", "PDF"}}
SERVER["doctors_report"] = {"export": {"CSV", "XLSX", "PDF"}}
SERVER["doctor_ledger"] = {"export": {"XLSX", "PDF"}}
SERVER["mr_ledger"] = {"export": {"XLSX", "PDF"}}
SERVER["profit_loss_report"] = {"export": {"CSV", "XLSX", "PDF"}}
INVENTORY_REPORTS = tuple(source for source in MODULES if source.startswith("inventory_"))
SERVER.update({source: {"export": {"CSV", "XLSX", "PDF"}} for source in INVENTORY_REPORTS})
SERVER["outstanding_payments"] = {"export": {"CSV", "XLSX", "PDF"}}
SERVER["mr_discount_report"] = {"export": {"CSV", "XLSX", "PDF"}}
SERVER["gst_report"] = {"export": {"CSV", "XLSX", "PDF"}}
SERVER["kit_report"] = {"export": {"CSV", "XLSX", "PDF"}}
SERVER["territory_sales_report"] = {"export": {"CSV", "XLSX", "PDF"}}
SERVER["allergen_demand_report"] = {"export": {"CSV", "XLSX", "PDF"}}
SERVER["mr_mini_dashboard"] = {"export": {"PDF"}}


def label(source, kind):
    if source in ("doctor_testimonial", "doctor_allergy_report"):
        return "Testimonial PDF" if source == "doctor_testimonial" else "Private allergy report"
    if source == "documents":
        return "Dashboard Calculations guide"
    if source == "po_invoice":
        return "PO invoice template" if kind == "template" else "PO invoice"
    if source == "pr_receipt":
        return {"searchable": "PR receipt (searchable)", "image": "PR receipt (image-only)",
                "template": "PR receipt template"}[kind]
    if source == "private_attachment":
        return "Private PDF issuance" if kind == "issuance" else "Private PDF attachment"
    return f"{MODULES[source]} {kind}"


def record(db, identity, initiation_id, source, kind, format, provenance="server_prepared", *, file_id=None):
    allowed = BROWSER if provenance == "browser_reported" else SERVER
    if format not in allowed.get(source, {}).get(kind, set()):
        raise HTTPException(422, "Unsupported download metadata")
    # Serialize against logout/replacement and across retry requests/tabs.
    resource = "location" if source == "storage_location" else source
    lock_policy(db)
    try:
        verified = revalidate_identity(db, identity, lock=True)
    except AuthError:
        db.rollback()
        raise HTTPException(401, "Authentication required") from None
    booster_manager = False
    if source == "booster_report" and verified.role == "mr" and verified.mr is not None:
        from app.db.mr_models import MRDirectory
        booster_manager = db.scalar(select(MRDirectory.id).where(
            MRDirectory.reportingManagerId == verified.mr.id,
            MRDirectory.reportingStaffId.is_(None),
            MRDirectory.deleted_at.is_(None),
        ).limit(1)) is not None
    # Each report, Stellergo and adjustment-import file needs its own grant.
    granted_file = None
    report = REPORT_SOURCES.get(source)
    if report and not (source == "booster_report" and verified.role == "mr" and verified.mr is not None):
        granted_file = (report, "export" if kind == "export" else None)
    elif source == "stellergo":
        granted_file = ("stellergo", "import" if kind == "sample" else "export")
    elif source == "manual_adjustment":
        # Adjustment export stays with the protected Super Admin.
        granted_file = ("stock_status", "adjustment_import" if kind == "template" else None)
    if granted_file:
        from app.services.capability_policy import allowed as capability, is_super_admin
        if not (is_super_admin(verified) or (granted_file[1] and capability(verified, *granted_file))):
            db.rollback()
            raise HTTPException(403, "Download access denied")
    if source == "order_consumption":
        from app.services.capability_policy import allowed as capability
        if not capability(verified, "stock_status", "consumption"):
            db.rollback()
            raise HTTPException(403, "Download access denied")
    if source in ("shipments", "in_house_stock", "pricing_rules"):
        from app.services.capability_policy import allowed as capability
        target = {"shipments": "shipment", "in_house_stock": "in_house_stock", "pricing_rules": "pricing_rule"}[source]
        if not capability(verified, target, "import" if kind == "template" else "export"):
            db.rollback()
            raise HTTPException(403, "Download access denied")
    if source == "documents":
        from app.services.capability_policy import allowed as capability
        if not capability(verified, "document", "download"):
            db.rollback()
            raise HTTPException(403, "Download access denied")
    # Existing MR private-file flows separately authorize the specific owner
    # object before calling server_record; their evidence policy is unchanged.
    mr_private = (verified.role == "mr" and verified.mr is not None
                  and source == "private_attachment" and provenance == "server_prepared")
    mr_doctor = (verified.role == "mr" and verified.mr is not None and source == "doctor"
                 and provenance == "server_prepared" and kind in ("template", "export"))
    if mr_doctor:
        from app.services.doctors import authorize
        authorize(db, verified, "import" if kind == "template" else "export")
    mr_kits = (verified.role == "mr" and source in ("kits_orders", "spt_orders", "lupin_orders") and provenance == "browser_reported"
               and kind in ("template", "export") and format in ("CSV", "XLSX"))
    if mr_kits:
        from app.services.mr_orders import authorize
        authorize(db, verified)
    staff_download = bool(granted_file and verified.staff is not None)
    if verified.staff is not None and not granted_file:
        from app.services.capability_policy import allowed as capability
        transfers = {"kits_orders": "kits", "spt_orders": "spt", "lupin_orders": "lupin",
                     "shipments": "shipment", "in_house_stock": "in_house_stock", "pricing_rules": "pricing_rule",
                     "stock_status": "stock_status", "purchase_received": "purchase_received", "purchase_order": "purchase_order"}
        if source == "documents":
            staff_download = capability(verified, "document", "download")
        elif source == "order_consumption":
            staff_download = kind == "export" and capability(verified, "stock_status", "consumption")
        elif source in transfers:
            action = "import" if kind in ("sample", "template") else "export" if kind == "export" else None
            staff_download = bool(action and capability(verified, transfers[source], action))
        elif source in ("po_invoice", "pr_receipt"):
            staff_download = capability(verified, "purchase_order" if source == "po_invoice" else "purchase_received", "print")
        elif source == "private_attachment" and file_id is not None and provenance == "server_prepared":
            from app.services.files import get_record
            get_record(db, verified, file_id, "download", readable=True)
            staff_download = True
    if "admin.access" not in verified.permissions and not mr_private and not mr_doctor and not mr_kits and not booster_manager and not staff_download:
        action = ("import" if kind in ("sample", "template")
                  else "export" if kind == "export" and provenance == "server_prepared" else None)
        if (resource not in MASTERS or action is None
                or not master_allowed(verified, resource, action)):
            db.rollback()
            raise HTTPException(403, "Download access denied")
    user = verified.user
    session_id = verified.session_id
    existing = db.scalar(select(DownloadLog).where(
        DownloadLog.session_id == session_id, DownloadLog.initiation_id == initiation_id))
    if existing:
        if (existing.source, existing.kind, existing.format, existing.provenance) != (source, kind, format, provenance):
            db.rollback()
            raise HTTPException(409, "Initiation already used for another download")
        db.commit()
        return {"id": existing.id, "provenance": provenance}
    recent = db.scalar(select(func.count()).select_from(DownloadLog).where(
        DownloadLog.session_id == session_id, DownloadLog.created_at >= utcnow() - timedelta(minutes=1)))
    if recent >= 120:
        db.rollback()
        raise HTTPException(429, "Download limit reached. Retry later; no file was released.")
    row = DownloadLog(actor_id=user.id, session_id=session_id, initiation_id=initiation_id,
                      source=source, kind=kind, format=format, provenance=provenance)
    db.add(row)
    db.commit()  # Acceptance must be durable before any release.
    return {"id": row.id, "provenance": provenance}


def server_record(db, identity, initiation_id, source, kind, format, *, file_id=None):
    return record(db, identity, initiation_id or uuid.uuid4(), source, kind, format, file_id=file_id)
