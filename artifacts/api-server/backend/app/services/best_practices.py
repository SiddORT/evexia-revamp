"""Private, revision-bound Best Practices content and Doctor progress."""
import hashlib
import io
import re
import uuid
from urllib.parse import parse_qs, urlparse

from fastapi import HTTPException
from sqlalchemy import select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.security import utcnow
from app.db.doctor_models import DoctorAccount, DoctorDirectory
from app.db.episode_models import (
    BestPracticeAttachment as Attachment,
    BestPracticeAudience as Audience,
    BestPracticeItem as Item,
    BestPracticeProgress as Progress,
    BestPracticeRevision as Revision,
)
from app.db.models import User
from app.schemas.best_practices import BestPracticeSave
from app.services.auth import revalidate_identity
from app.services.capability_policy import authorize
from app.services.file_policy import FileError
from app.services.record_updates import actor_labels
from app.services.storage import get_storage
from app.services.verification import validated_extension, verify

MAX_BYTES = 100 * 1024 * 1024
MEDIA_EXTENSIONS = {
    "application/pdf": "pdf",
    "video/mp4": "mp4",
    "video/webm": "webm",
}


def fail(message="Best Practices item is unavailable.", status=404, code="best_practices_unavailable"):
    raise FileError(status, code, message)


def transaction(db: Session, work):
    try:
        return work()
    except SQLAlchemyError:
        db.rollback()
        fail("Best Practices is unavailable. Saved content has not been assumed.", 503, "best_practices_storage")
    except Exception:
        db.rollback()
        raise


def admin_scope(db, actor):
    return authorize(db, actor, "best_practices", "manage", error=lambda *_: HTTPException(403, "Access denied"))


def doctor_scope(db, actor):
    current = revalidate_identity(db, actor, lock=True)
    if current.role != "doctor" or current.doctor is None:
        fail("Best Practices requires your active Doctor identity.", 403)
    account = db.scalar(select(DoctorAccount).where(
        DoctorAccount.doctor_id == current.doctor.id, DoctorAccount.user_id == current.user.id))
    doctor = db.scalar(select(DoctorDirectory).where(
        DoctorDirectory.id == current.doctor.id, DoctorDirectory.status == "active",
        DoctorDirectory.deleted_at.is_(None)))
    if not account or not doctor:
        fail("Best Practices requires your active saved Doctor identity.", 403)
    return current, doctor


def eligible_doctors(db):
    return list(db.execute(
        select(DoctorDirectory, DoctorAccount.user_id)
        .join(DoctorAccount, DoctorAccount.doctor_id == DoctorDirectory.id)
        .join(User, User.id == DoctorAccount.user_id)
        .where(DoctorDirectory.status == "active", DoctorDirectory.deleted_at.is_(None), User.is_active.is_(True))
        .order_by(DoctorDirectory.doctorNumber, DoctorDirectory.id)
    ).all())


def _url_values(value):
    try:
        parsed = urlparse(value)
        if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
            raise ValueError()
        if parsed.port not in (None, 443):
            raise ValueError()
    except (TypeError, ValueError):
        fail("Enter a valid HTTPS video URL.", 422, "best_practices_url")
    host = parsed.hostname.lower().rstrip(".")
    embed = None
    if host in {"youtube.com", "www.youtube.com", "m.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com", "youtu.be"}:
        video_id = parsed.path.strip("/").split("/")[0] if host == "youtu.be" else parse_qs(parsed.query).get("v", [""])[0]
        if parsed.path.startswith(("/embed/", "/shorts/")):
            video_id = parsed.path.split("/")[2] if len(parsed.path.split("/")) > 2 else ""
        if re.fullmatch(r"[A-Za-z0-9_-]{11}", video_id):
            embed = f"https://www.youtube-nocookie.com/embed/{video_id}"
    elif host in {"vimeo.com", "www.vimeo.com", "player.vimeo.com"}:
        match = re.fullmatch(r"/(?:video/)?([1-9][0-9]{4,})/?", parsed.path)
        if match:
            embed = f"https://player.vimeo.com/video/{match.group(1)}"
    return value, embed


