"""Singleton-only Doctor directory. Reuse MR's graph lock and identity boundary."""
import time
from sqlalchemy import and_, false, func, or_, select, text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from app.core.security import utcnow
from app.db.doctor_models import DoctorAccount, DoctorDirectory as Doctor
from app.db.mr_models import AccountIdentifierReservation, MRDirectory, MRZoneAssignment
from app.db.headquarter_models import Headquarter
from app.db.zone_models import Zone
from app.db.models import AuditEvent, User
from app.schemas.doctors import DoctorFields
from app.services import account_crypto as account_encryption
from app.services import mrs
from app.services.zones import label
from app.services import directory_runtime as encrypted


class DoctorError(mrs.MRError):
    def __init__(self, message="Doctor service is unavailable. Preserve your draft and retry later.", status=503, code="doctor_unavailable"):
        super().__init__(message, status, code)


def authorize(db, actor, action=None, lock=True):
    if actor.role == "mr":
        from app.services.auth import revalidate_identity
        from app.services.zone_policy import lock_policy
        lock_policy(db)
        current = revalidate_identity(db, actor, lock=True)
        if current.mr is None or action not in (None, "add", "import", "export"):
            raise DoctorError("Doctor operation is not available to MRs.", 403, "access_denied")
        encrypted.ready(db)
        mrs.graph_lock(db)
        assignment(db, current.mr.id)
        return current
    from app.services.master_policy import authorize_master
    current = authorize_master(db, actor, "doctor", action, lock=True, error=DoctorError)
    encrypted.ready(db)
    return current


def owned_clauses(actor):
    return [Doctor.mrId == actor.mr.id] if actor.role == "mr" else []


def transaction(db, work):
    try:
        db.execute(text("SET LOCAL lock_timeout = '5s'"))
        db.execute(text("SET LOCAL statement_timeout = '10s'"))
        return work()
    except IntegrityError:
        db.rollback()
        raise DoctorError("Registration number or assignment conflicts with saved records. Review before retrying.", 409, "doctor_conflict") from None
    except SQLAlchemyError:
        db.rollback()
        raise DoctorError() from None
    except Exception:
        db.rollback()
        raise


def assignment(db, mr_id, existing=None):
    # MR writers hold this same graph lock. Lock the Zone too so its lifecycle
    # cannot change between validation and commit.
    mr = db.get(MRDirectory, mr_id)
    zone = db.scalar(select(Zone).where(Zone.id == mr.zoneId).with_for_update()) if mr else None
    if not mr or mr.deleted_at or not zone or zone.deleted_at:
        raise DoctorError("Assigned MR or Zone is missing/deleted. Explicitly select an active server MR with a usable Zone.", 409, "doctor_assignment")
    if (mr.status != "active" or zone.status != "active") and (existing is None or existing.mrId != mr_id):
        raise DoctorError("New assignments require an active MR and active Zone.", 409, "doctor_assignment")
    return mr, zone


def assignment_warnings(mr, zone):
    warnings = []
    if not mr or mr.deleted_at:
        warnings.append("Missing/deleted MR. Reassign explicitly.")
    elif mr.status != "active":
        warnings.append("MR is inactive; the unchanged assignment may be retained.")
    if mr and not mr.deleted_at and (not zone or zone.deleted_at):
        warnings.append("Missing/deleted Zone. Correct the MR assignment.")
    elif zone and zone.status != "active":
        warnings.append("Zone is inactive; the unchanged assignment may be retained.")
    return warnings


