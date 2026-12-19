"""Confirmed financial breakdown in the existing encrypted order."""
from copy import deepcopy
from datetime import datetime
from decimal import Decimal

from app.schemas.immunotherapy import ImmFinancialInput, ImmFinancialRecord

FIELDS = ("taxableAmount", "preDiscountAmount", "gstAmount", "discountAmount", "finalPayable")
OPTIONAL_AMOUNT_FIELDS = ("discountValue", "roundOffAmount", "lastAmount")
COMPARE_FIELDS = (
    "version",
    *FIELDS,
    "discountType",
    "discountValue",
    "roundOffEnabled",
    "roundOffAmount",
    "lastAmount",
)


def _format_decimal(value):
    dec = Decimal(value)
    if dec == 0:
        dec = Decimal("0.00")
    return format(dec, ".2f")


def checked(value, total_minor=None, *, saved=False, require_total_minor=True):
    model = (ImmFinancialRecord if saved else ImmFinancialInput).model_validate(value)
    if require_total_minor and (type(total_minor) is not int or total_minor < 0):
        raise ValueError("Order subtotal must be priced before recording a financial breakdown")
    if saved:
        timestamp = datetime.fromisoformat(model.recordedAt)
        if timestamp.tzinfo is None:
            raise ValueError("Missing server timestamp")
    return model


def payable_decimal(saved):
    """Authoritative IT payable: saved financialBreakdown.lastAmount (or finalPayable), else totalMinor."""
    evidence = saved.get("financialBreakdown")
    if evidence is not None:
        is_record = isinstance(evidence, dict) and any(k in evidence for k in ("source", "recordedBy", "recordedAt"))
        model = checked(evidence, saved.get("totalMinor"), saved=is_record, require_total_minor=False)
        return Decimal(model.lastAmount if model.lastAmount is not None else model.finalPayable)
    minor = saved.get("totalMinor")
    if minor is None:
        return None
    if isinstance(minor, bool) or not isinstance(minor, int) or minor < 0:
        raise ValueError("Invalid saved Immunotherapy total")
    return (Decimal(minor) / Decimal(100)).quantize(Decimal(".01"))


def payable_minor(saved):
    """Authoritative IT payable in minor units (paise), or None when unpriced."""
    amount = payable_decimal(saved)
    return None if amount is None else int(amount * 100)


def retain(data, body, previous, *, mr=False):
    """Imports omit this direct-editor-only input and retain prior evidence."""
    from app.services.immunotherapy import ImmError
    supplied = "financialBreakdown" in body.model_fields_set
    if mr and supplied:
        raise ImmError("MR cannot create or overwrite Admin financial evidence.", 403, "imm_financial_access")
    old = (previous or {}).get("financialBreakdown")
    if previous and "financialBreakdownHistory" in previous:
        data["financialBreakdownHistory"] = deepcopy(previous["financialBreakdownHistory"])
    if not supplied:
        if old is not None:
            subtotal_changed = previous is not None and data.get("totalMinor") != previous.get("totalMinor")
            try:
                if subtotal_changed:
                    raise ValueError("SUB MRP subtotal changed without updating financial breakdown")
                checked(old, data.get("totalMinor"), saved=True)
            except (ValueError, TypeError, ArithmeticError):
                raise ImmError("Saved financial evidence no longer reconciles. An authorized Admin must explicitly enter a complete reconciled breakdown; no change was saved.",
                               409, "imm_financial_reconcile") from None
            data["financialBreakdown"] = deepcopy(old)
        else:
            data.pop("financialBreakdown", None)
        return
    try:
        value = checked(body.financialBreakdown, data.get("totalMinor"))
    except (ValueError, TypeError, ArithmeticError):
        raise ImmError("Enter a complete reconciled financial breakdown. Pre-discount amount + GST − discount must equal final payable, and final payable + round off must equal last amount. No amount was changed.",
                       422, "imm_financial_reconcile") from None
    data["financialBreakdown"] = value.model_dump(exclude_none=True)
    for field in FIELDS:
        data["financialBreakdown"][field] = _format_decimal(getattr(value, field))
    for field in OPTIONAL_AMOUNT_FIELDS:
        raw = getattr(value, field)
        if raw is not None:
            data["financialBreakdown"][field] = _format_decimal(raw)


def record(data, previous, actor_id):
    """Stamp only committed writes, after final pricing, not preview/import review."""
    from app.core.security import utcnow
    evidence = data.get("financialBreakdown")
    if evidence is None:
        return
    try:
        checked({k: evidence[k] for k in COMPARE_FIELDS if k in evidence and evidence[k] is not None}, data.get("totalMinor"))
    except (ValueError, KeyError, TypeError, ArithmeticError):
        from app.services.immunotherapy import ImmError
        raise ImmError("Final pricing differs from the financial breakdown. Reconcile all amounts explicitly; no order change was saved.",
                       422, "imm_financial_reconcile") from None
    old = (previous or {}).get("financialBreakdown")
    if old and all(evidence.get(k) == old.get(k) for k in COMPARE_FIELDS):
        data["financialBreakdown"] = deepcopy(old)
        return
    evidence.update(source="admin_manual_v1", recordedBy=str(actor_id), recordedAt=utcnow().isoformat())
    history = deepcopy((previous or {}).get("financialBreakdownHistory", []))
    history.append(dict(before=deepcopy(old), after=deepcopy(evidence)))
    data["financialBreakdownHistory"] = history


def bases(saved):
    evidence = saved.get("financialBreakdown")
    if evidence is None:
        return None, None, None
    model = checked(evidence, saved.get("totalMinor"), saved=True)
    base, gst, discount = map(Decimal, (model.preDiscountAmount, model.gstAmount, model.discountAmount))
    return Decimal(model.taxableAmount), base + gst - discount, base + gst - 2 * discount
