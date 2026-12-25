"""Per-request duration and policy/financial lock wait, as numbers only."""
from contextvars import ContextVar
from time import perf_counter

from sqlalchemy import event
from sqlalchemy.engine import Engine

FINANCIAL_LOCK = 145580
# Sync routes run in worker threads with a copied context, so the holder is a
# mutable dict that those threads update and the middleware reads.
_timing: ContextVar[dict | None] = ContextVar("request_timing", default=None)


def start():
    holder = {"started": perf_counter(), "lock_wait": 0.0}
    _timing.set(holder)
    return holder


def current():
    return _timing.get()


def fields(holder):
    return {"duration_ms": round((perf_counter() - holder["started"]) * 1000, 1),
            "lock_wait_ms": round(holder["lock_wait"] * 1000, 1)}


def _timed_lock(statement, parameters):
    if "pg_advisory_xact_lock" not in statement:
        return False
    return "evexia:zone-policy:v1" in statement or (
        isinstance(parameters, dict) and FINANCIAL_LOCK in parameters.values())


@event.listens_for(Engine, "before_cursor_execute")
def _before(conn, cursor, statement, parameters, context, executemany):
    if _timing.get() is not None and _timed_lock(statement, parameters):
        conn.info["lock_started"] = perf_counter()


@event.listens_for(Engine, "after_cursor_execute")
def _after(conn, cursor, statement, parameters, context, executemany):
    started = conn.info.pop("lock_started", None)
    holder = _timing.get()
    if started is not None and holder is not None:
        holder["lock_wait"] += perf_counter() - started


@event.listens_for(Engine, "handle_error")
def _failed(context):
    # A timed-out lock wait never reaches after_cursor_execute.
    started = context.connection.info.pop("lock_started", None) if context.connection is not None else None
    holder = _timing.get()
    if started is not None and holder is not None:
        holder["lock_wait"] += perf_counter() - started
