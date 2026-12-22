"""Read-only Super Admin Transaction Report: saved payments and credit notes.

Rows come from the append-only settlement and credit tables. Evidence is read
with the settlement, credit note and Order Details rules; order, MR, patient and
geography attribution are the Order Details report's own. Nothing is written,
and anything unreadable is "Unavailable", never zero.
"""
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError

from app.db.credit_note_models import CreditNote as Note, CreditReversal as Reversal
from app.db.doctor_models import DoctorDirectory
from app.db.mr_models import MRDirectory
from app.db.settlement_models import SettlementBatch as Batch, SettlementEntry as Entry
from app.services import credit_notes, mr_orders, settlements
from app.services import mr_report
from app.services import order_details_report as base
from app.services.capability_policy import is_super_admin
from app.services.directory_runtime import crypto_scope
from app.services.immunotherapy import ImmError
from app.services.mr_dashboard_financials import EVIDENCE_ERRORS
from app.services.order_lifecycle import effective_status
from app.services.record_updates import actor_labels
from app.services.settlement_crypto import unseal
from app.services.shipments import SOURCES

UNAVAILABLE = base.UNAVAILABLE
ZERO = settlements.ZERO
SCAN_LIMIT = settlements.SCAN_LIMIT
CHUNK = 1000
PAYMENT, CREDIT = "Payment", "Credit note"


def fail(message, status=422, code="transaction_report"):
    raise ImmError(message, status, code)


def read(db, actor, work):
    try:
        current = mr_orders.authorize(db, actor, "settlement")
        if not is_super_admin(current):
            fail("Access denied", 403, "access_denied")
        with crypto_scope(db) as keys:
            result = work(keys)
        db.commit()
        return result
    except SQLAlchemyError:
        db.rollback()
        fail("The Transaction Report could not be read. Retry.", 503, "transaction_report_unavailable")
    except Exception:
        db.rollback()
        raise


def _chunks(values):
    values = list(values)
    for start in range(0, len(values), CHUNK):
        yield values[start:start + CHUNK]


# --- reading ---------------------------------------------------------------

def _queries(kind, model, filters):
    """(row type, statement) for one order type; column filters only."""
    order = base._clauses(model, {**filters, "date_from": filters.get("order_from"),
                                  "date_to": filters.get("order_to")})[1:]  # No order status exclusion.
    for row_type, ledger, statement, dated in (
            (PAYMENT, Entry, select(Entry, Batch).join(Batch, Batch.id == Entry.batch_id), Batch.date),
            (CREDIT, Note, select(Note, Reversal).outerjoin(Reversal, Reversal.note_id == Note.id), Note.date)):
        if filters.get("transaction_type") not in (None, row_type):
            continue
        clauses = [ledger.kind == kind, *order]
        if filters.get("date_from"):
            clauses.append(dated >= filters["date_from"])
        if filters.get("date_to"):
            clauses.append(dated <= filters["date_to"])
        yield row_type, statement.outerjoin(model, model.id == ledger.order_id).where(*clauses)


def _order(db, keys, kind, identity, row):
    """One order's saved identity, validated as the Order Details report does."""
    saved = None
    if row is not None:
        try:
            saved = SOURCES[kind].unseal(keys, "orders", row.id, row.snapshot_ciphertext)
            if saved.get("mrId") != str(row.mr_id) or saved.get("status") != row.status:
                saved = None
        except EVIDENCE_ERRORS:
            saved = None
    status = UNAVAILABLE
    if row is not None:
        try:
            status = effective_status(row.status, saved)
        except EVIDENCE_ERRORS:
            status = row.status
    patients = doctor = mr = None
    if saved is not None:
        raw = [saved.get("patient")] + list(saved.get("patients") or [])
        patients = [p for p in map(base._identity, raw) if p]
        doctor, mr = base._identity(saved.get("doctor")), base._identity(saved.get("mr"))
    return dict(kind=kind, id=identity, saved=saved, patients=patients, doctor=doctor, mr=mr,
                mrId=row.mr_id if row is not None else None,
                doctorId=row.doctor_id if row is not None else None,
                number=str(row.number) if row is not None else UNAVAILABLE,
                date=row.date.isoformat() if row is not None else None,
                status="In process" if status == "Approved" else status,
                cancelled=row is not None and row.status == "Cancelled")


