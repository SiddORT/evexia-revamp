"""Protected shared blank templates with immutable, versioned saved snapshots."""
import hashlib
import io
import json
import logging
import re
import uuid
from sqlalchemy import select, func, text
from sqlalchemy.exc import SQLAlchemyError
from fastapi import HTTPException
from app.core.security import utcnow
from app.db.language_models import Language
from app.db.stellergo_models import StellergoTemplateRow, StellergoRevision, StellergoAsset, StellergoSaveReceipt
from app.services.auth import revalidate_identity
from app.services.capability_policy import is_super_admin
from app.services.storage import get_storage
from app.services.verification import verify


logger = logging.getLogger(__name__)
_TEMPLATE_RELATION = re.compile(
    r'\b(?:FROM|JOIN|INTO|UPDATE)\s+(?:"?public"?\.)?"?'
    r'(stellergo_templates|stellergo_revisions|stellergo_assets|stellergo_save_receipts)"?(?=[\s.(]|$)',
    re.IGNORECASE,
)


class StellergoError(HTTPException):
    """Only fixed feature-owned guidance; never provider/SQL exception strings."""


def fail(message, status=422):
    raise StellergoError(status, message)


def authorize(db, actor):
    current = revalidate_identity(db, actor, lock=True)
    if not is_super_admin(current):
        fail("Stellergo Kit Test is restricted to the protected Super Admin.", 403)
    return current


def ready(db):
    db.execute(text("SELECT id,version,snapshot FROM stellergo_templates LIMIT 0"))
    db.execute(text("SELECT id,template_id,version,snapshot FROM stellergo_revisions LIMIT 0"))
    db.execute(text("SELECT id,template_id,uploader_id,key,content_type,size,checksum FROM stellergo_assets LIMIT 0"))
    db.execute(text("SELECT id,actor_id,template_id,digest,snapshot FROM stellergo_save_receipts LIMIT 0"))


def transaction(db, operation, *, action="unspecified"):
    try:
        return operation()
    except SQLAlchemyError as error:
        # Never log exception text, SQL, parameters, snapshots or private keys.
        # Missing relations/columns are capability evidence, not provider errors.
        state = getattr(getattr(error, "orig", None), "sqlstate", None)
        state = state if isinstance(state, str) and re.fullmatch(r"[A-Z0-9]{5}", state) else "unknown"
        statement = getattr(error, "statement", None)
        relation = _TEMPLATE_RELATION.search(statement) if isinstance(statement, str) else None
        category = ("template_capability_unavailable"
                    if relation and state in {"42P01", "42703"} else "unexpected_database_fault")
        request_id = db.info.get("request_id")
        try:
            request_id = str(uuid.UUID(str(request_id)))
        except (ValueError, TypeError, AttributeError):
            request_id = None
        logger.error("stellergo_database_failure category=%s action=%s sqlstate=%s relation=%s request_id=%s",
                     category, action if action in {"languages", "listing", "save", "detail", "authorize", "upload", "photo"} else "unspecified",
                     state, relation.group(1).lower() if relation else "unconfirmed", request_id)
        db.rollback()
        fail("Template storage is unavailable. Preserve your draft and use Retry. If this persists, ask the administrator to check template database availability. Inspect saved versions before starting a new save.", 503)
    except Exception:
        db.rollback()
        raise


