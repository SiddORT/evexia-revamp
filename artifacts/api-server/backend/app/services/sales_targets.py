from decimal import Decimal
from datetime import datetime, timezone
from sqlalchemy import case, func, select, or_, exists, tuple_
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import aliased
from app.core.security import utcnow
from app.db.models import AuditEvent, User
from app.db.sales_target_models import SalesTarget, SalesAchievementHistory
from app.db.mr_models import MRDirectory
from app.db.zone_models import Zone
from app.db.headquarter_models import Headquarter
from app.services.auth import revalidate_identity
from app.services.zones import label
from app.services import directory_runtime as encrypted
from app.schemas.sales_targets import BUSINESS_FIELDS, QUARTERS

ZERO = Decimal("0.00")


def _empty_rollup():
    return dict(count=0, q1=ZERO, q2=ZERO, q3=ZERO, q4=ZERO, annual=ZERO)


def _format_breakdown(values):
    return dict(
        q1=format(values["q1"], ".2f"),
        q2=format(values["q2"], ".2f"),
        q3=format(values["q3"], ".2f"),
        q4=format(values["q4"], ".2f"),
        annualTotal=format(values["annual"], ".2f"),
    )


def direct_report_rollups(db, pairs):
    """Batch-sum active non-deleted targets of direct reporting MRs per (mrId, startYear)."""
    unique = list(dict.fromkeys(pairs))
    result = {pair: _empty_rollup() for pair in unique}
    if not unique:
        return result
    for start in range(0, len(unique), 500):
        chunk = unique[start:start + 500]
        rows = db.execute(select(
            MRDirectory.reportingManagerId.label("manager_id"),
            SalesTarget.startYear.label("start_year"),
            func.count(SalesTarget.id).label("report_count"),
            *(func.coalesce(func.sum(getattr(SalesTarget, key)), 0).label(key) for key in QUARTERS),
        ).join(SalesTarget, SalesTarget.mrId == MRDirectory.id).where(
            MRDirectory.reportingStaffId.is_(None),
            MRDirectory.deleted_at.is_(None),
            MRDirectory.id != MRDirectory.reportingManagerId,
            SalesTarget.deleted_at.is_(None),
            SalesTarget.status == "active",
            tuple_(MRDirectory.reportingManagerId, SalesTarget.startYear).in_(chunk),
        ).group_by(MRDirectory.reportingManagerId, SalesTarget.startYear))
        for row in rows:
            quarters = {key: Decimal(getattr(row, key)) for key in QUARTERS}
            result[(row.manager_id, row.start_year)] = dict(
                count=int(row.report_count),
                **quarters,
                annual=sum(quarters.values(), ZERO),
            )
    return result


class SalesTargetError(Exception):
    def __init__(self, message="Sales target persistence is unavailable. Your draft is preserved; retry later.",
                 status=503, code="sales_target_unavailable"):
        self.message, self.status, self.code = message, status, code


def transaction(db, work):
    try:
        return work()
    except IntegrityError as exc:
        db.rollback()
        constraint = getattr(getattr(exc.orig, "diag", None), "constraint_name", None)
        if constraint == "uq_sales_target_live_period":
            raise SalesTargetError("This MR already has a non-deleted target for this financial year, including inactive targets.",
                                   409, "sales_target_duplicate") from None
        raise SalesTargetError() from None
    except SQLAlchemyError:
        db.rollback()
        raise SalesTargetError() from None
    except Exception:
        db.rollback()
        raise


def authorize(db, actor, action=None):
    from app.services.master_policy import authorize_master
    current = authorize_master(db, actor, "sales_target", action, error=SalesTargetError)
    encrypted.ready(db)
    return current


def literal(value):
    return " ".join(value.split()).replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def reference(db, mr_id, lock=False):
    query = select(MRDirectory).where(MRDirectory.id == mr_id).execution_options(populate_existing=True)
    if lock:
        query = query.with_for_update()
    mr = db.scalar(query)
    if not mr or mr.deleted_at:
        raise SalesTargetError("MR is missing or deleted. Choose a saved server MR.", 409, "sales_target_reference")
    # Hold all relationships through commit so concurrent soft deletion/changes cannot invalidate a save.
    related = []
    for model, record_id, title in ((Zone, mr.zoneId, "Zone"), (Headquarter, mr.hq, "Headquarter")):
        if model is Headquarter and record_id is None and mr.coverageScope == "zone":
            related.append(None)
            continue
        query = select(model).where(model.id == record_id).execution_options(populate_existing=True)
        if lock:
            query = query.with_for_update()
        row = db.scalar(query)
        if not row or row.deleted_at:
            raise SalesTargetError(f"MR's {title} is missing or deleted. Repair the server MR reference first.",
                                   409, "sales_target_reference")
        related.append(row)
    return mr, *related