def _position(order, notes, receipts):
    """Order amount, paid, credited and balance; each is independently provable."""
    from app.services.free_kits import is_free
    result = dict.fromkeys(("amount", "paid", "credited", "balance"), UNAVAILABLE)
    total = paid = credit = None
    saved = order["saved"]
    try:
        if saved is not None and order["kind"] == "Kit" and is_free(saved):
            result["amount"] = "Free"
        elif saved is not None:
            total = settlements.saved_total(order["kind"], saved)
    except EVIDENCE_ERRORS:
        total = None
    try:
        if receipts is not None:
            paid = sum((settlements.exact(r["amount"]) for r in receipts), ZERO)
    except EVIDENCE_ERRORS:
        paid = None
    try:
        if notes is not None:
            credit = credit_notes.active_total(notes)
    except EVIDENCE_ERRORS:
        credit = None
    for key, value in (("amount", total), ("paid", paid), ("credited", credit)):
        if value is not None:
            result[key] = settlements.fmt(value)
    if total is not None and paid is not None and credit is not None:
        try:
            settlements.payment_position(total, paid, credit)
            if not order["cancelled"]:
                result["balance"] = settlements.fmt(total - paid - credit)
            elif saved.get("cancellation", {}).get("financialClearance") and not paid and not credit:
                result["balance"] = settlements.fmt(ZERO)
        except EVIDENCE_ERRORS:
            pass
    return result


def _payment_row(order, entry, batch, receipts):
    receipt = next((r for r in receipts or [] if r["id"] == str(entry.id)), None)
    verified = (entry.verified_at is not None, entry.verified_by is not None)
    status = "Verified" if all(verified) else UNAVAILABLE if any(verified) else "Not verified"
    return dict(
        key=f"P:{entry.id}", type=PAYMENT, order=order, date=batch.date.isoformat(),
        createdAt=batch.created_at, status=status, number=None,
        amount=receipt["amount"] if receipt else UNAVAILABLE,
        mode=receipt["mode"] if receipt else UNAVAILABLE,
        reference=(receipt.get("reference") or "") if receipt else UNAVAILABLE,
        entryId=entry.id, batchId=batch.id, actorId=batch.actor_id,
        verifiedAt=entry.verified_at, verifiedBy=entry.verified_by)


def _credit_row(order, note, reversal, notes):
    saved = next((n for n in notes or [] if n["id"] == str(note.id)), None)
    number = credit_notes.number(note.kind, note.date, note.sequence)
    return dict(
        key=f"C:{note.id}", type=CREDIT, order=order, date=note.date.isoformat(),
        createdAt=note.created_at, status="Reverted" if reversal else "Active", number=number,
        amount=saved["amount"] if saved else UNAVAILABLE,
        mode=None, reference=number,
        invoice=saved["invoiceReference"] if saved else UNAVAILABLE,
        actorId=note.actor_id,
        revertedAt=reversal.created_at if reversal else None,
        revertedBy=reversal.actor_id if reversal else None)


def collect(db, keys, filters):
    """Every matching transaction, newest first. Never truncates."""
    for label, start, end in (("Transaction", "date_from", "date_to"), ("Order", "order_from", "order_to")):
        if filters.get(start) and filters.get(end) and filters[start] > filters[end]:
            fail(f"{label} date From must be on or before To.", 422, "transaction_report_dates")
    budget, scanned, rows = base._budget(), 0, []
    for kind in base.KINDS:
        if filters.get("order_type") and filters["order_type"] != kind:
            continue
        model = SOURCES[kind].Order
        found = []
        for row_type, statement in _queries(kind, model, filters):
            scanned += db.scalar(select(func.count()).select_from(statement.subquery()))
            if scanned > SCAN_LIMIT:
                fail("The report exceeds 20,000 transactions. Narrow the dates or other filters.",
                     422, "transaction_report_limit")
            pairs = db.execute(statement.limit(SCAN_LIMIT + 1)).all()
            if len(pairs) > SCAN_LIMIT:
                fail("The report exceeds 20,000 transactions. Narrow the filters.",
                     422, "transaction_report_limit")
            found.extend((row_type, first, second) for first, second in pairs)
        if not found:
            continue
        identities = list({first.order_id for _, first, _ in found})
        saved_rows = {}
        for chunk in _chunks(identities):
            saved_rows.update((r.id, r) for r in db.execute(select(
                model.id, model.number, model.mr_id, model.doctor_id, model.date, model.status,
                model.snapshot_ciphertext).where(model.id.in_(chunk))))
        credits, receipts = base._histories(db, keys, kind, model, identities, budget)
        orders, positions = {}, {}
        for row_type, first, second in found:
            budget()
            identity = first.order_id
            if identity not in orders:
                orders[identity] = _order(db, keys, kind, identity, saved_rows.get(identity))
                positions[identity] = _position(orders[identity], credits.get(identity), receipts.get(identity))
            row = (_payment_row(orders[identity], first, second, receipts.get(identity)) if row_type == PAYMENT
                   else _credit_row(orders[identity], first, second, credits.get(identity)))
            row["money"] = positions[identity]
            rows.append(row)
    base._fill_codes(db, list({id(r["order"]): r["order"] for r in rows}.values()))
    rows = [r for r in rows if _matches(r, filters)]
    rows.sort(key=lambda r: (r["date"], r["createdAt"], r["key"]), reverse=True)
    return rows


