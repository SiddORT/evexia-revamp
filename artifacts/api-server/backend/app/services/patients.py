"""Protected Patient directory with shared graph and User->MR->Patient locks."""
import uuid
from sqlalchemy import and_, func, or_, select, text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from app.core.security import utcnow
from app.db.models import Patient, AuditEvent, User
from app.db.patient_models import PatientDirectory as Directory
from app.db.doctor_models import DoctorDirectory as Doctor
from app.db.mr_models import MRDirectory
from app.db.zone_models import Zone
from app.db.language_models import Language
from app.schemas.patients import PatientFields
from app.services import doctors, mrs, domain
from app.services import directory_runtime as encrypted
from types import SimpleNamespace

class PatientError(mrs.MRError):
    def __init__(self, message="Patient service unavailable. Preserve your draft and retry later.", status=503, code="patient_unavailable"):
        super().__init__(message, status, code)


def authorize(db, actor, action=None, lock=True):
    from app.services.master_policy import authorize_master
    current = authorize_master(db, actor, "patient", action, lock=True, error=PatientError)
    encrypted.ready(db)
    return current


def transaction(db, work):
    try:
        db.execute(text("SET LOCAL lock_timeout = '5s'"))
        db.execute(text("SET LOCAL statement_timeout = '10s'"))
        return work()
    except IntegrityError:
        db.rollback()
        raise PatientError("Patient code or duplicate identity conflicts with saved records. Review before retrying.", 409, "patient_conflict") from None
    except SQLAlchemyError:
        db.rollback()
        raise PatientError() from None
    except Exception:
        db.rollback()
        raise


def assignment(db, doctor_id, existing=None):
    if doctor_id is None:
        if existing is not None and existing.doctorId is None:
            return None, None, None
        raise PatientError("Use Doctor Patient Mapping to explicitly unmap a Patient.", 422, "patient_assignment")
    doctor = db.scalar(select(Doctor).where(Doctor.id == doctor_id)
                       .execution_options(populate_existing=True).with_for_update())
    if not doctor:
        raise PatientError("Doctor missing. Select a server Doctor explicitly.", 409, "patient_assignment")
    retained = existing is not None and existing.doctorId == doctor_id
    if doctor.deleted_at:
        if retained:
            # Preserve the saved owner rather than deriving a new assignment
            # from a historical, unavailable Doctor.
            return doctor, None, None
        raise PatientError("Doctor deleted. Select an available server Doctor.", 409, "patient_assignment")
    if not retained and doctor.status != "active":
        raise PatientError("New assignments require an active Doctor.", 409, "patient_assignment")
    mr, zone = doctors.assignment(db, doctor.mrId, doctor if retained else None)
    return doctor, mr, zone


def doctor_context(db, ids):
    """Request-local scalar reference reads; include lifecycle tombstones."""
    doctor_rows = mrs._bulk(db, ids, lambda keys: select(
        Doctor.id, Doctor.name_ciphertext, Doctor.doctorNumber, Doctor.registrationNumber, Doctor.status, Doctor.mrId, Doctor.deleted_at
    ).where(Doctor.id.in_(keys)))
    mr_rows = mrs._bulk(db, (row.mrId for row in doctor_rows.values()), lambda keys: select(
        MRDirectory.id, MRDirectory.name_ciphertext, MRDirectory.status, MRDirectory.deleted_at, MRDirectory.zoneId,
        MRDirectory.hq, MRDirectory.doctorDaysLimit
    ).where(MRDirectory.id.in_(keys)))
    zone_rows = mrs._bulk(db, (row.zoneId for row in mr_rows.values() if not row.deleted_at), lambda keys: select(
        Zone.id, Zone.name, Zone.status, Zone.deleted_at
    ).where(Zone.id.in_(keys)))
    doctor_rows = {key: SimpleNamespace(**dict(row._mapping), name=encrypted.read_name(row, "doctor_directory"))
                   for key, row in doctor_rows.items()}
    mr_rows = {key: SimpleNamespace(**dict(row._mapping), name=encrypted.read_name(row, "mr_directory"))
               for key, row in mr_rows.items()}
    return dict(doctors=doctor_rows, mrs=mr_rows, zones=zone_rows,
                mrLabels=mrs.account_labels(db, mr_rows.keys()))


