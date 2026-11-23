"""MR/FY actuals, never orders, target budgets or settlement facts."""
from decimal import Decimal
from sqlalchemy import select
from app.core.security import utcnow
from app.db.sales_target_models import SalesAchievementHistory as History
from app.schemas.sales_targets import QUARTERS
from app.services import sales_targets as targets

ZERO = Decimal("0.00")


def ready(db):
    db.execute(select(History).limit(0))


def latest(db, mr_id, year):
    return db.scalar(select(History).where(History.mr_id == mr_id, History.start_year == year)
                     .order_by(History.version.desc()).limit(1))


def quarters(row):
    return {q: {kind: format(getattr(row, f"{q}_{kind}"), ".2f")
                if row is not None and getattr(row, f"{q}_{kind}") is not None else None
                for kind in ("sales", "returns")} for q in QUARTERS}


def projection(db, mr_id, year, row):
    from app.services.zones import label
    return dict(mrId=mr_id, startYear=year, version=row.version if row else 0,
                quarters=quarters(row), updatedAt=row.recorded_at if row else None,
                updatedBy=label(db, row.actor_id) if row else None)


def read(db, actor, target_id):
    def work():
        targets.authorize(db, actor)
        target = targets.find(db, target_id)
        result = projection(db, target.mrId, target.startYear, latest(db, target.mrId, target.startYear))
        db.commit()
        return result
    return targets.transaction(db, work)


def save(db, actor, target_id, body):
    def work():
        current = targets.authorize(db, actor, "edit")
        # Shared policy + target row lock serializes history with all budget writes.
        target = targets.find(db, target_id)
        if (body.mrId, body.startYear) != (target.mrId, target.startYear):
            raise targets.SalesTargetError("The target's MR or financial year changed. Reload and review before saving history.",
                                           409, "sales_target_history_stale")
        prior = db.scalar(select(History).where(History.request_id == body.request_id))
        values = body.quarters.model_dump()
        if prior:
            if (prior.mr_id, prior.start_year, prior.version, quarters(prior)) != (
                    body.mrId, body.startYear, body.expected_version + 1, values):
                raise targets.SalesTargetError("This save reference was already used for different history. Reload and review.",
                                               409, "sales_target_history_stale")
            result = projection(db, prior.mr_id, prior.start_year, prior)
            db.commit()
            return result
        row = latest(db, body.mrId, body.startYear)
        if (row.version if row else 0) != body.expected_version:
            raise targets.SalesTargetError("History changed on the server. Your draft is unchanged. Reload current history and review before saving.",
                                           409, "sales_target_history_stale")
        data = {f"{q}_{kind}": Decimal(values[q][kind]) if values[q][kind] is not None else None
                for q in QUARTERS for kind in ("sales", "returns")}
        row = History(mr_id=body.mrId, start_year=body.startYear, version=body.expected_version + 1,
                      request_id=body.request_id, actor_id=current.user.id, recorded_at=utcnow(), **data)
        db.add(row)
        targets.audit(db, current, target, "history_save")
        db.flush()
        result = projection(db, body.mrId, body.startYear, row)
        db.commit()
        return result
    return targets.transaction(db, work)


def aggregate(row, period):
    selected = QUARTERS if period == "all" else (period.lower(),)
    sales = sum((getattr(row, f"{q}_sales") or ZERO for q in selected), ZERO) if row else ZERO
    returns = sum((getattr(row, f"{q}_returns") or ZERO for q in selected), ZERO) if row else ZERO
    return sales, returns


def components(row, period, portal):
    sales, returns = aggregate(row, period)
    selected = QUARTERS if period == "all" else (period.lower(),)
    return dict(portalSales=format(portal, ".2f"), historicalSales=format(sales, ".2f"),
                historicalReturns=format(returns, ".2f"), historicalNet=format(sales - returns, ".2f"),
                hasHistory=row is not None and any(getattr(row, f"{q}_sales") is not None for q in selected),
                knownSales=format(portal + sales - returns, ".2f"))
