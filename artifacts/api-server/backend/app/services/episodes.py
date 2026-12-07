"""Doctor-only current-assignment access; immutable encrypted observations."""
import uuid
from zoneinfo import ZoneInfo
from sqlalchemy import func, select, text
from sqlalchemy.exc import SQLAlchemyError
from app.core.security import utcnow
from app.db.episode_models import DoctorEpisode as Episode, EpisodeImage as Image, Symptom
from app.db.patient_models import PatientDirectory as Patient
from app.db.immunotherapy_models import ImmunotherapyOrder as Order
from app.services import directory_runtime as encrypted, doctor_patients, mrs
from app.services.file_policy import FileError
from app.services.episode_crypto import seal, unseal
from app.schemas.episodes import EpisodeRecord

MAX_ORDER_SCAN = 1000
MAX_PATIENT_SCAN = 10000


def fail(message="This private episode record is unavailable.", status=404, code="episode_unavailable"):
    raise FileError(status, code, message)


def transaction(db, work):
    try:
        db.execute(text("SET LOCAL lock_timeout='5s'"))
        db.execute(text("SET LOCAL statement_timeout='10s'"))
        return work()
    except SQLAlchemyError:
        db.rollback()
        fail("Episodes are unavailable. Keep your draft and retry explicitly; schema activation may be pending.",
             503, "episode_storage")
    except Exception:
        db.rollback()
        raise


def ready(db):
    """Successor-specific probe; never adds requirements to predecessor readiness."""
    for table in ("symptoms", "doctor_episodes", "doctor_episode_images"):
        if not db.scalar(text("SELECT to_regclass(:table)"), dict(table=table)):
            fail("Episode persistence activation is pending. Ask an administrator to review availability.",
                 503, "episode_activation_pending")
    for model in (Symptom, Episode, Image):
        db.execute(select(*model.__table__.c).limit(0))
    for table, minima in (
        ("symptoms", {"p": 1, "f": 2, "u": 2, "c": 3}),
        ("doctor_episodes", {"p": 1, "f": 3, "u": 1, "c": 1}),
        ("doctor_episode_images", {"p": 1, "f": 4, "u": 1, "c": 7}),
    ):
        constraints = dict(db.execute(text(
            "SELECT contype,count(*) FROM pg_constraint "
            "WHERE conrelid=to_regclass(:table) AND convalidated GROUP BY contype"
        ), dict(table=table)).all())
        if any(constraints.get(kind, 0) < count for kind, count in minima.items()):
            fail("Episode persistence guards are unavailable.", 503, "episode_storage")
    for table in ("doctor_episodes", "doctor_episode_images"):
        for suffix in ("immutable", "no_truncate"):
            if not db.scalar(text(
                "SELECT EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid "
                "WHERE t.tgrelid=to_regclass(:table) AND t.tgname=:name "
                "AND t.tgenabled IN ('O','A') AND NOT t.tgisinternal AND p.proname='doctor_episode_immutable')"
            ), dict(table=table, name=f"{table}_{suffix}")):
                fail("Episode retention guards are unavailable.", 503, "episode_storage")


def actor_scope(db, actor):
    current = doctor_patients.authorize(db, actor, lock=True)
    mrs.graph_lock(db)
    ready(db)
    return current


def patient_scope(db, current, patient_id):
    row = db.scalar(select(Patient).where(
        Patient.id == patient_id, Patient.doctorId == current.doctor.id,
        Patient.deleted_at.is_(None)).with_for_update().execution_options(populate_existing=True))
    if row is None:
        fail()
    return row


def request_lock(db, current, request_id):
    db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:scope,0))"),
               dict(scope=f"doctor-episode:{current.user.id}:{request_id}"))


def record(row, keys):
    saved = unseal(keys, row.id, row.payload_ciphertext)
    body = saved["request"]
    # Validate the exact outward contract before commit, never expose the envelope.
    return EpisodeRecord(
        id=row.id, requestId=row.request_id, patientId=row.patient_id, createdAt=row.created_at,
        date=body["date"], severity=body["severity"], notes=body["notes"],
        symptoms=saved["symptoms"], itSuborder=saved["itSuborder"], imageIds=body["imageIds"],
    ).model_dump(mode="json")


def predicate(current, patient_id):
    return (Episode.doctor_id == current.doctor.id, Episode.patient_id == patient_id,
            Episode.creator_id == current.user.id)


