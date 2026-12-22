"""Approved Settings templates for the live Instructions and order Invoice.

Both are produced on demand and nothing is retained. Instructions is the fixed
double-dilution sheet. The Invoice uses only the saved order and the saved
Invoice Details; values that were never saved are shown as "-", not inferred.
"""
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from sqlalchemy.exc import SQLAlchemyError

from app.core.config import get_settings
from app.core.security import utcnow
from app.db.models import AuditEvent
from app.services.capability_policy import is_super_admin
from app.services.directory_runtime import crypto_scope
from app.services.immunotherapy import ImmError, find, unseal
from app.services.immunotherapy_box_labels import approved, authorize_labels, inputs as saved_cards

INSTRUCTIONS_PDF = Path(__file__).resolve().parents[1] / "assets/immunotherapy-instructions-dd.pdf"


def _blocked(message):
    raise ImmError(message, 409, "imm_document_unavailable")


def current(db, actor, order_id, *, kind):
    try:
        identity = authorize_labels(db, actor)
        # Same audience as the row menu: protected Admin, and the owning MR for
        # the invoice only (find() applies the MR's saved-order scope).
        mr = identity.role == "mr"
        if (mr and kind != "invoice") or (not mr and not is_super_admin(identity)):
            raise ImmError("Access to this document was denied.", 403, "access_denied")
        row = find(db, order_id)
        with crypto_scope(db) as keys:
            saved = unseal(keys, "orders", row.id, row.snapshot_ciphertext)
        if not approved(row, saved):
            _blocked("This document is available only for an approved order.")
        content = instructions(row, saved) if kind == "instructions" else invoice(db, row, saved, mr=mr)
        db.add(AuditEvent(actor_id=identity.user.id, session_id=identity.session_id,
            action=f"immunotherapy_{kind}_opened", resource_type="immunotherapy_order",
            resource_id=row.id, outcome="success", request_id=db.info.get("request_id"), created_at=utcnow()))
        number = row.number
        db.commit()
        return content, number
    except SQLAlchemyError:
        db.rollback()
        raise ImmError() from None
    except Exception:
        db.rollback()
        raise


def instructions(row, saved):
    cards = saved_cards(row, saved, {})["cards"]
    if not cards or any(card.get("dosageConflict") or card.get("dosage") != "DD" for card in cards):
        _blocked("The approved Instructions sheet is for double dilution (DD) orders only.")
    return INSTRUCTIONS_PDF.read_bytes()


def invoice(db, row, saved, *, mr):
    from app.services import immunotherapy_invoice_pdf as renderer
    return renderer.render(invoice_data(db, row, saved, mr=mr))


def invoice_lines(saved):
    """One line per saved priced unit; no regrouping or catalogue lookup."""
    basis = saved.get("pricingBasis") or "legacy_bottle_mrp"
    batch = (saved.get("orderBatch") or {}).get("number") or "-"
    lines = []
    for group in saved.get("groups", []):
        items = group.get("items", [])
        names = [(item.get("allergen") or {}).get("name") or "-" for item in items]
        if basis == "allergen_rates":
            lines.extend((name, batch, item.get("rate")) for name, item in zip(names, items))
        else:
            label = f"{group.get('id')}: " if basis == "suborder_mrp_v1" else ""
            lines.append((label + ", ".join(names), batch, group.get("mrp")))
    return lines


def invoice_data(db, row, saved, *, mr):
    from decimal import Decimal, InvalidOperation
    from app.services import immunotherapy_financials as financials
    from app.services.invoice_settings import latest, opened, qr_image
    from app.services.order_invoice_references import validate
    from app.services.person_contacts import person
    from app.services.purchase_received_crypto import ReceiptCrypto, PRError

    try:
        number = validate("IT", row, saved)
    except (ValueError, KeyError, TypeError, AttributeError):
        _blocked("This order has no saved invoice number. Ask a protected administrator to review it.")
    try:
        approved_at = datetime.fromisoformat(saved["approval"]["approvedAt"]).astimezone(ZoneInfo("Asia/Kolkata"))
    except (ValueError, KeyError, TypeError):
        _blocked("This order has no readable approval date.")

    evidence = saved.get("financialBreakdown")
    try:
        if not evidence:
            raise ValueError("missing")
        stamped = any(key in evidence for key in ("source", "recordedBy", "recordedAt"))
        money = financials.checked(evidence, saved.get("totalMinor"), saved=stamped, require_total_minor=False)
        lines = invoice_lines(saved)
        if not lines or sum(Decimal(amount) for _, _, amount in lines) != Decimal(money.preDiscountAmount):
            raise ValueError("lines differ")
    except (ValueError, TypeError, ArithmeticError, InvalidOperation):
        _blocked("This order's saved pricing and GST breakdown is missing or does not match its lines. "
                 "Review and save the order's Pricing section, then try again.")

    crypto = ReceiptCrypto(get_settings())
    revision = latest(db)
    try:
        configured = opened(crypto, revision) if revision else {}
    except PRError:
        _blocked("Saved Invoice Details cannot be decrypted. Restore their keys, then try again.")
    company = configured.get("details", {})
    for key in ("company_name", "address"):
        if not (company.get(key) or "").strip():
            _blocked(f"Save '{key.replace('_', ' ')}' in Settings → Invoice Details, then try again.")
    qr = None
    if configured.get("qr"):
        try:
            qr = qr_image(db, crypto, configured["qr"]["version"])["base64"]
        except Exception:
            _blocked("The saved payment QR image cannot be read. Review it in Settings → Invoice Details.")

    doctor, patient = saved.get("doctor") or {}, saved.get("patient") or {}
    if mr:
        doctor, patient = person(doctor), person(patient)
    shipment = saved.get("shipment") or {}
    supplied = shipment.get("shippedAt")
    try:
        if supplied:
            supplied = datetime.fromisoformat(supplied).astimezone(ZoneInfo("Asia/Kolkata")).strftime("%d %b %Y")
    except (ValueError, TypeError):
        supplied = None  # unreadable saved value prints "-"
    final = Decimal(money.finalPayable)
    return dict(
        company=company, qr=qr, doctor=doctor, patient=patient,
        number=number, order_number=row.number, date=approved_at.strftime("%d-%m-%Y"),
        supply_date=supplied or "-", transport=shipment.get("courierName") or "-",
        lines=lines, discount=money.discountAmount, before_tax=money.preDiscountAmount,
        tax=money.gstAmount, round_off=money.roundOffAmount or "0.00",
        total=money.lastAmount if money.lastAmount is not None else format(final, ".2f"),
    )
