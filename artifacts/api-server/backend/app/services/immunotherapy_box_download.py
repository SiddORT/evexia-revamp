"""Only current, authorized and checksum-verified private PDF bytes are served."""
import hashlib
from sqlalchemy import select
from app.core.config import get_settings
from app.core.security import utcnow
from app.db.models import AuditEvent
from app.db.immunotherapy_document_models import ImmDocumentObject
from app.services.directory_runtime import crypto_scope
from app.services.immunotherapy import find, unseal, ImmError
from app.services.immunotherapy_box_labels import synchronize, authorize_labels, MAX_PDF_BYTES
from app.services.storage import get_storage


def current(db, actor, order_id, *, kind="box-labels"):
    def checked():
        current_actor = authorize_labels(db, actor)
        row = find(db, order_id)
        with crypto_scope(db) as keys:
            state = synchronize(db, keys, row, unseal(keys, "orders", row.id, row.snapshot_ciphertext),
                                kind=kind, enqueue=kind == "box-labels")
        if not state or state.state != "ready" or not state.active_object:
            db.commit()  # Preserve a newly discovered invalidation.
            raise ImmError("Current labels are not ready. Check preparation status and retry.", 409, "imm_label_pending")
        obj = db.get(ImmDocumentObject, state.active_object)
        if not obj or obj.state != "active" or obj.order_id != row.id or obj.kind != kind:
            raise ImmError("Current label storage is unavailable.", 503, "imm_label_storage")
        return current_actor, state.revision, obj.id, obj.key, obj.size, obj.checksum
    identity, revision, object_id, key, size, checksum = checked()
    db.commit()
    settings = get_settings().model_copy(update={"max_upload_bytes": MAX_PDF_BYTES})
    try:
        with get_storage(settings).get(key) as source:
            chunks, count, digest = [], 0, hashlib.sha256()
            while chunk := source.read(65536):
                count += len(chunk)
                if count > settings.max_upload_bytes:
                    raise ValueError("PDF exceeds private storage limit")
                digest.update(chunk)
                chunks.append(chunk)
            content = b"".join(chunks)
        if (len(content), digest.hexdigest()) != (size, checksum) or not content.startswith(b"%PDF-"):
            raise ValueError("PDF integrity mismatch")
    except Exception:
        raise ImmError("The retained label PDF could not be read or verified. Retry preparation; stale or damaged content was not served.",
                       503, "imm_label_storage") from None
    # Revalidate ownership/session, configuration and exact revision after I/O.
    identity, current_revision, current_object, *_ = checked()
    if (revision, object_id) != (current_revision, current_object):
        db.commit()
        raise ImmError("Labels changed while opening. Open the current labels again.", 409, "imm_label_changed")
    db.add(AuditEvent(actor_id=identity.user.id, session_id=identity.session_id,
        action="immunotherapy_bottle_labels_opened" if kind == "bottle-labels" else "immunotherapy_box_labels_opened", resource_type="immunotherapy_order",
        resource_id=order_id, outcome="success", request_id=db.info.get("request_id"), created_at=utcnow()))
    db.commit()
    return content, revision
