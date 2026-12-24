"""Narrow read-only saved-template projection for original appointment participants."""
from sqlalchemy import select, func, and_, or_
from sqlalchemy.exc import SQLAlchemyError
from pydantic import ValidationError
from app.db.doctor_models import DoctorDirectory
from app.db.stellergo_models import StellergoTemplateRow, StellergoTemplateVisibility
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


def visible_to(db, appointment):
    """Criterion for the appointment Doctor's saved Zone (outer-join visibility first).

    No Zone is inferred for a Doctor without one: only All zones templates match.
    """
    visibility = StellergoTemplateVisibility
    zone_id = db.scalar(select(DoctorDirectory.zoneId).where(DoctorDirectory.id == appointment.doctor_id))
    allowed = [visibility.template_id.is_(None), visibility.mode == "all"]
    if zone_id:
        allowed.append(and_(visibility.mode == "zones", visibility.zone_ids.has_key(str(zone_id))))
    return or_(*allowed)


def saved_in_result(db, appointment, template_id, version):
    """A template retained by the current saved result outlives visibility changes."""
    last = db.scalar(select(results.Revision).where(results.Revision.appointment_id == appointment.id)
                     .order_by(results.Revision.revision.desc()).limit(1))
    saved = results.crypto().open(last).get("template_evidence") if last else None
    return bool(saved) and saved["id"] == str(template_id) and saved["version"] == version


def require_available(db, appointment, template_id, version):
    """Saved in this result, or visible on a confirmed appointment."""
    if saved_in_result(db, appointment, template_id, version):
        return
    visibility = StellergoTemplateVisibility
    if appointment.status == "confirmed" and db.scalar(
            select(StellergoTemplateRow.id).outerjoin(
                visibility, visibility.template_id == StellergoTemplateRow.id
            ).where(StellergoTemplateRow.id == template_id, StellergoTemplateRow.version == version,
                    visible_to(db, appointment))) is not None:
        return
    schedules.fail("This template is not available for this appointment. "
                   "Choose another or use template-less entry.", 404)


def choices(db, actor, appointment_id, limit, offset):
    _, appointment = results.authorized(db, actor, appointment_id)
    if appointment.status != "confirmed":
        return dict(items=[], total=0, limit=limit, offset=offset)
    try:
        latest = select(StellergoTemplateRow.id, func.max(StellergoTemplateRow.version).label("version")).group_by(
            StellergoTemplateRow.id).subquery()
        visibility = StellergoTemplateVisibility
        visible = select(latest.c.id, latest.c.version).outerjoin(
            visibility, visibility.template_id == latest.c.id).where(visible_to(db, appointment)).subquery()
        total = db.scalar(select(func.count()).select_from(visible))
        rows = db.execute(select(StellergoTemplateRow.id, StellergoTemplateRow.version,
                                 StellergoTemplateRow.snapshot["name"].astext.label("name"),
                                 StellergoTemplateRow.pdf["status"].astext.label("pdf_status")).join(
            visible, and_(StellergoTemplateRow.id == visible.c.id, StellergoTemplateRow.version == visible.c.version)
        ).order_by(StellergoTemplateRow.id).limit(limit).offset(offset))
        return dict(items=[dict(id=r.id, version=r.version, name=r.name, pdf_ready=r.pdf_status == "ready") for r in rows],
                    total=total, limit=limit, offset=offset)
    except SQLAlchemyError:
        storage_error(db)


def detail(db, actor, appointment_id, template_id, version):
    _, appointment = results.authorized(db, actor, appointment_id)
    try:
        require_available(db, appointment, template_id, version)
        return projection(db, template_id, version)
    except SQLAlchemyError:
        storage_error(db)


def pdf(db, actor, appointment_id, template_id, version, settings):
    _, appointment = results.authorized(db, actor, appointment_id)
    try:
        require_available(db, appointment, template_id, version)
        row = db.get(StellergoTemplateRow, (template_id, version))
    except SQLAlchemyError:
        storage_error(db)
    if not row:
        schedules.fail("Saved template version not found.", 404)
    if not isinstance(row.pdf, dict) or row.pdf.get("status") != "ready":
        schedules.fail("This template version does not have a ready PDF.", 409)
    from app.services.stellergo import read_private
    return read_private(row.pdf, settings, "PDF")


def evidence(db, appointment, selection, rows):
    """Validate complete ordered associations; names remain reviewed clinical text."""
    if selection is None:
        if any(r.get("template_item_id") for r in rows):
            schedules.fail("Template row associations require a saved template version.", 422)
        return None
    try:
        require_available(db, appointment, selection.id, selection.version)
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