def projection_context(db, rows):
    context = doctor_context(db, (row.doctorId for row in rows))
    context["owners"] = mrs._bulk(db, (row.id for row in rows), lambda keys: select(
        Patient.id, Patient.version, Patient.assigned_mr_id).where(Patient.id.in_(keys)))
    retained = mrs._bulk(db, (owner.assigned_mr_id for owner in context["owners"].values()), lambda keys: select(
        MRDirectory.id, MRDirectory.name_ciphertext, MRDirectory.status, MRDirectory.deleted_at, MRDirectory.zoneId
    ).where(MRDirectory.id.in_(keys)))
    context["mrs"].update({key: SimpleNamespace(**dict(row._mapping), name=encrypted.read_name(row, "mr_directory"))
                           for key, row in retained.items()})
    context["zones"].update(mrs._bulk(db, (row.zoneId for row in retained.values()), lambda keys: select(
        Zone.id, Zone.name, Zone.status, Zone.deleted_at).where(Zone.id.in_(keys))))
    context["mrLabels"].update(mrs.account_labels(db, retained.keys()))
    authors = mrs._bulk(db, (key for row in rows for key in (row.created_by, row.updated_by)),
                       lambda keys: select(User.id, User.is_protected_system_admin).where(User.id.in_(keys)))
    context["labels"] = {key: "Super Admin" if user.is_protected_system_admin else "Backend user"
                         for key, user in authors.items()}
    return context


def relationship(context, doctor):
    mr = context["mrs"].get(doctor.mrId) if doctor else None
    zone = context["zones"].get(mr.zoneId) if mr and not mr.deleted_at else None
    warnings = doctors.assignment_warnings(mr, zone) if doctor else ["Missing Doctor; repair explicitly."]
    if doctor and doctor.deleted_at:
        warnings = ["Doctor unavailable (deleted); the unchanged saved reference may be retained."] + warnings
    if doctor and doctor.status != "active":
        warnings = ["Doctor inactive; unchanged assignment may be retained."] + warnings
    return mr, zone, warnings


def eligible_doctor_ids():
    """Read-side equivalent of assignment(db, doctor_id) without retention."""
    active_zones = select(Zone.id).where(Zone.deleted_at.is_(None), Zone.status == "active")
    active_mrs = select(MRDirectory.id).where(
        MRDirectory.deleted_at.is_(None), MRDirectory.status == "active",
        MRDirectory.zoneId.in_(active_zones))
    return select(Doctor.id).where(
        Doctor.deleted_at.is_(None), Doctor.status == "active", Doctor.mrId.in_(active_mrs))


def doctor_availability(context, doctor_id):
    if doctor_id is None:
        return False, "Unmapped"
    doctor = context["doctors"].get(doctor_id)
    if doctor is None:
        return False, "Saved Doctor record is missing."
    _, _, warnings = relationship(context, doctor)
    return not warnings, " ".join(warnings)


