"""Reads see one consistent snapshot and take no advisory or row locks.

Writers are unchanged: they still take the exclusive access-policy, financial and
row locks, and their commits become visible to a reader all at once or not at
all. A reader therefore never waits for a writer or another reader, and never
makes a writer wait. Classification: docs/api-read-concurrency.md.

Every GET that authenticates is a read unless it is listed in ``EXCLUSIVE_GET``.
A new GET that writes anything, or that must wait for an in-flight save, has to
be added there.
"""
import re

from sqlalchemy import event, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session
from sqlalchemy.sql import Select
from sqlalchemy.sql.elements import TextClause

from app.db import request_timing

EXCLUSIVE_GET = re.compile("|".join((
    # "Did my save go through?": must wait for the original request to finish.
    r"/(requests|credit-requests|adjustment-requests|edits)/[^/]+$",
    r"/inventory/expiry/reconcile$",
    # Record an audit event, download evidence or a rate-limit attempt.
    r"/api/v1/files/",
    r"/postal/[^/]+$",
    r"/(instructions|invoice)/pdf$",
    r"/(source|versions/[^/]+/pdf)$",
    r"/doctor/(testimonials|episodes)/[^/]+/images/[^/]+$",
    r"/admin/(zones|languages|courier-partners|storage-locations|designations|vendors"
    r"|sales-targets|headquarters|mrs|doctors|patients|symptoms|product-categories"
    r"|opening-balances|allergens|hsn|products|opening-stock)/(export|sample)$",
    r"/inventory/(consumption|adjustments)/(export|sample)$",
    r"/pricing-rules/combinations/(export|sample)$",
    r"/(upcoming-dosage|booster-conversions|booster-notifications/conversions)/export$",
    # Reading updates saved document or reservation state.
    r"/(box-labels|bottle-labels|shipping-address|abroad-letter)(/pdf)?$",
    r"/admin/invoice-settings(/|$)",
)))

_MARK = "snapshot_read"
_OUTSIDE_REQUEST = object()


def uses_snapshot(method: str, path: str) -> bool:
    return method == "GET" and not EXCLUSIVE_GET.search(path)


def _owner():
    return request_timing.current() or _OUTSIDE_REQUEST


def begin(db: Session) -> None:
    """Call once the caller is authenticated, before any domain read or lock."""
    # The MR dashboard routes opened their snapshot before authentication and
    # keep it. Everyone else ends the authentication transaction first.
    if db.info.get("mr_dashboard_snapshot") is not True:
        db.commit()
    # Tied to this request, so a reused Session cannot stay lock-free.
    db.info[_MARK] = _owner()


def active(db: Session) -> bool:
    return db.info.get(_MARK) is _owner()


@event.listens_for(Session, "after_begin")
def _isolate(session, transaction, connection):
    # A Session handed an open Connection does not own its transaction.
    if not transaction.nested and isinstance(session.bind, Engine) and active(session):
        connection.exec_driver_sql("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")


@event.listens_for(Session, "do_orm_execute")
def _without_locks(state):
    if not active(state.session):
        return
    statement = state.statement
    if isinstance(statement, TextClause) and "pg_advisory_xact_lock" in statement.text:
        state.statement = text("SELECT 1")
    elif isinstance(statement, Select) and statement._for_update_arg is not None:
        unlocked = statement._clone()
        unlocked._for_update_arg = None
        state.statement = unlocked
