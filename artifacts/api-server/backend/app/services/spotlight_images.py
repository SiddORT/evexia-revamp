"""Private image reservations using the existing storage, parser and scan lifecycle.

No generic file grants: unattached upload IDs have no read route.
"""
import hashlib
import uuid
from sqlalchemy import select
from app.db.spotlight_models import SpotlightImage as Image
from app.services import spotlight as service
from app.services.storage import get_storage
from app.services.verification import verify
from app.services.files import quota

MAX_BYTES = 5 * 1024 * 1024
MEDIA = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}


def reserve(db, actor, patient_id, media, settings):
    current = service.actor_scope(db, actor)
    service.patient_scope(db, current, patient_id)
    if media not in MEDIA:
        service.fail("Choose a JPEG, PNG or WebP image, up to 5 MiB.", 415, "spotlight_media")
    identity = uuid.uuid4()
    row = Image(id=identity, creator_id=current.user.id, doctor_id=current.doctor.id,
        patient_id=patient_id, content_type=media,
        object_key=f"spotlight/{current.doctor.id}/images/{identity}.{MEDIA[media]}",
        state="uploading", scanner_status="pending", size=0)
    db.add(row)
    db.commit()  # Durable custody before slow byte I/O; abandoned rows never readable.
    return row.id, row.object_key


def upload(db, actor, patient_id, stream, media, settings):
    quota(db, actor, settings)
    identity, key = service.transaction(db, lambda: reserve(db, actor, patient_id, media, settings))
    limited = settings.model_copy(update={"max_upload_bytes": min(settings.max_upload_bytes, MAX_BYTES)})
    try:
        verified = verify(stream, f"image.{MEDIA[media]}", media, limited)
    except (ValueError, OSError, TypeError):
        finish(db, actor, identity, state="rejected", scanner="error")
        service.fail("Image content or size could not be verified. Choose a valid image up to 5 MiB.", 415, "spotlight_media")
    # Quarantined and infected bytes need not be retained: reservation preserves outcome.
    if verified.scanner_status != "clean":
        finish(db, actor, identity, state="rejected" if verified.scanner_status == "infected" else "quarantined",
               scanner=verified.scanner_status)
        service.fail("A clean malware scan is required. Scanning is unavailable or rejected this image; it was not attached.",
                     503 if verified.scanner_status != "infected" else 415, "spotlight_scanner")
    try:
        storage = get_storage(limited)
        meta = storage.put(key, stream, media)
        if (meta.size, meta.checksum, meta.content_type) != (verified.size, verified.checksum, media):
            raise ValueError()
    except Exception:
        finish(db, actor, identity, state="quarantined", scanner="error")
        service.fail("Private image storage is unavailable. The image was not attached.", 503, "spotlight_storage")
    return finish(db, actor, identity, state="verified", scanner="clean", verified=verified)


def finish(db, actor, identity, *, state, scanner, verified=None):
    def work():
        current = service.actor_scope(db, actor)
        row = db.scalar(select(Image).where(Image.id == identity, Image.creator_id == current.user.id,
            Image.doctor_id == current.doctor.id).with_for_update())
        if not row:
            service.fail()
        service.patient_scope(db, current, row.patient_id)
        if row.state != "uploading" or row.testimonial_id is not None:
            service.fail("Upload state changed; select the image again.", 409, "spotlight_image")
        row.state, row.scanner_status = state, scanner
        if verified:
            row.size, row.checksum = verified.size, verified.checksum
        db.commit()
        return dict(id=identity, state=state, scannerStatus=scanner)
    return service.transaction(db, work)


def image_scope(db, actor, testimonial_id, image_id):
    from app.db.spotlight_revision_models import TestimonialRevision as Revision
    from app.services.spotlight_capability import revisions_available
    current = service.actor_scope(db, actor)
    testimonial = service.scoped_row(db, current, record_id=testimonial_id)
    if not testimonial:
        service.fail()
    attached = Image.testimonial_id == testimonial_id
    if revisions_available(db):
        historical = select(Revision.id).where(Revision.testimonial_id == testimonial_id,
            (Revision.before_image_id == image_id) | (Revision.after_image_id == image_id)).exists()
        attached = attached | historical
    image = db.scalar(select(Image).where(Image.id == image_id,
        attached,
        Image.patient_id == testimonial[0].patient_id,
        Image.creator_id == current.user.id, Image.doctor_id == current.doctor.id,
        Image.state == "verified", Image.scanner_status == "clean"))
    if not image:
        service.fail()
    service.patient_scope(db, current, image.patient_id)
    return image


def read(db, actor, testimonial_id, image_id, settings):
    quota(db, actor, settings)
    def metadata():
        row = image_scope(db, actor, testimonial_id, image_id)
        result = row.object_key, row.content_type, row.size, row.checksum
        db.commit()
        return result
    key, media, size, checksum = service.transaction(db, metadata)
    try:
        storage = get_storage(settings)
        with storage.get(key) as source:
            data = source.read(MAX_BYTES + 1)
        if len(data) != size or not 0 < size <= MAX_BYTES or hashlib.sha256(data).hexdigest() != checksum:
            raise ValueError()
    except Exception:
        service.fail("Private image is unavailable. Retry explicitly.", 503, "spotlight_storage")
    # Revalidate after storage I/O, not just before it; never serve a stale grant.
    service.transaction(db, metadata)
    return data, media
