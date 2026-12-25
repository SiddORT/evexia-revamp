"""Read-only, permission-scoped view over the existing send records.

Nothing here sends, retries or settles a message. "successful" means only that
the server or provider accepted it.
"""
import uuid
from datetime import timedelta

from sqlalchemy import String, and_, case, cast, func, literal, null, select, union_all

from app.core.security import utcnow
from app.db.email_delivery_models import EmailAttempt
from app.db.expiry_models import ExpiryDigest
from app.db.low_stock_models import LowStockDelivery, LowStockOccurrenceDelivery, LowStockWeek
from app.db.order_notification_models import OrderDelivery, OrderEvent
from app.services.capability_policy import allowed, authorize_options, readable
from app.services.email_delivery import MailCrypto
from app.services.notification_catalog import event_label
from app.services.order_notification_crypto import unseal
from app.services.order_notifications import RETENTION_DAYS, _recipient_label

CHANNELS = ("email", "sms", "waba")


def _source(name, ref, channel, at, updated, status, category, outcome, slot=None, start=None, end=None):
    query = select(literal(name).label("source"), cast(ref, String).label("ref"),
                   channel.label("channel"), at.label("at"), updated.label("updated"),
                   status.label("status"), category.label("category"),
                   outcome.label("outcome"),
                   (cast(null(), String) if slot is None else slot).label("slot"))
    if start:
        query = query.where(at >= start)
    if end:
        query = query.where(at < end)
    return query


def _outcome(status, accepted, *not_sent):
    return case((status == accepted, "successful"), (status == "failed", "failed"),
                (status.in_(not_sent), "not_sent"), else_="pending")


def _account(now, settings, start, end, purpose, portal, recipient):
    # An old pending/sending row was interrupted; never infer failure or resend.
    status = case((and_(EmailAttempt.status.in_(["pending", "sending"]),
                        EmailAttempt.updated_at < now - timedelta(minutes=2)), "unknown"),
                  else_=EmailAttempt.status)
    category = case((and_(EmailAttempt.status.in_(["pending", "sending"]),
                          EmailAttempt.updated_at < now - timedelta(minutes=2)), "interrupted"),
                    else_=EmailAttempt.failure_category)
    # A switched-off template was never handed to a server.
    outcome = case((and_(EmailAttempt.status == "failed",
                         EmailAttempt.failure_category == "template_disabled"), "not_sent"),
                   else_=_outcome(status, "smtp_accepted"))
    query = _source("account", EmailAttempt.id, literal("email"), EmailAttempt.created_at,
                    EmailAttempt.updated_at, status, category, outcome, start=start, end=end)
    if purpose:
        query = query.where(EmailAttempt.purpose == purpose)
    if portal:
        query = query.where(EmailAttempt.portal == portal)
    if recipient:
        query = query.where(EmailAttempt.recipient_index == MailCrypto(settings).lookup_index(recipient))
    return query


def _orders(now, start, end):
    stale = and_(OrderDelivery.status == "sending", OrderDelivery.lease_until < now)
    status = case((stale, "unknown"), (OrderDelivery.status == "leased", "pending"),
                  else_=OrderDelivery.status)
    category = case((stale, "transport_interrupted"), else_=OrderDelivery.category)
    return _source("order", OrderDelivery.id, OrderDelivery.channel, OrderDelivery.created_at,
                   OrderDelivery.updated_at, status, category,
                   _outcome(status, "accepted", "blocked"), start=start, end=end).where(
        OrderDelivery.created_at >= now - timedelta(days=RETENTION_DAYS))


def _system(now, start, end):
    """Low stock (current and earlier weekly records) and expiry digest emails."""
    queries = []
    for model, at, key in (
            (LowStockOccurrenceDelivery, LowStockOccurrenceDelivery.scheduled_at,
             LowStockOccurrenceDelivery.scheduled_at),
            (LowStockDelivery, LowStockWeek.created_at, LowStockDelivery.week)):
        status = case((and_(model.status == "sending", model.lease_until < now), "unknown"),
                      else_=model.status)
        query = _source("low_stock", cast(key, String) + ":" + model.recipient, literal("email"),
                        at, cast(null(), at.type), status, model.category,
                        _outcome(status, "accepted", "blocked", "empty", "duplicate"),
                        slot=model.recipient, start=start, end=end)
        if model is LowStockDelivery:
            query = query.join(LowStockWeek, LowStockWeek.week == LowStockDelivery.week)
        queries.append(query)
    status = case((and_(ExpiryDigest.status == "sending", ExpiryDigest.lease_until < now), "unknown"),
                  else_=ExpiryDigest.status)
    queries.append(_source("expiry", ExpiryDigest.day, literal("email"), ExpiryDigest.updated_at,
                           ExpiryDigest.updated_at, status, ExpiryDigest.category,
                           _outcome(status, "accepted", "blocked"), start=start, end=end))
    return queries