def _file_for(db, body, item_id, actor):
    if body.kind not in ("pdf", "video_upload"):
        if body.attachmentId:
            fail("Only uploaded PDF and video items accept an attachment.")
        return None
    asset = db.scalar(select(Attachment).where(Attachment.id == body.attachmentId).with_for_update())
    expected = "application/pdf" if body.kind == "pdf" else None
    if (not asset or asset.state != "verified" or asset.scanner_status != "clean"
            or (expected and asset.content_type != expected)
            or (body.kind == "video_upload" and asset.content_type not in ("video/mp4", "video/webm"))
            or asset.item_id not in (None, item_id)):
        fail("Choose a verified private upload that is not attached to another item.", 422, "best_practices_file")
    if asset.item_id is None:
        asset.item_id = item_id
    return asset


def _revision_view(db, revision, item, *, status=None, include_targets=False):
    asset = db.get(Attachment, revision.attachment_id) if revision.attachment_id else None
    embed = _url_values(revision.video_url)[1] if revision.video_url else None
    targets = [] if not include_targets or revision.audience_all else [
        {"id": str(doctor.id), "name": doctor.name, "doctorNumber": doctor.doctorNumber}
        for doctor in db.scalars(
            select(DoctorDirectory).join(Audience, Audience.doctor_id == DoctorDirectory.id)
            .where(Audience.revision_id == revision.id)
            .order_by(DoctorDirectory.doctorNumber, DoctorDirectory.id)
        )
    ]
    return {
        "id": str(item.id), "revisionId": str(revision.id), "revision": revision.number,
        "kind": revision.kind, "title": revision.title, "body": revision.body,
        "videoUrl": revision.video_url, "embedUrl": embed,
        "attachmentId": str(asset.id) if asset else None,
        "attachmentName": asset.display_name if asset else None,
        "contentType": asset.content_type if asset else None,
        "state": status or item.state, "version": item.version,
        "audienceAll": revision.audience_all,
        "doctorIds": [doctor["id"] for doctor in targets],
        "doctorTargets": targets,
        "createdAt": revision.created_at,
        "updatedAt": item.updated_at,
    }


def _eligible_target(db, doctor_ids):
    rows = eligible_doctors(db)
    allowed_ids = {doctor.id for doctor, _user_id in rows}
    if len(set(doctor_ids)) != len(doctor_ids) or not set(doctor_ids) <= allowed_ids:
        fail("Choose current, active Doctors with signed-in accounts.", 422, "best_practices_audience")
    return rows


def save(db, actor, body: BestPracticeSave, item_id=None):
    current = admin_scope(db, actor)
    item = None
    previous_revision = None
    if item_id:
        item = db.scalar(select(Item).where(Item.id == item_id).with_for_update())
        if not item or item.state == "archived":
            fail()
        if body.expectedVersion != item.version:
            fail("This item changed. Reload it before saving.", 409, "best_practices_stale")
        previous_revision = db.get(Revision, item.current_revision_id)
    elif body.expectedVersion is not None:
        fail("This item does not exist.", 404)
    else:
        item = Item(current_revision_id=uuid.uuid4(), state="draft", version=1,
                    created_by=current.user.id, updated_by=current.user.id)
        db.add(item)
        db.flush()

    if body.kind == "video_link":
        video_url, _embed = _url_values(body.videoUrl)
    else:
        video_url = None
    if not body.audienceAll:
        _eligible_target(db, body.doctorIds)
    asset = _file_for(db, body, item.id, current)
    number = (previous_revision.number + 1) if previous_revision else 1
    revision = Revision(
        id=uuid.uuid4(), item_id=item.id, number=number, kind=body.kind, title=body.title,
        body=body.body, video_url=video_url, attachment_id=asset.id if asset else None,
        audience_all=body.audienceAll, published=body.publish, created_by=current.user.id,
    )
    db.add(revision)
    if not body.audienceAll:
        db.add_all(Audience(revision_id=revision.id, doctor_id=doctor_id) for doctor_id in body.doctorIds)
    item.current_revision_id = revision.id
    item.state = "published" if body.publish else "draft"
    item.version += 1 if previous_revision else 0
    item.updated_by = current.user.id
    db.commit()
    db.refresh(item)
    return _revision_view(db, revision, item)


def listing_admin(db, actor):
    admin_scope(db, actor)
    rows = db.scalars(select(Item).order_by(Item.updated_at.desc(), Item.id)).all()
    items = []
    for item in rows:
        revision = db.get(Revision, item.current_revision_id)
        if revision:
            items.append(_revision_view(db, revision, item, include_targets=True))
    db.commit()
    return {"items": items, "total": len(items)}


