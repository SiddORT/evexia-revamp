"""Protected shared authoring; no configuration change requeues blocked history."""
import uuid
from sqlalchemy import select, func, text
from sqlalchemy.exc import IntegrityError
from fastapi import HTTPException
from app.db.order_notification_models import OrderEventTemplate as Template
from app.db.models import AuditEvent
from app.services.capability_policy import authorize, is_super_admin
from app.services.notification_catalog import SLOTS, ALL_CHANNELS, audiences
from app.schemas.order_notifications import OrderNotificationTemplateInput as TemplateInput
from app.services.immunotherapy_placement_notification import ASSIGNMENT, VARIABLES as PLACEMENT_VARIABLES

FIELDS = {"eventKey": "event_key", "dltId": "dlt_id", "providerTemplate": "provider_template"}


LIBRARY_LIMIT = 250


def present(row, readiness="not_assigned", blockers=()):
    return dict(id=row.id, channel=row.channel, eventKey=row.event_key, name=row.name,
                enabled=row.enabled, version=row.version, subject=row.subject, html=row.html,
                text=row.text, dltId=row.dlt_id, providerTemplate=row.provider_template,
                language=row.language, parameters=row.parameters, readiness=readiness,
                blockers=list(blockers), audiences=audiences(
                    "mr_immunotherapy_placed" if row.event_key == ASSIGNMENT else row.event_key))


def listing(db, actor, settings):
    authorize(db, actor, "setting_templates")
    from app.services.order_notification_transport import readiness, blockers
    rows = list(db.scalars(select(Template).order_by(Template.channel, Template.name)
                           .limit(LIBRARY_LIMIT + 1)))
    if len(rows) > LIBRARY_LIMIT:
        raise HTTPException(503, "The shared template library exceeds its safe limit.")
    items, senders = [], {}
    for row in rows:
        if not row.event_key:
            items.append(present(row))
            continue
        code = readiness(db, settings, row.channel, row)[0]
        items.append(present(row, code or "ready", blockers(db, settings, row.channel, row, senders)))
    db.commit()
    events = [dict(key=key, label=slot["label"], variables=list(slot["variables"]),
                   channels=list(slot["channels"])) for key, slot in SLOTS.items()]
    events.append(dict(key=ASSIGNMENT, label="MR Immunotherapy order placement · SMS/WABA authoring only",
                       variables=list(PLACEMENT_VARIABLES), channels=list(ALL_CHANNELS[1:])))
    every = dict.fromkeys(name for event in events for name in event["variables"])
    return dict(items=items, events=events, variables=list(every))


def mutate(db, actor, body, identity=None, *, delete=False):
    try:
        current = authorize(db, actor, "setting_templates", "delete" if delete else "edit" if identity else "add")
        # One bounded global lock covers creates, deletes and nullable assignment
        # changes; the unique index is an independent competing-writer guard.
        db.execute(text("SELECT pg_advisory_xact_lock(89750975)"))
        row = db.scalar(select(Template).where(Template.id == identity).with_for_update()) if identity else None
        if identity and not row:
            raise HTTPException(404, "Template unavailable. Your draft is preserved.")
        if row and row.version != body.version:
            raise HTTPException(409, "Template changed. Your draft is preserved; load latest separately and reconcile.")
        if not is_super_admin(current):
            changes_delivery = (bool(row and row.enabled) if delete else
                body.enabled != bool(row and row.enabled)
                or bool(row and row.enabled and row.event_key != body.eventKey))
            if changes_delivery:
                raise HTTPException(403, "Delivery activation, deactivation and live event reassignment remain protected. Keep the current delivery state; your draft is preserved.")
        if delete:
            db.delete(row)
        else:
            if row and row.channel != body.channel:
                raise HTTPException(422, "Channel cannot change. Create a separate template.")
            if not row:
                if db.scalar(select(func.count()).select_from(Template)) >= LIBRARY_LIMIT:
                    raise HTTPException(422, f"The shared library supports at most {LIBRARY_LIMIT} templates.")
                row = Template(id=uuid.uuid4(), version=1, created_by=current.user.id)
                db.add(row)
            else:
                row.version += 1
            for field in TemplateInput.model_fields:
                setattr(row, FIELDS.get(field, field), getattr(body, field))
            row.updated_by = current.user.id
        db.add(AuditEvent(actor_id=current.user.id, session_id=current.session_id,
                         action="order_template_deleted" if delete else "order_template_saved",
                         resource_type="order_event_template", resource_id=row.id, outcome="success",
                         request_id=db.info.get("request_id")))
        db.flush()
        result = {"deleted": True} if delete else present(row, "load_readiness")
        db.commit()
        return result
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "That channel already has this name or event assignment. Your draft is preserved.") from None
    except Exception:
        db.rollback()
        raise


def set_state(db, actor, identity, body):
    """Super Admin on/off switch for one saved message on its own channel."""
    try:
        current = authorize(db, actor, "setting_templates", "edit")
        if not is_super_admin(current):
            raise HTTPException(403, "Only the Super Admin can switch messages on or off.")
        db.execute(text("SELECT pg_advisory_xact_lock(89750975)"))
        row = db.scalar(select(Template).where(Template.id == identity).with_for_update())
        if not row:
            raise HTTPException(404, "Template unavailable. Load latest.")
        if row.version != body.version:
            raise HTTPException(409, "Template changed. Load latest and try again.")
        if body.enabled and row.event_key == ASSIGNMENT and row.channel != "email":
            raise HTTPException(409, "This entry is authoring only and never sends.")
        row.enabled = body.enabled
        row.version += 1
        row.updated_by = current.user.id
        db.add(AuditEvent(actor_id=current.user.id, session_id=current.session_id,
                          action="order_template_" + ("enabled" if body.enabled else "disabled"),
                          resource_type="order_event_template", resource_id=row.id, outcome="success",
                          request_id=db.info.get("request_id")))
        db.flush()
        result = present(row, "load_readiness")
        db.commit()
        return result
    except Exception:
        db.rollback()
        raise
