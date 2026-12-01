"""Manual reporting evidence in the existing encrypted order, never a new payable."""
from copy import deepcopy
from datetime import datetime
from decimal import Decimal

from app.schemas.immunotherapy import ImmFinancialInput, ImmFinancialRecord

FIELDS = ("taxableAmount", "preDiscountAmount", "gstAmount", "discountAmount", "finalPayable")


def checked(value, total_minor, *, saved=False):
    model = (ImmFinancialRecord if saved else ImmFinancialInput).model_validate(value)
    if type(total_minor) is not int or Decimal(model.finalPayable) * 100 != total_minor:
        raise ValueError("Breakdown does not reconcile to saved payable")
    if saved:
        timestamp = datetime.fromisoformat(model.recordedAt)
        if timestamp.tzinfo is None:
            raise ValueError("Missing server timestamp")
    return model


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
            try:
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
        raise ImmError("Enter all five financial amounts, including explicit zero where confirmed. Pre-discount amount + GST − discount and final payable must equal the order payable. No amount was changed.",
                       422, "imm_financial_reconcile") from None
    data["financialBreakdown"] = value.model_dump()
    for field in FIELDS:
        data["financialBreakdown"][field] = format(Decimal(getattr(value, field)), ".2f")


def record(data, previous, actor_id):
    """Stamp only committed writes, after final pricing, not preview/import review."""
    from app.core.security import utcnow
    evidence = data.get("financialBreakdown")
    if evidence is None:
        return
    try:
        checked({k: evidence[k] for k in ("version", *FIELDS)}, data.get("totalMinor"))
    except (ValueError, KeyError, TypeError, ArithmeticError):
        from app.services.immunotherapy import ImmError
        raise ImmError("Final pricing differs from the financial breakdown. Reconcile all amounts explicitly; no order change was saved.",
                       422, "imm_financial_reconcile") from None
    old = (previous or {}).get("financialBreakdown")
    if old and all(evidence.get(k) == old.get(k) for k in ("version", *FIELDS)):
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