def _slot_label(slot):
    if slot and slot.startswith("additional_"):
        return f"Additional recipient {int(slot.split('_')[1]) + 1}"
    return "Super Admin"


def report(db, actor, settings, *, channel=None, outcome=None, start=None, end=None,
           purpose=None, portal=None, recipient="", limit=25, offset=0):
    current = authorize_options(db, actor, (("email_log", None), ("setting_templates", "history")))
    scope = dict(account=readable(current, "email_log"),
                 orders=allowed(current, "setting_templates", "history"))
    recipient = recipient.strip()
    account_only = bool(purpose or portal or recipient)
    now = utcnow()
    queries = []
    if scope["account"]:
        queries.append(_account(now, settings, start, end, purpose, portal, recipient))
        if not account_only:
            queries.extend(_system(now, start, end))
    if scope["orders"] and not account_only:
        queries.append(_orders(now, start, end))

    channels = {name: dict(total=0, successful=0, failed=0, not_sent=0, pending=0) for name in CHANNELS}
    counts, data, total = [], [], 0
    if queries:
        records = union_all(*queries).cte("records")
        grouped = select(records.c.channel, records.c.outcome, func.count().label("n")).group_by(
            records.c.channel, records.c.outcome).cte("counts")
        page = select(records)
        if channel:
            page = page.where(records.c.channel == channel)
        if outcome:
            page = page.where(records.c.outcome == outcome)
        page = page.order_by(records.c.at.desc(), records.c.source, records.c.ref.desc()).limit(
            limit).offset(offset).cte("page")
        # One statement: the page and every aggregate share a snapshot.
        counts, data = db.execute(select(
            select(func.jsonb_agg(func.to_jsonb(grouped.table_valued()))).scalar_subquery(),
            select(func.jsonb_agg(func.to_jsonb(page.table_valued()))).scalar_subquery())).one()
    for row in counts or []:
        # Counts cover each channel and outcome; only the list narrows by them.
        channels[row["channel"]][row["outcome"]] += row["n"]
        channels[row["channel"]]["total"] += row["n"]
        if (not channel or row["channel"] == channel) and (not outcome or row["outcome"] == outcome):
            total += row["n"]
    # JSON aggregation does not promise order.
    data = sorted(data or [], key=lambda row: row["ref"], reverse=True)
    data.sort(key=lambda row: row["source"])
    data.sort(key=lambda row: row["at"], reverse=True)
    items = _describe(db, settings, data)
    db.commit()
    return dict(items=items, total=total, channels=channels, scope=scope,
                retention_days=RETENTION_DAYS, limit=limit, offset=offset)


def _describe(db, settings, data):
    """Add only the details each source already shows, for this page alone."""
    ids = lambda source: [uuid.UUID(row["ref"]) for row in data if row["source"] == source]
    attempts, deliveries = {}, {}
    if ids("account"):
        attempts = {str(row.id): row for row in db.scalars(
            select(EmailAttempt).where(EmailAttempt.id.in_(ids("account"))))}
    if ids("order"):
        deliveries = {str(row.id): (row, event) for row, event in db.execute(
            select(OrderDelivery, OrderEvent).join(OrderEvent, OrderEvent.id == OrderDelivery.event_id)
            .where(OrderDelivery.id.in_(ids("order"))))}
    from app.services.directory_runtime import crypto_scope
    mail = MailCrypto(settings) if attempts else None
    items = []

    def describe(keys):
        for row in data:
            item = dict(id=f"{row['source']}:{row['ref']}", source=row["source"], channel=row["channel"],
                        created_at=row["at"], updated_at=row["updated"], outcome=row["outcome"],
                        status=row["status"], category=row["category"], recipient=None)
            if row["source"] == "account":
                attempt = attempts[row["ref"]]
                item.update(
                    id=row["ref"],
                    recipient=mail.decrypt(attempt.id, "email", attempt.recipient_ciphertext)
                    if attempt.recipient_ciphertext else None,
                    purpose=attempt.purpose, portal=attempt.portal, template_id=attempt.template_id,
                    template_version=attempt.template_version, actor_id=attempt.actor_id,
                    origin="Administrator" if attempt.actor_id else "Self-service")
            elif row["source"] == "order":
                delivery, event = deliveries[row["ref"]]
                item.update(id=row["ref"], recipient=_recipient_label(delivery, event),
                            event_label=event_label(event.event),
                            number=unseal(keys, event.id, event.payload_ciphertext)["number"])
            elif row["source"] == "low_stock":
                item.update(recipient=_slot_label(row["slot"]), event_label="Low stock alerts")
            else:
                item.update(recipient="Super Admin", event_label="Allergen expiry digest")
            items.append(item)

    if deliveries:
        with crypto_scope(db) as keys:
            describe(keys)
    else:
        describe(None)
    return items