def history(db, actor, item_id):
    """Read-only: never moves the current revision or touches Doctor progress."""
    admin_scope(db, actor)
    # A shared lock keeps the current marker consistent with a concurrent save.
    item = db.scalar(select(Item).where(Item.id == item_id).with_for_update(read=True))
    if not item:
        fail()
    revisions = db.scalars(
        select(Revision).where(Revision.item_id == item.id).order_by(Revision.number.desc())).all()
    authors = actor_labels(db, {revision.created_by for revision in revisions})
    items = []
    for revision in revisions:
        current = revision.id == item.current_revision_id
        # Only the current revision has a live state. Earlier ones report how they
        # were saved; revisions saved before that was recorded stay unknown.
        if current:
            state = item.state
        elif revision.published is None:
            state = None
        else:
            state = "published" if revision.published else "draft"
        data = _revision_view(db, revision, item, include_targets=True)
        del data["version"], data["updatedAt"]
        data.update(state=state, current=current, author=authors.get(revision.created_by))
        items.append(data)
    db.commit()
    return {"itemId": str(item.id), "items": items, "total": len(items)}


def archive(db, actor, item_id, expected_version):
    current = admin_scope(db, actor)
    item = db.scalar(select(Item).where(Item.id == item_id).with_for_update())
    if not item:
        fail()
    if item.version != expected_version:
        fail("This item changed. Reload it before archiving.", 409, "best_practices_stale")
    if item.state != "archived":
        item.state = "archived"
        item.version += 1
        item.updated_by = current.user.id
        db.commit()
    return {"id": str(item.id), "state": item.state, "version": item.version}


def activity(db, actor, item_id):
    admin_scope(db, actor)
    item = db.get(Item, item_id)
    revision = db.get(Revision, item.current_revision_id) if item else None
    if not item or not revision or item.state != "published":
        fail()
    if revision.audience_all:
        targets = [(doctor, user_id) for doctor, user_id in eligible_doctors(db)]
    else:
        targets = list(db.execute(
            select(DoctorDirectory, DoctorAccount.user_id)
            .join(Audience, Audience.doctor_id == DoctorDirectory.id)
            .join(DoctorAccount, DoctorAccount.doctor_id == DoctorDirectory.id)
            .where(Audience.revision_id == revision.id)
            .order_by(DoctorDirectory.doctorNumber, DoctorDirectory.id)
        ).all())
    progress = {row.doctor_id: row for row in db.scalars(
        select(Progress).where(Progress.revision_id == revision.id))}
    result = []
    for doctor, user_id in targets:
        row = progress.get(doctor.id)
        result.append({
            "doctorId": str(doctor.id), "doctorNumber": doctor.doctorNumber,
            "doctorName": doctor.name, "status": "complete" if row and row.completed_at else "opened" if row and row.opened_at else "not_opened",
            "openedAt": row.opened_at if row else None, "completedAt": row.completed_at if row else None,
        })
    db.commit()
    return {"itemId": str(item.id), "revisionId": str(revision.id), "items": result, "total": len(result)}


def listing_doctor(db, actor):
    current, doctor = doctor_scope(db, actor)
    rows = db.execute(
        select(Item, Revision, Progress)
        .join(Revision, Revision.id == Item.current_revision_id)
        .outerjoin(Progress, (Progress.revision_id == Revision.id) & (Progress.doctor_id == doctor.id))
        .where(Item.state == "published", (Revision.audience_all.is_(True)) |
               Revision.id.in_(select(Audience.revision_id).where(Audience.doctor_id == doctor.id)))
        .order_by(Item.updated_at.desc(), Item.id)
    ).all()
    items = []
    for item, revision, progress in rows:
        data = _revision_view(db, revision, item, status=item.state)
        data["status"] = "complete" if progress and progress.completed_at else "opened" if progress and progress.opened_at else "not_opened"
        data["openedAt"] = progress.opened_at if progress else None
        data["completedAt"] = progress.completed_at if progress else None
        items.append(data)
    db.commit()
    return {"items": items, "total": len(items)}


def _authorized_revision(db, actor, revision_id):
    current, doctor = doctor_scope(db, actor)
    row = db.scalar(select(Revision).join(Item, Item.id == Revision.item_id).where(
        Revision.id == revision_id, Item.current_revision_id == Revision.id, Item.state == "published",
        (Revision.audience_all.is_(True)) |
        Revision.id.in_(select(Audience.revision_id).where(Audience.doctor_id == doctor.id)),
    ))
    if not row:
        fail()
    return current, doctor, row


