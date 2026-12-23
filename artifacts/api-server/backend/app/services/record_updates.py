"""Business-change evidence, separate from insertion/locking timestamps.

Only successful, explicitly enumerated business events qualify. Neither actor
equality, clock differences nor migration-incremented versions establish an edit.
This module is read-only; pending events belong to the caller's transaction and
are returned only if that transaction's existing commit path succeeds.
"""
import uuid
from datetime import datetime
from types import SimpleNamespace

from sqlalchemy import select, tuple_

from app.db.models import AuditEvent, User


# Resource-specific write contracts; exclude creation, imports of new records,
# renumbering, crypto maintenance, notification delivery and achievement saves.
POLICIES = {
    "zone": ("zone", "zone", ("edit", "status", "delete", "restore")),
    "headquarter": ("headquarter", "headquarter", ("edit", "status", "delete")),
    "mr": ("mr", "mr_directory", ("edit", "status", "delete", "reset", "contact")),
    "doctor": ("doctor", "doctor_directory", ("edit", "status", "delete", "shift", "verification", "area")),
    "product_category": ("product_category", "product_category", ("edit", "status", "delete")),
    "product": ("product", "product", ("edit", "status", "delete")),
    "allergen": ("allergen", "allergen", ("edit", "status", "delete")),
    "location": ("storage_location", "location", ("edit", "status", "delete")),
    "vendor": ("vendor", "vendor", ("edit", "status", "delete")),
    "designation": ("designation", "designation", ("edit", "status", "delete")),
    "courier": ("courier_partner", "courier", ("edit", "status", "delete")),
    "sales_target": ("sales_target", "sales_target", ("edit", "status", "delete")),
    "opening_balance": ("opening_balance", "opening_balance", ("edit", "status", "delete")),
    "hsn": ("hsn", "hsn", ("edit", "status")),
    "symptom": ("symptom", "symptom", ("edit",)),
    "language": ("language", "language", ("edit", "status", "delete")),
    "staff": ("staff", "staff", ("update", "status", "access", "delete")),
    "role": ("custom_role", "role", ("update", "permissions", "delete")),
    "patient": ("patient", "patient_directory", ("edit", "status", "delete", "assignment")),
    "purchase_order": ("purchase_order", "purchase_order", ("updated", "deleted")),
    "purchase_received": ("purchase_received", "purchase_received", ("updated", "deleted")),
}
for _kind in ("immunotherapy", "spt", "lupin", "kits"):
    POLICIES[_kind] = (
        f"{_kind}_order", _kind,
        ("updated", "approved", "rejected", "resubmitted", "cancelled", "irn_recorded", "irn_corrected"),
    )
POLICIES["kits"] = ("kits_order", "kits", POLICIES["kits"][2] + ("parking_updated",))


def evidence(db, resource, rows):
    """One bounded set read per loaded page/chunk, not an audit query per row."""
    resource_type, prefix, operations = POLICIES[resource]
    actions = tuple(f"{prefix}_{operation}" for operation in operations) + (
        f"{prefix}_create", f"{prefix}_created")
    if resource in ("immunotherapy", "spt", "lupin", "kits"):
        actions += ("shipment_ship", "shipment_delivery", "shipment_delivered", "shipment_return")
    keys = list({row.id for row in rows})
    events = {}
    with db.no_autoflush:
        for start in range(0, len(keys), 500):
            statement = select(AuditEvent).where(
                AuditEvent.resource_type == resource_type,
                AuditEvent.resource_id.in_(keys[start:start + 500]),
                AuditEvent.action.in_(actions), AuditEvent.outcome == "success",
            ).distinct(AuditEvent.resource_id).order_by(
                AuditEvent.resource_id, AuditEvent.created_at.desc(), AuditEvent.id.desc())
            events.update((event.resource_id, event) for event in db.scalars(statement))
    # Some mutations project before flushing their transactional audit. Do not
    # flush on a read merely to make attribution available.
    for event in db.new:
        if (isinstance(event, AuditEvent) and event.resource_id in keys
                and event.resource_type == resource_type and event.action in actions
                and event.outcome == "success"):
            events[event.resource_id] = event
    return events


