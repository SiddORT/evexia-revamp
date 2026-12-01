"""Creator-private staging and recoverable, immutable order ownership.

Upload reserves a document scope, not a placed order. It survives rejected/lost
saves. Only the placement transaction publishes verified associations.
"""
import uuid
from datetime import timedelta
from sqlalchemy import select
from app.core.config import get_settings
from app.core.security import utcnow
from app.db.file_models import FileRecord
from app.db.immunotherapy_models import ImmunotherapyOrder, ImmunotherapyAttachment
from app.db.immunotherapy_document_models import ImmDocumentScope
from app.services.storage import get_storage, immunotherapy_key
from app.services.immunotherapy import ImmError
from app.services.immunotherapy_document_scope import historical_document_order


def authorize_file(db, actor, row, action):
    from app.services.immunotherapy import authorize, find, eligible
    from app.services.file_policy import FileError
    needed = "read_attachment" if action in ("read", "download") else "upload_attachment"
    current = authorize(db, actor, needed)
    if action not in ("read", "download", "upload", "recover"):
        raise FileError(403, "access_denied", "Order prescriptions cannot be changed through the general file library.")
    if row.imm_source_id and not row.imm_finalized:
        raise FileError(404, "not_found", "The order-owned prescription copy is not ready.")
    if row.imm_finalized:
        order = find(db, row.imm_order_id)  # Current MR scope, not uploader history.
        link_id = row.imm_source_id or row.id
        if not db.get(ImmunotherapyAttachment, (order.id, link_id)):
            raise FileError(404, "not_found", "Order prescription unavailable")
        if action not in ("read", "download"):
            raise FileError(409, "file_order_reference", "This prescription is already finalized.")
    else:
        # Neither a patient-library grant nor general Admin access opens a draft.
        if row.uploader_id != current.user.id:
            raise FileError(404, "not_found", "Private staged prescription unavailable")
        eligible(db, "patients", row.patient_id)
    return current


def reserve_binding(db, actor, file_ids, patient_id, record_id=None):
    """Resolve the identity reserved DURING upload, inside the placement lock."""
    rows = list(db.scalars(select(FileRecord).where(FileRecord.id.in_(file_ids))
                           .order_by(FileRecord.id).with_for_update()))
    if len(rows) != len(set(file_ids)):
        raise ImmError("A selected prescription is unavailable.", 409, "imm_attachment")
    staged = [f for f in rows if f.imm_staging_id]
    if not staged:
        if record_id:
            return record_id  # Historical edit: no storage relocation.
        raise ImmError("New orders require their own uploaded prescriptions; historical patient documents cannot be reused.",
                       409, "imm_attachment")
    if not record_id and len(staged) != len(rows):
        raise ImmError("New orders cannot attach shared historical patient files.", 409, "imm_attachment")
    assigned = {f.imm_order_id for f in staged if f.imm_order_id}
    if len(assigned) > 1 or (record_id and assigned - {record_id}):
        raise ImmError("A prescription belongs to another order. Upload an independent prescription for this order.",
                       409, "imm_attachment")
    target = record_id or next(iter(assigned), None)
    if target is None:
        raise ImmError("Prescription staging has no reserved order identity.", 409, "imm_attachment")
    scope = db.get(ImmDocumentScope, target)
    existing = db.get(ImmunotherapyOrder, target)
    if existing and not record_id:
        raise ImmError("These prescriptions have already been placed. Recover the original save instead of placing another order.",
                       409, "imm_attachment")
    if record_id and existing and not scope and not historical_document_order(existing):
        raise ImmError("Order-folder consolidation for this historical order is not enabled; its existing prescriptions are unchanged.",
                       409, "imm_attachment")
    if not scope:
        raise ImmError("Prescription staging context is unavailable.", 409, "imm_attachment")
    if scope.patient_id != patient_id or (not existing and scope.creator_id != actor.user.id):
        raise ImmError("Prescription staging belongs to another creator or patient.", 409, "imm_attachment")
    for file in staged:
        if file.patient_id != patient_id or file.state != "verified" or file.scanner_status != "clean":
            raise ImmError("A clean verified prescription for this patient is required.", 409, "imm_attachment")
        if not file.imm_finalized and file.uploader_id != actor.user.id:
            raise ImmError("Only the original creator can finalize this prescription.", 409, "imm_attachment")
        if file.imm_order_id != target:
            raise ImmError("Prescription belongs to a different reserved order.", 409, "imm_attachment")
    return target


