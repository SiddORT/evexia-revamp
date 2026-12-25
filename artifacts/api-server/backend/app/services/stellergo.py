"""Protected shared blank templates with immutable, versioned saved snapshots."""
import hashlib
import io
import json
import logging
import re
import uuid
from sqlalchemy import select, func, text, and_
from sqlalchemy.exc import SQLAlchemyError
from fastapi import HTTPException
from app.core.security import utcnow
from app.db.language_models import Language
from app.db.stellergo_models import StellergoTemplateRow, StellergoAllergen, StellergoTemplateVisibility
from app.db.zone_models import Zone
from app.schemas.stellergo import StellergoSelection
from app.services.auth import revalidate_identity
from app.services.capability_policy import allowed, readable
from app.services.storage import get_storage
from app.services.verification import verify
from app.services.zones import label as actor_label


logger = logging.getLogger(__name__)
_TEMPLATE_RELATION = re.compile(
    r'\b(?:FROM|JOIN|INTO|UPDATE)\s+(?:"?public"?\.)?"?'
    r'(stellergo_templates|stellergo_allergens|stellergo_revisions|stellergo_assets|stellergo_save_receipts)"?(?=[\s.(]|$)',
    re.IGNORECASE,
)


class StellergoError(HTTPException):
    """Only fixed feature-owned guidance; never provider/SQL exception strings."""


def fail(message, status=422):
    raise StellergoError(status, message)


def authorize(db, actor, action=None):
    """`None` reads with any Stellergo grant; a tuple names alternative grants."""
    current = revalidate_identity(db, actor, lock=True)
    if not (readable(current, "stellergo") if action is None else allowed(current, "stellergo", action)):
        fail("Stellergo Kit Test permission is required.", 403)
    return current


def ready(db):
    db.execute(text("SELECT id,version,snapshot,source_digest,request_ids,receipts,pdf FROM stellergo_templates LIMIT 0"))
    db.execute(text("SELECT id,revision,name,snapshot FROM stellergo_allergens LIMIT 0"))
    for table, name, function, kind in (
            ("stellergo_templates", "stellergo_version_guard", "stellergo_version_guard_fn", 31),
            ("stellergo_templates", "stellergo_version_no_truncate", "stellergo_version_guard_fn", 34),
            ("stellergo_allergens", "stellergo_library_guard", "stellergo_library_guard_fn", 31),
            ("stellergo_allergens", "stellergo_library_no_truncate", "stellergo_library_guard_fn", 34)):
        if not db.scalar(text("""
            SELECT EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
            WHERE tgrelid=CAST(:table AS regclass) AND tgname=:name
              AND tgenabled='O' AND NOT tgisinternal AND tgtype=:kind AND p.proname=:function)
        """), {"table": table, "name": name, "function": function, "kind": kind}):
            raise RuntimeError("Stellergo retained-content guards required")
    if db.scalar(text("""
        SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname=current_schema() AND c.relkind IN ('r','p')
          AND c.relname IN ('stellergo_templates','stellergo_allergens',
                           'stellergo_revisions','stellergo_assets','stellergo_save_receipts')
    """)) != 2:
        raise RuntimeError("Stellergo two-table transition required")


def ready_visibility(db):
    """Successor probe, kept separate so predecessor contracts stay stable."""
    db.execute(text("SELECT template_id,mode,zone_ids,updated_by,updated_at FROM stellergo_template_visibility LIMIT 0"))


def legacy_ready(db):
    """Historical ancestry only; never claim the library works on four tables."""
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
                     category, action if action in {"languages", "listing", "save", "detail", "authorize", "upload", "photo", "library", "pdf"} else "unspecified",
                     state, relation.group(1).lower() if relation else "unconfirmed", request_id)
        db.rollback()
        fail("Template storage is unavailable. Preserve your draft and use Retry. If this persists, ask the administrator to check template database availability. Inspect saved versions before starting a new save.", 503)
    except Exception:
        db.rollback()
        raise


