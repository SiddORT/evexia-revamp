"""Reusable authored names and retained verified image metadata, not inventory."""
from sqlalchemy import select, func, text, cast, Text
from app.core.security import utcnow
from app.db.language_models import Language
from app.db.stellergo_models import StellergoAllergen
from app.db.zone_models import Zone
from app.services.stellergo import authorize, fail


def filters(query="", language_id=None, status="all", zone_id=None):
    criteria = []
    if zone_id is not None:
        criteria.append(StellergoAllergen.snapshot["zone_ids"].contains([str(zone_id)]))
    if language_id is not None:
        # Match only a nonblank authored value for this exact saved identity.
        criteria.append(func.length(func.btrim(
            StellergoAllergen.snapshot["texts"][str(language_id)].astext,
            " \t\n\r\v\f\x1c\x1d\x1e\x1f\x85\xa0\u1680"
            "\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a"
            "\u2028\u2029\u202f\u205f\u3000")) > 0)
    if status != "all":
        criteria.append(func.coalesce(StellergoAllergen.snapshot["status"].astext, "active") == status)
    if query:
        term = "%" + query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        # JSON text search is bounded by paging and parameterized; no translation
        # inference or joins to the clinical/inventory allergen catalogue.
        criteria.append(StellergoAllergen.name.ilike(term, escape="\\") |
                        StellergoAllergen.snapshot["texts"].astext.ilike(term, escape="\\"))
    return criteria


def presented(db, snapshots):
    """Label saved identities without dropping references retired from the master."""
    ids = {value for snap in snapshots for value in snap.get("zone_ids", [])}
    labels = {str(r.id): r for r in db.scalars(select(Zone).where(Zone.id.in_(ids)))} if ids else {}
    return [dict({key: value for key, value in snap.items() if key != "_transfer_receipt"},
        zone_ids=snap.get("zone_ids", []), zones=[
        dict(id=value, name=labels[value].name if value in labels else f"Unavailable zone ({value})",
             eligible=value in labels and labels[value].status == "active" and labels[value].deleted_at is None)
        for value in snap.get("zone_ids", [])]) for snap in snapshots]


def listing(db, actor, query, limit, offset, language_id=None, status="all", zone_id=None):
    authorize(db, actor)
    criteria = filters(query, language_id, status, zone_id)
    total = db.scalar(select(func.count()).select_from(StellergoAllergen).where(*criteria))
    rows = db.scalars(select(StellergoAllergen).where(*criteria).order_by(
        StellergoAllergen.name, StellergoAllergen.id).limit(limit).offset(offset))
    return dict(items=presented(db, [r.snapshot for r in rows]), total=total, limit=limit, offset=offset)


def detail(db, actor, allergen_id):
    authorize(db, actor)
    row = db.get(StellergoAllergen, allergen_id)
    if not row:
        fail("Library allergen not found.", 404)
    return presented(db, [row.snapshot])[0]


def zone_choices(db, actor, query, limit, offset, saved=False):
    authorize(db, actor)
    used = select(StellergoAllergen.id).where(
        StellergoAllergen.snapshot["zone_ids"].has_key(cast(Zone.id, Text))).exists()
    criteria = [used] if saved else [Zone.status == "active", Zone.deleted_at.is_(None)]
    if query:
        term = "%" + query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        criteria.append(Zone.name.ilike(term, escape="\\"))
    total = db.scalar(select(func.count()).select_from(Zone).where(*criteria))
    rows = db.scalars(select(Zone).where(*criteria).order_by(Zone.name, Zone.id).limit(limit).offset(offset))
    return dict(items=[dict(id=r.id, name=r.name, eligible=r.status == "active" and r.deleted_at is None)
                       for r in rows], total=total, limit=limit, offset=offset)


def validate_zones(db, values, old=()):
    values = sorted({str(value) for value in values})
    choices = {str(r.id): r for r in db.scalars(select(Zone).where(Zone.id.in_(values))
               .order_by(Zone.id).execution_options(populate_existing=True).with_for_update())} if values else {}
    for value in values:
        if value in old:
            continue
        zone = choices.get(value)
        if not zone or zone.status != "active" or zone.deleted_at is not None:
            fail(f"Zone {value} is unavailable for a new assignment.")
    return values


