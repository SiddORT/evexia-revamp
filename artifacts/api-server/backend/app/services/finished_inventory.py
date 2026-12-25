"""Returned physical IT bottles, not raw inventory or clinical certification.

All writes share the existing inventory lock and caller transaction. No read
repairs, historical backfill, reservations, catalogue-cost substitution or raw
restocking. The shared expiry journal owns reviewed disposal request recovery.
"""
import uuid
from copy import deepcopy
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from sqlalchemy import select, text, func
from sqlalchemy.orm import aliased, load_only
from app.core.config import get_settings
from app.core.security import utcnow
from app.db.finished_models import FinishedUnit as Unit, FinishedEvent as Event, FinishedReturn as Return
from app.db.models import AuditEvent
from app.services import inventory as inv
from app.services.immunotherapy import ImmError
from app.services.expiry_policy import today
from app.services.order_consumption_evidence import amount

NOTICE = ("Finished product from return or confirmed prepared cancellation: exact software formulation match only. Not a sterility, "
          "storage-integrity or clinical-interchangeability certification. Eligibility "
          "ends at Kolkata midnight on the earliest supplying allergen expiry (or an "
          "earlier explicit product expiry), not a medically established shelf life.")


def crypto_for(db):
    return inv.InventoryCrypto(get_settings(), db)


def ready(db):
    db.execute(text("SELECT id,source_order_id,source_suborder,formula_index,status,version,expiry,"
                    "returned_at,destination_order_id,destination_suborder,payload_ciphertext "
                    "FROM inventory_finished_units LIMIT 0"))
    db.execute(text("SELECT id,unit_id,version,actor_id,event_id,created_at,payload_ciphertext "
                    "FROM inventory_finished_events LIMIT 0"))
    db.execute(text("SELECT order_id,version,created_at,payload_ciphertext FROM inventory_finished_returns LIMIT 0"))


def capture_basis(db, snapshot):
    """Only during a new authoritative quote, never a historical read/return."""
    from app.db.allergen_models import AllergenProduct
    mids = {uuid.UUID(c["materialId"]) for g in snapshot["pricingEvidence"]["groups"]
            for c in g["components"] if c["kind"] == "dilution"}
    snapshot["finishedFormulationBasis"] = {
        str(mid): dict(concentration=product.concentration, unit="ml")
        for mid in sorted(mids)
        if (product := db.get(AllergenProduct, mid)) is not None
    }


def formulation(snapshot, index):
    from app.services.immunotherapy_material_pricing import validate_saved
    validate_saved(snapshot)
    if snapshot["pricingBasis"] != "suborder_mrp_v1":
        raise ValueError("No persistent bottle identity")
    group = snapshot["groups"][index]
    components = snapshot["pricingEvidence"]["groups"][index]["components"]
    items = {i["allergenId"]: i for i in group["items"]}
    canonical = []
    for component in components:
        mid, kind = str(uuid.UUID(component["materialId"])), component["kind"]
        ml = amount(component["quantityMl"])
        if kind == "extract":
            item = items[mid]
            concentration = item["allergen"]["concentration"]
        elif kind == "dilution":
            concentration = snapshot["finishedFormulationBasis"][mid]["concentration"]
        else:
            raise ValueError("Unknown material composition")
        if not isinstance(concentration, str) or not concentration.strip():
            raise ValueError("Concentration evidence unavailable")
        canonical.append(dict(materialId=mid, kind=kind, quantity=format(ml.normalize(), "f"),
                              unit="ml", concentration=concentration))
    if not canonical or sum((Decimal(c["quantity"]) for c in canonical), Decimal(0)) <= 0:
        raise ValueError("Bottle volume unavailable")
    # Ordering, display descriptions, MRP/rates, source SUBs and clinical results
    # are not formulation identity. Extra/zero components remain distinguishable.
    canonical.sort(key=lambda c: (c["kind"], c["materialId"], c["quantity"], c["concentration"]))
    clinical_composition = sorted([
        dict(materialId=mid, extractMl=format(amount(item["extract"]).normalize(), "f"),
             dilutionMl=format(amount(item["dilution"]).normalize(), "f"),
             concentration=item["allergen"]["concentration"])
        for mid, item in items.items()], key=lambda i: i["materialId"])
    return dict(policy="complete_saved_it_formulation_v1", components=canonical, allergens=clinical_composition,
                bottleVolumeMl=format(sum((Decimal(c["quantity"]) for c in canonical), Decimal(0)).normalize(), "f"))


