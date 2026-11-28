"""Saved-owner/current-territory predicates; never a territory access grant."""
from sqlalchemy import or_, select
from app.db.mr_models import MRDirectory, MRZoneAssignment
from app.services.mr_dashboard import presented_status
from app.services.order_lifecycle import filter_status


def clauses(model, filters, start=None, end=None):
    result = [model.status != "Draft", *owner_clauses(model, filters)]
    if start is not None:
        result.extend((model.date >= start, model.date <= end))
    if filters["status"]:
        value = filters["status"]
        result.append(model.status.in_(("Confirmed", "Saved", "Pending")) if value == "Pending"
                      else filter_status(model.status, value))
    return result


def owner_clauses(model, filters):
    result = []
    if filters["mrId"]:
        result.append(model.mr_id == filters["mrId"])
    if filters["zoneId"]:
        # EXISTS/IN semijoins: legacy multi-Zone membership never multiplies an
        # order. Unreviewed assignments remain saved facts, not inferred breadth.
        assignments = select(MRZoneAssignment.mr_id).where(
            MRZoneAssignment.zone_id == filters["zoneId"])
        no_members = ~select(MRZoneAssignment.mr_id).where(
            MRZoneAssignment.mr_id == MRDirectory.id).exists()
        owners = select(MRDirectory.id).where(
            MRDirectory.deleted_at.is_(None),
            or_(MRDirectory.id.in_(assignments),
                (MRDirectory.zoneId == filters["zoneId"]) & no_members))
        result.append(model.mr_id.in_(owners))
    return result


def selected(kind, filters):
    return not filters["kind"] or kind == filters["kind"]


def normalized(value):
    return presented_status(value)