def projection(db, row, context=None):
    from app.services.record_updates import record_update
    mr = context["mrs"].get(row.mrId) if context is not None else db.get(MRDirectory, row.mrId)
    zone = db.get(Zone, row.zoneId) if row.zoneId else None
    mr_zone = zone if row.zoneId else (db.get(Zone, mr.zoneId) if mr and not mr.deleted_at and mr.zoneId else None)
    warnings = assignment_warnings(mr, mr_zone)
    from app.services import territories
    from app.db.headquarter_models import HeadquarterArea
    hq = db.get(Headquarter, row.hqId) if row.hqId else None
    area = db.get(HeadquarterArea, row.areaId) if row.areaId else None
    if not row.zoneId:
        warnings.append("Legacy Doctor location is incomplete; no Zone, HQ or Area has been inferred. Review location before changing assignment.")
    elif not territories.location(db, row.zoneId, row.hqId, row.areaId) or not db.scalar(
            select(MRDirectory.id).where(MRDirectory.id == row.mrId, territories.eligibility(row.zoneId, row.hqId, row.areaId))):
        warnings.append("Saved location or responsible MR is no longer eligible. Retain unchanged history or explicitly resolve the assignment.")
    mr_hq = db.get(Headquarter, mr.hq) if mr and mr.hq else None
    zone_names = list(db.scalars(select(Zone.name).join(MRZoneAssignment, MRZoneAssignment.zone_id == Zone.id).where(
        MRZoneAssignment.mr_id == row.mrId, Zone.deleted_at.is_(None)).order_by(Zone.name)))
    return dict(**{key: (mr.doctorDaysLimit if mr and not mr.deleted_at else None) if key == "daysLimit" else getattr(row, key) for key in DoctorFields.model_fields},
                id=row.id, doctorNumber=row.doctorNumber, version=row.version, verification=row.verification,
                areaVersion=row.areaVersion, areaHeadquarterName=hq.name if hq else "",
                mrStatus=mr.status if mr and not mr.deleted_at else "missing",
                headquarterName=mr_hq.name if mr_hq and not mr_hq.deleted_at else "", zoneNames=zone_names,
                mrName=mr.name if mr and not mr.deleted_at else "",
                mrUserId=(context["mrLabels"] if context is not None else mrs.account_labels(db, [mr.id])).get(mr.id, "") if mr and not mr.deleted_at else "",
                 zoneName=zone.name if zone and not zone.deleted_at else "",
                hqName=hq.name if hq else "", areaName=area.name if area else "",
                assignmentWarnings=warnings, createdBy=label(db, row.created_by), updatedBy=label(db, row.updated_by),
                createdAt=row.created_at, updatedAt=row.updated_at, **record_update(db, row, "doctor"))


def read_projection(db, actor, row, context=None):
    result = projection(db, row, context)
    if actor.role != "mr":
        return result
    for key in ("areaVersion", "areaHeadquarterName", "mrStatus", "headquarterName", "zoneNames", "website"):
        result.pop(key, None)
    from app.services.person_contacts import person
    result = person(result)
    for field, display in (("phone", "phoneDisplay"), ("alternatePhone", "alternatePhoneDisplay")):
        result[display] = result.pop(field)
    result["emailDisplay"] = result.pop("email")
    return result


def predicates(query="", status="all", zone_id="", mr_id="", state="", *, retained_assignments=False, exact_location=False):
    # Only historical relationship queries opt in. Live masters, actions,
    # exports and assignment choices always use the tombstone-excluding default.
    clauses = [] if retained_assignments else [Doctor.deleted_at.is_(None)]
    live_mrs = select(MRDirectory.id).where(MRDirectory.deleted_at.is_(None))
    usable_zone_mrs = live_mrs.where(MRDirectory.zoneId.in_(select(Zone.id).where(Zone.deleted_at.is_(None))))
    if query.strip():
        raise DoctorError("Encrypted search requires a bounded authorized scan.")
    if status != "all":
        clauses.append(Doctor.status == status)
    if mr_id:
        clauses.append(Doctor.mrId.not_in(live_mrs) if mr_id == "missing" else Doctor.mrId == mr_id)
    if zone_id:
        legacy = (Doctor.mrId.not_in(usable_zone_mrs) if zone_id == "missing"
                  else Doctor.mrId.in_(usable_zone_mrs.where(MRDirectory.zoneId == zone_id)))
        if exact_location:
            saved = (Doctor.zoneId.not_in(select(Zone.id).where(Zone.deleted_at.is_(None)))
                     if zone_id == "missing" else Doctor.zoneId == zone_id)
            clauses.append(or_(saved, and_(Doctor.zoneId.is_(None), legacy)))
        else:
            clauses.append(legacy)
    if state:
        clauses.append(Doctor.state_index == encrypted.crypto().doctor_state_index(state))
    return clauses