def formula_hashes(crypto, formula):
    return crypto.digests(["finished-formula-v1", formula])


def selected(snapshot):
    choices = snapshot.get("finishedSelections") or []
    indices, units = set(), set()
    for choice in choices:
        index, identity = choice["groupIndex"], str(uuid.UUID(str(choice["unitId"])))
        if type(index) is not int or not 0 <= index < len(snapshot["groups"]) or index in indices or identity in units:
            raise ImmError("Choose each returned bottle for exactly one suborder.", 409, "finished_selection")
        indices.add(index)
        units.add(identity)
    return choices


def use_plan(db, crypto, snapshot):
    """Caller holds inventory lock. Revalidate without reserving or consuming."""
    uses = []
    for choice in selected(snapshot):
        try:
            formula = formulation(snapshot, choice["groupIndex"])
            hashes = formula_hashes(crypto, formula)
            if choice["recipeToken"] not in hashes.values():
                raise ValueError("Recipe changed")
            unit = db.get(Unit, uuid.UUID(str(choice["unitId"])))
            if not unit or unit.status != "available" or unit.expiry <= today():
                raise ValueError("Unit unavailable")
            original = crypto.open(unit.id, "finished_original", unit.payload_ciphertext)
            if original["formulation"] != formula or unit.formula_index not in hashes.values():
                raise ValueError("Not a complete match")
            uses.append(dict(unitId=str(unit.id), version=unit.version,
                suborderId=snapshot["groups"][choice["groupIndex"]]["id"],
                groupIndex=choice["groupIndex"], expiryDate=unit.expiry.isoformat()))
        except (KeyError, ValueError, TypeError, ArithmeticError, IndexError):
            raise ImmError("Selected returned bottle or formulation changed, expired or is unavailable. Refresh suggestions and explicitly choose again; Prepare new was not substituted.",
                           409, "finished_choice_stale") from None
    return uses


def validate_choices(db, snapshot):
    if snapshot.get("finishedSelections"):
        inv.lock(db)
        use_plan(db, crypto_for(db), snapshot)


def record_event(db, crypto, actor, unit, operation, details):
    identity, now = uuid.uuid4(), utcnow()
    audit = AuditEvent(actor_id=actor.user.id, session_id=actor.session_id,
        action=f"finished_product_{operation}", resource_type="finished_product", resource_id=unit.id,
        outcome="success", request_id=db.info.get("request_id"), created_at=now)
    db.add(audit)
    db.flush()
    db.add(Event(id=identity, unit_id=unit.id, version=unit.version, actor_id=actor.user.id,
        event_id=audit.id, created_at=now,
        payload_ciphertext=crypto.seal(identity, "finished_event", {
            **details, "operation": operation, "version": unit.version, "actorId": str(actor.user.id), "at": now.isoformat()})))


def consume(db, crypto, actor, row, snapshot, uses):
    for use in uses:
        unit = db.get(Unit, uuid.UUID(use["unitId"]))
        if unit.version != use["version"] or unit.status != "available" or unit.expiry <= today():
            raise ImmError("Returned bottle was taken or expired. Refresh and choose again.", 409, "finished_choice_stale")
        unit.status, unit.version = "used", unit.version + 1
        unit.destination_order_id, unit.destination_suborder = row.id, use["suborderId"]
        record_event(db, crypto, actor, unit, "used", dict(
            destinationOrderId=str(row.id), destinationOrderNumber=row.number,
            destinationSuborder=use["suborderId"]))
    # Saved separately from pending choices; never report a proposed choice as use.
    snapshot["finishedReuse"] = deepcopy(uses)
    db.flush()


