"""Durable bounded jobs; stale leases cannot publish over newer label inputs."""
import asyncio
import logging
import uuid
from datetime import timedelta
from sqlalchemy import select, or_, text
from app.core.config import get_settings
from app.core.security import utcnow
from app.db.session import session_factory
from app.db.immunotherapy_models import ImmunotherapyOrder
from app.services.immunotherapy_document_compat import document_models, BoxLabelState
from app.services.directory_runtime import crypto_scope
from app.services.storage import get_storage, immunotherapy_key
from app.services.immunotherapy import unseal, seal
from app.services.immunotherapy_box_labels import synchronize, input_domain, MAX_PDF_BYTES

logger = logging.getLogger(__name__)
LEASE = timedelta(minutes=10)


def claim(db, order_id=None, *, kind=None):
    ImmLabelState, ImmDocumentObject = document_models(db)
    # Predecessor compatibility is for explicit box operations, not a sweep.
    if ImmLabelState is BoxLabelState and (order_id is None or kind != "box-labels"):
        db.rollback()
        return None
    now = utcnow()
    query = select(ImmLabelState).where(or_(
        (ImmLabelState.state == "pending") & (ImmLabelState.next_attempt <= now),
        (ImmLabelState.state == "leased") & (ImmLabelState.lease_until < now),
    ))
    if order_id:
        query = query.where(ImmLabelState.order_id == order_id)
    if kind:
        query = query.where(ImmLabelState.kind == kind)
    state = db.scalar(query.order_by(ImmLabelState.next_attempt, ImmLabelState.order_id)
                      .limit(1).with_for_update(skip_locked=True))
    if not state:
        db.rollback()
        return None
    if state.attempts >= 5:
        state.state, state.error = "failed", "Background preparation did not finish after five attempts. Retry explicitly."
        db.commit()
        return None
    try:
        with crypto_scope(db) as keys:
            data = unseal(keys, input_domain(state.kind), state.revision, state.input_ciphertext)
            if state.attempts:
                # Each retry receives a new immutable PDF revision. Reusing an
                # expired writer's key would allow its late put to collide with
                # the current attempt, even when both represent the same input.
                state.revision = uuid.uuid4()
                state.input_ciphertext = seal(keys, input_domain(state.kind), state.revision, data)
    except Exception:
        state.state, state.error = "blocked", "Saved label inputs could not be decrypted. Restore configured keys, then retry preparation."
        state.lease_token, state.lease_until = None, None
        db.commit()
        return None
    token = uuid.uuid4()
    state.state, state.lease_token, state.lease_until = "leased", token, now + LEASE
    state.attempts += 1
    order = db.get(ImmunotherapyOrder, state.order_id)
    if not order or order.status == "Cancelled":
        db.rollback()
        return None
    if state.kind == "box-labels":
        from app.services.immunotherapy_document_namespace import saved_number
        number = saved_number(db, order)
    else:
        number = None  # Independent bottle-label namespace is unchanged.
    key = immunotherapy_key(state.order_id, state.kind, state.revision, order_number=number)
    db.add(ImmDocumentObject(id=token, order_id=state.order_id, kind=state.kind, key=key, state="writing",
                            retry_after=now + LEASE + timedelta(minutes=1)))
    result = state.order_id, state.kind, state.revision, token, key, data
    db.commit()
    return result


