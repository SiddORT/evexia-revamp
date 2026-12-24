"""Read-only Super Admin Doctor Ledger over saved orders, payments and credits.

Derived at read time; nothing is stored or written. Orders, payments and credit
notes are read with the Order Details and settlement rules. Anything missing or
unreadable is "Unavailable", never zero, and so is every balance that needs it.
"""
import uuid

from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError

from app.db.credit_note_models import CreditNote as Note, CreditReversal as Reversal
from app.db.doctor_models import DoctorDirectory
from app.db.settlement_models import SettlementBatch as Batch, SettlementEntry as Entry
from app.services import credit_notes, mr_orders, settlements
from app.services import order_details_report as base
from app.services.capability_policy import is_super_admin
from app.services.directory_runtime import crypto_scope
from app.services.immunotherapy import ImmError
from app.services.mr_dashboard_financials import EVIDENCE_ERRORS
from app.services.order_eligibility import ACTIVE, EXCLUDED, today
from app.services.order_lifecycle import APPROVED_STATUSES, is_approved
from app.services.shipments import SOURCES

KINDS = ("IT", "Kit", "SPT")  # Lupin is never due.
UNAVAILABLE = base.UNAVAILABLE
ZERO = settlements.ZERO
SCAN_LIMIT = settlements.SCAN_LIMIT
CHUNK = 1000
ORDER, PAYMENT, CREDIT = "Order", "Payment", "Credit note"


def fail(message, status=422, code="doctor_ledger"):
    raise ImmError(message, status, code)


def read(db, actor, work):
    """Authorization also holds the financial lock, so one read is consistent."""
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
        fail("The Doctor Ledger could not be read. Retry.", 503, "doctor_ledger_unavailable")
    except Exception:
        db.rollback()
        raise


def _chunks(values):
    for start in range(0, len(values), CHUNK):
        yield values[start:start + CHUNK]


def _name(row):
    try:
        return str(row.name)
    except EVIDENCE_ERRORS:
        return UNAVAILABLE


def _doctor(db, identity):
    row = db.get(DoctorDirectory, identity)
    if row is None:
        fail("This doctor is unavailable.", 404, "doctor_ledger_doctor")
    return dict(id=str(row.id), name=_name(row), code=str(row.doctorNumber))


def _sum(values):
    """An unknown component makes the whole total unknown, never partial."""
    values = list(values)
    return None if any(v is None for v in values) else sum(values, ZERO)


def _text(value):
    return UNAVAILABLE if value is None else settlements.fmt(value)


# --- reading ---------------------------------------------------------------

def _saved(keys, source, row):
    try:
        saved = source.unseal(keys, "orders", row.id, row.snapshot_ciphertext)
        if saved.get("mrId") != str(row.mr_id) or saved.get("status") != row.status:
            return None
        return saved
    except EVIDENCE_ERRORS:
        return None


def _too_many(owner):
    fail(f"This {owner} has more than 20,000 orders. No partial ledger is shown.",
         422, f"{owner.lower()}_ledger_limit")


def _orders(db, keys, kind, owner_id, owner):
    """(row, payable, saved) for the owner's approved, chargeable orders of one type.

    The owner is the "doctor" or the "MR" saved on the order itself.
    """
    from app.services.free_kits import chargeable_clause, is_free
    source = SOURCES[kind]
    model = source.Order
    column = model.doctor_id if owner == "doctor" else model.mr_id
    clauses = [column == owner_id, model.status.notin_(tuple(EXCLUDED))]
    if kind == "Kit":
        clauses.append(chargeable_clause(model))
    if db.scalar(select(func.count()).select_from(model).where(*clauses)) > SCAN_LIMIT:
        _too_many(owner)
    rows = db.execute(select(model.id, model.number, model.mr_id, model.date, model.status,
                             model.snapshot_ciphertext).where(*clauses).limit(SCAN_LIMIT + 1)).all()
    if len(rows) > SCAN_LIMIT:
        _too_many(owner)
    found = []
    for row in rows:
        saved = _saved(keys, source, row)
        # An unreadable order cannot be proven unapproved, so it stays listed.
        if saved is not None and row.status in ACTIVE and not is_approved(row.status, saved):
            continue
        total = None
        # An unknown lifecycle never establishes an obligation amount.
        if saved is not None and row.status in (ACTIVE | APPROVED_STATUSES):
            try:
                if kind == "Kit" and is_free(saved):
                    continue
                total = settlements.saved_total(kind, saved)
            except EVIDENCE_ERRORS:
                total = None
        found.append((row, total, saved))
    return found