def prepare_shipment(db, actor, row, snapshot, *, origin="shipment"):
    """Shipping is physical evidence; approval/requirements by themselves are not."""
    from app.services.order_consumption_evidence import attributed, PORTION_POLICY
    inv.lock(db)
    crypto = crypto_for(db)
    result = []
    consumption = snapshot.get("materialConsumption") or {}
    reuse = {u["suborderId"]: u for u in snapshot.get("finishedReuse", [])}
    try:
        portions = attributed(snapshot, consumption)
        if consumption.get("allocations"):
            from app.services.order_consumption import order_rows
            postings = inv.bounded(db, select(inv.Posting).where(
                inv.Posting.source_key == f"it-approval:{row.id}").order_by(inv.Posting.id))
            lots = {l.id: l for l in inv.bounded(db, select(inv.Lot).where(
                inv.Lot.id.in_({p.lot_id for p in postings})).order_by(inv.Lot.id))}
            try:
                order_rows(row, snapshot, postings, lots)
            except inv.PRError as error:
                if error.code != "inventory_consumption_evidence":
                    raise
                raise ValueError("Supplying postings cannot be reconciled") from None
    except (ValueError, KeyError, TypeError, ArithmeticError):
        portions = None
    for index, group in enumerate(snapshot["groups"]):
        sid = group["id"]
        try:
            formula = formulation(snapshot, index)
            if sid in reuse:
                use = reuse[sid]
                unit = db.get(Unit, uuid.UUID(use["unitId"]))
                if not unit or unit.status != "used" or unit.destination_order_id != row.id or unit.destination_suborder != sid:
                    raise ValueError("Reused unit no longer belongs to shipment")
                result.append(dict(suborderId=sid, reusedUnitId=str(unit.id), state="prepared"))
                continue
            if portions is None or consumption.get("suborderAttribution", {}).get("policy") != PORTION_POLICY:
                raise ValueError("Exact supplying portions unavailable")
            # The complete committed posting set was reconciled once above.
            sources, cost_total, missing, known = [], Decimal(0), False, 0
            for allocation_index, owner, ml, evidence in portions:
                if owner != sid:
                    continue
                allocation = consumption["allocations"][allocation_index]
                expiry = date.fromisoformat(allocation["expiryDate"])
                source = dict(deepcopy(allocation), quantityMl=format(ml, "f"))
                supplying_concentration = allocation.get("sourceConcentration")
                expected_component = next(c for c in formula["components"] if c["materialId"] == allocation["materialId"])
                if supplying_concentration is not None and supplying_concentration != expected_component["concentration"]:
                    raise ValueError("Actual batch concentration differs from the saved formulation")
                actual = allocation.get("actualCost")
                if actual is None:
                    missing = True
                    source["actualValue"] = None
                else:
                    known += 1
                    rate = amount(actual["unitCost"])
                    source["actualValue"] = format(ml * rate, "f")
                    cost_total += ml * rate
                sources.append(source)
            if not sources:
                raise ValueError("No physical supplying batches")
            expiry = min(date.fromisoformat(s["expiryDate"]) for s in sources)
            explicit = group.get("finishedExpiryDate")
            if explicit is not None:
                expiry = min(expiry, date.fromisoformat(explicit))
            result.append(dict(state="prepared", suborderId=sid, formulation=formula,
                consumptionSource=consumption["source"], consumptionTransitionVersion=consumption["transitionVersion"],
                group=deepcopy(group), sources=sources, expiryDate=expiry.isoformat(),
                explicitFinishedExpiry=explicit, actualValue=None if missing else format(cost_total, "f"),
                costState="incomplete" if missing and known else "unavailable" if missing else "complete",
                evidencedPartialValue=format(cost_total, "f")))
        except (ValueError, KeyError, TypeError, ArithmeticError, IndexError):
            result.append(dict(state="unavailable", suborderId=sid,
                reason="Persistent bottle/formulation, actual supplying portions or source expiry cannot be established. Reconciliation required; no finished stock created."))
    snapshot["finishedPreparation"] = dict(orderId=str(row.id), bottles=result,
        **(dict(shipmentVersion=row.version + 1, shippedAt=utcnow().isoformat()) if origin == "shipment"
           else dict(cancellationVersion=row.version + 1)))


