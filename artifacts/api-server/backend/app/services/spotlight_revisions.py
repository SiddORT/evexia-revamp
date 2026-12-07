"""Current-version resolution without changing the original creation receipt."""
import uuid
from types import SimpleNamespace
from sqlalchemy import select
from app.db.spotlight_models import SpotlightImage as Image
from app.db.spotlight_revision_models import TestimonialRevision as Revision, TestimonialEditReceipt as Receipt
from app.db.spotlight_consent_models import Presentation, Disclosure, ConsentEvent
from app.services import spotlight as service, directory_runtime as encrypted
from app.services.spotlight_crypto import seal, unseal


def current(db, original, revision=None, *, original_only=False, revision_available=None):
    from app.services import spotlight_capability as capability
    if revision_available is None:
        revision_available = capability.revisions_available(db)
    revision = None if original_only or not revision_available else revision or db.scalar(
        select(Revision).where(Revision.testimonial_id == original.id).order_by(Revision.version.desc()).limit(1))
    values = {column.name: getattr(original, column.name) for column in original.__table__.columns}
    values.update(version=0, revision_id=None, original=original)
    if revision:
        for key in ("category_id", "dosage", "outcome", "date", "rating", "payload_ciphertext"):
            values[key] = getattr(revision, key)
        values.update(version=revision.version, revision_id=revision.id, revision=revision)
    return SimpleNamespace(**values)


def receipt_result(db, keys, receipt):
    from app.services.doctor_downloads import counts
    saved = unseal(keys, receipt.id, receipt.payload_ciphertext, purpose="edit-receipt")
    from app.services.spotlight_capability import require_revisions
    require_revisions(db)
    # These describe today's persistence, not an inferred historical decision.
    saved["result"]["consentAvailable"] = True
    saved["result"]["editingAvailable"] = True
    # Authored receipt stays frozen; the public counter is always lifetime evidence.
    saved["result"]["downloads"] = counts(db, [receipt.testimonial_id]).get(receipt.testimonial_id, 0)
    return saved


def payload(keys, row):
    return unseal(keys, row.revision_id or row.id, row.payload_ciphertext,
                  purpose="revision" if row.revision_id else "testimonial")


def image_ids(db, row):
    ids = (row.revision.before_image_id, row.revision.after_image_id) if row.revision_id else None
    images = list(db.scalars(select(Image).where(
        Image.id.in_([i for i in ids if i]) if ids is not None else Image.testimonial_id == row.id,
        Image.creator_id == row.creator_id, Image.doctor_id == row.doctor_id,
        Image.patient_id == row.patient_id, Image.state == "verified", Image.scanner_status == "clean")))
    if ids is not None:
        verified = {i.id for i in images}
        return tuple(i if i in verified else None for i in ids)
    return tuple(next((i.id for i in images if i.slot == slot), None) for slot in ("before", "after"))


def disclosure_hash(db, testimonial_id, *, consent_available=None):
    from app.services.spotlight_capability import available
    if consent_available is None:
        consent_available = available(db)
    if not consent_available:
        return None
    pointer = db.get(Presentation, testimonial_id)
    return db.get(Disclosure, pointer.disclosure_id).digest if pointer else None


def stale(db, row, version, disclosure):
    if row.version != version or disclosure_hash(db, row.id) != disclosure:
        service.fail("This testimonial or its design changed. Your draft is kept. Cancel and reopen the latest saved entry before editing again.",
                     409, "spotlight_stale")


def recover(db, actor, testimonial_id, request_id):
    current_actor = service.actor_scope(db, actor)
    from app.services.spotlight_capability import require_revisions
    require_revisions(db)
    service.request_lock(db, current_actor, request_id)
    found = service.scoped_row(db, current_actor, record_id=testimonial_id)
    if not found:
        service.fail()
    receipt = db.scalar(select(Receipt).where(Receipt.testimonial_id == testimonial_id, Receipt.request_id == request_id))
    with encrypted.crypto_scope(db) as keys:
        item = receipt_result(db, keys, receipt)["result"] if receipt else None
    db.commit()
    return dict(state="saved" if receipt else "absent", item=item)