def projection(db, row, context=None):
    from app.services.record_updates import record_update
    context = context if context is not None else projection_context(db, [row])
    owner = context["owners"].get(row.id)
    if owner is None:
        raise PatientError("Patient identity is missing. Refresh and repair explicitly.", 409, "patient_identity_missing")
    doctor = context["doctors"].get(row.doctorId)
    available, unavailable_reason = doctor_availability(context, row.doctorId)
    mr, zone, warnings = relationship(context, doctor)
    # The identity's owner is authoritative, including intentionally unmapped
    # Patients and legacy discrepancies. A missing Doctor grants nobody access.
    mr = context["mrs"].get(owner.assigned_mr_id)
    zone = context["zones"].get(mr.zoneId) if mr and not mr.deleted_at else None
    if row.doctorId is None:
        warnings = ["Unmapped: previous MR access retained. Remap before placing a Doctor-dependent order."]
    if owner.assigned_mr_id and (not mr or mr.deleted_at or mr.status != "active"):
        warnings.append("Saved MR is unavailable or inactive; ownership is retained, not reassigned.")
    return dict(**{key: getattr(row, key) for key in PatientFields.model_fields},
                id=row.id, code=row.code, version=owner.version,
                doctorName=doctor.name if doctor else "",
                doctorNumber=doctor.doctorNumber if doctor else "",
                doctorAvailable=available, doctorUnavailableReason=unavailable_reason,
                mrUserId=context["mrLabels"].get(owner.assigned_mr_id, ""),
                doctorRegistrationNumber=doctor.registrationNumber if doctor else "",
                mrId=owner.assigned_mr_id, mrName=mr.name if mr else "",
                zoneId=zone.id if zone and not zone.deleted_at else None, zoneName=zone.name if zone and not zone.deleted_at else "",
                assignmentWarnings=warnings, createdBy=context["labels"].get(row.created_by, "Backend user"),
                updatedBy=context["labels"].get(row.updated_by, "Backend user"),
                createdAt=row.created_at, updatedAt=row.updated_at, **record_update(db, row, "patient"))


def predicates(query="", status="all", zone_id="", mr_id="", doctor_id=""):
    clauses = [Directory.deleted_at.is_(None)]
    if query.strip():
        raise PatientError("Encrypted search requires a bounded authorized scan.")
    if status != "all":
        clauses.append(Directory.status == status)
    for key, value in (("mr_id", mr_id), ("zone_id", zone_id)):
        if value:
            live_mrs = select(MRDirectory.id).where(MRDirectory.deleted_at.is_(None))
            if key == "mr_id":
                condition = or_(Patient.assigned_mr_id.is_(None), Patient.assigned_mr_id.not_in(live_mrs)) if value == "missing" else Patient.assigned_mr_id == value
            else:
                usable = live_mrs.where(MRDirectory.zoneId.in_(select(Zone.id).where(Zone.deleted_at.is_(None))))
                condition = or_(Patient.assigned_mr_id.is_(None), Patient.assigned_mr_id.not_in(usable)) if value == "missing" else Patient.assigned_mr_id.in_(usable.where(MRDirectory.zoneId == value))
            owners = select(Patient.id).where(condition)
            clauses.append(Directory.id.in_(owners))
    if doctor_id:
        if doctor_id == "unmapped":
            clauses.append(Directory.doctorId.is_(None))
        elif doctor_id == "missing":
            live_doctors = select(Doctor.id).where(Doctor.deleted_at.is_(None))
            clauses.extend([Directory.doctorId.is_not(None), Directory.doctorId.not_in(live_doctors)])
        else:
            clauses.append(Directory.doctorId == doctor_id)
    return clauses


def has_encrypted_filters(query="", gender="all", language="", state="", city=""):
    normalized_gender = "" if not gender or gender == "all" else gender.strip().lower()
    return bool(query.strip() or normalized_gender or language.strip() or state.strip() or city.strip())


def encrypted_matcher(query="", gender="all", language="", state="", city=""):
    q = query.strip()
    g = "" if not gender or gender == "all" else gender.strip().lower()
    lang = language.strip().casefold()
    st = state.strip().casefold()
    ct = city.strip().casefold()

    def matches(row):
        if q and not encrypted.match(q, row.name, row.code):
            return False
        if g and (row.gender or "").strip().lower() != g:
            return False
        if lang and (row.instructionsLanguage or "").strip().casefold() != lang:
            return False
        if st and (row.state or "").strip().casefold() != st:
            return False
        if ct and (row.city or "").strip().casefold() != ct:
            return False
        return True

    return matches