def register_return(db, actor, row, snapshot):
    inv.lock(db)
    crypto, now = crypto_for(db), utcnow()
    version = row.version + 1
    if db.get(Return, (row.id, version)):
        return
    preparation = snapshot.get("finishedPreparation") or {}
    bottles = preparation.get("bottles") or []
    if (preparation.get("orderId") != str(row.id) or not snapshot.get("shipment", {}).get("shippedAt")
            or len(bottles) != len(snapshot["groups"])
            or [b.get("suborderId") for b in bottles] != [g["id"] for g in snapshot["groups"]]):
        bottles = [dict(state="unavailable", suborderId=g["id"],
            reason="No prospective physical shipment and exact preparation evidence; historical units were not backfilled.")
            for g in snapshot["groups"]]
    evidence = []
    for bottle in bottles:
        if bottle["state"] != "prepared":
            evidence.append(bottle)
            continue
        sid = bottle["suborderId"]
        if bottle.get("reusedUnitId"):
            unit = db.get(Unit, uuid.UUID(bottle["reusedUnitId"]))
            if not unit or unit.status != "used" or unit.destination_order_id != row.id or unit.destination_suborder != sid:
                raise ImmError("Reused bottle lifecycle changed; reconcile the saved return.", 409, "finished_return_stale")
            unit.status, unit.version, unit.returned_at = "available", unit.version + 1, now
        else:
            identity = uuid.uuid5(row.id, f"finished:{sid}")
            if db.get(Unit, identity):
                raise ImmError("Source bottle was already registered; reconcile its lifecycle.", 409, "finished_return_stale")
            original = dict(bottle, sourceOrderId=str(row.id), sourceOrderNumber=row.number,
                            sourceSuborder=sid, firstReturnedAt=now.isoformat())
            unit = Unit(id=identity, source_order_id=row.id, source_suborder=sid, version=1,
                formula_index=formula_hashes(crypto, bottle["formulation"])[crypto.active],
                expiry=date.fromisoformat(bottle["expiryDate"]), status="available", returned_at=now,
                payload_ciphertext=crypto.seal(identity, "finished_original", original))
            db.add(unit)
            db.flush()
        record_event(db, crypto, actor, unit, "returned", dict(
            returnOrderId=str(row.id), returnOrderNumber=row.number, returnSuborder=sid, returnVersion=version))
        evidence.append(dict(state="registered", suborderId=sid, unitId=str(unit.id), version=unit.version))
    data = dict(orderId=str(row.id), orderNumber=row.number, returnVersion=version,
                returnedAt=now.isoformat(), bottles=evidence)
    db.add(Return(order_id=row.id, version=version, created_at=now,
        payload_ciphertext=crypto.seal(row.id, f"finished_return:{version}", data)))
    snapshot["finishedReturn"] = data


def match_snapshot(db, crypto, snapshot, offset=0, limit=10):
    result = []
    if len(snapshot["groups"]) > 100:
        raise ImmError("Finished matching supports up to 100 current suborders. Narrow the entry.", 422, "finished_scope")
    for index, _ in enumerate(snapshot["groups"]):
        try:
            formula = formulation(snapshot, index)
        except (ValueError, KeyError, TypeError, ArithmeticError, IndexError):
            result.append(dict(groupIndex=index, state="unavailable", items=[], filtered=0,
                recipeToken=None, reason="Complete effective formulation evidence is unavailable."))
            continue
        hashes = formula_hashes(crypto, formula)
        conditions = [Unit.status == "available", Unit.expiry > today(), Unit.formula_index.in_(hashes.values())]
        # Equality index narrows discovery; verify ciphertext before releasing
        # minimal candidates. No source people/order/price/batch metadata escapes.
        count = db.scalar(select(func.count()).select_from(Unit).where(*conditions))
        rows = list(db.scalars(select(Unit).where(*conditions).order_by(Unit.expiry, Unit.id).offset(offset).limit(limit)))
        if any(crypto.open(u.id, "finished_original", u.payload_ciphertext)["formulation"] != formula for u in rows):
            raise ImmError("Finished formulation index and encrypted evidence differ. Reconciliation required.", 409, "finished_evidence")
        result.append(dict(groupIndex=index, state="available", recipeToken=hashes[crypto.active],
            filtered=count, offset=offset, limit=limit,
            items=[dict(unitId=str(u.id), expiryDate=u.expiry.isoformat(), returnedAt=u.returned_at.isoformat() if u.returned_at else None,
                        notice=NOTICE) for u in rows]))
    return dict(groups=result, businessDate=today().isoformat(), notice=NOTICE)


