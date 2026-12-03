"""Only current, authorized and checksum-verified private PDF bytes are served."""
import hashlib
from sqlalchemy import select
from app.core.config import get_settings
from app.core.security import utcnow
from app.db.models import AuditEvent
from app.services.immunotherapy_document_compat import document_models
from app.services.directory_runtime import crypto_scope
from app.services.immunotherapy import find, unseal, ImmError
from app.services.immunotherapy_box_labels import synchronize, authorize_labels, MAX_PDF_BYTES
from app.services.storage import get_storage


def current(db, actor, order_id, *, kind="box-labels"):
    def access():
        return authorize_labels(db, actor), find(db, order_id)
    return _current(db, access, order_id, kind=kind)


def current_requested(db, access):
    """Host-operator retrieval; no session creation or public download grant."""
    from app.services.immunotherapy_document_scope import requested_box_order
    def checked_access():
        row = access()
        if not requested_box_order(row):
            raise ImmError("Only the explicitly requested saved box-label order may be retrieved.",
                           403, "imm_document_scope")
        return None, row
    _, row = checked_access()
    return _current(db, checked_access, row.id, kind="box-labels")


def _current(db, access, order_id, *, kind):
    def checked():
        current_actor, row = access()
        if kind in ("shipping-address", "abroad-letter"):
            from app.services.immunotherapy_document_compat import supports_kind
            from sqlalchemy.exc import SQLAlchemyError
            try:
                supported = supports_kind(db, kind)
            except (SQLAlchemyError, ImmError):
                db.rollback()
                raise ImmError("Document schema capability could not be read. Restore its separately approved prerequisites before opening the PDF.",
                               503, "imm_document_schema") from None
            if not supported:
                raise ImmError("Document schema capability is not activated. No generation or schema change was performed.",
                               503, "imm_document_schema")
        _, ImmDocumentObject = document_models(db)
        with crypto_scope(db) as keys:
            state = synchronize(db, keys, row, unseal(keys, "orders", row.id, row.snapshot_ciphertext),
                                kind=kind, enqueue=False)
        if not state or state.state != "ready" or not state.active_object:
            db.commit()  # Preserve a newly discovered invalidation.
            raise ImmError("Current shipping PDF is not ready. Check preparation status and retry."
                           if kind == "shipping-address" else "Current labels are not ready. Check preparation status and retry.",
                           409, "imm_label_pending")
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
    db.add(AuditEvent(actor_id=identity.user.id if identity else None,
        session_id=identity.session_id if identity else None,
        reason=None if identity else "host_retrieval",
        action={"box-labels": "immunotherapy_box_labels_opened",
                "bottle-labels": "immunotherapy_bottle_labels_opened",
                "shipping-address": "immunotherapy_shipping_address_opened",
                "abroad-letter": "immunotherapy_abroad_letter_opened"}[kind], resource_type="immunotherapy_order",
        resource_id=order_id, outcome="success", request_id=db.info.get("request_id"), created_at=utcnow()))
    db.commit()
    return content, revision