def languages(db, actor, query, limit, offset):
    from app.services.stellergo_translation import language_code
    authorize(db, actor)
    criteria = [Language.status == "active", Language.deleted_at.is_(None)]
    if query:
        criteria.append(Language.name.ilike("%" + query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%", escape="\\"))
    total = db.scalar(select(func.count()).select_from(Language).where(*criteria))
    rows = db.scalars(select(Language).where(*criteria).order_by(Language.name, Language.id).limit(limit).offset(offset))
    return dict(items=[dict(id=r.id, name=r.name, translation_code=language_code(r.name)) for r in rows], total=total, limit=limit, offset=offset)


def language_labels(db, actor, ids):
    from app.services.stellergo_translation import language_code
    authorize(db, actor)
    rows = db.scalars(select(Language).where(Language.id.in_(ids)).order_by(Language.id))
    items = [dict(id=r.id, name=r.name, translation_code=language_code(r.name)) for r in rows]
    return dict(items=items, total=len(items), limit=len(ids), offset=0)


def _actor_name(db, raw_id):
    if not raw_id:
        return None
    try:
        user_id = raw_id if isinstance(raw_id, uuid.UUID) else uuid.UUID(str(raw_id))
    except (ValueError, TypeError, AttributeError):
        return None
    return actor_label(db, user_id)


def listing(db, actor, limit, offset):
    authorize(db, actor)
    latest = select(StellergoTemplateRow.id, func.max(StellergoTemplateRow.version).label("v")).group_by(
        StellergoTemplateRow.id).subquery()
    total = db.scalar(select(func.count()).select_from(latest))
    rows = db.scalars(select(StellergoTemplateRow).join(latest, and_(
        StellergoTemplateRow.id == latest.c.id, StellergoTemplateRow.version == latest.c.v)
    ).order_by(StellergoTemplateRow.id).limit(limit).offset(offset))
    return dict(items=[view(db, r) for r in rows], total=total, limit=limit, offset=offset)


def visibility_view(db, template_id):
    row = db.get(StellergoTemplateVisibility, template_id)
    if not row:
        return dict(mode="all", zone_ids=[], zones=[])
    zones = db.scalars(select(Zone).where(Zone.id.in_([uuid.UUID(v) for v in row.zone_ids]))
                       .order_by(Zone.name, Zone.id)) if row.zone_ids else []
    return dict(mode=row.mode, zone_ids=row.zone_ids, zones=[
        dict(id=z.id, name=z.name, eligible=z.status == "active" and z.deleted_at is None) for z in zones])


def _store_visibility(db, actor_id, template_id, body):
    """Caller holds the logical-template lock."""
    from app.services.stellergo_library import validate_zones
    row = db.get(StellergoTemplateVisibility, template_id)
    # Retired zones already saved may be retained; only active ones are added.
    zone_ids = validate_zones(db, body.zone_ids, row.zone_ids if row else ())
    if not row:
        row = StellergoTemplateVisibility(template_id=template_id)
        db.add(row)
    row.mode, row.zone_ids, row.updated_by, row.updated_at = body.mode, zone_ids, actor_id, utcnow()
    db.flush()


def set_visibility(db, actor, template_id, body):
    current = authorize(db, actor, "status")
    db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:scope, 0))"), {"scope": f"stellergo:{template_id}"})
    version_row(db, template_id)
    _store_visibility(db, current.user.id, template_id, body)
    result = visibility_view(db, template_id)
    db.commit()
    return result


def view(db, row):
    snap = row.snapshot
    return dict(
        snap,
        visibility=visibility_view(db, row.id),
        source_digest=row.source_digest,
        pdf=row.pdf,
        created_by_name=_actor_name(db, snap.get("created_by")),
        updated_by_name=_actor_name(db, snap.get("updated_by")),
    )