def matches(db, actor, body, offset=0, limit=10):
    from app.services import immunotherapy as service
    from app.services.immunotherapy_material_pricing import prepare_quote
    def work(current, keys):
        service.authorize(db, current, "edit" if body.orderId else "add")
        row = service.find(db, body.orderId) if body.orderId else None
        if row and row.version != body.expected_version:
            raise ImmError("Saved order changed. Reopen before choosing a bottle.", 409, "order_stale")
        previous = service.project(keys, row) if row else None
        inv.lock(db)  # Before reference rows; consistent read, no reservation.
        db.info["imm_actor"] = current.user.id
        # Reference resolution/ownership/grouping/quote authority is unchanged.
        # Matching alone does not require an upload or place/approve an order.
        values = body.values.model_copy(update={"finishedSelections": []})
        snapshot = service.resolved(db, values, previous, matching=True)
        prepare_quote(db, keys, snapshot, values, row.date if row else values.orderDate or today(), previous)
        return match_snapshot(db, crypto_for(db), snapshot, offset, limit)
    return service.transaction(db, actor, work)


def _money(value):
    """Saved amount shown to paise. A missing value stays missing, never zero."""
    return None if value is None else format(Decimal(value).quantize(Decimal(".01"), rounding=ROUND_HALF_UP), "f")


def _allergens(group):
    return [dict(name=i["allergen"].get("name"), concentration=i["allergen"].get("concentration"))
            for i in (group or {}).get("items", []) if i.get("allergen")]


def _summary(unit, original, order_number):
    day = today()
    return dict(
        id=str(unit.id), version=unit.version, bottleNumber=unit.source_suborder, orderNumber=order_number,
        state="expired" if unit.status == "available" and unit.expiry <= day else unit.status,
        expiryDate=unit.expiry.isoformat(), daysLeft=(unit.expiry - day).days,
        mrp=_money((original.get("group") or {}).get("mrp")),
        # A partly known cost is never shown as the bottle's cost.
        actualCost=_money(original.get("actualValue")) if original.get("costState") == "complete" else None)


def _row(unit, original, order_number, used_order_number):
    arrived = unit.registered_at or unit.returned_at
    return dict(
        _summary(unit, original, order_number),
        allergens=_allergens(original.get("group")),
        volumeMl=(original.get("formulation") or {}).get("bottleVolumeMl"),
        arrivedBy=unit.source_kind, arrivedAt=arrived.isoformat() if arrived else None,
        usedOrderNumber=used_order_number, usedBottleNumber=unit.destination_suborder)


def _matches(term, *values):
    return any(term in value.casefold() for value in values if value)


def _within_scan_limit(rows):
    if len(rows) > inv.LIMIT:
        raise inv.PRError(f"Search covers more than {inv.LIMIT} bottles. Choose a State or expiry dates first.",
                          422, "inventory_scope")
    return rows


