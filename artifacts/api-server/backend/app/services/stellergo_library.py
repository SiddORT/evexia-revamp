"""Reusable authored names and retained verified image metadata, not inventory."""
from sqlalchemy import select, func, text
from app.core.security import utcnow
from app.db.language_models import Language
from app.db.stellergo_models import StellergoAllergen
from app.services.stellergo import authorize, fail


def listing(db, actor, query, limit, offset):
    authorize(db, actor)
    criteria = []
    if query:
        term = "%" + query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        # JSON text search is bounded by paging and parameterized; no translation
        # inference or joins to the clinical/inventory allergen catalogue.
        criteria.append(StellergoAllergen.name.ilike(term, escape="\\") |
                        StellergoAllergen.snapshot["texts"].astext.ilike(term, escape="\\"))
    total = db.scalar(select(func.count()).select_from(StellergoAllergen).where(*criteria))
    rows = db.scalars(select(StellergoAllergen).where(*criteria).order_by(
        StellergoAllergen.name, StellergoAllergen.id).limit(limit).offset(offset))
    return dict(items=[r.snapshot for r in rows], total=total, limit=limit, offset=offset)


def detail(db, actor, allergen_id):
    authorize(db, actor)
    row = db.get(StellergoAllergen, allergen_id)
    if not row:
        fail("Library allergen not found.", 404)
    return row.snapshot


def save(db, actor, body):
    authorize(db, actor)
    db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:scope, 0))"),
               {"scope": f"stellergo-allergen:{body.id}"})
    row = db.scalar(select(StellergoAllergen).where(StellergoAllergen.id == body.id).with_for_update())
    if (row.revision if row else 0) != body.expected_revision:
        fail("This library entry changed. Your draft is preserved. Explicitly review the saved entry before editing again.", 409)
    old_texts = row.snapshot["texts"] if row else {}
    choices = {r.id: r for r in db.scalars(select(Language).where(
        Language.id.in_(body.texts)).order_by(Language.id).with_for_update())}
    for language_id, value in body.texts.items():
        language = choices.get(language_id)
        # Unchanged historical translations survive catalogue retirement.
        if old_texts.get(str(language_id)) == value:
            continue
        if not language or language.status != "active" or language.deleted_at is not None:
            fail(f"Language {language_id} is unavailable for a changed translation.")
    now = utcnow().isoformat()
    snapshot = dict(id=str(body.id), revision=body.expected_revision + 1, name=body.name,
        texts={str(k): v for k, v in body.texts.items()},
        photo=row.snapshot["photo"] if row else None,
        photos=row.snapshot["photos"] if row else [],
        created_at=row.snapshot["created_at"] if row else now, updated_at=now)
    if row:
        row.revision, row.name, row.snapshot = snapshot["revision"], body.name, snapshot
    else:
        row = StellergoAllergen(id=body.id, revision=1, name=body.name, snapshot=snapshot)
        db.add(row)
    db.commit()
    return row.snapshot