def _matches(row, filters):
    """True, False, or a clear failure when saved evidence cannot decide."""
    order, checks = row["order"], []
    patient = str(filters["patient_id"]) if filters.get("patient_id") else None
    if patient:
        checks.append(None if order["patients"] is None else any(p["id"] == patient for p in order["patients"]))
    if filters.get("mode"):
        checks.append(None if row["mode"] == UNAVAILABLE else row["mode"] == filters["mode"])
    if filters.get("status"):
        checks.append(None if row["status"] == UNAVAILABLE else row["status"] == filters["status"])
    term = (filters.get("search") or "").strip().casefold()
    if term:
        values = [order["number"], row["reference"] or ""]
        for person in [*(order["patients"] or []), order["mr"], order["doctor"]]:
            if person:
                values.extend((person["name"], person["code"]))
        found = any(term in value.casefold() for value in values if value != UNAVAILABLE)
        unknown = order["saved"] is None or row["reference"] == UNAVAILABLE
        checks.append(True if found else None if unknown else False)
    if False in checks:
        return False
    if None in checks:
        fail("An unreadable saved record prevents a complete result. No partial list is shown; "
             "change the search, patient, payment mode or status filter.",
             503, "transaction_report_incomplete")
    return True


# --- presentation ------------------------------------------------------------

def _person(order, key):
    if order["saved"] is None:
        return UNAVAILABLE
    value = order[key]
    if not value or not (value["name"] or value["code"]):
        return None
    return dict(name=value["name"], code=value["code"])


def _patients(order):
    if order["saved"] is None:
        return UNAVAILABLE
    return [dict(name=p["name"], code=p["code"]) for p in order["patients"] if p["name"] or p["code"]]


def _fact(label, value, kind="text"):
    """`kind` tells the screen and files how to show a saved value."""
    if hasattr(value, "isoformat"):
        value = value.isoformat()
    return dict(label=label, value=value or None, kind=kind)


def _allocations(db, keys, rows):
    """Other orders paid in the same batch, keyed by batch."""
    batches = {r["batchId"] for r in rows if r["type"] == PAYMENT}
    entries = []
    for chunk in _chunks(batches):
        entries += db.execute(select(Entry, Batch).join(Batch, Batch.id == Entry.batch_id)
                              .where(Entry.batch_id.in_(chunk))
                              .order_by(Entry.kind, Entry.order_id)).all()
    numbers = {}
    for kind in base.KINDS:
        model = SOURCES[kind].Order
        for chunk in _chunks({e.order_id for e, _ in entries if e.kind == kind}):
            numbers.update(((kind, i), str(n)) for i, n in db.execute(
                select(model.id, model.number).where(model.id.in_(chunk))))
    posted, result = {}, {}
    for entry, batch in entries:
        if batch.id not in posted:
            try:
                posted[batch.id] = unseal(keys, "batches", batch.id, batch.payload_ciphertext)["result"]["entries"]
            except EVIDENCE_ERRORS:
                posted[batch.id] = None
        try:
            amount = settlements.exact(unseal(keys, "entries", entry.id, entry.payload_ciphertext)["amount"])
            matches = [i for i in posted[batch.id] or []
                       if i["kind"] == entry.kind and i["id"] == str(entry.order_id)]
            if amount <= 0 or len(matches) != 1 or settlements.exact(matches[0]["amount"]) != amount:
                raise ValueError("Inconsistent allocation")
            text = settlements.fmt(amount)
        except EVIDENCE_ERRORS:
            text = UNAVAILABLE
        result.setdefault(batch.id, []).append(
            (entry.id, [numbers.get((entry.kind, entry.order_id), UNAVAILABLE),
                        base.TYPE_LABELS.get(entry.kind, entry.kind), text]))
    return result


def _people_sections(order):
    saved = order["saved"]
    if saved is None:
        return [base._section(title, [("Details", UNAVAILABLE)]) for title in ("MR", "Doctor", "Patient")]
    sections = []
    for title, key in (("MR", "mr"), ("Doctor", "doctor")):
        section = mr_report._person_section(title, saved.get(key), (order[key] or {}).get("code"))
        sections.append(section or base._section(title, [("Name", "—")]))
    raw = [p for p in [saved.get("patient")] + list(saved.get("patients") or []) if isinstance(p, dict)]
    for number, (patient, resolved) in enumerate(zip(raw, order["patients"]), 1):
        sections.append(mr_report._person_section(
            f"Patient {number}" if len(raw) > 1 else "Patient", patient, resolved["code"]))
    if not raw:
        sections.append(base._section("Patient", [("Name", "—")]))
    return sections