def _bottle_page(db, *, status, arrived, term, expiry_from, expiry_to, offset, limit):
    from app.db.immunotherapy_models import ImmunotherapyOrder as Order
    source, destination = aliased(Order), aliased(Order)
    conditions = []
    if status == "expired":
        conditions = [Unit.status == "available", Unit.expiry <= today()]
    elif status == "available":
        conditions = [Unit.status == status, Unit.expiry > today()]
    elif status:
        conditions = [Unit.status == status]
    if arrived:
        conditions.append(Unit.source_kind == arrived)
    if expiry_from:
        conditions.append(Unit.expiry >= expiry_from)
    if expiry_to:
        conditions.append(Unit.expiry <= expiry_to)
    statement = (select(Unit, source.number, destination.number)
                 .join(source, source.id == Unit.source_order_id)
                 .outerjoin(destination, destination.id == Unit.destination_order_id)
                 .where(*conditions)
                 .order_by(func.coalesce(Unit.registered_at, Unit.returned_at).desc(), Unit.id))
    crypto, opened = crypto_for(db), {}

    def original(unit):
        if unit.id not in opened:
            opened[unit.id] = crypto.open(unit.id, "finished_original", unit.payload_ciphertext)
        return opened[unit.id]

    if term:
        # Allergen names exist only inside the encrypted bottle record; open it
        # only when the number columns have not already matched.
        found = [row for row in _within_scan_limit(db.execute(statement.limit(inv.LIMIT + 1)).all())
                 if _matches(term, row[0].source_suborder, row[0].destination_suborder, row[1], row[2])
                 or _matches(term, *(a["name"] for a in _allergens(original(row[0]).get("group"))))]
        total, page = len(found), found[offset:offset + limit]
    else:
        total = db.scalar(select(func.count()).select_from(Unit).where(*conditions))
        page = db.execute(statement.offset(offset).limit(limit)).all()
    return [_row(unit, original(unit), number, used) for unit, number, used in page], total


def _returns_without_bottle(db):
    """Read-only. Never creates, registers or infers a bottle from an older return."""
    from app.db.immunotherapy_models import ImmunotherapyOrder as Order
    crypto = crypto_for(db)
    entries = []
    for r in inv.bounded(db, select(Return).order_by(Return.created_at.desc(), Return.order_id)):
        saved = crypto.open(r.order_id, f"finished_return:{r.version}", r.payload_ciphertext)
        bottles = [b["suborderId"] for b in saved["bottles"] if b["state"] == "unavailable"]
        if bottles:
            entries.append(dict(key=f"{r.order_id}:{r.version}", orderId=r.order_id,
                number=saved["orderNumber"], returnedAt=saved.get("returnedAt"), bottles=bottles))
    historical = inv.bounded(db, select(Order).where(
        Order.status == "Returned",
        ~select(Return.order_id).where(Return.order_id == Order.id).exists()
    ).order_by(Order.id))
    entries += [dict(key=str(o.id), orderId=o.id, number=o.number, returnedAt=None, bottles=None)
                for o in historical]
    return entries


def _older_return_page(db, *, term, offset, limit):
    from app.db.immunotherapy_models import ImmunotherapyOrder as Order
    from app.services import immunotherapy as service
    from app.services.directory_runtime import crypto_scope
    entries = _returns_without_bottle(db)
    if not entries:
        return [], 0
    with crypto_scope(db) as keys:
        def display(entry):
            order = db.get(Order, entry["orderId"])
            saved = service.unseal(keys, "orders", order.id, order.snapshot_ciphertext)
            groups = {g["id"]: g for g in saved["groups"]}
            numbers = entry["bottles"] if entry["bottles"] is not None else list(groups)
            return dict(key=entry["key"], orderNumber=entry["number"],
                returnedAt=entry["returnedAt"] or (saved.get("shipment") or {}).get("returnedAt"),
                bottles=[dict(bottleNumber=n, allergens=_allergens(groups.get(n))) for n in numbers])

        if not term:
            return [display(e) for e in entries[offset:offset + limit]], len(entries)
        found = []
        for entry in _within_scan_limit(entries):
            row = display(entry)
            if _matches(term, row["orderNumber"], *(b["bottleNumber"] for b in row["bottles"]),
                        *(a["name"] for b in row["bottles"] for a in b["allergens"])):
                found.append(row)
        return found[offset:offset + limit], len(found)


