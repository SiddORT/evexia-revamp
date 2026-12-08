"""Doctor-only testimonials. All access requires creator AND current assignment."""
import uuid
from datetime import datetime
from zoneinfo import ZoneInfo
from sqlalchemy import func, select, text
from sqlalchemy.exc import SQLAlchemyError
from app.core.security import utcnow
from app.db.patient_models import PatientDirectory as Patient
from app.db.product_category_models import ProductCategory as Category
from app.db.spotlight_models import DoctorTestimonial as Testimonial, SpotlightImage as Image
from app.services import directory_runtime as encrypted, doctor_patients, mrs
from app.services.file_policy import FileError
from app.services.spotlight_crypto import seal, unseal
from app.services.allergen_choices import category_choice

IST = ZoneInfo("Asia/Kolkata")


def fail(message="This private record is unavailable.", status=404, code="spotlight_unavailable"):
    raise FileError(status, code, message)


def transaction(db, work):
    try:
        db.execute(text("SET LOCAL lock_timeout='5s'"))
        db.execute(text("SET LOCAL statement_timeout='10s'"))
        return work()
    except SQLAlchemyError:
        db.rollback()
        fail("Customer Spotlight is unavailable. Preserve your draft and retry explicitly; schema activation may be pending.",
             503, "spotlight_storage")
    except Exception:
        db.rollback()
        raise


def actor_scope(db, actor):
    current = doctor_patients.authorize(db, actor, lock=True)
    # Shared with Patient mapping/creation; hold through scoped DB operations.
    mrs.graph_lock(db)
    return current


def patient_scope(db, current, patient_id):
    row = db.scalar(select(Patient).where(
        Patient.id == patient_id, Patient.doctorId == current.doctor.id,
        Patient.deleted_at.is_(None)).with_for_update().execution_options(populate_existing=True))
    if row is None:
        fail()
    return row


def registration(row):
    value = row.created_at
    # Never substitute an update, import, order or testimonial date.
    return value if isinstance(value, datetime) and value.tzinfo and value <= utcnow() else None


def patient_view(row):
    return dict(id=row.id, code=row.code, name=row.name, registeredAt=registration(row))


def predicate(current):
    return (Testimonial.creator_id == current.user.id,
            Testimonial.doctor_id == current.doctor.id,
            Patient.id == Testimonial.patient_id,
            Patient.doctorId == current.doctor.id, Patient.deleted_at.is_(None))


def not_deleted(db, *, deletions_available=None):
    from app.db.spotlight_revision_models import TestimonialDeletion as Deletion
    from app.services import spotlight_capability as capability
    if deletions_available is None:
        deletions_available = capability.deletions_available(db)
    if not deletions_available:
        return ()
    return (~select(Deletion.testimonial_id).where(Deletion.testimonial_id == Testimonial.id).exists(),)


def record(db, row, patient, keys, *, original=False, downloads=None, consent_available=None, revision_available=None):
    from app.services.spotlight_presentations import projection
    from app.services import spotlight_revisions as revisions
    from app.services.doctor_downloads import counts
    from app.services import spotlight_capability as capability
    if consent_available is None:
        consent_available = capability.available(db)
    if revision_available is None:
        revision_available = capability.revisions_available(db)
    # Creation retries describe the original receipt, never a later edit.
    row = revisions.current(db, row, original_only=original, revision_available=revision_available)
    payload = revisions.payload(keys, row)
    before, after = revisions.image_ids(db, row)
    consent = (projection(db, row) if consent_available else
               dict(templateId=None, consentStatus=None, consentInfo=capability.UNAVAILABLE))
    return dict(id=row.id, patient=patient_view(patient), consentAvailable=consent_available, **consent,
                editingAvailable=revision_available,
                version=row.version, disclosureHash=revisions.disclosure_hash(db, row.id, consent_available=consent_available),
                downloads=((downloads if downloads is not None else counts(db, [row.id]).get(row.id, 0))
                           if revision_available else None),
                category=dict(id=row.category_id, name=payload["categoryName"]),
                dosage=row.dosage, outcome=row.outcome, date=row.date, rating=row.rating,
                text=payload["request"]["text"], comments=payload["request"]["comments"],
                beforeImageId=before, afterImageId=after)


def scoped_row(db, current, *, record_id=None, request_id=None):
    clauses = (*predicate(current), *not_deleted(db))
    query = select(Testimonial, Patient).join(Patient, Patient.id == Testimonial.patient_id).where(*clauses)
    if record_id is not None:
        query = query.where(Testimonial.id == record_id)
    if request_id is not None:
        query = query.where(Testimonial.request_id == request_id)
    return db.execute(query).first()


