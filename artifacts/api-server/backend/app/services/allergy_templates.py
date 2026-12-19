"""Narrow read-only saved-template projection for original appointment participants."""
from sqlalchemy import select, func, and_
from sqlalchemy.exc import SQLAlchemyError
from pydantic import ValidationError
from app.db.stellergo_models import StellergoTemplateRow
from app.schemas.allergy_results import AllergyEntryTemplate
from app.services import allergy_results as results, allergy_schedules as schedules


def projection(db, template_id, version):
    """Internal: caller must first authorize the appointment. No library reads."""
    row = db.get(StellergoTemplateRow, (template_id, version))
    if not row:
        schedules.fail("This saved template version is unavailable. Your draft is kept; retry or use manual entry.", 404)
    source = row.snapshot
    try:
        return AllergyEntryTemplate.model_validate(dict(
            id=row.id, version=row.version, name=source["name"], heading=source["heading"],
            languages=[dict(id=l["id"], name=l["name"]) for l in source["languages"]],
            items=[dict(id=i["id"], texts=i["texts"]) for i in source["items"]],
        )).model_dump(mode="json")
    except (ValidationError, KeyError, TypeError):
        schedules.fail("Saved template labels are unavailable. Keep your draft and ask the administrator to inspect this version.", 503)


def storage_error(db):
    db.rollback()
    schedules.fail("Saved template storage is unavailable. Your draft is kept. Retry or continue without a template.", 503)


def choices(db, actor, appointment_id, limit, offset):
    results.authorized(db, actor, appointment_id)
    try:
        latest = select(StellergoTemplateRow.id, func.max(StellergoTemplateRow.version).label("version")).group_by(
            StellergoTemplateRow.id).subquery()
        total = db.scalar(select(func.count()).select_from(latest))
        rows = db.execute(select(StellergoTemplateRow.id, StellergoTemplateRow.version,
                                 StellergoTemplateRow.snapshot["name"].astext.label("name"),
                                 StellergoTemplateRow.pdf["status"].astext.label("pdf_status")).join(
            latest, and_(StellergoTemplateRow.id == latest.c.id, StellergoTemplateRow.version == latest.c.version)
        ).order_by(StellergoTemplateRow.id).limit(limit).offset(offset))
        return dict(items=[dict(id=r.id, version=r.version, name=r.name, pdf_ready=r.pdf_status == "ready") for r in rows],
                    total=total, limit=limit, offset=offset)
    except SQLAlchemyError:
        storage_error(db)


def detail(db, actor, appointment_id, template_id, version):
    results.authorized(db, actor, appointment_id)
    try:
        return projection(db, template_id, version)
    except SQLAlchemyError:
        storage_error(db)


def pdf(db, actor, appointment_id, template_id, version, settings):
    results.authorized(db, actor, appointment_id)
    try:
        row = db.get(StellergoTemplateRow, (template_id, version))
    except SQLAlchemyError:
        storage_error(db)
    if not row:
        schedules.fail("Saved template version not found.", 404)
    if not isinstance(row.pdf, dict) or row.pdf.get("status") != "ready":
        schedules.fail("This template version does not have a ready PDF.", 409)
    from app.services.stellergo import read_private
    return read_private(row.pdf, settings, "PDF")


def evidence(db, selection, rows):
    """Validate complete ordered associations; names remain reviewed clinical text."""
    if selection is None:
        if any(r.get("template_item_id") for r in rows):
            schedules.fail("Template row associations require a saved template version.", 422)
        return None
    try:
        source = projection(db, selection.id, selection.version)
    except SQLAlchemyError:
        storage_error(db)
    if str(selection.language_id) not in {l["id"] for l in source["languages"]}:
        schedules.fail("Choose one of this saved template's languages for clinical naming.", 422)
    controls = {str(key): value for key, value in selection.controls.items()}
    if not set(controls).issubset({i["id"] for i in source["items"]}):
        schedules.fail("Control associations must belong to the selected saved template.", 422)
    if [r.get("template_item_id") for r in rows] != [i["id"] for i in source["items"] if i["id"] not in controls]:
        schedules.fail("Retain every template item once, as an ordered allergen or an explicitly associated shared control.", 422)
    # Labels are evidence, not translations. A caller may explicitly resolve an
    # unfamiliar control label, but cannot relabel a known control as its opposite.
    for item in source["items"]:
        known = {s.strip().casefold() for s in item["texts"].values()} & {"histamine", "saline"}
        chosen = controls.get(item["id"])
        if known and (not chosen or (len(known) == 1 and chosen not in known)):
            schedules.fail("Associate this saved control label explicitly with its matching shared control.", 422)
    return dict(source, language_id=str(selection.language_id), **({"controls": controls} if controls else {}))