def listing(db, actor, status="", offset=0, limit=25, query="", arrived="", expiry_from=None, expiry_to=None):
    from app.services import purchase_received as receipts
    def work(_, __):
        term = query.strip().casefold()
        items, older, older_count = [], [], None
        if status == "unavailable":
            # Older returns are all returns and have no recorded bottle expiry.
            total = 0
            if arrived != "cancellation" and not expiry_from and not expiry_to:
                older, total = _older_return_page(db, term=term, offset=offset, limit=limit)
        else:
            items, total = _bottle_page(db, status=status, arrived=arrived, term=term,
                expiry_from=expiry_from, expiry_to=expiry_to, offset=offset, limit=limit)
            if not (status or term or arrived or expiry_from or expiry_to):
                older_count = len(_returns_without_bottle(db))
        return dict(items=items, olderReturns=older, olderReturnCount=older_count,
                    filtered=total, offset=offset, limit=limit, asOf=utcnow().isoformat())
    return receipts.transaction(db, actor, work, capability=("finished_floor", None))


def _staff_names(db, ids):
    from app.db.staff_models import StaffProfile
    from app.services.record_updates import actor_labels
    from app.services.staff_crypto import StaffCrypto
    names = actor_labels(db, ids)
    profiles = db.execute(select(StaffProfile.id, StaffProfile.user_id, StaffProfile.name_ciphertext)
                          .where(StaffProfile.user_id.in_(ids))).all()
    if profiles:
        crypto = StaffCrypto(get_settings())
        for profile in profiles:
            names[profile.user_id] = crypto.decrypt(profile.id, "name", profile.name_ciphertext)
    return names


def _sentence(event, name, own_order, numbers):
    operation = event["operation"]
    cancelled = numbers.get(event.get("cancellationOrderId"), own_order)
    if operation == "returned":
        return f"Came to Finished Floor when order {event.get('returnOrderNumber') or own_order} was returned. Saved by {name}."
    if operation == "cancellation_prepared":
        return f"Came to Finished Floor when order {cancelled} was cancelled. Saved by {name}."
    if operation == "cancellation_released":
        return f"Came back to Finished Floor when order {cancelled} was cancelled. Saved by {name}."
    if operation == "used":
        return f"Used in order {event.get('destinationOrderNumber')} by {name}."
    if operation == "pushed_to_disposal":
        return f"Bottle from order {own_order} moved to Disposal by {name}."
    if operation == "disposed":
        return f"Bottle from order {own_order} disposed by {name}."
    return f"Bottle from order {own_order} updated by {name}."


def detail(db, actor, identity):
    from app.db.immunotherapy_models import ImmunotherapyOrder as Order
    from app.services import purchase_received as receipts
    def work(_, __):
        unit = db.get(Unit, identity)
        if not unit:
            raise inv.PRError("Finished bottle not found.", 404, "finished_missing")
        crypto = crypto_for(db)
        original = crypto.open(unit.id, "finished_original", unit.payload_ciphertext)
        rows = inv.bounded(db, select(Event).where(Event.unit_id == unit.id).order_by(Event.version))
        events = [(e, crypto.open(e.id, "finished_event", e.payload_ciphertext)) for e in rows]
        order_ids = {uuid.UUID(data["cancellationOrderId"]) for _, data in events if data.get("cancellationOrderId")}
        order_ids.add(unit.source_order_id)
        numbers = {str(i): n for i, n in db.execute(select(Order.id, Order.number).where(Order.id.in_(order_ids)))}
        own = numbers[str(unit.source_order_id)]
        names = _staff_names(db, {e.actor_id for e, _ in events})
        return dict(
            _summary(unit, original, own),
            ingredients=[dict(name=s.get("name"), quantityMl=s.get("quantityMl"), batchNo=s.get("batchNo"),
                              expiryDate=s.get("expiryDate"), locationName=s.get("locationName"))
                         for s in original.get("sources", [])],
            timeline=[dict(at=e.created_at.isoformat(),
                           text=_sentence(data, names.get(e.actor_id, "a staff member"), own, numbers))
                      for e, data in events])
    return receipts.transaction(db, actor, work, capability=("finished_floor", None))


def disposal_row(db, crypto, unit):
    original = crypto.open(unit.id, "finished_original", unit.payload_ciphertext)
    value = original["actualValue"]
    return dict(sourceKind="finished", batchId=str(unit.id), locationId=None,
        locationName="Finished Floor", productName="Returned IT finished bottle",
        category="Finished products", batchNo=f'{original["sourceOrderNumber"]} / {unit.source_suborder}',
        expiryDate=unit.expiry.isoformat(), status="today" if unit.expiry == today() else "expired",
        quantity="1", unit="bottle", unitCost=value, expiredValue=value,
        costProvenance="Immutable actual supplying component costs" if value is not None else None,
        costTargetKind="finished", costTargetId=str(unit.id), costTargetUnit="bottle", costSnapshot=None,
        finishedVersion=unit.version, costState=original["costState"])