def upload_scope(db, actor, patient_id, context_file_id=None, order_id=None):
    """Reserve an immutable order UUID without creating a placed order.

    The next file may name a previously uploaded creator-private file as its
    context. The file UUID is only a lookup key, never authorization.
    """
    from app.services.immunotherapy import find
    anchor = db.scalar(select(FileRecord).where(FileRecord.id == context_file_id)) if context_file_id else None
    if context_file_id and (not anchor or not anchor.imm_order_id or anchor.patient_id != patient_id):
        raise ImmError("Prescription staging context does not match this patient.", 409, "imm_attachment")
    if anchor and not anchor.imm_finalized and anchor.uploader_id != actor.user.id:
        raise ImmError("Prescription staging belongs to another creator.", 404, "imm_attachment")
    identity = order_id or (anchor.imm_order_id if anchor else uuid.uuid4())
    if anchor and anchor.imm_order_id != identity:
        raise ImmError("Prescription context belongs to another order.", 409, "imm_attachment")
    existing = db.get(ImmunotherapyOrder, identity)
    scope = db.get(ImmDocumentScope, identity)
    if existing:
        if not order_id:
            raise ImmError("That prescription context has already been placed.", 409, "imm_attachment")
        existing = find(db, identity)
        if existing.patient_id != patient_id or (not scope and not historical_document_order(existing)):
            raise ImmError("This historical order is not enabled for order-folder consolidation.", 409, "imm_attachment")
    elif order_id:
        raise ImmError("Saved order not found.", 404, "imm_not_found")
    if not scope:
        scope = ImmDocumentScope(id=identity, creator_id=actor.user.id, patient_id=patient_id, created_at=utcnow())
        db.add(scope)
        db.flush()
    if scope.patient_id != patient_id or (not existing and scope.creator_id != actor.user.id):
        raise ImmError("Prescription context belongs to another creator or patient.", 409, "imm_attachment")
    return identity


def finalize(db, row, file_ids):
    """Storage is immutable; an existing target must match all verified evidence."""
    storage = None
    for file_id in file_ids:
        file = db.scalar(select(FileRecord).where(FileRecord.id == file_id).with_for_update())
        if not file.imm_staging_id:
            continue  # An unchanged historical attachment.
        if file.imm_order_id != row.id:
            raise ImmError("Prescription is owned by another order.", 409, "imm_attachment")
        if file.imm_finalized:
            continue
        if file.state != "verified" or file.scanner_status != "clean" or not file.checksum:
            raise ImmError("Prescription verification is incomplete.", 409, "imm_attachment")
        storage = storage or get_storage(get_settings())
        source = db.get(FileRecord, file.imm_source_id) if file.imm_source_id else file
        if source.state != "verified" or source.scanner_status != "clean":
            raise ImmError("The source prescription is no longer verified.", 409, "imm_attachment")
        old_key = source.object_key
        extension = old_key.rsplit(".", 1)[-1]
        from app.services.immunotherapy_document_namespace import saved_number, prescription_namespace_ready, verified_copy
        prescription_namespace_ready(db)
        target = immunotherapy_key(row.id, "prescriptions", file.id, extension, order_number=saved_number(db, row))
        try:
            verified_copy(storage, old_key, target, file.size, file.checksum, file.content_type)
        except Exception:
            raise ImmError("Order prescription copy is not ready. Its reserved identity and original verified file are retained; retry the original save.",
                           503, "imm_prescription_copy") from None
        file.object_key, file.imm_finalized = target, True
        if not file.imm_source_id:
            # Only creator staging is deleted. Historical sources never enter
            # this cleanup ledger, including IT-0003's independent copies.
            from app.services.immunotherapy_document_compat import document_models
            _, ImmDocumentObject = document_models(db)
            db.add(ImmDocumentObject(id=uuid.uuid4(), order_id=row.id, key=old_key,
                                    state="delete", retry_after=utcnow()))