def search_matcher(db, query, rows):
    from app.services.patients import doctor_context
    context = doctor_context(db, (row.id for row in rows))
    return lambda row: encrypted.match(query, *(getattr(row, field) for field in (
        "name", "phone", "alternatePhone", "email", "doctorNumber", "registrationNumber", "qualification", "clinicName")),
        context["mrs"].get(row.mrId).name if context["mrs"].get(row.mrId) and not context["mrs"][row.mrId].deleted_at else "")


def listing(db, actor, query="", status="all", zone_id="", mr_id="", state="", limit=10, offset=0, cursor=None, headquarter_id=None):
    def work():
        current = authorize(db, actor, lock=False)
        scope = owned_clauses(current)
        # MR filters describe saved assignments, including secondary zones.
        # Keep the shared ownership predicate and writable choices unchanged.
        clauses = predicates("", status, "" if current.role == "mr" else zone_id, mr_id, state, exact_location=True) + scope
        if current.role == "mr" and zone_id == "missing":
            clauses.append(false())  # MR filters never offer missing/other assignments.
        elif current.role == "mr" and zone_id:
            members = select(MRZoneAssignment.mr_id).join(Zone, Zone.id == MRZoneAssignment.zone_id).where(
                MRZoneAssignment.zone_id == zone_id, Zone.deleted_at.is_(None))
            clauses.append(or_(Doctor.zoneId == zone_id,
                               and_(Doctor.zoneId.is_(None), Doctor.mrId.in_(members))))
        if headquarter_id:
            assigned = select(MRDirectory.id).join(Headquarter, Headquarter.id == MRDirectory.hq).where(
                MRDirectory.deleted_at.is_(None), Headquarter.deleted_at.is_(None), MRDirectory.hq == headquarter_id)
            clauses.append(or_(Doctor.hqId == headquarter_id,
                               and_(Doctor.hqId.is_(None), Doctor.mrId.in_(assigned))))
        total = db.scalar(select(func.count()).select_from(Doctor).where(Doctor.deleted_at.is_(None), *scope))
        meta = {}
        if query.strip():
            rows, meta = encrypted.scan(db, Doctor, clauses, None, limit=limit, cursor=cursor,
                                        prepare=lambda rows: search_matcher(db, query, rows))
            filtered = None
        else:
            filtered = db.scalar(select(func.count()).select_from(Doctor).where(*clauses))
            rows = db.scalars(select(Doctor).where(*clauses).order_by(Doctor.created_at.desc(), Doctor.id.desc()).limit(limit).offset(offset))
        from app.services.patients import doctor_context
        rows = list(rows)
        context = doctor_context(db, [row.id for row in rows])
        result = dict(items=[read_projection(db, current, row, context) for row in rows], total=total, filtered=filtered, limit=limit, offset=offset, **meta)
        if current.role == "mr" and rows:
            from app.services.doctor_overview import opening_balances, summaries
            doctor_ids = [row.id for row in rows]
            overview = summaries(db, current, doctor_ids)
            balances = opening_balances(db, doctor_ids)
            for item, row in zip(result["items"], rows):
                item["orderSummary"] = overview[row.id]
                item["openingBalance"] = balances.get(row.id)
        db.commit()
        return result
    return transaction(db, work)


def find(db, record_id, lock=False, actor=None):
    query = select(Doctor).where(Doctor.id == record_id, Doctor.deleted_at.is_(None)).execution_options(populate_existing=True)
    if actor is not None:
        query = query.where(*owned_clauses(actor))
    row = db.scalar(query.with_for_update() if lock else query)
    if not row:
        raise DoctorError("Doctor not found. Return to the directory or refresh.", 404, "not_found")
    return row


def detail(db, actor, record_id):
    def work():
        current = authorize(db, actor, lock=False)
        row = find(db, record_id, actor=current)
        result = read_projection(db, current, row)
        if current.role == "mr":
            from app.services.doctor_overview import opening_balances
            result["openingBalance"] = opening_balances(db, [row.id]).get(row.id)
        # The MR detail has its own bounded order rows; do not decrypt the
        # aggregate price history for a presentation which no longer uses it.
        db.commit()
        return result
    return transaction(db, work)