def disposal_rows(db, crypto, *, include_available=False):
    statuses = ["available", "disposal"] if include_available else ["disposal"]
    # Disposal uses the original finished-inventory contract, including on
    # successor schemas. Do not implicitly select staged cancellation columns
    # (registered_at/source_kind), or lazy-load them during this projection.
    statement = select(Unit).options(load_only(
        Unit.id, Unit.source_suborder, Unit.expiry, Unit.version,
        Unit.payload_ciphertext, raiseload=True))
    return [disposal_row(db, crypto, u) for u in inv.bounded(db, statement.where(
        Unit.status.in_(statuses), Unit.expiry <= today()).order_by(Unit.id))]


def review_disposal(db, crypto, body):
    unit = db.get(Unit, body.batchId)
    needed = "available" if body.operation == "push" else "disposal"
    if not unit or unit.status != needed or unit.version != body.expectedVersion or unit.expiry > today():
        raise inv.PRError("Bottle changed, is used, or is not expired. Refresh before acting.", 409, "finished_stale")
    if len(body.reason.strip()) < 3:
        raise inv.PRError("Record a disposal reason.", 422, "expiry_reason")
    data = dict(disposal_row(db, crypto, unit), reason=body.reason.strip(), operation=body.operation,
                businessDate=today().isoformat())
    return dict(batch=data, reviewToken=crypto.digests(["finished-disposal", data])[crypto.active])


def mutate_disposal(db, actor, body):
    from app.services import inventory_expiry as expiry
    from app.db.expiry_models import ExpiryDisposal
    from app.services.zones import label
    def work(current, crypto):
        command = ["finished-disposal", body.model_dump(mode="json")]
        found, result, hashes = expiry.retry(db, crypto, current, body.idempotencyKey, command)
        if found:
            return result
        reviewed = review_disposal(db, crypto, body)
        if reviewed["reviewToken"] != body.reviewToken:
            raise inv.PRError("Disposal review changed. Review again.", 409, "expiry_review_stale")
        unit = db.get(Unit, body.batchId)
        unit.version += 1
        if body.operation == "push":
            # Snapshot valuation at first separation; flush never revalues it.
            unit.status = "disposal"
            record_event(db, crypto, current, unit, "pushed_to_disposal", reviewed["batch"])
            result = reviewed["batch"]
        else:
            unit.status = "disposed"
            identity, now = uuid.uuid4(), utcnow()
            result = dict(reviewed["batch"], id=str(identity), at=now.isoformat(), actor=label(db, current.user.id),
                          actorId=str(current.user.id), appendOnly=True)
            audit = AuditEvent(actor_id=current.user.id, session_id=current.session_id,
                action="expired_stock_disposed", resource_type="expiry_disposal", resource_id=identity,
                outcome="success", request_id=db.info.get("request_id"), created_at=now)
            db.add(audit)
            db.flush()
            db.add(ExpiryDisposal(id=identity, source_kind="finished", batch_id=unit.id, actor_id=current.user.id,
                event_id=audit.id, created_at=now, payload_ciphertext=crypto.seal(identity, "expiry_disposal", result)))
            record_event(db, crypto, current, unit, "disposed", dict(disposalId=str(identity), **reviewed["batch"]))
        if today().isoformat() != reviewed["batch"]["businessDate"]:
            raise inv.PRError("Kolkata date changed; refresh the disposal review.", 409, "expiry_review_stale")
        expiry.remember(db, crypto, current, body.idempotencyKey, hashes, result,
            capability=("finished_floor", "separate") if body.operation == "push" else ("disposal", "dispose"))
        db.flush()
        return result
    return expiry.transaction(db, actor, work,
        capability=("finished_floor", "separate") if body.operation == "push" else ("disposal", "dispose"))
