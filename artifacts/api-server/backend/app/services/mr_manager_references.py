"""Reporting choices only; geography never grants reporting or patient access."""
from sqlalchemy import and_, select
from app.db.mr_models import MRDirectory as MR


def eligible(exclude_id=None):
    # Reporting is global. Geography remains separately validated responsibility,
    # never manager eligibility or a grant of access to another territory.
    return and_(MR.deleted_at.is_(None), MR.status == "active",
                MR.id != exclude_id if exclude_id else True)


def validate_new(db, body, manager, *, same_batch=False):
    from app.services.mrs import MRError
    if manager.status != "active" or getattr(manager, "deleted_at", None):
        raise MRError("Select an active, nondeleted saved Reporting MR.",
                      409, "mr_assignment")


def choices(db, actor, edited_id, selected_id, query, limit, cursor):
    from app.services import mrs
    def work():
        mrs.authorize(db, actor, action="edit" if edited_id else "add", lock=False)
        if edited_id:
            mrs.find(db, edited_id)
        clauses = [eligible(edited_id)]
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