def version_row(db, template_id, version=None, *, lock=False):
    query = select(StellergoTemplateRow).where(StellergoTemplateRow.id == template_id)
    if version is not None:
        query = query.where(StellergoTemplateRow.version == version)
    query = query.order_by(StellergoTemplateRow.version.desc()).limit(1)
    if lock:
        query = query.with_for_update()
    row = db.scalar(query)
    if not row:
        fail("Saved template version not found.", 404)
    return row


def detail(db, actor, template_id, version=None):
    authorize(db, actor)
    return view(db, version_row(db, template_id, version))


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"),
                                     ensure_ascii=False).encode()).hexdigest()


def save(db, actor, body):
    current = authorize(db, actor, "edit" if body.expected_version else "add")
    # Lock request identity globally as well as logical-template creation.
    db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:scope, 0))"), {"scope": f"stellergo-request:{body.request_id}"})
    db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:scope, 0))"), {"scope": f"stellergo:{body.id}"})
    payload = body.model_dump(mode="json")
    if payload["visibility"] is None:
        # Preserve the canonical body of saves made before visibility existed.
        del payload["visibility"]
    request_digest = digest(payload)
    saved = db.scalar(select(StellergoTemplateRow).where(
        StellergoTemplateRow.request_ids.any(body.request_id)))
    if saved:
        receipt = next(r for r in saved.receipts if r["id"] == str(body.request_id))
        if receipt["actor_id"] != str(current.user.id) or saved.id != body.id or receipt["digest"] != request_digest:
            fail("This save reference belongs to a different request. Inspect saved versions before creating a new save.", 409)
        return view(db, saved)
    if not all(isinstance(item, StellergoSelection) for item in body.items):
        fail("Select reviewed allergens from the reusable library. Legacy row bodies are supported only for successful-save recovery.", 409)
    row = db.scalar(select(StellergoTemplateRow).where(StellergoTemplateRow.id == body.id).order_by(
        StellergoTemplateRow.version.desc()).limit(1).with_for_update())
    if (row.version if row else 0) != body.expected_version:
        fail("A newer saved version exists. Your draft is preserved. Open the saved template separately and reconcile before saving.", 409)
    if not row and body.visibility is None:
        fail("Choose who can see this template.")
    if row and body.visibility is not None:
        fail("Change the visibility of a saved template with its visibility control.")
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
    entries = {r.id: r for r in db.scalars(select(StellergoAllergen).where(
        StellergoAllergen.id.in_([i.id for i in body.items])).order_by(
            StellergoAllergen.id).with_for_update())}
    items = []
    for index, item in enumerate(body.items, 1):
        entry = entries.get(item.id)
        if entry and entry.snapshot.get("status", "active") != "active":
            fail(f"Row {index}, {entry.name}: this library entry is inactive. Your draft content is preserved. "
                 "Review the selection; a new template version cannot use inactive entries. "
                 "Previously saved versions and PDFs remain unchanged.", 409)
        if not entry or entry.revision != item.revision:
            fail(f"Row {index}: allergen {item.id} changed or is unavailable. Preserve your draft; explicitly refresh and review this selection before saving.", 409)
        data = entry.snapshot
        if not any(value.strip() for value in data["texts"].values()):
            fail(f"Row {index}, {entry.name}: add at least one authored library name first.")
        photo = data.get("photo")
        if not photo or photo.get("state") != "verified":
            fail(f"Row {index}, {entry.name}: attach a verified library photograph first.")
        items.append(dict(id=str(item.id), revision=item.revision, photo_id=photo["id"], photo=photo,
                          # Freeze missing names as blank cells. Never substitute
                          # another language or look up translations on reopen.
                          texts={l["id"]: data["texts"].get(l["id"], "") for l in selected}))
    now = utcnow().isoformat()
    snapshot = dict(id=str(body.id), version=body.expected_version + 1, name=body.name, heading=body.heading,
                    languages=selected, items=items,
                    created_at=row.snapshot["created_at"] if row else now, updated_at=now,
                    created_by=row.snapshot["created_by"] if row else str(current.user.id),
                    updated_by=str(current.user.id))
    row = StellergoTemplateRow(id=body.id, version=snapshot["version"], snapshot=snapshot,
        source_digest=digest(snapshot), request_ids=[body.request_id],
        receipts=[dict(id=str(body.request_id), actor_id=str(current.user.id), digest=request_digest,
                       snapshot=snapshot)], pdf=dict(status="pending"))
    db.add(row)
    if body.visibility is not None:
        _store_visibility(db, current.user.id, body.id, body.visibility)
    db.commit()
    return view(db, row)