def edit(db, actor, testimonial_id, body):
    from app.db.product_category_models import ProductCategory as Category
    from app.services.allergen_choices import category_choice
    from app.services.spotlight_presentations import choose
    from app.core.security import utcnow
    current_actor = service.actor_scope(db, actor)
    from app.services.spotlight_capability import require_revisions
    require_revisions(db)
    service.request_lock(db, current_actor, body.requestId)
    found = service.scoped_row(db, current_actor, record_id=testimonial_id)
    if not found:
        service.fail()
    original, patient = found
    service.patient_scope(db, current_actor, patient.id)
    supplied = body.model_dump(mode="json")
    with encrypted.crypto_scope(db) as keys:
        receipt = db.scalar(select(Receipt).where(Receipt.testimonial_id == original.id, Receipt.request_id == body.requestId))
        if receipt:
            saved = receipt_result(db, keys, receipt)
            if saved["request"] != supplied:
                service.fail("Edit retry identity belongs to different content.", 409, "spotlight_request_conflict")
            db.commit()
            return saved["result"]
        row = current(db, original)
        stale(db, row, body.expectedVersion, body.expectedDisclosureHash)
        if body.patientId != row.patient_id:
            service.fail("The original Patient cannot be changed.", 422, "spotlight_patient")
        old = payload(keys, row)
        before, after = image_ids(db, row)
        authored = {k: v for k, v in supplied.items() if k not in ("requestId", "expectedVersion", "expectedDisclosureHash")}
        previous = {k: old["request"].get(k) for k in authored}
        previous.update(beforeImageId=str(before) if before else None, afterImageId=str(after) if after else None,
                        templateId=service.record(db, original, patient, keys)["templateId"])
        if authored != previous:
            if body.date > utcnow().astimezone(service.IST).date():
                service.fail("Testimonial date cannot be in the future.", 422, "spotlight_date")
            category_name = old["categoryName"]
            if body.categoryId != row.category_id:
                category = db.scalar(select(Category).where(Category.id == body.categoryId,
                    Category.deleted_at.is_(None), category_choice()).with_for_update())
                if not category:
                    service.fail("Select an available saved Allergen Category.", 409, "spotlight_category")
                category_name = category.name
            ids = [i for i in (body.beforeImageId, body.afterImageId) if i]
            if len(ids) != len(set(ids)):
                service.fail("Use separate Before and After photos.", 422, "spotlight_image")
            allowed_old = {i for i in (before, after) if i}
            for identity in ids:
                image = db.get(Image, identity, with_for_update=True)
                used = db.scalar(select(Revision.id).where(
                    (Revision.before_image_id == identity) | (Revision.after_image_id == identity)).limit(1))
                if not image or image.creator_id != current_actor.user.id or image.doctor_id != row.doctor_id \
                        or image.patient_id != row.patient_id or image.state != "verified" or image.scanner_status != "clean" \
                        or not image.checksum or image.size <= 0 \
                        or (identity not in allowed_old and (image.testimonial_id is not None or used)):
                    service.fail("Choose your verified, unused upload for this Patient.", 409, "spotlight_image")
            identity = uuid.uuid4()
            revision = Revision(id=identity, testimonial_id=row.id, version=row.version + 1,
                category_id=body.categoryId, dosage=body.dosage, outcome=body.outcome, date=body.date, rating=body.rating,
                before_image_id=body.beforeImageId, after_image_id=body.afterImageId,
                payload_ciphertext=seal(keys, identity, dict(request=authored, categoryName=category_name), purpose="revision"))
            db.add(revision)
            db.flush()
            row = current(db, original, revision)
            # A changed disclosure gets a new identity even if an older version
            # once contained the same text. Metadata-only edits retain the pointer.
            if body.templateId:
                choose(db, row, patient, current_actor.doctor, body.templateId, keys, preserve_names=True)
            else:
                pointer = db.get(Presentation, row.id, with_for_update=True)
                if pointer:
                    db.delete(pointer)  # Projection only; all disclosures/decisions remain.
            db.add(ConsentEvent(testimonial_id=row.id, kind="content_edited",
                detail=f"Authored revision {row.version} saved. Historical decisions apply only to their original disclosures."))
            db.flush()
        result = service.record(db, original, patient, keys)
        receipt_id = uuid.uuid4()
        # JSON-safe immutable result permits reconciliation after another edit.
        from app.schemas.spotlight import SpotlightRecord
        result = SpotlightRecord(**result).model_dump(mode="json")
        db.add(Receipt(id=receipt_id, testimonial_id=row.id, request_id=body.requestId,
            payload_ciphertext=seal(keys, receipt_id, dict(request=supplied, result=result), purpose="edit-receipt")))
        db.commit()
        return result