def listing(db, actor, query="", status="all", zone_id="", mr_id="", limit=10, offset=0, cursor=None,
            *, doctor_id=None, gender="all", language="", state="", city="", mapping_state="all", mapping=False):
    def work():
        if mapping:
            from app.services.patient_mapping import admin
            admin(db, actor)
        else:
            authorize(db, actor, lock=False)
        clauses = predicates("", status, zone_id, mr_id, doctor_id or "")
        if doctor_id and mapping:
            clauses.append(Directory.doctorId.in_(eligible_doctor_ids()))
        if mapping_state != "all":
            if mapping_state == "unmapped":
                clauses.append(Directory.doctorId.is_(None))
            elif mapping_state == "unavailable":
                clauses.extend([Directory.doctorId.is_not(None), Directory.doctorId.not_in(eligible_doctor_ids())])
            else:
                clauses.append(Directory.doctorId.in_(eligible_doctor_ids()))
        meta = {}
        use_scan = has_encrypted_filters(query, gender, language, state, city)
        if use_scan:
            rows, meta = encrypted.scan(db, Directory, clauses,
                                        encrypted_matcher(query, gender, language, state, city),
                                        limit=limit, cursor=cursor)
        else:
            rows = list(db.scalars(select(Directory).where(*clauses).order_by(Directory.created_at.desc(), Directory.id.desc()).limit(limit).offset(offset)))
        context = projection_context(db, rows)
        result = dict(items=[projection(db, r, context) for r in rows],
                      total=db.scalar(select(func.count()).select_from(Directory).where(Directory.deleted_at.is_(None))),
                      filtered=None if use_scan else db.scalar(select(func.count()).select_from(Directory).where(*clauses)), limit=limit, offset=offset, **meta)
        db.commit()
        return result
    return transaction(db, work)


def find(db, record_id):
    row = db.scalar(select(Directory).where(Directory.id == record_id, Directory.deleted_at.is_(None))
                    .execution_options(populate_existing=True))
    if not row:
        raise PatientError("Patient record not found.", 404, "not_found")
    return row


def detail(db, actor, record_id):
    def work():
        from app.services.capability_policy import readable
        if readable(actor, "patient_mapping"):
            from app.services.patient_mapping import admin
            admin(db, actor)
        else:
            authorize(db, actor, lock=False)
        result = projection(db, find(db, record_id))
        db.commit()
        return result
    return transaction(db, work)


def choices(db, actor, query="", limit=100, offset=0, include_saved=None, cursor=None):
    def work():
        from app.services.capability_policy import readable
        if readable(actor, "patient_mapping"):
            from app.services.patient_mapping import admin
            admin(db, actor)
        else:
            authorize(db, actor, lock=False)
        # Filter eligibility before both offset paging and bounded encrypted
        # scanning. Retained metadata is separate and never consumes a choice.
        clauses = [Doctor.id.in_(eligible_doctor_ids())]
        if query:
            rows, meta = encrypted.scan(db, Doctor, clauses, lambda row: encrypted.match(query, row.name, row.doctorNumber, row.registrationNumber), limit=limit, cursor=cursor)
            total = None
        else:
            total = db.scalar(select(func.count()).select_from(Doctor).where(*clauses))
            rows = list(db.scalars(select(Doctor).where(*clauses).order_by(Doctor.id).limit(limit).offset(offset)))
            meta = {}
        saved = db.get(Doctor, include_saved) if include_saved else None
        context = doctor_context(db, [row.id for row in rows] + ([saved.id] if saved else []))

        def choice(row):
            mr, zone, warnings = relationship(context, row)
            return dict(id=row.id, name=row.name, doctorNumber=row.doctorNumber, status=row.status,
                        usable=not warnings, unavailableReason=" ".join(warnings),
                        mrId=mr.id if mr else None,
                        mrName=mr.name if mr and not mr.deleted_at else "",
                        zoneName=zone.name if zone and not zone.deleted_at else "")

        items = [choice(row) for row in rows]
        saved_choice = choice(saved) if saved else None
        db.commit()
        return dict(items=items, savedChoice=saved_choice, total=total, limit=limit, offset=offset, **meta)
    return transaction(db, work)