def projection(db, row, related=None, rollup=None):
    from app.services.record_updates import record_update
    if related is None:
        # Single-record mutation/detail paths retain their existing locks.
        mr = db.get(MRDirectory, row.mrId)
        zone, hq = db.get(Zone, mr.zoneId), db.get(Headquarter, mr.hq) if mr.hq else None
        from app.services.mrs import account_labels
        related = dict(mrName=mr.name, mrUserId=account_labels(db, [mr.id]).get(mr.id, ""), employeeCode=mr.employeeCode, zoneId=mr.zoneId,
                       zoneName=zone.name, headquarterId=mr.hq, headquarterName=hq.name if hq else "",
                       createdBy=label(db, row.created_by), updatedBy=label(db, row.updated_by))
    if rollup is None:
        rollup = direct_report_rollups(db, [(row.mrId, row.startYear)])[(row.mrId, row.startYear)]
    effective = {key: getattr(row, key) + rollup[key] for key in QUARTERS}
    effective["annual"] = row.annual_target + rollup["annual"]
    fields = {field: getattr(row, field) for field in BUSINESS_FIELDS}
    fields.update({key: format(getattr(row, key), ".2f") for key in QUARTERS})
    if "hasHistory" not in (related or {}):
        related = {**(related or {}), "hasHistory": bool(db.scalar(select(exists().where(
                    SalesAchievementHistory.mr_id == row.mrId,
                    SalesAchievementHistory.start_year == row.startYear))))}
    return dict(id=row.id, **fields, version=row.version, **related,
                annualTotal=format(row.annual_target, ".2f"),
                directReportCount=rollup["count"],
                directReportTargets=_format_breakdown(rollup),
                effectiveTargets=_format_breakdown(effective),
                createdAt=row.created_at, updatedAt=row.updated_at, **record_update(db, row, "sales_target"))


def projections(db, query):
    """Resolve display-only references in one bounded query, not per target.

    No live-reference predicates: soft-deleted MR/zone/HQ history is still visible.
    Select only actor protection flags, never credentials or private staff fields.
    Authorization remains the caller's protected-singleton check.
    """
    creator, updater = aliased(User), aliased(User)
    query = query.add_columns(
        exists().where(SalesAchievementHistory.mr_id == SalesTarget.mrId,
                       SalesAchievementHistory.start_year == SalesTarget.startYear).label("hasHistory"),
        MRDirectory.id.label("_mrAadId"), MRDirectory.name_ciphertext.label("_mrNameCiphertext"),
        MRDirectory.employeeCode.label("employeeCode"),
        MRDirectory.zoneId.label("zoneId"), Zone.name.label("zoneName"),
        MRDirectory.hq.label("headquarterId"), Headquarter.name.label("headquarterName"),
        case((creator.is_protected_system_admin.is_(True), "Super Admin"),
             else_="Backend user").label("createdBy"),
        case((updater.is_protected_system_admin.is_(True), "Super Admin"),
             else_="Backend user").label("updatedBy"),
    ).join(MRDirectory, MRDirectory.id == SalesTarget.mrId).join(
        Zone, Zone.id == MRDirectory.zoneId).outerjoin(Headquarter, Headquarter.id == MRDirectory.hq
    ).outerjoin(creator, creator.id == SalesTarget.created_by).outerjoin(
        updater, updater.id == SalesTarget.updated_by)
    from app.services.mrs import account_labels
    values_rows = list(db.execute(query).mappings())
    login_labels = account_labels(db, [values["_mrAadId"] for values in values_rows])
    rollups = direct_report_rollups(
        db, [(values["SalesTarget"].mrId, values["SalesTarget"].startYear) for values in values_rows]
    )
    result = []
    for values in values_rows:
        related = dict(values)
        related["headquarterName"] = related["headquarterName"] or ""
        row = related.pop("SalesTarget")
        related["mrUserId"] = login_labels.get(related["_mrAadId"], "")
        related["mrName"] = encrypted.crypto().decrypt(
            "mr_directory", related.pop("_mrAadId"), "name", related.pop("_mrNameCiphertext"))
        result.append(projection(db, row, related, rollup=rollups[(row.mrId, row.startYear)]))
    return result