def is_change(event):
    return event is not None and not event.action.endswith(("_create", "_created"))


def bind_current(db, resource, rows, events):
    """Do not infer legacy current attribution from a nearby/latest event.

    Require an exact saved actor/clock binding, or the resource's typed current
    revision. A maintenance bump or missing historical proof stays unknown.
    """
    current = {row.id: row for row in rows}
    typed = {}
    with db.no_autoflush:
        if resource == "product":
            from app.db.product_models import ProductRevision
            for revision in db.scalars(select(ProductRevision).where(
                    tuple_(ProductRevision.product_id, ProductRevision.version).in_(
                        [(row.id, row.version) for row in rows]))):
                row = current[revision.product_id]
                event = events.get(row.id)
                if event and revision.version == row.version and revision.event_id == event.id:
                    typed[row.id] = SimpleNamespace(
                        action=event.action, actor_id=revision.actor_id, created_at=revision.created_at)
        elif resource == "hsn":
            from app.db.hsn_models import HsnChange
            for change in db.scalars(select(HsnChange).where(
                    tuple_(HsnChange.mapping_id, HsnChange.version).in_(
                        [(row.id, row.version) for row in rows]))):
                row = current[change.mapping_id]
                if (change.version == row.version and change.at == row.updated_at
                        and change.actor_id == row.updated_by
                        and (change.after_code, change.after_gst, change.after_status) == (row.code, row.gst, row.status)):
                    typed[row.id] = SimpleNamespace(
                        action="hsn_create" if change.before_code is None else "hsn_edit",
                        actor_id=change.actor_id, created_at=change.at)
    result = {}
    for key, row in current.items():
        event = typed.get(key, events.get(key))
        if (event and event.actor_id == getattr(row, "updated_by", None)
                and event.created_at == row.updated_at):
            result[key] = event
    return result


def actor_labels(db, ids):
    """Public account identifiers only; never contact details or credentials."""
    from app.services.account_crypto import read, ready
    result = {}
    if not ids:
        return result
    ready(db)
    keys = list(ids)
    with db.no_autoflush:
        for start in range(0, len(keys), 500):
            for account in db.execute(select(
                    User.id, User.is_protected_system_admin,
                    User.username_ciphertext, User.username_index
            ).where(User.id.in_(keys[start:start + 500]))):
                result[account.id] = ("Super Admin" if account.is_protected_system_admin else
                                      read(account.id, "username", account.username_ciphertext, account.username_index) or str(account.id))
    return result


def record_update(db, row, resource):
    # SQLAlchemy buffers ordinary bounded master reads into its identity map.
    # Include peers already loaded by that read; cache only this transaction.
    transaction = db.get_transaction()
    cache = db.info.setdefault("business_update_projection", {})
    if cache.get("transaction") is not transaction:
        cache.clear()
        cache["transaction"] = transaction
    key = (resource, row.id, getattr(row, "version", None), getattr(row, "updated_at", None))
    if key not in cache:
        rows = [item for item in db.identity_map.values() if type(item) is type(row)]
        if all(item is not row for item in rows):
            rows.append(row)
        events = bind_current(db, resource, rows, evidence(db, resource, rows))
        actor_ids = {event.actor_id for event in events.values() if is_change(event) and event.actor_id}
        labels = actor_labels(db, actor_ids)
        for item in rows:
            event = events.get(item.id)
            changed = is_change(event)
            # Never replace a missing saved business clock with "now".
            at = event.created_at if changed else None
            value = dict(state="changed", by=labels.get(event.actor_id),
                at=at.isoformat() if at else None) if changed else dict(
                    state="none" if event and getattr(item, "version", None) == 1 else "unknown",
                    by=None, at=None)
            cache[(resource, item.id, getattr(item, "version", None), getattr(item, "updated_at", None))] = value
    return {"recordUpdate": cache[key]}