def _ledger_rows(db, identities, kind):
    """Plain columns of every payment and active credit, readable or not."""
    payments, notes = {}, {}
    for chunk in _chunks(identities):
        for row in db.execute(select(Entry.id, Entry.order_id, Entry.verified_at, Entry.verified_by,
                                     Batch.date, Batch.created_at)
                              .outerjoin(Batch, Batch.id == Entry.batch_id)
                              .where(Entry.kind == kind, Entry.order_id.in_(chunk))):
            payments.setdefault(row.order_id, []).append(row)
        for row in db.execute(select(Note.id, Note.order_id, Note.date, Note.sequence)
                              .outerjoin(Reversal, Reversal.note_id == Note.id)
                              .where(Note.kind == kind, Note.order_id.in_(chunk), Reversal.id.is_(None))):
            notes.setdefault(row.order_id, []).append(row)
    return payments, notes


def _amount(record):
    try:
        return None if record is None else settlements.exact(record["amount"])
    except (*EVIDENCE_ERRORS, KeyError):
        return None


def _entry(kind_rank, day, stamp, tie, **facts):
    facts.setdefault("debit", False)
    facts.setdefault("credit", False)
    facts.setdefault("unverified", False)
    return dict(sort=(day, kind_rank, stamp, tie), date=day, **facts)


def _doctor_name(saved):
    doctor = (saved or {}).get("doctor")
    name = doctor.get("name") if isinstance(doctor, dict) else None
    return str(name) if name else UNAVAILABLE


def collect(db, keys, owner_id, order_type=None, *, owner="doctor"):
    """All of the owner's orders and dated entries, across all dates.

    An MR's entries also name each order's saved doctor.

    Entry amounts: Decimal, None for unavailable, or False where not applicable.
    `poison` marks an entry from which no later balance can be stated.
    """
    budget, orders, entries, scanned = base._budget(), [], [], 0
    for kind in KINDS:
        if order_type and order_type != kind:
            continue
        found = _orders(db, keys, kind, owner_id, owner)
        scanned += len(found)
        if scanned > SCAN_LIMIT:
            _too_many(owner)
        if not found:
            continue
        identities = [row.id for row, _, _ in found]
        credits, receipts = base._histories(db, keys, kind, SOURCES[kind].Order, identities, budget)
        payments, notes = _ledger_rows(db, identities, kind)
        for row, total, saved in found:
            budget()
            number, label = str(row.number), base.TYPE_LABELS[kind]
            named = "" if owner == "doctor" else f" · {_doctor_name(saved)}"
            history, saved_notes = receipts.get(row.id), credits.get(row.id)
            paid = credited = unverified = due = None
            try:
                if saved_notes is not None:
                    credited = credit_notes.active_total(saved_notes)
            except EVIDENCE_ERRORS:
                credited = None
            try:
                if history is not None and credited is not None:
                    values = [(settlements.exact(r["amount"]), r["verification"]) for r in history]
                    paid = sum((a for a, state in values if state == "Verified"), ZERO)
                    unverified = sum((a for a, state in values if state == "Not verified"), ZERO)
            except EVIDENCE_ERRORS:
                paid = unverified = None
            broken = paid is None
            if not broken:
                try:
                    settlements.payment_position(total, paid + unverified, credited)
                    if total is not None:
                        due = total - paid - credited
                except EVIDENCE_ERRORS:
                    broken = True
            orders.append(dict(key=f"{kind}:{row.id}", kind=kind, number=number, date=row.date,
                               total=total, paid=paid, credited=credited, unverified=unverified, due=due))

            movements = payments.get(row.id, []), notes.get(row.id, [])
            day = row.date.isoformat()
            entries.append(_entry(
                0, day, "", f"{number}:{row.id}", key=f"O:{row.id}", type=ORDER, debit=total,
                particulars=f"{number} · {label}{named}",
                poison=total is None or (broken and not any(movements))))
            by_id = {r["id"]: r for r in history or []}
            for entry in movements[0]:
                record = by_id.get(str(entry.id))
                amount = _amount(record)
                marks = (entry.verified_at is not None, entry.verified_by is not None)
                known_state, verified = marks[0] == marks[1], all(marks)
                if record is None:
                    detail = [UNAVAILABLE]
                else:
                    detail = [str(record.get("mode") or UNAVAILABLE)]
                    if record.get("reference"):
                        detail.append(f"Ref {record['reference']}")
                entries.append(_entry(
                    1, entry.date.isoformat() if entry.date else day,
                    entry.created_at.isoformat() if entry.created_at else "", str(entry.id),
                    key=f"P:{entry.id}", type=PAYMENT,
                    credit=(amount if known_state else None),
                    unverified=not verified and known_state,
                    unknownState=not known_state,
                    particulars=" · ".join(["Payment", *detail, f"Order {number}"]) + named,
                    poison=broken or amount is None or not known_state))
            by_note = {n["id"]: n for n in saved_notes or []}
            for note in movements[1]:
                amount = _amount(by_note.get(str(note.id)))
                reference = credit_notes.number(kind, note.date, note.sequence)
                entries.append(_entry(
                    2, note.date.isoformat(), f"{note.sequence:020d}", str(note.id),
                    key=f"C:{note.id}", type=CREDIT, credit=amount,
                    particulars=f"Credit note {reference} · Order {number}{named}",
                    poison=broken or amount is None))
    entries.sort(key=lambda e: e["sort"])
    return orders, entries