def reserve_historical_copy(db, row, snapshot):
    if not historical_document_order(row):
        raise ImmError("This order is not approved for historical preparation.", 403, "imm_document_scope")
    if not db.get(ImmDocumentScope, row.id):
        db.add(ImmDocumentScope(id=row.id, creator_id=row.created_by, patient_id=row.patient_id, created_at=utcnow()))
        db.flush()
    ids = []
    for attachment in snapshot.get("attachments", []):
        source = db.scalar(select(FileRecord).where(FileRecord.id == uuid.UUID(attachment["id"])).with_for_update())
        if (not source or source.patient_id != row.patient_id or source.category != "documents" or source.state != "verified"
                or source.scanner_status != "clean" or not source.checksum or not source.size):
            raise ImmError(f"{row.number} has an unavailable or unverified saved prescription; no order copy can be prepared.",
                           409, "imm_prescription_copy")
        if source.imm_order_id is not None:
            if source.imm_order_id != row.id or not source.imm_finalized:
                raise ImmError(f"A saved prescription is not finalized for {row.number}.", 409, "imm_prescription_copy")
            ids.append(source.id)
            continue
        copy = db.scalar(select(FileRecord).where(FileRecord.imm_order_id == row.id, FileRecord.imm_source_id == source.id))
        if not copy:
            identity = uuid.uuid4()
            copy = FileRecord(id=identity, patient_id=source.patient_id, category="documents",
                imm_staging_id=identity, imm_order_id=row.id, imm_source_id=source.id, imm_finalized=False,
                # A reserved independent copy has no published object yet.
                # Use creator-private UUID staging until finalize verifies its
                # permanent saved-number target. Historical source stays put.
                object_key=immunotherapy_key(identity, "prescriptions", identity,
                                            source.object_key.rsplit(".", 1)[-1], staging=True),
                display_name=source.display_name, content_type=source.content_type, size=source.size,
                checksum=source.checksum, scanner_status=source.scanner_status, state=source.state,
                uploader_id=source.uploader_id, version=1)
            db.add(copy)
        ids.append(copy.id)
    if not ids:
        raise ImmError(f"{row.number} has no saved verified prescription to copy.", 409, "imm_prescription_copy")
    db.flush()
    return ids


def clean_abandoned(db, storage):
    """One bounded creator staging cleanup, excluding any retained draft/order."""
    from app.db.order_draft_models import OrderDraftAttachment
    file = db.scalar(select(FileRecord).where(
        FileRecord.imm_staging_id.is_not(None), FileRecord.imm_source_id.is_(None),
        FileRecord.imm_finalized.is_(False), FileRecord.created_at < utcnow() - timedelta(days=30),
        FileRecord.state != "deleted",
        ~FileRecord.id.in_(select(OrderDraftAttachment.file_id)),
        ~FileRecord.id.in_(select(ImmunotherapyAttachment.file_id)),
    ).order_by(FileRecord.created_at).limit(1).with_for_update(skip_locked=True))
    if not file:
        return
    # The file lock also serializes with reservation/finalization. Do not remove
    # an ambiguous final copy while a placed order references that file.
    keys = {file.object_key}
    if file.imm_order_id:
        keys.add(immunotherapy_key(file.imm_order_id, "prescriptions", file.id,
                                  file.object_key.rsplit(".", 1)[-1]))
        order = db.get(ImmunotherapyOrder, file.imm_order_id)
        if order:
            from app.services.immunotherapy_document_namespace import saved_number
            keys.add(immunotherapy_key(order.id, "prescriptions", file.id,
                                      file.object_key.rsplit(".", 1)[-1],
                                      order_number=saved_number(db, order)))
    # Resolve/validate every namespace before any irreversible private I/O.
    file.state = "pending_delete"
    for key in keys:
        storage.delete(key)
    file.state = "deleted"