def language_choices(db, actor, query="", limit=50, cursor=None, *, order_workflow=False, doctor_workflow=False):
    """Patient-authorized name-only read; no catalogue administration/history."""
    def work():
        if doctor_workflow:
            from app.services.doctor_patients import authorize as authorize_doctor
            authorize_doctor(db, actor)
        elif order_workflow:
            from app.services.mr_orders import authorize as authorize_orders
            authorize_orders(db, actor)
        else:
            authorize(db, actor, lock=False)
        clauses = [Language.deleted_at.is_(None)]
        if query.strip():
            escaped = query.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            clauses.append(Language.name.collate("pg_c_utf8").ilike("%" + escaped + "%", escape="\\"))
        if cursor is not None:
            clauses.append(Language.id > cursor)
        rows = list(db.execute(select(Language.id, Language.name).where(*clauses)
                               .order_by(Language.id).limit(limit + 1)))
        result = dict(items=[dict(name=row.name) for row in rows[:limit]], limit=limit,
                      nextCursor=rows[limit - 1].id if len(rows) > limit else None)
        db.commit()
        return result
    return transaction(db, work)


FILTER_CHOICE_LIMIT = 10000


def filters(db, actor):
    """Complete compact MR/Zone/Doctor/Language/State/City filter choices in bounded snapshot queries."""
    def work():
        authorize(db, actor, lock=False)
        rows = list(db.execute(select(
            MRDirectory.id, MRDirectory.name_ciphertext, MRDirectory.status,
            Zone.id.label("zoneId"), Zone.name.label("zoneName")
        ).outerjoin(Zone, and_(Zone.id == MRDirectory.zoneId, Zone.deleted_at.is_(None)))
            .where(MRDirectory.deleted_at.is_(None))
            .order_by(MRDirectory.id).limit(FILTER_CHOICE_LIMIT + 1)))
        if len(rows) > FILTER_CHOICE_LIMIT:
            raise PatientError("Patient filters exceed 10,000 MR choices. No partial choices were loaded.",
                               409, "patient_filter_limit")
        doctor_rows = list(db.execute(select(
            Doctor.id, Doctor.name_ciphertext, Doctor.doctorNumber, Doctor.status
        ).where(Doctor.deleted_at.is_(None))
            .order_by(Doctor.id).limit(FILTER_CHOICE_LIMIT + 1)))
        if len(doctor_rows) > FILTER_CHOICE_LIMIT:
            raise PatientError("Patient filters exceed 10,000 Doctor choices. No partial choices were loaded.",
                               409, "patient_filter_limit")
        patient_rows = list(db.execute(select(
            Directory.id,
            Directory.instructionsLanguage_ciphertext,
            Directory.state_ciphertext,
            Directory.city_ciphertext,
        ).where(Directory.deleted_at.is_(None))
            .order_by(Directory.id).limit(FILTER_CHOICE_LIMIT + 1)))
        if len(patient_rows) > FILTER_CHOICE_LIMIT:
            raise PatientError("Patient filters exceed 10,000 patient records. No partial choices were loaded.",
                               409, "patient_filter_limit")
        labels = mrs.account_labels(db, [row.id for row in rows])
        with encrypted.crypto_scope(db) as crypto:
            mr_items = [dict(id=row.id, name=encrypted.read_name(row, "mr_directory"), userId=labels.get(row.id, ""), status=row.status,
                             zoneId=row.zoneId, zoneName=row.zoneName or "") for row in rows]
            doctor_items = sorted(
                [dict(id=row.id, name=encrypted.read_name(row, "doctor_directory"),
                      doctorNumber=row.doctorNumber, status=row.status) for row in doctor_rows],
                key=lambda item: (item["name"].casefold(), item["doctorNumber"], str(item["id"])),
            )
            languages_set, states_set, cities_set = set(), set(), set()
            state_cities = {}
            for row in patient_rows:
                lang = crypto.decrypt("patient_directory", row.id, "instructionsLanguage", row.instructionsLanguage_ciphertext).strip()
                st = crypto.decrypt("patient_directory", row.id, "state", row.state_ciphertext).strip()
                ct = crypto.decrypt("patient_directory", row.id, "city", row.city_ciphertext).strip()
                if lang:
                    languages_set.add(lang)
                if st:
                    states_set.add(st)
                if ct:
                    cities_set.add(ct)
                if st and ct:
                    state_cities.setdefault(st, set()).add(ct)
        key_sort = lambda v: (v.casefold(), v)
        result = dict(
            items=mr_items,
            doctors=doctor_items,
            languages=sorted(languages_set, key=key_sort),
            states=sorted(states_set, key=key_sort),
            cities=sorted(cities_set, key=key_sort),
            citiesByState={st: sorted(cts, key=key_sort) for st, cts in sorted(state_cities.items(), key=lambda pair: key_sort(pair[0]))},
            limit=FILTER_CHOICE_LIMIT,
        )
        db.commit()
        return result
    return transaction(db, work)