def choices(db, actor, query="", limit=100, offset=0, include_saved=None, cursor=None, zone_id=None, hq_id=None, area_id=None, assignment_only=False):
    def work():
        from app.services.capability_policy import readable
        if readable(actor, "doctor_mapping"):
            from app.services.doctor_mapping import admin
            current = admin(db, actor)
        else:
            current = authorize(db, actor, lock=False)
        from app.services import territories
        scoped = assignment_only or any((zone_id, hq_id, area_id))
        if scoped and not territories.location(db, zone_id, hq_id, area_id):
            db.commit()
            return dict(items=[], total=0, limit=limit, offset=offset)
        clauses = [territories.eligibility(zone_id, hq_id, area_id)] if scoped else [MRDirectory.deleted_at.is_(None)]
        if current.role == "mr":
            clauses.append(MRDirectory.id == current.mr.id)
        if query:
            rows, meta = encrypted.scan(db, MRDirectory, clauses, None, limit=limit, cursor=cursor,
                prepare=lambda rows: mrs.identity_matcher(db, query, rows))
            total = None
        else:
            total = db.scalar(select(func.count()).select_from(MRDirectory).where(*clauses))
            rows = list(db.scalars(select(MRDirectory).where(*clauses).order_by(MRDirectory.id).limit(limit).offset(offset)))
            meta = {}
        saved = db.scalar(select(MRDirectory).where(*clauses, MRDirectory.id == include_saved)) if include_saved else None
        if saved and saved not in rows:
            rows.append(saved)
        items = []
        labels = mrs.account_labels(db, [row.id for row in rows])
        for row in rows:
            zone = db.get(Zone, row.zoneId)
            items.append(dict(id=row.id, name=row.name, doctorDaysLimit=row.doctorDaysLimit, userId=labels.get(row.id, ""), status=row.status, deleted=bool(row.deleted_at),
                              zoneId=zone.id if zone and not zone.deleted_at else None,
                              zoneName=zone.name if zone and not zone.deleted_at else "",
                              zoneStatus=zone.status if zone and not zone.deleted_at else None,
                              usable=not row.deleted_at and row.status == "active" and bool(zone and not zone.deleted_at and zone.status == "active"),
                              coverageScope=row.coverageScope,
                              singleLocation=territories.single_location_detail(db, row),
                              defaultLocation=territories.default_location_detail(db, row)))
        db.commit()
        return dict(items=items, total=total, limit=limit, offset=offset, **meta)
    return transaction(db, work)


def filters(db, actor):
    def work():
        current = authorize(db, actor, lock=False)
        scope = owned_clauses(current)
        state_rows = list(db.execute(select(Doctor.id, Doctor.state_ciphertext).where(Doctor.deleted_at.is_(None), *scope).limit(10001)))
        if len(state_rows) > 10000:
            raise DoctorError("Filter choices exceed 10,000 records. Narrow the directory.", 409, "doctor_filter_limit")
        zone_scope = [Zone.id.in_(select(MRZoneAssignment.zone_id).where(
            MRZoneAssignment.mr_id == current.mr.id))] if current.role == "mr" else []
        zones = list(db.scalars(select(Zone).where(Zone.deleted_at.is_(None), *zone_scope).order_by(Zone.name, Zone.id).limit(10001)))
        if len(zones) > 10000:
            raise DoctorError("Zone choices exceed the supported bound.", 409, "doctor_filter_limit")
        headquarters = []
        if current.role == "mr":
            mr = db.get(MRDirectory, current.mr.id)
            hq = db.get(Headquarter, mr.hq) if mr.hq else None
            if hq and not hq.deleted_at:
                headquarters.append(dict(id=str(hq.id), name=hq.name))
        result = dict(zones=[dict(id=str(zone.id), name=zone.name, status=zone.status) for zone in zones],
                      headquarters=headquarters,
                      states=sorted({encrypted.crypto().decrypt("doctor_directory", row.id, "state", row.state_ciphertext) for row in state_rows}),
                      missingMR=bool(db.scalar(select(Doctor.id).where(*predicates(mr_id="missing"), *scope).limit(1))),
                      missingZone=bool(db.scalar(select(Doctor.id).where(*predicates(zone_id="missing"), *scope).limit(1))))
        db.commit()
        return result
    return transaction(db, work)