# --- figures -----------------------------------------------------------------

def ledger(entries, date_from, date_to):
    """Running balance over every entry; rows and cards for the date range."""
    start, end = date_from.isoformat(), date_to.isoformat()
    balance = opening = ZERO
    rows, debits, credits, unverified = [], [], [], []
    for entry in entries:
        if entry["date"] > end:
            break
        # Unverified money is shown but never counted.
        counted = False if entry["unverified"] else entry["credit"]
        if entry["poison"] or balance is None:
            balance = None
        else:
            balance += (entry["debit"] or ZERO) - (counted or ZERO)
        if entry["date"] < start:
            opening = balance
            continue
        if entry["debit"] is not False:
            debits.append(entry["debit"])
        if counted is not False:
            credits.append(counted)
        if entry["unverified"] or entry.get("unknownState"):
            unverified.append(entry["credit"])
        rows.append(dict(
            key=entry["key"], type=entry["type"], date=entry["date"], particulars=entry["particulars"],
            unverified=entry["unverified"],
            debit=None if entry["debit"] is False else _text(entry["debit"]),
            credit=None if entry["credit"] is False else _text(entry["credit"]),
            balance=_text(balance)))
    cards = dict(opening=_text(opening), debits=_text(_sum(debits)), credits=_text(_sum(credits)),
                 due=_text(balance), unverified=_text(_sum(unverified)))
    return rows, cards


def outstanding(orders, as_of):
    """Orders still owing, or whose due cannot be established. Oldest first."""
    owing = sorted((o for o in orders if o["due"] is None or o["due"] > ZERO),
                   key=lambda o: (o["date"], o["number"], o["key"]))
    rows = [dict(number=o["number"], date=o["date"].isoformat(), type=base.TYPE_LABELS[o["kind"]],
                 age=(as_of - o["date"]).days,
                 **{field: _text(o[field]) for field in ("total", "paid", "credited", "unverified", "due")})
            for o in owing]
    totals = {field: _text(_sum(o[field] for o in owing))
              for field in ("total", "paid", "credited", "unverified", "due")}
    return rows, totals


# --- operations --------------------------------------------------------------

def _check_range(date_from, date_to):
    if date_from > date_to:
        fail("From date must be on or before To date.", 422, "doctor_ledger_dates")


def listing(db, actor, *, doctor_id: uuid.UUID, order_type, date_from, date_to, offset, limit):
    def work(keys):
        _check_range(date_from, date_to)
        _doctor(db, doctor_id)
        _, entries = collect(db, keys, doctor_id, order_type)
        rows, cards = ledger(entries, date_from, date_to)
        return dict(items=rows[offset:offset + limit], total=len(rows), offset=offset, limit=limit,
                    summary=cards)
    return read(db, actor, work)


def options(db, actor):
    """Current doctors, plus removed ones that still have ledger orders."""
    def work(keys):
        identities = set(db.scalars(select(DoctorDirectory.id).where(DoctorDirectory.deleted_at.is_(None))))
        for kind in KINDS:
            model = SOURCES[kind].Order
            identities.update(db.scalars(select(model.doctor_id).where(
                model.status.notin_(tuple(EXCLUDED)), model.doctor_id.is_not(None)).distinct()))
        doctors = []
        for chunk in _chunks(list(identities)):
            doctors += [dict(id=str(row.id), name=f"{_name(row)} ({row.doctorNumber})")
                        for row in db.scalars(select(DoctorDirectory).where(DoctorDirectory.id.in_(chunk)))]
        doctors.sort(key=lambda d: (d["name"].casefold(), d["id"]))
        return dict(doctors=doctors)
    return read(db, actor, work)


def export_data(db, actor, *, report, doctor_id, order_type, date_from, date_to, limit):
    """Everything one file needs, complete or a clear failure."""
    def work(keys):
        doctor = _doctor(db, doctor_id)
        orders, entries = collect(db, keys, doctor_id, order_type)
        data = dict(report=report, doctor=doctor,
                    orderType=base.TYPE_LABELS[order_type] if order_type else "All")
        if report == "ledger":
            _check_range(date_from, date_to)
            rows, cards = ledger(entries, date_from, date_to)
            data.update(dateFrom=date_from.isoformat(), dateTo=date_to.isoformat(), summary=cards)
        else:
            as_of = today()
            rows, totals = outstanding(orders, as_of)
            data.update(asOf=as_of.isoformat(), summary=totals)
        if len(rows) > limit:
            fail(f"An export holds at most {limit:,} rows. Narrow the date range or order type.",
                 422, "doctor_ledger_export_limit")
        data["rows"] = rows
        return data
    return read(db, actor, work)