def upload(db, actor, scope, expected_revision, data, filename, content_type, settings, *, commit=True):
    authorize(db, actor, ("add", "edit"))
    entry = db.scalar(select(StellergoAllergen).where(StellergoAllergen.id == scope).with_for_update())
    if not entry:
        fail("Save the library entry before attaching its photograph.", 404)
    if entry.revision != expected_revision:
        fail("This library entry changed. Preserve your draft and explicitly review the saved entry before retrying.", 409)
    if content_type not in ("image/jpeg", "image/png", "image/webp"):
        fail("Choose a JPEG, PNG or WebP photograph.", 415)
    try:
        result = verify(io.BytesIO(data), filename, content_type, settings)
    except ValueError:
        fail("The photograph is invalid, oversized or does not match its declared image format.")
    if result.scanner_status != "clean":
        fail("Photograph verification did not confirm a clean image. Retry when the configured scanner is available.", 503)
    asset_id = uuid.uuid4()
    key = f"stellergo/allergens/{scope}/photos/{asset_id}.{result.extension}"
    try:
        storage = get_storage(settings)
        metadata = storage.put(key, io.BytesIO(data), result.content_type)
        if (metadata.content_type, metadata.size, metadata.checksum) != (result.content_type, result.size, result.checksum):
            fail("Photograph storage verification failed. No photograph was attached.", 503)
        if storage.head(key) != metadata:
            fail("Photograph storage verification failed. No photograph was attached.", 503)
    except HTTPException:
        raise
    except Exception:
        fail("Private photograph storage is unavailable. No photograph was attached.", 503)
    photo = dict(id=str(asset_id), key=key, content_type=result.content_type, size=result.size,
                 checksum=result.checksum, state="verified")
    snapshot = dict(entry.snapshot, revision=entry.revision + 1, photo=photo,
                    photos=[*entry.snapshot["photos"], photo], updated_at=utcnow().isoformat())
    entry.revision += 1
    entry.snapshot = snapshot
    if commit:
        db.commit()
    else:
        db.flush()
    return entry.snapshot


def photo(db, actor, scope, asset_id, settings, version=None, *, library=False):
    authorize(db, actor)
    if library:
        entry = db.get(StellergoAllergen, scope)
        candidates = entry.snapshot["photos"] if entry else []
    else:
        candidates = [i["photo"] for i in version_row(db, scope, version).snapshot["items"]]
    asset = next((p for p in candidates if p["id"] == str(asset_id)), None)
    if not asset:
        fail("Photograph not found in this saved scope.", 404)
    return read_private(asset, settings, "Photograph")


def read_private(asset, settings, label):
    try:
        with get_storage(settings).get(asset["key"]) as stream:
            data = stream.read(min(settings.max_upload_bytes, 10 * 1024 * 1024) + 1)
        if len(data) != asset["size"] or hashlib.sha256(data).hexdigest() != asset["checksum"]:
            fail(f"{label} integrity could not be confirmed.", 503)
    except HTTPException:
        raise
    except Exception:
        fail(f"Private {label.lower()} could not be read. Retry; no placeholder is used in output.", 503)
    return data, asset["content_type"]
