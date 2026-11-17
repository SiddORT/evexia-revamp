"""Shared oldest-first order priority, applied before bounded server paging."""
from sqlalchemy import case, func, literal, tuple_


def ordered_listing(query, model, cursor=None):
    # Approved is the historical spelling of In process.
    priority = case(
        (model.status.in_(["Approved", "In process", "Shipped", "Delivered"]), 1),
        else_=0,
    )
    created = func.coalesce(model.created_at, literal("1970-01-01").cast(model.created_at.type))
    if cursor:
        anchor = query.with_only_columns(priority, created, model.id).order_by(None).where(
            model.id == cursor
        ).scalar_subquery()
        query = query.where(tuple_(priority, created, model.id) > anchor)
    return query.order_by(priority, created, model.id)