def listing(db, actor, limit, offset, category_id=None, dosage=None, success_only=False, date_from=None, date_to=None):
    from app.db.spotlight_revision_models import TestimonialRevision as Revision
    from app.services.doctor_downloads import counts
    current = actor_scope(db, actor)
    from app.services import spotlight_capability as capability
    consent_available = capability.available(db)
    revision_available = capability.revisions_available(db)
    deletions_available = capability.deletions_available(db)
    if success_only and not consent_available:
        fail(capability.UNAVAILABLE, 409, "spotlight_consent_unavailable")
    latest = select(func.max(Revision.version)).where(Revision.testimonial_id == Testimonial.id).correlate(Testimonial).scalar_subquery()
    join_revision = (Revision.testimonial_id == Testimonial.id) & (Revision.version == latest)
    clauses = [*predicate(current), *not_deleted(db, deletions_available=deletions_available)]
    if success_only:
        from app.db.spotlight_consent_models import Presentation
        clauses.append(select(Presentation.testimonial_id).where(
            Presentation.testimonial_id == Testimonial.id, Presentation.status == "Approved").exists())
    base = select(func.count()).select_from(Testimonial).join(Patient, Patient.id == Testimonial.patient_id)
    if revision_available:
        base = base.outerjoin(Revision, join_revision)
    unfiltered = db.scalar(base.where(*clauses)) or 0
    filters = [*clauses]
    if category_id:
        filters.append((func.coalesce(Revision.category_id, Testimonial.category_id) if revision_available else Testimonial.category_id) == category_id)
    if dosage:
        filters.append((func.coalesce(Revision.dosage, Testimonial.dosage) if revision_available else Testimonial.dosage) == dosage)
    if date_from:
        filters.append((func.coalesce(Revision.date, Testimonial.date) if revision_available else Testimonial.date) >= date_from)
    if date_to:
        filters.append((func.coalesce(Revision.date, Testimonial.date) if revision_available else Testimonial.date) <= date_to)
    if date_from and date_to and date_from > date_to:
        fail("Start date must not follow end date.", 422, "spotlight_date")
    total = db.scalar(base.where(*filters)) or 0
    query = select(Testimonial, Patient).join(Patient, Patient.id == Testimonial.patient_id)
    if revision_available:
        query = query.outerjoin(Revision, join_revision)
    rows = db.execute(query
        .where(*filters).order_by(Testimonial.created_at.desc(), Testimonial.id.desc()).limit(limit).offset(offset)).all()
    with encrypted.crypto_scope(db) as keys:
        download_counts = counts(db, [t.id for t, _ in rows]) if revision_available else {}
        result = dict(items=[record(db, t, p, keys, downloads=download_counts.get(t.id, 0),
                                   consent_available=consent_available, revision_available=revision_available) for t, p in rows],
                      consentAvailable=consent_available,
                      total=total, unfilteredTotal=unfiltered, limit=limit, offset=offset)
    db.commit()
    return result


def detail(db, actor, record_id):
    current = actor_scope(db, actor)
    found = scoped_row(db, current, record_id=record_id)
    if not found:
        fail()
    with encrypted.crypto_scope(db) as keys:
        result = record(db, *found, keys)
    db.commit()
    return result


def delete(db, actor, record_id):
    from app.db.spotlight_revision_models import TestimonialDeletion as Deletion
    from app.services import spotlight_capability as capability
    current = actor_scope(db, actor)
    capability.require_deletions(db)
    found = scoped_row(db, current, record_id=record_id)
    if not found:
        fail()
    row, patient = found
    patient_scope(db, current, patient.id)
    if db.get(Deletion, row.id, with_for_update=True) is not None:
        fail()
    db.add(Deletion(testimonial_id=row.id, deleted_by=current.user.id, doctor_id=current.doctor.id))
    db.flush()
    db.commit()
    return dict(id=row.id, deleted=True)


def request_lock(db, current, request_id):
    # Same lock for original, explicit retry and reconciliation, across processes.
    db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:scope,0))"),
               dict(scope=f"doctor-spotlight:{current.user.id}:{request_id}"))


def recover(db, actor, request_id):
    current = actor_scope(db, actor)
    request_lock(db, current, request_id)
    found = scoped_row(db, current, request_id=request_id)
    # Absence is intentionally nonterminal: a delayed original may still arrive.
    with encrypted.crypto_scope(db) as keys:
        result = dict(state="saved" if found else "absent", item=record(db, *found, keys, original=True) if found else None)
    db.commit()
    return result