def present_records(db, resource, value, *, nested_audit=False):
    """Batched snapshot/retry boundary. Never persist read normalization."""
    nodes = []
    def collect(node):
        if isinstance(node, list):
            for child in node:
                collect(child)
        elif isinstance(node, dict):
            matches = (nested_audit or
                       resource == "product" and "members" in node and "sellingPrice" in node or
                       resource == "purchase_received" and "receivedDate" in node and "poId" in node or
                       resource == "purchase_order" and "poDate" in node and "receivedDate" not in node)
            if (isinstance(node.get("id"), str) and isinstance(node.get("version"), int)
                    and matches and ("audit" in node if nested_audit else "createdAt" in node)):
                nodes.append(node)
            # Do not reinterpret historic before/after snapshots or document models.
            for key in ("items", "orders", "record", "saved", "receipts", "receipt", "result"):
                if key in node:
                    collect(node[key])
    collect(value)
    rows = [SimpleNamespace(id=uuid.UUID(node["id"]), version=node["version"],
                            updated_at=None) for node in nodes]
    events = evidence(db, resource, rows) if rows else {}
    if resource == "product" and rows:
        from app.db.product_models import ComboProduct
        with db.no_autoflush:
            current = list(db.scalars(select(ComboProduct).where(
                tuple_(ComboProduct.id, ComboProduct.version).in_(
                    [(row.id, row.version) for row in rows]))))
        events = bind_current(db, resource, current, events)
    elif nested_audit:
        for node, row in zip(nodes, rows):
            audit = node.get("audit") or {}
            row.updated_at = datetime.fromisoformat(audit["updatedAt"].replace("Z", "+00:00")) if audit.get("updatedAt") else None
            row.updated_by = uuid.UUID(audit["updatedBy"]) if audit.get("updatedBy") else None
        events = bind_current(db, resource, rows, events)
    elif resource in ("purchase_order", "purchase_received") and rows:
        # Procurement histories retain the precise saved revision and snapshot.
        # PO's separately assigned insertion clock is never edit evidence.
        from app.services.procurement_documents import crypto_for
        from app.db.purchase_order_models import PurchaseOrderAudit
        from app.db.purchase_received_models import ReceiptHistory
        crypto = crypto_for(db)
        model = PurchaseOrderAudit if resource == "purchase_order" else ReceiptHistory
        with db.no_autoflush:
            histories = {history.event_id: history for history in db.scalars(
                select(model).where(model.event_id.in_([event.id for event in events.values()])))}
        histories.update((history.event_id, history) for history in db.new
                         if isinstance(history, model))
        bound = {}
        for node, row in zip(nodes, rows):
            event = events.get(row.id)
            history = histories.get(event.id) if event else None
            if not history or not history.payload_ciphertext:
                continue
            saved = crypto.open(event.id, "po-history" if resource == "purchase_order" else "history",
                                history.payload_ciphertext)
            snapshot = saved.get("after" if resource == "purchase_order" else "receipt") or {}
            if snapshot.get("version") == row.version and snapshot.get("updatedAt") == node.get("updatedAt"):
                bound[row.id] = SimpleNamespace(
                    action=event.action, actor_id=event.actor_id,
                    created_at=datetime.fromisoformat(snapshot["updatedAt"].replace("Z", "+00:00")))
        events = bound
    ids = {event.actor_id for event in events.values() if is_change(event) and event.actor_id}
    labels = actor_labels(db, ids)
    for node, row in zip(nodes, rows):
        event = events.get(row.id)
        changed = is_change(event)
        by = labels.get(event.actor_id) if changed else None
        update = dict(state="changed", by=by,
                      at=event.created_at.isoformat() if event.created_at else None) if changed else dict(
                          state="none" if event and row.version == 1 else "unknown", by=None, at=None)
        target = node["audit"] if nested_audit else node
        if isinstance(target, dict):
            target["recordUpdate"] = update
    return value


def export_update(record):
    """Human audit columns; technical JSON/backup fields remain untouched."""
    update = record.get("recordUpdate") or {}
    if update.get("state") != "changed" or not update.get("by") or not update.get("at"):
        return ["", ""]
    by = update["by"]
    # Preserve the established spreadsheet formula-injection boundary.
    return [("'" + by) if by.lstrip().startswith(("=", "+", "-", "@")) else by, update["at"]]