def listing(db, actor, patient_id, limit, offset):
    current = actor_scope(db, actor)
    patient_scope(db, current, patient_id)
    clauses = predicate(current, patient_id)
    total = db.scalar(select(func.count()).select_from(Episode).where(*clauses))
    rows = db.scalars(select(Episode).where(*clauses)
                      .order_by(Episode.created_at, Episode.id).limit(limit).offset(offset)).all()
    with encrypted.crypto_scope(db) as keys:
        result = dict(items=[record(row, keys) for row in rows], total=total, limit=limit, offset=offset)
    db.commit()
    return result


def saved_listing(db, actor, patient_id, limit, offset):
    current = actor_scope(db, actor)
    # The relationship graph lock held by actor_scope serializes reassignment.
    # Intersect custody and current, nondeleted assignment BEFORE count/paging.
    clauses = [
        Episode.creator_id == current.user.id, Episode.doctor_id == current.doctor.id,
        Patient.doctorId == current.doctor.id, Patient.deleted_at.is_(None),
    ]
    if patient_id is not None:
        patient_scope(db, current, patient_id)
        clauses.append(Episode.patient_id == patient_id)
    source = select(Episode, Patient).join(Patient, Patient.id == Episode.patient_id).where(*clauses)
    rows = db.execute(source.add_columns(func.count().over().label("scoped_total"))
                      .order_by(Episode.created_at, Episode.id).limit(limit).offset(offset)).all()
    total = rows[0].scoped_total if rows else db.scalar(
        select(func.count()).select_from(Episode).join(Patient, Patient.id == Episode.patient_id).where(*clauses))
    with encrypted.crypto_scope(db) as keys:
        items = []
        for episode, patient, _total in rows:
            saved = record(episode, keys)
            items.append(dict(
                id=episode.id, patient=dict(id=patient.id, code=patient.code, name=patient.name),
                date=saved["date"], severity=saved["severity"], symptoms=saved["symptoms"],
            ))
        result = dict(items=items, total=total, limit=limit, offset=offset)
    db.commit()
    return result


def recover(db, actor, request_id):
    current = actor_scope(db, actor)
    request_lock(db, current, request_id)
    row = db.scalar(select(Episode).where(Episode.creator_id == current.user.id,
        Episode.doctor_id == current.doctor.id, Episode.request_id == request_id))
    if row:
        patient_scope(db, current, row.patient_id)
    with encrypted.crypto_scope(db) as keys:
        result = dict(state="saved" if row else "absent", item=record(row, keys) if row else None)
    # Absence is nonterminal: a delayed original may still arrive.
    db.commit()
    return result


def saved_suborders(keys, row):
    """Read exact saved identifiers only, never allocate or reconstruct a SUB."""
    from app.services.immunotherapy import unseal as order_unseal
    from app.services.immunotherapy_pricing import SUBORDER_BASIS
    saved = order_unseal(keys, "orders", row.id, row.snapshot_ciphertext)
    groups = saved.get("groups", [])
    values = ([g.get("id") for g in groups] if saved.get("pricingBasis") == SUBORDER_BASIS
              else [i.get("suborderId") for g in groups for i in g.get("items", [])])
    return list(dict.fromkeys(value for value in values if isinstance(value, str) and value.strip()))


def it_choices(db, actor, patient_id, query, limit, offset, *, commit=True):
    current = actor_scope(db, actor)
    patient_scope(db, current, patient_id)
    # An encrypted saved SUB has no searchable plaintext index. Bound the complete
    # current-patient scan before decryption; never return a silently partial list.
    rows = db.scalars(select(Order).where(Order.patient_id == patient_id, Order.status == "Delivered")
                      .order_by(Order.created_at, Order.id).limit(MAX_ORDER_SCAN + 1)).all()
    if len(rows) > MAX_ORDER_SCAN:
        fail("Too many Delivered orders to list safely. Contact an administrator.", 422, "episode_choice_limit")
    choices = []
    with encrypted.crypto_scope(db) as keys:
        for row in rows:
            for sid in saved_suborders(keys, row):
                if not query.strip() or query.strip().casefold() in f"{row.number} {sid}".casefold():
                    choices.append(dict(orderId=row.id, orderNumber=row.number, suborderId=sid))
                if len(choices) > 10000:
                    fail("Too many saved suborders to list safely.", 422, "episode_choice_limit")
    result = dict(items=choices[offset:offset + limit], total=len(choices), limit=limit, offset=offset)
    if commit:
        db.commit()
    return result