def validate_language(db, body, existing=None):
    # Patient language is an independent saved text snapshot. An unchanged
    # historical label survives catalogue rename/deletion; new assignments must
    # come from the current protected catalogue. Lock through the mutation so
    # deletion/rename cannot race a successful new assignment.
    if existing is not None and body.instructionsLanguage == existing.instructionsLanguage:
        return
    language = db.scalar(select(Language).where(
        Language.deleted_at.is_(None), Language.name == body.instructionsLanguage
    ).with_for_update(read=True))
    if language is None:
        raise PatientError("Instructions language: select a current saved language. An unchanged historical selection may be retained.",
                           422, "patient_language")


def unique(db, body, code=None, except_id=None):
    query = select(Directory.id).where(or_(Directory.code == code, Directory.duplicate_identity_index == encrypted.exact_identity(db, body)))
    if except_id:
        query = query.where(Directory.id != except_id)
    if db.scalar(query):
        raise PatientError("Patient code or name/phone/date-of-birth combination already exists.", 409, "patient_duplicate")


def audit(db, actor, row, operation):
    db.add(AuditEvent(actor_id=actor.user.id, session_id=actor.session_id, action="patient_directory_" + operation,
                      resource_type="patient", resource_id=row.id, outcome="success", request_id=db.info.get("request_id"),
                      created_at=row.updated_at))


def insert(db, actor, body, code=None):
    # Internal fresh-directory enrollment only, never generic identity promotion.
    from app.services.master_policy import master_allowed
    if not (master_allowed(actor, "patient", "add") or master_allowed(actor, "patient", "import")):
        raise PatientError("Access denied", 403, "access_denied")
    return _insert(db, actor, body, code)


def _insert(db, actor, body, code=None):
    """Internal enrollment after the calling workflow's authorization."""
    validate_language(db, body)
    doctor, mr, _ = assignment(db, body.doctorId)
    domain._lock_mrs(db, {mr.id})
    owner = Patient(assigned_mr_id=mr.id, is_active=body.status == "active", version=1)
    db.add(owner)
    db.flush()
    now = utcnow()
    from app.services.master_numbers import allocate, reserve_patient_import
    reserve_patient_import(db, code)
    row = Directory(id=owner.id, code=code or allocate(db, "patient"), **body.model_dump(),
                    created_by=actor.user.id, updated_by=actor.user.id, created_at=now, updated_at=now)
    db.add(row)
    db.flush()
    from app.services.patient_mapping import append
    append(db, actor, row, owner, "initial")
    audit(db, actor, row, "create")
    return row


def create_for_order(db, actor, body):
    """Fresh active patient only; no generic master privilege or promotion."""
    def work():
        from app.services.mr_orders import authorize as authorize_orders
        from app.services.immunotherapy import eligible
        current = authorize_orders(db, actor)
        if current.role != "mr":
            raise PatientError("MR order registration requires an MR account.", 403, "access_denied")
        eligible(db, "doctors", body.doctorId)
        if body.status != "active":
            raise PatientError("Order registration requires an active patient.", 422, "patient_status")
        unique(db, body)
        row = _insert(db, current, body)
        from app.services.immunotherapy import person
        from app.services.person_contacts import person as masked_person
        result = masked_person(person(row, "patients"))
        doctor = db.get(Doctor, row.doctorId)
        result["mrId"] = str(doctor.mrId)
        db.commit()
        return result
    return transaction(db, work)


