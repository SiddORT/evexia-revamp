"""Exact saved-number folders and bounded, non-destructive retained-file moves.

No startup hook, sweep, schema activation, renderer or business snapshot changes.
The host operator explicitly selects one saved identity and a bounded batch.
"""
import hashlib
from sqlalchemy import select, text

from app.db.file_models import FileRecord
from app.db.immunotherapy_models import ImmunotherapyOrder
from app.services.immunotherapy import ImmError
from app.services.storage import immunotherapy_key, immunotherapy_number_segment


def saved_number(db, row):
    if row is None:
        raise ImmError("The saved document order is unavailable.", 409, "imm_document_number")
    try:
        number = immunotherapy_number_segment(row.number)
    except ValueError:
        raise ImmError("The exact saved order number cannot be used safely as a document folder. "
                       "No number was changed.", 409, "imm_document_number") from None
    # The number's UNIQUE constraint is the namespace collision guard. Also
    # reject detached/stale or fabricated row values at every permanent writer.
    owners = list(db.scalars(select(ImmunotherapyOrder.id).where(ImmunotherapyOrder.number == number)))
    if owners != [row.id]:
        raise ImmError("The saved document folder identity is missing or conflicts with another order.",
                       409, "imm_document_number")
    return number


def prescription_namespace_ready(db):
    # An explicit, separate installation permits readable keys on the exact
    # box-only predecessor too. Never advance Alembic or install DDL on a request.
    if not db.scalar(text("""
        SELECT EXISTS (SELECT 1 FROM pg_constraint
          WHERE conrelid='files'::regclass AND conname='file_readable_imm_key'
            AND convalidated)
    """)):
        raise ImmError("Readable prescription folders require the scoped document-key guard installation. "
                       "Existing files remain readable; no migration or activation was performed.",
                       409, "imm_document_namespace")


def verified_copy(storage, source, target, size, checksum, media):
    """Verify both actual byte streams, not just provider checksum metadata."""
    if not size or not checksum:
        raise ValueError("Retained document has no verified byte evidence")

    def check(key):
        meta = storage.head(key)
        if (meta.size, meta.checksum, meta.content_type) != (size, checksum, media):
            raise ValueError("Retained document metadata differs")
        digest, count = hashlib.sha256(), 0
        with storage.get(key) as stream:
            while chunk := stream.read(65536):
                count += len(chunk)
                if count > size:
                    raise ValueError("Retained document is oversized")
                digest.update(chunk)
        if (count, digest.hexdigest()) != (size, checksum):
            raise ValueError("Retained document bytes differ")

    check(source)
    if not storage.exists(target):
        try:
            with storage.get(source) as stream:
                storage.put(target, stream, media)
        except Exception:
            # A racing publication or lost provider response is safe only when
            # the exact immutable target actually exists and verifies below.
            if not storage.exists(target):
                raise
    check(target)


def transition_batch(db, storage, order_id, expected_number, *, limit=25):
    """Caller commits one bounded batch. Failed transactions retain all sources.

    Re-running reconciles an already copied target. Only finalized clean
    order-owned prescriptions and active retained box PDFs are selected.
    Writing/deletion intents, staging, bottle PDFs and patient sources stay put.
    """
    from app.services.immunotherapy_document_compat import document_models
    from app.services.immunotherapy_box_labels import lock

    if not 1 <= limit <= 100:
        raise ValueError("Select between 1 and 100 documents")
    row = db.scalar(select(ImmunotherapyOrder).where(ImmunotherapyOrder.id == order_id).with_for_update())
    if not row or row.number != expected_number:
        raise ImmError("The exact saved order ID and number do not match.", 409, "imm_document_number")
    number = saved_number(db, row)
    prescription_namespace_ready(db)
    lock(db)  # Same order -> label lock ordering as status/publication.
    State, Object = document_models(db)
    db.scalars(select(State).where(State.order_id == row.id).with_for_update()).all()
    legacy_prefix = f"orders/immunotherapy/{row.id}/"
    files = list(db.scalars(select(FileRecord).where(
        FileRecord.imm_order_id == row.id, FileRecord.imm_finalized.is_(True),
        FileRecord.state == "verified", FileRecord.scanner_status == "clean",
        FileRecord.object_key.startswith(legacy_prefix),
    ).order_by(FileRecord.id).limit(limit).with_for_update()))
    moved = 0
    for file in files:
        extension = file.object_key.rsplit(".", 1)[-1]
        if file.object_key != immunotherapy_key(row.id, "prescriptions", file.id, extension):
            raise ValueError("Unexpected legacy prescription identity")
        target = immunotherapy_key(row.id, "prescriptions", file.id, extension, order_number=number)
        verified_copy(storage, file.object_key, target, file.size, file.checksum, file.content_type)
        file.object_key = target
        file.version += 1
        moved += 1
    if moved < limit:
        objects = db.scalars(select(Object).where(
            Object.order_id == row.id, Object.kind == "box-labels", Object.state == "active",
            Object.key.startswith(legacy_prefix),
        ).order_by(Object.id).limit(limit - moved).with_for_update()).all()
        for obj in objects:
            state = db.scalar(select(State).where(State.order_id == row.id, State.kind == "box-labels"))
            if not state or state.active_object != obj.id or state.state != "ready":
                continue
            if obj.key != immunotherapy_key(row.id, "box-labels", state.revision):
                raise ValueError("Unexpected legacy label revision identity")
            target = immunotherapy_key(row.id, "box-labels", state.revision, order_number=number)
            verified_copy(storage, obj.key, target, obj.size, obj.checksum, "application/pdf")
            obj.key = target
            moved += 1
    db.flush()
    # Deliberately no source deletions: in-flight readers/old writers can finish
    # against legacy keys. Cleanup only sees the current authoritative key.
    return moved
