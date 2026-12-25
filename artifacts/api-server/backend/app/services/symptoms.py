"""Admin master maintenance never grants any clinical episode access."""
import json
import uuid
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from app.core.security import utcnow
from app.db.episode_models import CustomSymptomDecision, DoctorCustomSymptom, Symptom
from app.db.models import AuditEvent
from app.schemas.episodes import SymptomRecord, WaitingSymptom
from app.services.master_policy import authorize_master
from app.services.file_policy import FileError


class SymptomError(FileError):
    def __init__(self, message="Symptoms are unavailable. Keep your draft and retry explicitly.",
                 status=503, code="symptom_unavailable"):
        super().__init__(status, code, message)


def transaction(db, work):
    try:
        db.execute(text("SET LOCAL lock_timeout='5s'"))
        db.execute(text("SET LOCAL statement_timeout='10s'"))
        return work()
    except IntegrityError as exc:
        db.rollback()
        if getattr(getattr(exc.orig, "diag", None), "constraint_name", "") == "uq_symptoms_name":
            raise SymptomError("A symptom with this name already exists, including inactive entries.", 409, "symptom_duplicate") from None
        raise SymptomError() from None
    except SQLAlchemyError:
        db.rollback()
        raise SymptomError() from None
    except Exception:
        db.rollback()
        raise


def projection(row):
    return SymptomRecord(id=row.id, name=row.name, status=row.status, version=row.version,
        createdAt=row.created_at, updatedAt=row.updated_at).model_dump(mode="json")


def listing(db, actor, query, status, limit, offset):
    authorize_master(db, actor, "symptom", error=SymptomError)
    conditions = []
    if query.strip():
        term = query.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        conditions.append(Symptom.name.ilike(f"%{term}%", escape="\\"))
    if status != "All":
        conditions.append(Symptom.status == status)
    total = db.scalar(select(func.count()).select_from(Symptom).where(*conditions))
    rows = db.scalars(select(Symptom).where(*conditions).order_by(Symptom.normalized_name, Symptom.id)
                      .limit(limit).offset(offset)).all()
    result = dict(items=[projection(row) for row in rows], total=total, limit=limit, offset=offset)
    db.commit()
    return result


def save(db, actor, body, identity=None):
    current = authorize_master(db, actor, "symptom", "edit" if identity else "add", error=SymptomError)
    now = utcnow()
    if identity:
        row = db.scalar(select(Symptom).where(Symptom.id == identity).with_for_update()
                        .execution_options(populate_existing=True))
        if not row:
            raise SymptomError("Symptom not found.", 404, "not_found")
        if row.version != body.expectedVersion:
            raise SymptomError("This symptom changed. Refresh before editing.", 409, "symptom_stale")
        row.name, row.status, row.version = body.name, body.status, row.version + 1
        row.updated_by, row.updated_at = current.user.id, now
    else:
        db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:scope,0))"),
            dict(scope=f"symptom-create:{current.user.id}:{body.requestId}"))
        supplied = json.dumps(body.model_dump(mode="json"), sort_keys=True, separators=(",", ":"))
        row = db.scalar(select(Symptom).where(Symptom.created_by == current.user.id, Symptom.request_id == body.requestId))
        if row:
            if row.creation_payload != supplied:
                raise SymptomError("This request belongs to different content.", 409, "symptom_request_conflict")
            result = projection(row)
            db.commit()
            return result
        row = Symptom(id=uuid.uuid4(), request_id=body.requestId, name=body.name, status=body.status, version=1,
            creation_payload=supplied, created_by=current.user.id, updated_by=current.user.id,
            created_at=now, updated_at=now)
        db.add(row)
    db.flush()
    # Catalogue audit contains no clinical values or patient references.
    db.add(AuditEvent(actor_id=current.user.id, session_id=current.session_id, action="symptom_edit" if identity else "symptom_create",
        resource_type="symptom", resource_id=row.id, outcome="success", request_id=db.info.get("request_id"), created_at=now))
    result = projection(row)
    db.commit()
    return result


def ready_review(db):
    db.execute(select(*CustomSymptomDecision.__table__.c).limit(0))


def _spacing_free(column):
    # Same key as the stored doctor_custom_symptoms.normalized_name.
    return func.lower(func.btrim(func.regexp_replace(column, r"\s+", " ", "g")))


def waiting_listing(db, actor, limit, offset):
    """Names only: no doctor, patient or episode identity leaves this query."""
    authorize_master(db, actor, "symptom", error=SymptomError)
    name_key = DoctorCustomSymptom.normalized_name
    conditions = (
        name_key.not_in(select(CustomSymptomDecision.normalized_name)),
        name_key.not_in(select(_spacing_free(Symptom.name)).where(Symptom.status == "Active")),
    )
    total = db.scalar(select(func.count(func.distinct(name_key))).where(*conditions))
    # The earliest saved spelling represents every doctor who entered the name.
    rows = db.execute(select(DoctorCustomSymptom.id, DoctorCustomSymptom.name).where(*conditions)
                      .distinct(name_key)
                      .order_by(name_key, DoctorCustomSymptom.created_at, DoctorCustomSymptom.id)
                      .limit(limit).offset(offset)).all()
    result = dict(items=[WaitingSymptom(id=row.id, name=row.name).model_dump(mode="json") for row in rows],
                  total=total, limit=limit, offset=offset)
    db.commit()
    return result