def create(db, actor, body):
    def work():
        current = authorize(db, actor, "add")
        mrs.graph_lock(db)
        unique(db, body)
        row = insert(db, current, body)
        result = projection(db, row)
        db.commit()
        return result
    return transaction(db, work)


def lock_owner(db, row, target, require_target_active=False):
    snapshot = db.get(Patient, row.id)
    before = snapshot.assigned_mr_id
    domain._lock_mrs(db, {v for v in (before, target) if v}, require_active=False)
    if require_target_active:
        domain._lock_mrs(db, {target})
    owner = db.scalar(select(Patient).where(Patient.id == row.id).execution_options(populate_existing=True).with_for_update())
    if owner.assigned_mr_id != before:
        raise PatientError("Patient ownership changed. Refresh before retrying.", 409, "patient_stale")
    return owner


def mutate(db, actor, record_id, body, operation):
    def work():
        current = authorize(db, actor, "delete" if operation == "delete" else "edit")
        mrs.graph_lock(db)
        row = find(db, record_id)
        if operation == "edit":
            doctor, mr, _ = assignment(db, body.doctorId, row)
            target = mr.id if mr else db.get(Patient, row.id).assigned_mr_id
            if body.doctorId != row.doctorId and body.expected_mr_id != target:
                raise PatientError("The selected Doctor's MR differs from your review. Reload current assignment and history before saving.",
                                   409, "patient_stale")
        else:
            target = db.get(Patient, row.id).assigned_mr_id
        owner = lock_owner(db, row, target, operation == "edit" and body.doctorId != row.doctorId)
        if owner.version != body.expected_version:
            raise PatientError("Patient changed. Refresh to review before retrying.", 409, "patient_stale")
        if operation == "edit":
            validate_language(db, body, row)
            unique(db, body, except_id=row.id)
            from app.services.patient_mapping import change
            change(db, current, row, owner, body.doctorId, target)
            for key, value in body.model_dump(exclude={"expected_version", "expected_mr_id"}).items():
                setattr(row, key, value)
        elif operation == "status":
            row.status = body.status
        elif operation == "delete":
            row.deleted_at, row.deleted_by = utcnow(), current.user.id
        else:
            raise ValueError("Unsupported Patient mutation")
        if operation != "delete":
            owner.is_active = row.status == "active"
        owner.version += 1
        row.updated_at, row.updated_by = row.deleted_at if operation == "delete" else utcnow(), current.user.id
        audit(db, current, row, operation)
        db.flush()
        result = projection(db, row)
        db.commit()
        return result
    return transaction(db, work)


def shift_doctors(db, actor, changes, reason=""):
    """Called inside Doctor transaction before assignment writes. Atomic with files."""
    ids = [row.id for row, _ in changes]
    rows = list(db.scalars(select(Directory).where(Directory.doctorId.in_(ids), Directory.deleted_at.is_(None)).order_by(Directory.id)))
    if rows:
        from app.services.master_policy import master_allowed
        if not master_allowed(actor, "doctor", "edit"):
            raise PatientError("Access denied", 403, "access_denied")
    targets = {row.id: target for row, target in changes}
    snapshots = {r.id: db.get(Patient, r.id).assigned_mr_id for r in rows}
    domain._lock_mrs(db, {v for v in list(snapshots.values()) + list(targets.values()) if v}, require_active=False)
    if rows:
        domain._lock_mrs(db, set(targets.values()))
    for row in rows:
        owner = db.scalar(select(Patient).where(Patient.id == row.id).execution_options(populate_existing=True).with_for_update())
        if owner.assigned_mr_id != snapshots[row.id]:
            raise PatientError("Patient ownership changed. Doctor shift cancelled.", 409, "patient_stale")
        if owner.assigned_mr_id != targets[row.doctorId]:
            from app.services.patient_mapping import change
            change(db, actor, row, owner, row.doctorId, targets[row.doctorId], reason=reason)
            owner.version += 1
            row.updated_at, row.updated_by = utcnow(), actor.user.id
            audit(db, actor, row, "assignment")
