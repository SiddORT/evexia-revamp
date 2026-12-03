"""Reporting choices only; geography never grants reporting or patient access."""
from sqlalchemy import and_, false, or_, select
from app.db.mr_models import MRDirectory as MR, MRZoneAssignment
from app.db.zone_models import Zone
from app.db.headquarter_models import Headquarter


def geography(db, zone_id, hq_ids, *, lock=False):
    """Verify saved parent identities, never infer HQs from Areas or Zone breadth."""
    statement = select(Zone).where(Zone.id == zone_id).execution_options(populate_existing=True)
    zone = db.scalar(statement.with_for_update(read=True) if lock else statement) if zone_id else None
    if zone is None or zone.deleted_at:
        return None, []
    ids = list(dict.fromkeys(hq_ids or []))
    statement = select(Headquarter.id).where(
        Headquarter.id.in_(ids), Headquarter.zone_id == zone_id,
        Headquarter.deleted_at.is_(None)).order_by(Headquarter.id)
    hqs = list(db.scalars(statement.with_for_update(read=True) if lock else statement)) if ids else []
    return zone_id, hqs


def eligible(zone_id, hq_ids, exclude_id=None):
    # Memberships and explicit HQ assignments are facts even on unreviewed
    # historical records. Null scope never implies whole-Zone/HQ coverage here.
    match = MR.id.in_(select(MRZoneAssignment.mr_id).where(
        MRZoneAssignment.zone_id == zone_id)) if zone_id else false()
    if hq_ids:
        match = or_(match, MR.hq.in_(hq_ids),
                    *(MR.hqIds.any(key) for key in hq_ids))
    return and_(MR.deleted_at.is_(None), MR.status == "active", match,
                MR.id != exclude_id if exclude_id else True)


def validate_new(db, body, manager, *, same_batch=False):
    from app.services.mrs import MRError
    # Effective persisted HQs: explicit arrays, or an actual saved legacy scalar.
    hqs = body.hqIds or ([body.hq] if body.coverageScope is None and body.hq else [])
    zone, hqs = geography(db, body.zoneId, hqs, lock=True)
    if same_batch:
        zones = manager.zoneIds or [manager.zoneId]
        target_hqs = manager.hqIds or (
            [manager.hq] if manager.coverageScope is None and manager.hq else [])
        matches = (zone is not None and zone in zones) or bool(set(hqs) & set(target_hqs))
    else:
        matches = db.scalar(select(MR.id).where(
            MR.id == manager.id, eligible(zone, hqs))) is not None
    if not matches:
        raise MRError("Select an active Reporting MR in the selected Zone or an explicitly shared saved HQ.",
                      409, "mr_assignment")


def choices(db, actor, zone_id, hq_id, edited_id, selected_id, query, limit, cursor):
    from app.services import mrs
    def work():
        mrs.authorize(db, actor, action="edit" if edited_id else "add", lock=False)
        if edited_id:
            mrs.find(db, edited_id)
        zone, hqs = geography(db, zone_id, [hq_id] if hq_id else [])
        clauses = [eligible(zone, hqs, edited_id)]
        rows, meta = mrs.encrypted.scan(
            db, MR, clauses, None, limit=limit, cursor=cursor,
            prepare=lambda rows: mrs.identity_matcher(db, query, rows))
        # Hydration is separate: an old/deleted/out-of-scope saved reference must
        # never be appended to selectable results or counted as an eligible MR.
        selected = db.get(MR, selected_id) if selected_id else None
        selected_eligible = bool(selected and db.scalar(
            select(MR.id).where(*clauses, MR.id == selected_id)))
        accounts = mrs.account_labels(db, [r.id for r in rows] + ([selected.id] if selected else []))
        def label(row):
            return dict(id=row.id, name=row.name, userId=accounts.get(row.id),
                        status=row.status, deleted=bool(row.deleted_at))
        result = dict(items=[label(row) for row in rows], total=None, limit=limit,
                      offset=0, selected=label(selected) if selected else None,
                      selectedEligible=selected_eligible, **meta)
        db.commit()
        return result
    return mrs.transaction(db, work)
