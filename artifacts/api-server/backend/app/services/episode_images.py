"""Episode-specific custody. Only bound, verified photos have a read route."""
import hashlib
import uuid
from sqlalchemy import select
from app.db.episode_models import EpisodeImage as Image, DoctorEpisode as Episode
from app.services import episodes as service
from app.services.files import quota
from app.services.storage import get_storage
from app.services.verification import verify

MAX_BYTES = 5 * 1024 * 1024
MEDIA = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}


def reserve(db, actor, patient_id, media):
    current = service.actor_scope(db, actor)
    service.patient_scope(db, current, patient_id)
    if media not in MEDIA:
        service.fail("Choose a JPEG, PNG or WebP image.", 415, "episode_media")
    identity = uuid.uuid4()
    key = f"episodes/{current.doctor.id}/images/{identity}.{MEDIA[media]}"
    db.add(Image(id=identity, creator_id=current.user.id, doctor_id=current.doctor.id,
        patient_id=patient_id, content_type=media, object_key=key,
        state="uploading", scanner_status="pending", size=0))
    db.commit()
    return identity, key


def finish(db, actor, identity, state, scanner, verified=None):
    def work():
        current = service.actor_scope(db, actor)
        row = db.scalar(select(Image).where(Image.id == identity, Image.creator_id == current.user.id,
            Image.doctor_id == current.doctor.id).with_for_update())
        if not row:
            service.fail()
        service.patient_scope(db, current, row.patient_id)
        if row.state != "uploading" or row.episode_id is not None:
            service.fail("Upload state changed. Select the photo again.", 409, "episode_image")
        row.state, row.scanner_status = state, scanner
        if verified:
            row.size, row.checksum = verified.size, verified.checksum
        db.commit()
        return dict(id=identity, state=state, scannerStatus=scanner)
    return service.transaction(db, work)


def upload(db, actor, patient_id, stream, media, settings):
    quota(db, actor, settings)
    identity, key = service.transaction(db, lambda: reserve(db, actor, patient_id, media))
    limited = settings.model_copy(update={"max_upload_bytes": min(settings.max_upload_bytes, MAX_BYTES)})
    try:
        verified = verify(stream, f"image.{MEDIA[media]}", media, limited)
    except (ValueError, OSError, TypeError):
        finish(db, actor, identity, "rejected", "error")
        service.fail("Photo content or size could not be verified.", 415, "episode_media")
    if verified.scanner_status != "clean":
        finish(db, actor, identity, "rejected" if verified.scanner_status == "infected" else "quarantined",
               verified.scanner_status)
        service.fail("A clean malware scan is required. The photo was not attached.",
                     415 if verified.scanner_status == "infected" else 503, "episode_scanner")
    try:
        meta = get_storage(limited).put(key, stream, media)
        if (meta.size, meta.checksum, meta.content_type) != (verified.size, verified.checksum, media):
            raise ValueError()
    except Exception:
        finish(db, actor, identity, "quarantined", "error")
        service.fail("Private image storage is unavailable. Retry explicitly.", 503, "episode_storage")
    return finish(db, actor, identity, "verified", "clean", verified)


def image_scope(db, actor, episode_id, image_id):
    current = service.actor_scope(db, actor)
    episode = db.scalar(select(Episode).where(Episode.id == episode_id,
        Episode.creator_id == current.user.id, Episode.doctor_id == current.doctor.id))
    if not episode:
        service.fail()
    service.patient_scope(db, current, episode.patient_id)
    image = db.scalar(select(Image).where(Image.id == image_id, Image.episode_id == episode.id,
        Image.patient_id == episode.patient_id, Image.creator_id == current.user.id,
        Image.doctor_id == current.doctor.id, Image.state == "verified", Image.scanner_status == "clean"))
    if not image:
        service.fail()
    return image


def read(db, actor, episode_id, image_id, settings):
    quota(db, actor, settings)
    def metadata():
        row = image_scope(db, actor, episode_id, image_id)
        result = row.object_key, row.content_type, row.size, row.checksum
        db.commit()
        return result
    key, media, size, checksum = service.transaction(db, metadata)
    try:
        with get_storage(settings).get(key) as source:
            data = source.read(MAX_BYTES + 1)
        if not 0 < size <= MAX_BYTES or len(data) != size or hashlib.sha256(data).hexdigest() != checksum:
            raise ValueError()
    except Exception:
        service.fail("Private photo is unavailable. Retry explicitly.", 503, "episode_storage")
    # Recheck current assignment after slow storage I/O.
    service.transaction(db, metadata)
    return data, media