def patients(db, actor, query, limit, cursor):
    current = actor_scope(db, actor)
    clauses = (Patient.doctorId == current.doctor.id, Patient.deleted_at.is_(None))
    # Search encrypted names only inside the authorized bounded directory.
    rows = db.scalars(select(Patient).where(*clauses).order_by(Patient.id).limit(MAX_PATIENT_SCAN + 1)).all()
    if len(rows) > MAX_PATIENT_SCAN:
        fail("Patient directory exceeds safe search limits.", 422, "episode_choice_limit")
    result = []
    with encrypted.crypto_scope(db):
        for row in rows:
            if cursor and row.id <= cursor:
                continue
            if query.strip().casefold() not in f"{row.code} {row.name}".casefold():
                continue
            result.append(dict(id=row.id, code=row.code, name=row.name))
            if len(result) > limit:
                break
    page = dict(items=result[:limit], nextCursor=result[limit - 1]["id"] if len(result) > limit else None)
    db.commit()
    return page


def symptom_choices(db, actor, query, limit, cursor):
    actor_scope(db, actor)
    clauses = [Symptom.status == "Active"]
    if cursor:
        clauses.append(Symptom.id > cursor)
    if query.strip():
        clauses.append(Symptom.name.ilike("%" + query.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%", escape="\\"))
    rows = db.scalars(select(Symptom).where(*clauses).order_by(Symptom.id).limit(limit + 1)).all()
    result = dict(items=[dict(id=r.id, name=r.name) for r in rows[:limit]],
                  nextCursor=rows[limit - 1].id if len(rows) > limit else None)
    db.commit()
    return result


def create(db, actor, body):
    current = actor_scope(db, actor)
    request_lock(db, current, body.requestId)
    supplied = body.model_dump(mode="json")
    row = db.scalar(select(Episode).where(Episode.creator_id == current.user.id, Episode.request_id == body.requestId))
    with encrypted.crypto_scope(db) as keys:
        if row:
            patient_scope(db, current, row.patient_id)
            if row.doctor_id != current.doctor.id:
                fail()
            if unseal(keys, row.id, row.payload_ciphertext)["request"] != supplied:
                fail("This submission identity belongs to different episode content.", 409, "episode_request_conflict")
            result = record(row, keys)
            db.commit()
            return result
        patient_scope(db, current, body.patientId)
        if body.date > utcnow().astimezone(ZoneInfo("Asia/Kolkata")).date():
            fail("Episode date cannot be after today.", 422, "episode_date")
        master_ids = [s.masterId for s in body.symptoms if s.masterId is not None]
        masters = {r.id: r for r in db.scalars(select(Symptom).where(Symptom.id.in_(master_ids))
                   .order_by(Symptom.id).with_for_update())} if master_ids else {}
        if any(i not in masters or masters[i].status != "Active" for i in master_ids):
            fail("A selected symptom is no longer active. Refresh the choices.", 409, "episode_symptom")
        symptoms = [dict(masterId=str(s.masterId) if s.masterId else None,
                         name=masters[s.masterId].name if s.masterId else s.name) for s in body.symptoms]
        if len({s["name"].casefold() for s in symptoms}) != len(symptoms):
            fail("Choose distinct symptom names.", 422, "episode_symptom")
        it = None
        if body.itSuborder:
            order = db.scalar(select(Order).where(Order.id == body.itSuborder.orderId,
                Order.patient_id == body.patientId, Order.status == "Delivered")
                .with_for_update().execution_options(populate_existing=True))
            if not order or body.itSuborder.suborderId not in saved_suborders(keys, order):
                fail("Choose a saved suborder from a Delivered order for this patient.", 409, "episode_it")
            it = dict(orderId=str(order.id), orderNumber=order.number, suborderId=body.itSuborder.suborderId)
        images = db.scalars(select(Image).where(Image.id.in_(body.imageIds)).order_by(Image.id)
                             .with_for_update()).all() if body.imageIds else []
        if len(images) != len(body.imageIds) or any(
            i.creator_id != current.user.id or i.doctor_id != current.doctor.id or i.patient_id != body.patientId
            or i.episode_id is not None or i.state != "verified" or i.scanner_status != "clean"
            or not i.checksum or not 0 < i.size <= 5242880 for i in images
        ):
            fail("Photos must be your verified, unattached uploads for this patient.", 409, "episode_image")
        identity = uuid.uuid4()
        row = Episode(id=identity, request_id=body.requestId, creator_id=current.user.id,
            doctor_id=current.doctor.id, patient_id=body.patientId,
            payload_ciphertext=seal(keys, identity, dict(request=supplied, symptoms=symptoms, itSuborder=it)))
        db.add(row)
        db.flush()
        for image in images:
            image.episode_id = row.id
        db.flush()
        result = record(row, keys)
    db.commit()
    return result