def decide(db, actor, identity, decision):
    """Approve or decline one name for every doctor. Repeating a decision is harmless."""
    approve = decision == "approved"
    current = authorize_master(db, actor, "symptom", "add" if approve else "edit", error=SymptomError)
    source = db.get(DoctorCustomSymptom, identity)
    if not source:
        raise SymptomError("Waiting symptom not found.", 404, "not_found")
    key = source.normalized_name
    db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:scope,0))"),
               dict(scope=f"symptom-review:{key}"))
    # The first saved spelling, whichever doctor's row the caller named.
    name = " ".join(db.scalar(select(DoctorCustomSymptom.name)
                              .where(DoctorCustomSymptom.normalized_name == key)
                              .order_by(DoctorCustomSymptom.created_at, DoctorCustomSymptom.id)
                              .limit(1)).split())
    previous = db.get(CustomSymptomDecision, key, populate_existing=True)
    if previous:
        if previous.decision != decision:
            raise SymptomError(f"This symptom was already {previous.decision}. Refresh the list.",
                               409, "symptom_review_decided")
        db.commit()
        return dict(name=name, decision=decision)
    now = utcnow()

    def audit(action, resource_type, resource_id):
        db.add(AuditEvent(actor_id=current.user.id, session_id=current.session_id, action=action,
            resource_type=resource_type, resource_id=resource_id, outcome="success",
            request_id=db.info.get("request_id"), created_at=now))

    if approve:
        existing = db.scalars(select(Symptom).where(_spacing_free(Symptom.name) == key)
                              .with_for_update().execution_options(populate_existing=True)).all()
        if existing and not any(row.status == "Active" for row in existing):
            raise SymptomError(
                f"{existing[0].name} is already in Symptom Master but is Inactive. Activate it there, or decline.",
                409, "symptom_review_inactive")
        if not existing:
            request_id = uuid.uuid4()
            row = Symptom(id=uuid.uuid4(), request_id=request_id, name=name, status="Active", version=1,
                creation_payload=json.dumps(dict(name=name, requestId=str(request_id), status="Active"),
                                            sort_keys=True, separators=(",", ":")),
                created_by=current.user.id, updated_by=current.user.id, created_at=now, updated_at=now)
            db.add(row)
            db.flush()
            audit("symptom_create", "symptom", row.id)
    db.add(CustomSymptomDecision(normalized_name=key, decision=decision,
                                 decided_by=current.user.id, decided_at=now))
    audit("symptom_custom_approve" if approve else "symptom_custom_decline", "symptom_custom", identity)
    db.commit()
    return dict(name=name, decision=decision)


DEFAULT_SYMPTOMS = (
    "Sneezing",
    "Nasal congestion",
    "Runny nose (rhinorrhea)",
    "Itchy nose",
    "Post-nasal drip",
    "Itchy eyes",
    "Watery eyes",
    "Red or swollen eyes",
    "Wheezing",
    "Shortness of breath",
    "Chest tightness",
    "Chronic cough",
    "Itchy throat or palate",
    "Sore throat",
    "Ear itching or fullness",
    "Sinus headache or facial pressure",
    "Hives (urticaria)",
    "Skin itching (pruritus)",
    "Skin rash or eczema flare",
    "Swelling of lips, face, or eyelids (angioedema)",
    "Loss or reduced sense of smell",
    "Fatigue or poor sleep",
)


def seed_default_symptoms(db, actor_id):
    """Populate default active allergy symptoms once during first-deployment bootstrap.

    Caller owns the enclosing transaction. Never re-seeds or overwrites existing rows.
    """
    if not db.scalar(text("SELECT to_regclass('public.symptoms') IS NOT NULL")):
        return 0
    if db.scalar(text("SELECT EXISTS(SELECT 1 FROM public.symptoms)")):
        return 0
    now = utcnow()
    for name in DEFAULT_SYMPTOMS:
        req_id = uuid.uuid4()
        payload = json.dumps(
            {"name": name, "requestId": str(req_id), "status": "Active"},
            sort_keys=True,
            separators=(",", ":"),
        )
        row = Symptom(
            id=uuid.uuid4(),
            request_id=req_id,
            name=name,
            status="Active",
            version=1,
            creation_payload=payload,
            created_by=actor_id,
            updated_by=actor_id,
            created_at=now,
            updated_at=now,
        )
        db.add(row)
        db.flush()
        db.add(AuditEvent(
            actor_id=actor_id,
            session_id=None,
            action="symptom_create",
            resource_type="symptom",
            resource_id=row.id,
            outcome="success",
            request_id=None,
            created_at=now,
        ))
    db.add(AuditEvent(
        actor_id=actor_id,
        session_id=None,
        action="symptom_seed",
        resource_type="symptom",
        resource_id=None,
        outcome="success",
        request_id=None,
        created_at=now,
    ))
    db.flush()
    return len(DEFAULT_SYMPTOMS)