def create(db, actor, body):
    current = actor_scope(db, actor)
    from app.services import spotlight_capability as capability
    consent_available = capability.available(db)
    revision_available = capability.revisions_available(db)
    if body.templateId and not consent_available:
        capability.require(db)
    request_lock(db, current, body.requestId)
    supplied = body.model_dump(mode="json")
    existing = db.scalar(select(Testimonial).where(
        Testimonial.creator_id == current.user.id, Testimonial.request_id == body.requestId))
    with encrypted.crypto_scope(db) as keys:
        if existing:
            from app.db.spotlight_revision_models import TestimonialDeletion as Deletion
            if capability.deletions_available(db) and db.get(Deletion, existing.id) is not None:
                fail()
            patient = patient_scope(db, current, existing.patient_id)
            if existing.doctor_id != current.doctor.id:
                fail()
            historical = unseal(keys, existing.id, existing.payload_ciphertext)["request"]
            # The additive optional field never changes historical retry identity.
            historical.setdefault("templateId", None)
            if historical != supplied:
                fail("This submission identity already belongs to a different unchanged request.", 409, "spotlight_request_conflict")
            result = record(db, existing, patient, keys, original=True, consent_available=consent_available,
                            revision_available=revision_available)
            db.commit()
            return result
        patient = patient_scope(db, current, body.patientId)
        category = db.scalar(select(Category).where(Category.id == body.categoryId,
            Category.deleted_at.is_(None), category_choice()).with_for_update())
        if not category:
            fail("Select an available saved Allergen Category.", 409, "spotlight_category")
        if body.date > utcnow().astimezone(IST).date():
            fail("Testimonial date cannot be in the future.", 422, "spotlight_date")
        ids = [i for i in (body.beforeImageId, body.afterImageId) if i is not None]
        if len(set(ids)) != len(ids):
            fail("Before and After must use separately uploaded images.", 422, "spotlight_image")
        images = list(db.scalars(select(Image).where(Image.id.in_(ids)).order_by(Image.id).with_for_update())) if ids else []
        from app.db.spotlight_revision_models import TestimonialRevision as Revision
        revision_media = db.scalar(select(Revision.id).where(
            Revision.before_image_id.in_(ids) | Revision.after_image_id.in_(ids)).limit(1)) if ids and revision_available else None
        if len(images) != len(ids) or any(i.creator_id != current.user.id or i.doctor_id != current.doctor.id
                or i.patient_id != patient.id or i.testimonial_id is not None or i.state != "verified"
                or i.scanner_status != "clean" or not i.checksum or i.size <= 0 for i in images) or revision_media:
            fail("Images must be your verified, clean, unattached uploads for this patient.", 409, "spotlight_image")
        identity = uuid.uuid4()
        row = Testimonial(id=identity, request_id=body.requestId, creator_id=current.user.id,
            doctor_id=current.doctor.id, patient_id=patient.id, category_id=category.id,
            dosage=body.dosage, outcome=body.outcome, date=body.date, rating=body.rating,
            payload_ciphertext=seal(keys, identity, dict(request=supplied, categoryName=category.name)))
        db.add(row)
        db.flush()
        for image in images:
            image.testimonial_id = row.id
            image.slot = "before" if image.id == body.beforeImageId else "after"
        db.flush()
        if body.templateId:
            from app.services.spotlight_presentations import choose
            from app.services.spotlight_revisions import current as versioned
            choose(db, versioned(db, row, revision_available=revision_available), patient, current.doctor, body.templateId, keys)
        result = record(db, row, patient, keys, consent_available=consent_available,
                        revision_available=revision_available)
        db.commit()
        return result


def patients(db, actor, query, limit, cursor):
    current = actor_scope(db, actor)
    statement = select(Patient.id, Patient.code, Patient.name_ciphertext, Patient.created_at).where(
        Patient.doctorId == current.doctor.id, Patient.deleted_at.is_(None))
    if cursor:
        statement = statement.where(Patient.id > cursor)
    candidates = db.execute(statement.order_by(Patient.id).limit(501)).all()
    items, last, scanned = [], None, 0
    with encrypted.crypto_scope(db) as keys:
        for row in candidates[:500]:
            scanned += 1
            last = row.id
            name = keys.decrypt("patient_directory", row.id, "name", row.name_ciphertext)
            if encrypted.match(query, name, row.code):
                items.append(dict(id=row.id, code=row.code, name=name, registeredAt=registration(row)))
            if len(items) == limit:
                break
    result = dict(items=items, nextCursor=str(last) if last and scanned < len(candidates) else None,
                  partial=True, scanned=scanned)
    db.commit()
    return result


def categories(db, actor, query, limit, cursor):
    actor_scope(db, actor)
    statement = select(Category.id, Category.name).where(Category.deleted_at.is_(None), category_choice())
    if cursor:
        statement = statement.where(Category.id > cursor)
    if query.strip():
        statement = statement.where(func.strpos(func.lower(Category.name), query.strip().lower()) > 0)
    rows = db.execute(statement.order_by(Category.id).limit(limit + 1)).all()
    result = dict(items=[dict(id=r.id, name=r.name) for r in rows[:limit]],
                  nextCursor=rows[limit - 1].id if len(rows) > limit else None)
    db.commit()
    return result