def process_one(order_id=None, *, kind=None):
    with session_factory()() as db:
        job = claim(db, order_id, kind=kind)
    if not job:
        return False
    order_id, kind, revision, token, key, data = job
    try:
        # No approval transaction/session is held while rendering or storing.
        if kind == "bottle-labels":
            from app.services.immunotherapy_bottle_pdf import render
        else:
            from app.services.immunotherapy_box_pdf import render
        with render(data) as stream:
            settings = get_settings().model_copy(update={"max_upload_bytes": MAX_PDF_BYTES})
            meta = get_storage(settings).put(key, stream, "application/pdf")
        with session_factory()() as db:
            _, ImmDocumentObject = document_models(db)
            row = db.scalar(select(ImmunotherapyOrder).where(ImmunotherapyOrder.id == order_id).with_for_update())
            with crypto_scope(db) as keys:
                saved = unseal(keys, "orders", row.id, row.snapshot_ciphertext)
                state = synchronize(db, keys, row, saved, kind=kind)
            obj = db.get(ImmDocumentObject, token)
            if (row.status != "Cancelled" and state and state.revision == revision and state.state == "leased"
                    and state.lease_token == token and state.lease_until > utcnow()):
                obj.state, obj.checksum, obj.size = "active", meta.checksum, meta.size
                state.active_object = token
                state.state, state.error = "ready", None
                state.lease_until, state.lease_token = None, None
            else:
                obj.state, obj.retry_after = "delete", utcnow()
            db.commit()
    except Exception as error:
        from app.services.immunotherapy_box_pdf import LabelRenderingError
        with session_factory()() as db:
            ImmLabelState, ImmDocumentObject = document_models(db)
            state = db.scalar(select(ImmLabelState).where(
                ImmLabelState.order_id == order_id, ImmLabelState.kind == kind).with_for_update())
            obj = db.get(ImmDocumentObject, token)
            if obj and obj.state != "active":
                obj.state, obj.retry_after = "delete", utcnow() + timedelta(minutes=1)
            if state and state.revision == revision and state.lease_token == token:
                permanent = isinstance(error, LabelRenderingError)
                state.state = "blocked" if permanent else "failed" if state.attempts >= 5 else "pending"
                state.error = str(error) if permanent else "Private PDF rendering or storage failed. Background retry is pending." if state.attempts < 5 else "Private PDF rendering or storage failed. Retry explicitly."
                state.next_attempt = utcnow() + timedelta(seconds=min(900, 15 * 2 ** state.attempts))
                state.lease_token, state.lease_until = None, None
            db.commit()
        logger.warning("Immunotherapy %s attempt failed (%s)", kind, type(error).__name__)
    return True


def cleanup_one():
    with session_factory()() as db:
        ImmLabelState, ImmDocumentObject = document_models(db)
        if ImmLabelState is BoxLabelState:
            return  # No predecessor-wide cleanup is activated by compatibility.
        obj = db.scalar(select(ImmDocumentObject).where(
            ImmDocumentObject.state.in_(("writing", "delete")), ImmDocumentObject.retry_after < utcnow(),
        ).order_by(ImmDocumentObject.retry_after).limit(1).with_for_update(skip_locked=True))
        storage = None
        if obj:
            # A live lease owns its immutable output key. Expired/stale writes
            # are never active, even after another process reclaims the job.
            live = db.scalar(select(ImmLabelState.order_id).where(
                ImmLabelState.lease_token == obj.id, ImmLabelState.lease_until > utcnow()))
            if live:
                obj.retry_after = utcnow() + LEASE
            else:
                try:
                    storage = get_storage(get_settings())
                    storage.delete(obj.key)
                    # Retain a deletion tombstone for abandoned write intents.
                    # A previously paused process could still complete its put;
                    # revisiting the immutable key removes that late object.
                    obj.state, obj.retry_after = "delete", utcnow() + timedelta(days=1)
                except Exception:
                    obj.retry_after = utcnow() + timedelta(minutes=5)
            db.commit()
        from app.services.immunotherapy_prescriptions import clean_abandoned
        clean_abandoned(db, storage or get_storage(get_settings()))
        db.commit()


async def run(stop):
    warned = False
    while not stop.is_set():
        try:
            # Do not create tables or run migrations from a background worker.
            with session_factory()() as db:
                enabled = db.scalar(text("""SELECT EXISTS (
                    SELECT 1 FROM information_schema.columns
                    WHERE table_schema='public' AND table_name='imm_label_states' AND column_name='kind'
                )"""))
            if enabled:
                await asyncio.to_thread(process_one)
                await asyncio.to_thread(cleanup_one)
        except Exception as error:
            if not warned:
                logger.warning("Box-label worker unavailable (%s); no order approval is replayed.", type(error).__name__)
                warned = True
        try:
            await asyncio.wait_for(stop.wait(), timeout=5)
        except TimeoutError:
            pass