def languages(db, actor, query, limit, offset):
    authorize(db, actor)
    criteria = [Language.status == "active", Language.deleted_at.is_(None)]
    if query:
        criteria.append(Language.name.ilike("%" + query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%", escape="\\"))
    total = db.scalar(select(func.count()).select_from(Language).where(*criteria))
    rows = db.scalars(select(Language).where(*criteria).order_by(Language.name, Language.id).limit(limit).offset(offset))
    return dict(items=[dict(id=r.id, name=r.name) for r in rows], total=total, limit=limit, offset=offset)


def listing(db, actor, limit, offset):
    authorize(db, actor)
    total = db.scalar(select(func.count()).select_from(StellergoTemplateRow))
    rows = db.scalars(select(StellergoTemplateRow).order_by(StellergoTemplateRow.id).limit(limit).offset(offset))
    return dict(items=[r.snapshot for r in rows], total=total, limit=limit, offset=offset)


def detail(db, actor, template_id, version=None):
    authorize(db, actor)
    row = db.get(StellergoTemplateRow, template_id)
    if not row:
        fail("Template not found.", 404)
    if version is None or row.version == version:
        return row.snapshot
    revision = db.scalar(select(StellergoRevision).where(
        StellergoRevision.template_id == template_id, StellergoRevision.version == version))
    if not revision:
        fail("Saved template version not found.", 404)
    return revision.snapshot


def save(db, actor, body):
    current = authorize(db, actor)
    # Serialize creates too; an uncertain response must never create a duplicate.
    db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:scope, 0))"), {"scope": f"stellergo:{body.id}"})
    digest = hashlib.sha256(json.dumps(body.model_dump(mode="json"), sort_keys=True,
                                      separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()
    receipt = db.get(StellergoSaveReceipt, body.request_id)
    if receipt:
        if receipt.actor_id != current.user.id or receipt.template_id != body.id or receipt.digest != digest:
            fail("This save reference belongs to a different request. Inspect saved versions before creating a new save.", 409)
        return receipt.snapshot
    row = db.scalar(select(StellergoTemplateRow).where(StellergoTemplateRow.id == body.id).with_for_update())
    if (row.version if row else 0) != body.expected_version:
        fail("A newer saved version exists. Your draft is preserved. Open the saved template separately and reconcile before saving.", 409)
    previous = {v["id"]: v["name"] for v in row.snapshot["languages"]} if row else {}
    selected = []
    # Lock in a stable order against concurrent catalogue edits/status changes.
    catalogue = {r.id: r for r in db.scalars(select(Language).where(
        Language.id.in_(body.language_ids)).order_by(Language.id).with_for_update())}
    for language_id in body.language_ids:
        if str(language_id) in previous:
            name = previous[str(language_id)]
        else:
            language = catalogue.get(language_id)
            if not language or language.status != "active" or language.deleted_at is not None:
                fail(f"Language {language_id} is unavailable. Select an active Language Master entry.")
            name = language.name
        selected.append(dict(id=str(language_id), name=name))
    for index, item in enumerate(body.items, 1):
        photo = db.get(StellergoAsset, item.photo_id)
        if not photo or photo.template_id != body.id:
            fail(f"Row {index}: select a verified photograph uploaded for this template.")
    now = utcnow().isoformat()
    snapshot = dict(id=str(body.id), version=body.expected_version + 1, name=body.name, heading=body.heading,
                    languages=selected, items=[v.model_dump(mode="json") for v in body.items],
                    created_at=row.snapshot["created_at"] if row else now, updated_at=now,
                    created_by=row.snapshot["created_by"] if row else str(current.user.id),
                    updated_by=str(current.user.id))
    if row:
        row.version, row.snapshot = snapshot["version"], snapshot
    else:
        row = StellergoTemplateRow(id=body.id, version=1, snapshot=snapshot)
        db.add(row)
    db.flush()
    db.add(StellergoRevision(template_id=body.id, version=snapshot["version"], snapshot=snapshot))
    db.add(StellergoSaveReceipt(id=body.request_id, actor_id=current.user.id,
                               template_id=body.id, digest=digest, snapshot=snapshot))
    db.commit()
    return snapshot


def upload(db, actor, scope, data, filename, content_type, settings):
    current = authorize(db, actor)
    if content_type not in ("image/jpeg", "image/png", "image/webp"):
        fail("Choose a JPEG, PNG or WebP photograph.", 415)
    try:
        result = verify(io.BytesIO(data), filename, content_type, settings)
    except ValueError:
        fail("The photograph is invalid, oversized or does not match its declared image format.")
    if result.scanner_status != "clean":
        fail("Photograph verification did not confirm a clean image. Retry when the configured scanner is available.", 503)
    asset_id = uuid.uuid4()
    key = f"stellergo/{scope}/photos/{asset_id}.{result.extension}"
    try:
        storage = get_storage(settings)
        metadata = storage.put(key, io.BytesIO(data), result.content_type)
        if (metadata.size, metadata.checksum) != (result.size, result.checksum):
            fail("Photograph storage verification failed. No photograph was attached.", 503)
        if storage.head(key) != metadata:
            fail("Photograph storage verification failed. No photograph was attached.", 503)
    except HTTPException:
        raise
    except Exception:
        fail("Private photograph storage is unavailable. No photograph was attached.", 503)
    db.add(StellergoAsset(id=asset_id, template_id=scope, uploader_id=current.user.id, key=key,
                         content_type=result.content_type, size=result.size, checksum=result.checksum))
    db.commit()
    return dict(id=asset_id, template_id=scope, content_type=result.content_type, size=result.size, state="verified")


def photo(db, actor, scope, asset_id, settings):
    authorize(db, actor)
    asset = db.get(StellergoAsset, asset_id)
    if not asset or asset.template_id != scope:
        fail("Photograph not found in this template.", 404)
    try:
        with get_storage(settings).get(asset.key) as stream:
            data = stream.read(min(settings.max_upload_bytes, 10 * 1024 * 1024) + 1)
        if len(data) != asset.size or hashlib.sha256(data).hexdigest() != asset.checksum:
            fail("Photograph integrity could not be confirmed.", 503)
    except HTTPException:
        raise
    except Exception:
        fail("Private photograph could not be read. Retry; no placeholder is used in output.", 503)
    return data, asset.content_type