def rollup_preview(db, actor, mr_id, start_year):
    def work():
        authorize(db, actor)
        rollup = direct_report_rollups(db, [(mr_id, start_year)])[(mr_id, start_year)]
        result = dict(
            mrId=mr_id,
            startYear=start_year,
            directReportCount=rollup["count"],
            directReportTargets=_format_breakdown(rollup),
        )
        db.commit()
        return result
    return transaction(db, work)


def predicates(query="", status="all", zoneId=None, mrId=None, startYear=None, endYear=None):
    filters = [SalesTarget.deleted_at.is_(None)]
    if query.strip():
        raise SalesTargetError("Encrypted search requires a bounded authorized scan.")
    if status != "all":
        filters.append(SalesTarget.status == status)
    if zoneId:
        filters.append(SalesTarget.mrId.in_(select(MRDirectory.id).where(MRDirectory.zoneId == zoneId)))
    for key, value in (("mrId", mrId), ("startYear", startYear), ("endYear", endYear)):
        if value is not None:
            filters.append(getattr(SalesTarget, key) == value)
    return filters


def search_matcher(db, query, rows):
    ids = {row.mrId for row in rows}
    labels = {}
    for start in range(0, len(ids), 500):
        for row in db.execute(select(MRDirectory.id, MRDirectory.name_ciphertext).where(
                MRDirectory.id.in_(list(ids)[start:start + 500]))):
            labels[row.id] = encrypted.read_name(row, "mr_directory")
    return lambda row: encrypted.match(query, labels.get(row.mrId))


def listing(db, actor, filters, limit, offset, cursor=None):
    def work():
        authorize(db, actor)
        query = filters.get("query", "")
        clauses = predicates(**{**filters, "query": ""})
        meta = {}
        if query.strip():
            found, meta = encrypted.scan(db, SalesTarget, clauses, None, limit=limit, cursor=cursor,
                                         prepare=lambda rows: search_matcher(db, query, rows))
            clauses.append(SalesTarget.id.in_([row.id for row in found]))
        sums = db.execute(select(*(func.coalesce(func.sum(getattr(SalesTarget, key)), 0)
                                   for key in QUARTERS)).where(*clauses)).one()
        totals = {key: format(Decimal(value), ".2f") for key, value in zip(QUARTERS, sums)}
        totals["total"] = format(sum(Decimal(value) for value in sums), ".2f")
        rows = projections(db, select(SalesTarget).where(*clauses).order_by(
            SalesTarget.id if query.strip() else SalesTarget.created_at.desc(),
            SalesTarget.id.desc()).limit(limit).offset(0 if query.strip() else offset))
        result = dict(items=rows,
                      total=db.scalar(select(func.count()).select_from(SalesTarget).where(SalesTarget.deleted_at.is_(None))),
            filtered=None if query.strip() else db.scalar(select(func.count()).select_from(SalesTarget).where(*clauses)),
                      limit=limit, offset=offset, totals=totals, **meta)
        db.commit()
        return result
    return transaction(db, work)


