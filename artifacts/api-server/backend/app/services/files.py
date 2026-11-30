"""Authoritative ownership and recoverable object/database lifecycle."""
import hashlib
import logging
import secrets
import uuid
from datetime import timedelta
from tempfile import SpooledTemporaryFile

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import token_digest, utcnow
from app.db.file_models import DownloadGrant, FileRecord
from app.db.models import AuditEvent
from app.schemas.files import FileResponse
from app.services.auth import AuthError, limit_state, record_attempt
from app.services.file_policy import FileError, authorize
from app.services.storage import object_key
from app.services.verification import validated_extension, verify

MIME_TYPES = {"jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "pdf": "application/pdf", "webp": "image/webp"}
INACCESSIBLE = frozenset({"pending_delete", "deleted", "rejected"})
logger = logging.getLogger(__name__)


def event(db, identity, request_id, action, file_id, outcome):
    db.add(AuditEvent(
        actor_id=identity.user.id, action=f"file_{action}", resource_type="file",
        resource_id=file_id, request_id=request_id, outcome=outcome,
    ))


def quota(db, identity, settings):
    key, blocked = limit_state(db, settings, "file-operation", str(identity.user.id), settings.file_rate_limit)
    if blocked:
        db.rollback()
        raise FileError(429, "file_rate_limit", "Too many file operations; retry later")
    record_attempt(db, key)
    db.commit()


def get_record(db: Session, identity, file_id, action, *, lock=False, readable=False, allow_hidden=False):
    # Fetch only DB metadata first. Never infer permission from the key.
    row = db.scalar(select(FileRecord).where(FileRecord.id == file_id).execution_options(populate_existing=True))
    if not row:
        raise FileError(404, "not_found", "Object unavailable")
    if row.imm_staging_id:
        from app.services.immunotherapy_prescriptions import authorize_file
        authorize_file(db, identity, row, action)
    else:
        authorize(db, identity, action, row.patient_id, row.mr_id, lock=lock,
                  kits_owner_id=row.kits_owner_id, lupin_owner_id=row.lupin_owner_id, file_id=row.id)
    if lock:
        row = db.scalar(select(FileRecord).where(FileRecord.id == file_id).with_for_update().execution_options(populate_existing=True))
    if action in ("delete", "replace", "cancel_lupin_upload"):
        from app.db.order_draft_models import OrderDraftAttachment
        if db.scalar(select(OrderDraftAttachment.file_id).where(OrderDraftAttachment.file_id == file_id).limit(1)):
            raise FileError(409, "file_draft_reference", "File is retained by an order draft; no bytes were removed.")
        from app.db.lupin_models import LupinAttachment
        if db.scalar(select(LupinAttachment.file_id).where(LupinAttachment.file_id == file_id).limit(1)):
            raise FileError(409, "file_order_reference", "File is referenced by a saved Lupin order; no bytes were removed.")
        from app.db.kits_models import KitsAttachment
        if db.scalar(select(KitsAttachment.file_id).where(KitsAttachment.file_id == file_id).limit(1)):
            raise FileError(409, "file_order_reference", "File is referenced by a saved Kits order; no bytes were removed.")
        from app.db.immunotherapy_models import ImmunotherapyAttachment
        if db.scalar(select(ImmunotherapyAttachment.file_id).where(ImmunotherapyAttachment.file_id == file_id).limit(1)):
            raise FileError(409, "file_order_reference", "File is referenced by a saved order. Detach it from saved orders first; no bytes were removed.")
    if not allow_hidden and row.state in INACCESSIBLE:
        raise FileError(404, "not_found", "Object unavailable")
    if readable and (row.state != "verified" or row.scanner_status != "clean"):
        raise FileError(409, "file_not_verified", "File is not available for download")
    return row


def response(row):
    return FileResponse.model_validate(row)


def reserve(db, identity, body, content_type, settings, request_id, *, replaces_id=None, expected_version=None,
            reservation_id=None, commit=True, lupin_reservation=False, immunotherapy_staging=False,
            immunotherapy_context_file=None, immunotherapy_order_id=None):
    try:
        ext = validated_extension(body.filename)
    except ValueError:
        raise FileError(415, "invalid_filename", "File name is not allowed") from None
    if MIME_TYPES[ext] != content_type or (body.category == "profile" and ext == "pdf"):
        raise FileError(415, "unsupported_type", "File type is not allowed")
    current = authorize(db, identity, "replace" if replaces_id else "upload", body.patient_id, body.mr_id, lock=True,
              kits_owner_id=body.kits_owner_id, lupin_owner_id=body.lupin_owner_id,
              lupin_reservation=lupin_reservation)
    if current.staff is not None and body.category != "documents":
        raise FileError(403, "access_denied", "Staff order uploads cannot change private profile files")
    if replaces_id:
        original = get_record(db, identity, replaces_id, "replace", lock=True, readable=True)
        if original.version != expected_version:
            raise FileError(409, "version_conflict", "File has changed")
    file_id = reservation_id or uuid.uuid4()
    encrypted_name = lupin_name = None
    if body.lupin_owner_id:
        from app.services.lupin import seal
        from app.services.directory_runtime import crypto_scope
        with crypto_scope(db) as keys:
            lupin_name = seal(keys, "file_names", file_id, body.filename)
    if body.kits_owner_id:
        from app.services.kits import seal
        from app.services.directory_runtime import crypto_scope
        with crypto_scope(db) as keys:
            encrypted_name = seal(keys, "file_names", file_id, body.filename)
    row = FileRecord(
        id=file_id, patient_id=body.patient_id, mr_id=body.mr_id,
        kits_owner_id=body.kits_owner_id, kits_name_ciphertext=encrypted_name,
        lupin_owner_id=body.lupin_owner_id, lupin_name_ciphertext=lupin_name,
        category=body.category, display_name=f"attachment.{ext}" if body.kits_owner_id or body.lupin_owner_id else body.filename, content_type=content_type,
        object_key=object_key("patients" if body.patient_id else "mrs" if body.mr_id else "kits" if body.kits_owner_id else "lupin",
                              body.patient_id or body.mr_id or body.kits_owner_id or body.lupin_owner_id, body.category, file_id, ext),
        uploader_id=identity.user.id, state="uploading",
        replaces_id=replaces_id, replaces_version=expected_version,
    )
    if immunotherapy_staging:
        if not body.patient_id or body.category != "documents" or replaces_id:
            raise FileError(422, "imm_staging", "Prescription staging requires a patient and a new document.")
        from app.services.storage import immunotherapy_key
        from app.services.immunotherapy_prescriptions import upload_scope
        row.imm_order_id = upload_scope(db, current, body.patient_id, immunotherapy_context_file, immunotherapy_order_id)
        row.imm_staging_id = file_id
        row.object_key = immunotherapy_key(file_id, "prescriptions", file_id, ext, staging=True)
    db.add(row)
    event(db, identity, request_id, "upload_reserved", file_id, "success")
    if commit:
        db.commit()
    else:
        db.flush()
    return file_id


def interrupted(db, file_id, identity, request_id):
    db.rollback()
    try:
        row = db.scalar(select(FileRecord).where(FileRecord.id == file_id).with_for_update(nowait=True))
        if row and row.state == "uploading":
            row.state = "pending_delete"
            row.version += 1
            event(db, identity, request_id, "upload_interrupted", file_id, "failure")
            db.commit()
    finally:
        # Also release the lock when publication already committed quarantine,
        # rejection or verification and there is no state transition to commit.
        db.rollback()


def interrupted_safely(db, file_id, identity, request_id):
    """Best-effort recovery must never replace the original upload failure."""
    try:
        interrupted(db, file_id, identity, request_id)
    except Exception:
        logger.error("file_upload_cleanup_failed request_id=%s", request_id)
        try:
            db.rollback()
        except Exception:
            pass


def require_verified_upload(result):
    """Order multipart uploads cannot report quarantine as an attached file."""
    if result.state == "verified" and result.scanner_status == "clean":
        return result
    if result.scanner_status == "unavailable":
        raise FileError(503, "scanner_unavailable", "Private file is quarantined; a clean malware scan is required.")
    if result.scanner_status == "error":
        raise FileError(503, "scanner_failed", "Malware scanning failed; private file remains quarantined.")
    if result.scanner_status == "infected":
        raise FileError(415, "file_scan_rejected", "Malware scanning rejected the file; it is not attached.")
    raise FileError(409, "file_not_verified", "File verification is not complete; it is not attached.")


def complete_upload(db, identity, file_id, stream, settings, storage, request_id):
    row = get_record(db, identity, file_id, "replace" if db.get(FileRecord, file_id).replaces_id else "upload")
    if row.kits_owner_id or row.lupin_owner_id or identity.staff is not None:
        settings = settings.model_copy(update={"max_upload_bytes": min(settings.max_upload_bytes, 10485760)})
    name, media, key = row.display_name, row.content_type, row.object_key
    db.rollback()  # Never retain read transactions/row locks through slow I/O.
    try:
        if callable(storage):
            storage = storage()
    except Exception:
        interrupted_safely(db, file_id, identity, request_id)
        raise FileError(503, "storage_unavailable", "Private storage could not be initialized; upload was not completed.") from None
    try:
        verified = verify(stream, name, media, settings)
    except ValueError:
        row = db.scalar(select(FileRecord).where(FileRecord.id == file_id).with_for_update())
        row.state, row.scanner_status = "rejected", "error"
        row.version += 1
        event(db, identity, request_id, "format", file_id, "failure")
        db.commit()
        raise FileError(415, "invalid_file", "File validation failed") from None
    except (OSError, TypeError):
        interrupted_safely(db, file_id, identity, request_id)
        raise FileError(503, "upload_read_failed", "Upload bytes could not be read; retry the selected file.") from None
    # Missing scanner still stores a private quarantined object, never readable.
    try:
        meta = storage.put(key, stream, media)
        if (meta.size, meta.checksum, meta.content_type) != (verified.size, verified.checksum, verified.content_type):
            raise ValueError("Adapter metadata mismatch")
    except Exception:
        interrupted_safely(db, file_id, identity, request_id)
        raise FileError(503, "storage_write_failed", "Storage write failed; cleanup is pending") from None
    return publish(db, identity, file_id, verified, request_id)


def publish(db, identity, file_id, verified, request_id):
    try:
        row = get_record(db, identity, file_id, "replace" if db.get(FileRecord, file_id).replaces_id else "upload", lock=True)
        if row.state not in ("uploading", "quarantined"):
            raise FileError(409, "state_conflict", "File state has changed")
        row.size, row.checksum, row.scanner_status = verified.size, verified.checksum, verified.scanner_status
        row.state = "verified" if verified.scanner_status == "clean" else (
            "rejected" if verified.scanner_status == "infected" else "quarantined"
        )
        if row.replaces_id and row.state == "verified":
            original = get_record(db, identity, row.replaces_id, "replace", lock=True, readable=True)
            if original.version != row.replaces_version:
                raise FileError(409, "version_conflict", "Original file has changed")
            original.state = "pending_delete"
            original.version += 1
        row.version += 1
        event(db, identity, request_id, "verification", file_id, "success" if row.state == "verified" else "failure")
        db.commit()
        return response(row)
    except Exception:
        # A committed reservation identifies any object left by failed publication.
        # Do not invoke an adapter following failed live authorization.
        try:
            db.rollback()
            row = db.scalar(select(FileRecord).where(FileRecord.id == file_id).with_for_update(nowait=True))
            if row and row.state in ("uploading", "quarantined"):
                row.state = "pending_delete"
                row.version += 1
                event(db, identity, request_id, "publication", file_id, "failure")
                db.commit()
        except Exception:
            logger.error("file_publication_cleanup_failed request_id=%s", request_id)
        finally:
            try:
                db.rollback()
            except Exception:
                pass
        raise


def delete_file(db, identity, file_id, storage, request_id, *, expected_version=None, cancel_lupin_upload=False):
    action = "cancel_lupin_upload" if cancel_lupin_upload else "delete"
    row = get_record(db, identity, file_id, action, lock=True, allow_hidden=True)
    if expected_version is not None and row.version != expected_version:
        raise FileError(409, "version_conflict", "File has changed")
    if row.state == "deleted":
        db.rollback()
        return response(row)
    key = row.object_key
    row.state = "pending_delete"
    row.version += 1
    event(db, identity, request_id, "delete_requested", file_id, "success")
    db.commit()
    try:
        storage.delete(key)
    except Exception:
        event(db, identity, request_id, "delete_object", file_id, "failure")
        db.commit()
        raise FileError(503, "delete_pending", "Object cleanup is pending; retry deletion") from None
    row = db.scalar(select(FileRecord).where(FileRecord.id == file_id).with_for_update().execution_options(populate_existing=True))
    row.state = "deleted"
    row.version += 1
    event(db, identity, request_id, "delete_object", file_id, "success")
    db.commit()
    return response(row)


def recover(db, identity, file_id, settings, storage, request_id):
    row = get_record(db, identity, file_id, "recover", allow_hidden=True)
    state, key, name, media = row.state, row.object_key, row.display_name, row.content_type
    db.rollback()
    if state in ("pending_delete", "rejected", "uploading"):
        # An interrupted uploading reservation is never automatically published.
        return delete_file(db, identity, file_id, storage, request_id)
    if state == "deleted":
        return response(db.get(FileRecord, file_id))
    if state != "quarantined":
        raise FileError(409, "state_conflict", "Only quarantined files can be reverified")
    try:
        with storage.get(key) as stream:
            verified = verify(stream, name, media, settings)
    except ValueError:
        row = db.get(FileRecord, file_id)
        row.state = "rejected"
        row.scanner_status = "error"
        row.version += 1
        event(db, identity, request_id, "reverification", file_id, "failure")
        db.commit()
        raise FileError(415, "invalid_file", "File validation failed") from None
    except Exception:
        event(db, identity, request_id, "reverification", file_id, "failure")
        db.commit()
        raise FileError(503, "storage_read_failed", "File could not be verified") from None
    # Reverification may not bless a modified object with different bytes.
    current = db.get(FileRecord, file_id)
    if (current.size, current.checksum) != (verified.size, verified.checksum):
        current.state = "pending_delete"
        current.version += 1
        db.commit()
        raise FileError(409, "integrity_failure", "Stored object integrity check failed")
    return publish(db, identity, file_id, verified, request_id)


def prepare_download(db, identity, file_id, storage, settings, request_id):
    row = get_record(db, identity, file_id, "download", readable=True)
    key, size, checksum, media = row.object_key, row.size, row.checksum, row.content_type
    db.rollback()
    spool = SpooledTemporaryFile(max_size=1024 * 1024)
    digest, actual = hashlib.sha256(), 0
    try:
        with storage.get(key) as source:
            while chunk := source.read(min(64 * 1024, settings.max_upload_bytes + 1 - actual)):
                actual += len(chunk)
                if actual > settings.max_upload_bytes:
                    raise ValueError("Object oversized")
                digest.update(chunk)
                spool.write(chunk)
        if (actual, digest.hexdigest()) != (size, checksum):
            raise ValueError("Object mismatch")
        get_record(db, identity, file_id, "download", readable=True)
        event(db, identity, request_id, "download", file_id, "success")
        db.commit()
        spool.seek(0)
        return spool, media, actual
    except (FileError, AuthError):
        spool.close()
        raise
    except Exception:
        spool.close()
        event(db, identity, request_id, "download", file_id, "failure")
        db.commit()
        raise FileError(503, "storage_read_failed", "File content is unavailable") from None


def issue_url(db, identity, file_id, storage, settings, request_id, base_path="", initiation_id=None):
    row = get_record(db, identity, file_id, "download", lock=True, readable=True)
    expires_at = utcnow() + timedelta(seconds=settings.download_grant_seconds)
    if settings.storage_backend == "local":
        value = secrets.token_urlsafe(32)
        db.add(DownloadGrant(digest=token_digest(value), file_id=file_id, user_id=identity.user.id,
                             identity_version=identity.user.identity_version, expires_at=expires_at))
        url = f"{base_path}/api/v1/files/grants/{value}"
    else:
        key = row.object_key
        db.rollback()
        try:
            url = storage.download_link(key, settings.download_grant_seconds)
        except Exception:
            raise FileError(503, "storage_link_failed", "Download link unavailable") from None
        get_record(db, identity, file_id, "download", lock=True, readable=True)
    event(db, identity, request_id, "download_grant", file_id, "success")
    # A local grant is only preparation: redemption prepares and records the file.
    # A provider bearer URL is issuance evidence, not proof of a subsequent transfer.
    evidence = None
    if settings.storage_backend == "s3" and row.content_type == "application/pdf":
        from app.services.downloads import server_record
        evidence = server_record(db, identity, initiation_id, "private_attachment", "issuance", "PDF", file_id=file_id)
    db.commit()
    return {"url": url, "expires_at": expires_at, "bearer_capability": settings.storage_backend == "s3", "download_log": evidence}


def redeem_grant(db, identity, token):
    grant = db.get(DownloadGrant, token_digest(token))
    if (not grant or grant.user_id != identity.user.id or grant.identity_version != identity.user.identity_version
            or grant.expires_at <= utcnow()):
        raise FileError(404, "not_found", "Download grant unavailable")
    get_record(db, identity, grant.file_id, "download", readable=True)
    return grant.file_id