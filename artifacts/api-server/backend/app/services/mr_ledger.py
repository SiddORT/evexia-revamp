"""Read-only Super Admin MR Ledger: the Doctor Ledger rules by the order's saved MR.

Orders, payments and credits belong to the MR saved on the order, so moving a
doctor to another MR moves nothing. Nothing is stored or written.
"""
import uuid

from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError

from app.db.mr_models import MRDirectory
from app.services import doctor_ledger as rules
from app.services import mr_orders
from app.services import order_details_report as base
from app.services.capability_policy import is_super_admin
from app.services.directory_runtime import crypto_scope
from app.services.immunotherapy import ImmError
from app.services.order_eligibility import EXCLUDED
from app.services.shipments import SOURCES


def fail(message, status=422, code="mr_ledger"):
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
        fail("The MR Ledger could not be read. Retry.", 503, "mr_ledger_unavailable")
    except Exception:
        db.rollback()
        raise


def _mr(db, identity):
    row = db.get(MRDirectory, identity)
    if row is None:
        fail("This MR is unavailable.", 404, "mr_ledger_mr")
    return dict(id=str(row.id), name=rules._name(row), code=str(row.employeeCode))


def _ledger(db, keys, mr_id, order_type, date_from, date_to):
    if date_from > date_to:
        fail("From date must be on or before To date.", 422, "mr_ledger_dates")
    _, entries = rules.collect(db, keys, mr_id, order_type, owner="MR")
    return rules.ledger(entries, date_from, date_to)


def listing(db, actor, *, mr_id: uuid.UUID, order_type, date_from, date_to, offset, limit):
    def work(keys):
        _mr(db, mr_id)
        rows, cards = _ledger(db, keys, mr_id, order_type, date_from, date_to)
        return dict(items=rows[offset:offset + limit], total=len(rows), offset=offset, limit=limit,
                    summary=cards)
    return read(db, actor, work)


def options(db, actor):
    """Current MRs, plus removed ones that still have ledger orders."""
    def work(keys):
        identities = set(db.scalars(select(MRDirectory.id).where(MRDirectory.deleted_at.is_(None))))
        for kind in rules.KINDS:
            model = SOURCES[kind].Order
            identities.update(db.scalars(select(model.mr_id).where(
                model.status.notin_(tuple(EXCLUDED)), model.mr_id.is_not(None)).distinct()))
        mrs = []
        for chunk in rules._chunks(list(identities)):
            mrs += [dict(id=str(row.id), name=f"{rules._name(row)} ({row.employeeCode})")
                    for row in db.scalars(select(MRDirectory).where(MRDirectory.id.in_(chunk)))]
        mrs.sort(key=lambda m: (m["name"].casefold(), m["id"]))
        return dict(mrs=mrs)
    return read(db, actor, work)


def export_data(db, actor, *, mr_id, order_type, date_from, date_to, limit):
    """Everything one file needs, complete or a clear failure."""
    def work(keys):
        mr = _mr(db, mr_id)
        rows, cards = _ledger(db, keys, mr_id, order_type, date_from, date_to)
        if len(rows) > limit:
            fail(f"An export holds at most {limit:,} rows. Narrow the date range or order type.",
                 422, "mr_ledger_export_limit")
        return dict(report="ledger", mr=mr, rows=rows, summary=cards,
                    orderType=base.TYPE_LABELS[order_type] if order_type else "All",
                    dateFrom=date_from.isoformat(), dateTo=date_to.isoformat())
    return read(db, actor, work)