def choices(db, actor, query, zoneId, limit, offset, zoneQuery, zoneOffset, cursor=None):
    from app.services.mrs import account_labels, identity_matcher
    def work():
        authorize(db, actor)
        filters = [MRDirectory.deleted_at.is_(None),
                   MRDirectory.zoneId.in_(select(Zone.id).where(Zone.deleted_at.is_(None))),
                   or_(MRDirectory.hq.in_(select(Headquarter.id).where(Headquarter.deleted_at.is_(None))),
                       (MRDirectory.hq.is_(None) & (MRDirectory.coverageScope == "zone")))]
        if zoneId:
            filters.append(MRDirectory.zoneId == zoneId)
        if query.strip():
            mrs, meta = encrypted.scan(db, MRDirectory, filters, None,
                                      limit=limit, cursor=cursor, prepare=lambda rows: identity_matcher(db, query, rows))
        else:
            mrs = list(db.scalars(select(MRDirectory).where(*filters).order_by(MRDirectory.id).limit(limit).offset(offset)))
            meta = {}
        zone_filters = [Zone.deleted_at.is_(None)]
        if zoneQuery.strip():
            zone_filters.append(Zone.name.ilike("%" + literal(zoneQuery) + "%", escape="\\"))
        zones = db.scalars(select(Zone).where(*zone_filters).order_by(func.lower(Zone.name), Zone.id).limit(100).offset(zoneOffset))
        now = datetime.now(timezone.utc)
        base = now.year - (now.month < 4)
        years = set(range(base - 5, base + 7))
        years.update(db.scalars(select(SalesTarget.startYear).where(SalesTarget.deleted_at.is_(None)).distinct()))
        years.update(db.scalars(select(SalesTarget.endYear).where(SalesTarget.deleted_at.is_(None)).distinct()))
        from app.services.mrs import _bulk
        zone_labels = _bulk(db, (mr.zoneId for mr in mrs), lambda ids: select(Zone.id, Zone.name).where(Zone.id.in_(ids)))
        hq_labels = _bulk(db, (mr.hq for mr in mrs), lambda ids: select(Headquarter.id, Headquarter.name).where(Headquarter.id.in_(ids)))
        login_labels = account_labels(db, [mr.id for mr in mrs])
        result = dict(mrs=[dict(id=mr.id, name=mr.name, userId=login_labels.get(mr.id, ""), employeeCode=mr.employeeCode, zoneId=mr.zoneId,
                                zoneName=zone_labels[mr.zoneId].name, headquarterId=mr.hq,
                                headquarterName=hq_labels[mr.hq].name if mr.hq in hq_labels else "") for mr in mrs],
                      zones=[dict(id=z.id, name=z.name) for z in zones], years=sorted(years, reverse=True),
                      total=None if query.strip() else db.scalar(select(func.count()).select_from(MRDirectory).where(*filters)),
                      limit=limit, offset=offset,
                      zonesTotal=db.scalar(select(func.count()).select_from(Zone).where(*zone_filters)), zoneOffset=zoneOffset, **meta)
        db.commit()
        return result
    return transaction(db, work)


def audit(db, actor, row, operation):
    db.add(AuditEvent(actor_id=actor.user.id, session_id=actor.session_id, action="sales_target_" + operation,
                      resource_type="sales_target", resource_id=row.id, outcome="success",
                      request_id=db.info.get("request_id"), created_at=row.updated_at))


def insert(db, actor, body):
    reference(db, body.mrId, lock=True)
    now = utcnow()
    fields = {field: getattr(body, field) for field in BUSINESS_FIELDS}
    fields.update({key: Decimal(fields[key]) for key in QUARTERS})
    row = SalesTarget(**fields, created_by=actor.user.id, updated_by=actor.user.id, created_at=now, updated_at=now)
    db.add(row)
    db.flush()
    audit(db, actor, row, "create")
    return row


def create(db, actor, body):
    def work():
        current = authorize(db, actor, "add")
        result = projection(db, insert(db, current, body))
        db.commit()
        return result
    return transaction(db, work)


def find(db, record_id):
    row = db.scalar(select(SalesTarget).where(SalesTarget.id == record_id, SalesTarget.deleted_at.is_(None))
                    .execution_options(populate_existing=True).with_for_update())
    if not row:
        raise SalesTargetError("Sales target not found. It may have been deleted.", 404, "not_found")
    return row


def detail(db, actor, record_id):
    def work():
        authorize(db, actor)
        result = projection(db, find(db, record_id))
        db.commit()
        return result
    return transaction(db, work)


def mutate(db, actor, record_id, body, operation):
    def work():
        current = authorize(db, actor, "delete" if operation == "delete" else "edit")
        row = find(db, record_id)
        if row.version != body.expected_version:
            raise SalesTargetError("Sales target changed. Your draft is not saved. Reload current details or discard explicitly.",
                                   409, "sales_target_stale")
        now = utcnow()
        if operation == "delete":
            row.deleted_at, row.deleted_by = now, current.user.id
        else:
            reference(db, body.mrId if operation == "edit" else row.mrId, lock=True)
            row.status = body.status
            if operation == "edit":
                if (body.mrId, body.startYear) != (row.mrId, row.startYear):
                    from app.services.achievement_history import latest
                    if latest(db, row.mrId, row.startYear):
                        raise SalesTargetError("Saved history belongs to this MR and financial year. They cannot be reassigned; create a separate target instead. History will be retained.",
                                               409, "sales_target_history_owner")
                for field in BUSINESS_FIELDS:
                    value = getattr(body, field)
                    setattr(row, field, Decimal(value) if field in QUARTERS else value)
        row.version += 1
        row.updated_at, row.updated_by = now, current.user.id
        audit(db, current, row, operation)
        db.flush()
        result = projection(db, row)
        db.commit()
        return result
    return transaction(db, work)