def present_all(db, keys, rows):
    """One saved-fact representation shared by the screen and all exports."""
    allocations = _allocations(db, keys, rows)
    actors = {r[key] for r in rows for key in ("actorId", "verifiedBy", "revertedBy") if r.get(key)}
    labels = actor_labels(db, actors)
    actor = lambda identity: labels.get(identity, UNAVAILABLE) if identity else None
    result = []
    for row in rows:
        order = row["order"]
        if row["type"] == PAYMENT:
            facts = [_fact("Payment date", row["date"], "date"), _fact("Amount", row["amount"], "money"),
                     _fact("Payment mode", row["mode"]), _fact("Reference", row["reference"]),
                     _fact("Recorded by", actor(row["actorId"])),
                     _fact("Recorded at", row["createdAt"], "instant"),
                     _fact("Verified by", actor(row["verifiedBy"])),
                     _fact("Verified at", row["verifiedAt"], "instant")]
            others = [values for identity, values in allocations.get(row["batchId"], [])
                      if identity != row["entryId"]]
        else:
            facts = [_fact("Credit note number", row["number"]), _fact("Credit note date", row["date"], "date"),
                     _fact("Amount", row["amount"], "money"), _fact("Invoice reference", row["invoice"]),
                     _fact("Created by", actor(row["actorId"])),
                     _fact("Created at", row["createdAt"], "instant"),
                     _fact("Reverted by", actor(row["revertedBy"])),
                     _fact("Reverted at", row["revertedAt"], "instant")]
            others = None
        money = [_fact(label, row["money"][key], "money") for label, key in (
            ("Order amount", "amount"), ("Paid", "paid"), ("Credited", "credited"), ("Balance", "balance"))]
        result.append(dict(
            key=row["key"], type=row["type"], date=row["date"], amount=row["amount"], mode=row["mode"],
            reference=row["reference"] or None, status=row["status"],
            order=dict(number=order["number"], date=order["date"], status=order["status"],
                       type=base.TYPE_LABELS[order["kind"]]),
            mr=_person(order, "mr"), patients=_patients(order), doctor=_person(order, "doctor"),
            facts=facts, money=money, allocations=others, people=_people_sections(order)))
    return result


# --- operations --------------------------------------------------------------

def listing(db, actor, filters, *, offset, limit):
    def work(keys):
        rows = collect(db, keys, filters)
        return dict(items=present_all(db, keys, rows[offset:offset + limit]), total=len(rows),
                    offset=offset, limit=limit)
    return read(db, actor, work)


def options(db, actor):
    """Geography as Order Details; people from orders that have transactions."""
    geography = base.options(db, actor)

    def work(keys):
        orders = list({id(r["order"]): r["order"] for r in collect(db, keys, {})}.values())

        def directory(model, column, key):
            found = []
            for chunk in _chunks({o[key] for o in orders if o[key]}):
                for row in db.scalars(select(model).where(model.id.in_(chunk))):
                    try:
                        name = row.name
                    except EVIDENCE_ERRORS:
                        name = UNAVAILABLE
                    found.append(dict(id=str(row.id), name=f"{name} ({getattr(row, column)})"))
            return sorted(found, key=lambda p: (p["name"].casefold(), p["id"]))

        patients = {}
        for order in orders:
            for p in order["patients"] or []:
                if p["id"] and (p["name"] or p["code"]):
                    label = f"{p['name'] or '—'} ({p['code']})" if p["code"] else p["name"]
                    patients.setdefault(p["id"], dict(id=p["id"], name=label))
        return dict(
            mrs=directory(MRDirectory, "employeeCode", "mrId"),
            doctors=directory(DoctorDirectory, "doctorNumber", "doctorId"),
            patients=sorted(patients.values(), key=lambda p: (p["name"].casefold(), p["id"])),
            zones=geography["zones"], headquarters=geography["headquarters"], areas=geography["areas"])
    return read(db, actor, work)


def export_rows(db, actor, filters, *, scope, keys_selected, limit):
    """Presented transactions for a complete file, or a clear failure."""
    def work(keys):
        rows = collect(db, keys, {} if scope == "all" else filters)
        if scope == "selected":
            wanted = set(keys_selected)
            rows = [r for r in rows if r["key"] in wanted]
            if len(rows) != len(wanted):
                fail("Some selected transactions no longer match. No file was created. Select them again.",
                     409, "transaction_report_selection")
        if not rows:
            fail("No transactions to export.", 422, "transaction_report_empty")
        if len(rows) > limit:
            fail(f"An export holds at most {limit:,} transactions. Narrow the filters or select fewer rows.",
                 422, "transaction_report_export_limit")
        return present_all(db, keys, rows)
    return read(db, actor, work)