def language_choices(db, actor, query, limit, offset):
    authorize(db, actor)
    # Include retired Language Master identities used by saved library entries.
    used = select(StellergoAllergen.id).where(
        StellergoAllergen.snapshot["texts"].has_key(cast(Language.id, Text))
    ).exists()
    criteria = [used]
    if query:
        term = "%" + query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        criteria.append(Language.name.ilike(term, escape="\\"))
    total = db.scalar(select(func.count()).select_from(Language).where(*criteria))
    rows = db.scalars(select(Language).where(*criteria).order_by(
        Language.name, Language.id).limit(limit).offset(offset))
    return dict(items=[dict(id=r.id, name=r.name) for r in rows],
                total=total, limit=limit, offset=offset)


def set_status(db, actor, allergen_id, body):
    authorize(db, actor, "status")
    db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:scope, 0))"),
               {"scope": f"stellergo-allergen:{allergen_id}"})
    row = db.scalar(select(StellergoAllergen).where(
        StellergoAllergen.id == allergen_id).with_for_update())
    if not row:
        fail("Library allergen not found.", 404)
    if row.revision != body.expected_revision:
        fail("This library entry changed. Review its latest status and revision before deciding again.", 409)
    row.snapshot = dict(row.snapshot, status=body.status, revision=row.revision + 1,
                        updated_at=utcnow().isoformat())
    row.revision += 1
    db.commit()
    return presented(db, [row.snapshot])[0]


def save(db, actor, body, *, commit=True):
    authorize(db, actor, "edit" if body.expected_revision else "add")
    # Serialize creation/name admission with first-time setup, including exact
    # equivalents under other IDs. Ordinary revision/row locks remain in force.
    seed_admission_lock(db)
    db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:scope, 0))"),
               {"scope": f"stellergo-allergen:{body.id}"})
    row = db.scalar(select(StellergoAllergen).where(StellergoAllergen.id == body.id).with_for_update())
    if (row.revision if row else 0) != body.expected_revision:
        fail("This library entry changed. Your draft is preserved. Explicitly review the saved entry before editing again.", 409)
    old_texts = row.snapshot["texts"] if row else {}
    old_zones = row.snapshot.get("zone_ids", []) if row else []
    choices = {r.id: r for r in db.scalars(select(Language).where(
        Language.id.in_(body.texts)).order_by(Language.id).with_for_update())}
    for language_id, value in body.texts.items():
        language = choices.get(language_id)
        # Unchanged historical translations survive catalogue retirement.
        if old_texts.get(str(language_id)) == value:
            continue
        if not language or language.status != "active" or language.deleted_at is not None:
            fail(f"Language {language_id} is unavailable for a changed translation.")
    zone_ids = validate_zones(db, body.zone_ids if body.zone_ids is not None else old_zones, old_zones)
    now = utcnow().isoformat()
    snapshot = dict(id=str(body.id), revision=body.expected_revision + 1, name=body.name,
        status=row.snapshot.get("status", "active") if row else "active",
        texts={str(k): v for k, v in body.texts.items()},
        zone_ids=zone_ids,
        photo=row.snapshot["photo"] if row else None,
        photos=row.snapshot["photos"] if row else [],
        created_at=row.snapshot["created_at"] if row else now, updated_at=now)
    # Durable import receipts must survive later name/translation revisions.
    if row and "_transfer_receipt" in row.snapshot:
        snapshot["_transfer_receipt"] = row.snapshot["_transfer_receipt"]
    if row:
        row.revision, row.name, row.snapshot = snapshot["revision"], body.name, snapshot
    else:
        row = StellergoAllergen(id=body.id, revision=1, name=body.name, snapshot=snapshot)
        db.add(row)
    if commit:
        db.commit()
    else:
        db.flush()
    return presented(db, [row.snapshot])[0]


def seed_admission_lock(db):
    if not db.scalar(text("SELECT pg_try_advisory_xact_lock(hashtextextended(:scope, 0))"),
                     {"scope": "stellergo-library-seed-admission"}):
        fail("Another library save or setup step is active. Reconcile setup status before retrying.", 409)