def email_conflicts(db, candidate, exclude_doctor_id=None):
    """Check whether an email is already used by another account, MR or Doctor."""
    from app.schemas.mrs import normalize_mr_email
    candidate = normalize_mr_email(candidate)
    if not candidate:
        return False
    exclude_user_id = None
    if exclude_doctor_id is not None:
        link = db.get(DoctorAccount, exclude_doctor_id)
        if link is not None:
            exclude_user_id = link.user_id
    digest = account_encryption.index(db, candidate)
    res_query = select(AccountIdentifierReservation.user_id).where(
        AccountIdentifierReservation.identifier_index == digest
    )
    if exclude_user_id is not None:
        res_query = res_query.where(AccountIdentifierReservation.user_id != exclude_user_id)
    if db.scalar(res_query.limit(1)):
        return True
    user_query = select(User.id).where(or_(User.email_index == digest, User.username_index == digest))
    if exclude_user_id is not None:
        user_query = user_query.where(User.id != exclude_user_id)
    if db.scalar(user_query.limit(1)):
        return True
    current = encrypted.ready(db)
    started = time.monotonic()
    for model in (Doctor, MRDirectory):
        cursor, scanned = None, 0
        while True:
            query = select(model.id, model.email_ciphertext).order_by(model.id).limit(mrs.PROJECTION_BATCH_SIZE)
            if cursor is not None:
                query = query.where(model.id > cursor)
            rows = db.execute(query).all()
            for row in rows:
                scanned += 1
                if scanned > mrs.EMAIL_SCAN_LIMIT or time.monotonic() - started > 5:
                    raise DoctorError(
                        "Email availability could not be checked completely. Preserve your draft and retry later.",
                        503,
                        "doctor_email_unavailable",
                    )
                if model is Doctor and exclude_doctor_id is not None and row.id == exclude_doctor_id:
                    continue
                saved = current.decrypt(model.__tablename__, row.id, "email", row.email_ciphertext)
                if saved.strip().lower() == candidate:
                    return True
            if len(rows) < mrs.PROJECTION_BATCH_SIZE:
                break
            cursor = rows[-1].id
    return False


def email_availability(db, actor, candidate, doctor_id=None):
    def work():
        action = "edit" if doctor_id is not None else "add"
        authorize(db, actor, action=action, lock=False)
        result = {"available": not email_conflicts(db, candidate, exclude_doctor_id=doctor_id)}
        db.commit()
        return result
    return transaction(db, work)


def unique(db, registration, except_id=None):
    query = select(Doctor.id).where(func.lower(func.btrim(Doctor.registrationNumber)) == registration.strip().lower())
    if except_id:
        query = query.where(Doctor.id != except_id)
    if db.scalar(query):
        raise DoctorError("Registration number already belongs to another doctor.", 409, "doctor_registration_duplicate")


def audit(db, actor, row, operation):
    db.add(AuditEvent(actor_id=actor.user.id, session_id=actor.session_id,
                      action="doctor_directory_" + operation, resource_type="doctor", resource_id=row.id,
                      outcome="success", request_id=db.info.get("request_id"), created_at=row.updated_at))


def insert(db, actor, body, verification="verified"):
    from app.services.master_numbers import allocate
    from app.services import doctor_mapping
    doctor_mapping.validate_area(db, body.areaId)
    now = utcnow()
    # Legacy storage is retained as historical data, never a writable override.
    row = Doctor(**(body.model_dump() | {"daysLimit": 0}), doctorNumber=allocate(db, "doctor"), verification=verification, version=1,
                 created_by=actor.user.id, updated_by=actor.user.id, created_at=now, updated_at=now)
    db.add(row)
    db.flush()
    doctor_mapping.append(db, actor, row, "initial", "Initial assignment recorded when Doctor was created.")
    audit(db, actor, row, "create")
    return row


def create(db, actor, body):
    def work():
        current = authorize(db, actor, "add")
        mrs.graph_lock(db)
        assigned = body.model_copy(update={"mrId": current.mr.id}) if current.role == "mr" else body
        assignment(db, assigned.mrId)
        from app.services.territories import validate_doctor
        validate_doctor(db, assigned)
        unique(db, assigned.registrationNumber)
        result = read_projection(db, current, insert(db, current, assigned))
        db.commit()
        return result
    return transaction(db, work)