def progress(db, actor, revision_id, complete=False):
    current, doctor, revision = _authorized_revision(db, actor, revision_id)
    db.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:scope,0))"),
        {"scope": f"best-practices-progress:{revision.id}:{doctor.id}"},
    )
    row = db.scalar(select(Progress).where(
        Progress.revision_id == revision.id, Progress.doctor_id == doctor.id).with_for_update())
    now = utcnow()
    if row is None:
        row = Progress(revision_id=revision.id, doctor_id=doctor.id, user_id=current.user.id,
                       opened_at=now, completed_at=now if complete else None)
        db.add(row)
    else:
        if row.opened_at is None:
            row.opened_at = now
        if complete and row.completed_at is None:
            row.completed_at = now
    db.commit()
    return {"revisionId": str(revision.id), "status": "complete" if row.completed_at else "opened",
            "openedAt": row.opened_at, "completedAt": row.completed_at}


def upload(db, actor, stream, filename, content_type, settings):
    current = admin_scope(db, actor)
    db.commit()
    if content_type not in MEDIA_EXTENSIONS:
        fail("Choose a PDF, MP4 or WebM file.", 415, "best_practices_media")
    try:
        extension = validated_extension(filename)
        if MEDIA_EXTENSIONS[content_type] != extension:
            raise ValueError()
        limited = settings.model_copy(update={"max_upload_bytes": min(settings.max_upload_bytes, MAX_BYTES)})
        verified = verify(stream, filename, content_type, limited)
    except (ValueError, OSError, TypeError):
        fail("File content or size could not be verified.", 415, "best_practices_media")
    if verified.scanner_status != "clean":
        fail("A clean malware scan is required. The file was not attached.", 503 if verified.scanner_status != "infected" else 415,
             "best_practices_scanner")
    attachment_id = uuid.uuid4()
    key = f"best-practices/{attachment_id}.{verified.extension}"
    storage = get_storage(limited)
    try:
        metadata = storage.put(key, stream, verified.content_type)
        if (metadata.content_type, metadata.size, metadata.checksum) != (verified.content_type, verified.size, verified.checksum):
            raise ValueError()
        if storage.head(key) != metadata:
            raise ValueError()
    except Exception:
        try:
            storage.delete(key)
        except Exception:
            pass
        fail("Private file storage is unavailable. No file was attached.", 503, "best_practices_storage")
    try:
        current = admin_scope(db, actor)
        db.commit()
        attachment = Attachment(
            id=attachment_id, item_id=None, object_key=key, display_name=filename[:255],
            content_type=verified.content_type, size=verified.size, checksum=verified.checksum,
            uploader_id=current.user.id, state="verified", scanner_status="clean",
        )
        db.add(attachment)
        db.commit()
    except Exception:
        db.rollback()
        try:
            storage.delete(key)
        except Exception:
            pass
        raise
    return {"id": str(attachment.id), "state": "verified", "scannerStatus": "clean",
            "name": attachment.display_name, "contentType": attachment.content_type, "size": attachment.size}


def _verified_file(db, revision, settings):
    asset = db.get(Attachment, revision.attachment_id) if revision.attachment_id else None
    if not asset or asset.state != "verified" or asset.scanner_status != "clean":
        fail()
    try:
        with get_storage(settings).get(asset.object_key) as source:
            data = source.read(MAX_BYTES + 1)
        if not 0 < asset.size <= MAX_BYTES or len(data) != asset.size or hashlib.sha256(data).hexdigest() != asset.checksum:
            raise ValueError()
    except Exception:
        fail("Private file integrity could not be confirmed.", 503, "best_practices_storage")
    return data, asset.content_type, asset.display_name


def read_file(db, actor, revision_id, settings):
    _current, _doctor, revision = _authorized_revision(db, actor, revision_id)
    result = _verified_file(db, revision, settings)
    # Recheck the audience after slow storage I/O and before returning bytes.
    _authorized_revision(db, actor, revision_id)
    db.commit()
    return result


def read_admin_file(db, actor, item_id, revision_id, settings):
    admin_scope(db, actor)
    revision = db.scalar(select(Revision).where(Revision.id == revision_id, Revision.item_id == item_id))
    if not revision:
        fail()
    result = _verified_file(db, revision, settings)
    # Recheck permission after slow storage I/O and before returning bytes.
    admin_scope(db, actor)
    db.commit()
    return result