def mutate(db, actor, record_id, body, operation):
    def work():
        current = authorize(db, actor, "delete" if operation == "delete" else "edit")
        mrs.graph_lock(db)
        row = find(db, record_id, True)
        if row.version != body.expected_version:
            raise DoctorError("Doctor changed. Your draft was not saved. Refresh to review the latest version.", 409, "doctor_stale")
        was_active = row.status == "active"
        if operation == "edit":
            from app.services import doctor_mapping
            from app.services.territories import validate_doctor
            # Older clients omit additive location/landmark fields: never erase them.
            body_values = {k: getattr(row, k) for k in ("zoneId", "hqId", "areaId", "website", "landmark") if k not in body.model_fields_set}
            edited = body.model_copy(update=body_values)
            validate_doctor(db, edited, row)
            assignment(db, edited.mrId, row)
            unique(db, body.registrationNumber, row.id)
            if (edited.zoneId, edited.hqId, edited.areaId) != (row.zoneId, row.hqId, row.areaId):
                if body.expected_area_version is None:
                    raise DoctorError("Review the current Doctor Area before saving its correction.", 409, "doctor_area_stale")
                doctor_mapping.change_area(db, current, row, edited.areaId, body.areaReason,
                    body.expected_area_version, destination=edited.mrId, require_reason=False,
                    zone_id=edited.zoneId, hq_id=edited.hqId)
            if body.mrId != row.mrId:
                doctor_mapping.transfer(db, current, [row], body.mrId, body.assignmentReason, require_reason=False)
            for key, value in edited.model_dump(exclude={"daysLimit", "expected_version", "assignmentReason", "expected_area_version", "areaReason", "zoneId", "hqId", "areaId"}).items():
                # Preserve the email envelope when contact is unchanged. A real
                # email rewrite intentionally invalidates Doctor credentials.
                if key == "email" and value == row.email:
                    continue
                setattr(row, key, value)
        elif operation == "status":
            row.status = body.status
        elif operation == "contact":
            raise DoctorError("Contact rules are fixed. Enter either a phone number or an email address in Edit Doctor.",
                              422, "doctor_contact_fixed")
        elif operation == "delete":
            row.deleted_at, row.deleted_by = utcnow(), current.user.id
        else:
            raise ValueError("Unsupported Doctor mutation")
        row.version += 1
        row.updated_at, row.updated_by = row.deleted_at if operation == "delete" else utcnow(), current.user.id
        audit(db, current, row, operation)
        db.flush()
        if was_active and (row.status != "active" or operation == "delete"):
            from app.db.doctor_models import DoctorAccount
            from app.services import notification_events
            account = db.scalar(select(DoctorAccount.user_id).where(DoctorAccount.doctor_id == row.id))
            if account:
                notification_events.account(db, account, "account_disabled", f"disabled:{row.version}")
        result = projection(db, row)
        db.commit()
        return result
    return transaction(db, work)


def bulk(db, actor, body):
    def work():
        if body.operation == "shift":
            from app.services.doctor_mapping import admin
            current = admin(db, actor, "reassign")
        else:
            current = authorize(db, actor, "edit")
        mrs.graph_lock(db)
        rows = []
        for selected in sorted(body.selected, key=lambda item: str(item.id)):
            row = find(db, selected.id, True)
            if row.version != selected.expected_version:
                raise DoctorError("A selected doctor changed. Nothing was saved. Refresh and select again.", 409, "doctor_stale")
            assignment(db, body.mrId if body.operation == "shift" else row.mrId, row)
            rows.append(row)
        now = utcnow()
        if body.operation == "shift":
            from app.services import doctor_mapping
            changed = doctor_mapping.transfer(db, current, rows, body.mrId, body.reason)
        else:
            changed = rows
        for row in changed:
            if body.operation == "shift":
                row.mrId = body.mrId
            else:
                row.verification = body.verification
            row.version += 1
            row.updated_at, row.updated_by = now, current.user.id
            audit(db, current, row, body.operation)
        db.flush()
        result = [projection(db, row) for row in rows]
        db.commit()
        return result
    return transaction(db, work)
