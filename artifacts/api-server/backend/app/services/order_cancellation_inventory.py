"""Exact cancellation movements under the existing order + inventory locks.

Planning is read-only. No historical balances, recipes or catalogue costs are
used to create stock. The order cancellation transaction owns every write.
"""
import uuid
from copy import deepcopy
from decimal import Decimal
from sqlalchemy import select
from app.core.security import utcnow
from app.services import inventory as inv, finished_inventory as finished
from app.services.immunotherapy import ImmError


def fail(message):
    raise ImmError(message, 409, "cancellation_inventory_integrity")


def plan(db, row, snapshot, disposition):
    inv.lock(db)
    source = f"it-approval:{row.id}"
    postings = inv.bounded(db, select(inv.Posting).where(inv.Posting.source_key == source).order_by(inv.Posting.id))
    # A compensating source without a terminal order is never repaired on read.
    if db.scalar(select(inv.Posting.id).where(inv.Posting.source_key.startswith(f"it-cancel:{row.id}:")).limit(1)):
        fail("Cancellation postings already exist without a matching terminal order. Reconciliation is required.")
    consumption = snapshot.get("materialConsumption")
    reuse = snapshot.get("finishedReuse") or []
    if not consumption:
        if postings or reuse or snapshot.get("finishedPreparation") or snapshot.get("finishedReturn"):
            fail("Physical stock evidence exists without committed consumption. Reconcile it before cancelling.")
        if disposition == "finished":
            fail("No committed supplying evidence supports prepared-bottle registration. Restore inventory is available only if this order was not physically prepared; otherwise reconcile its physical evidence first.")
        return [dict(kind="none", message="No committed raw deduction or prepared/reused bottle; no stock will be posted.")], []
    try:
        from app.services.order_consumption_evidence import attributed
        if (consumption["source"] != source or consumption["orderId"] != str(row.id)
                or consumption["status"] != "consumed" or consumption["unit"] != "ml"
                or type(consumption["transitionVersion"]) is not int
                or not 1 <= consumption["transitionVersion"] <= row.version):
            raise ValueError()
        portions = attributed(snapshot, consumption)
        if any(sid is None for _, sid, _, _ in portions):
            fail("Historical shared-material portions cannot be attributed to persistent SUBs. No stock can be moved.")
        lots = {lot.id: lot for lot in inv.bounded(db, select(inv.Lot).where(
            inv.Lot.id.in_({p.lot_id for p in postings})).order_by(inv.Lot.id))}
        if consumption["allocations"]:
            from app.services.order_consumption import order_rows
            order_rows(row, snapshot, postings, lots)
        elif postings:
            raise ValueError()
        units, seen = [], set()
        crypto = finished.crypto_for(db)
        for use in reuse:
            unit = db.get(finished.Unit, uuid.UUID(use["unitId"]))
            if (not unit or unit.id in seen or unit.status != "used"
                    or unit.destination_order_id != row.id or unit.destination_suborder != use["suborderId"]
                    or unit.version != use["version"] + 1):
                fail("A reused physical bottle changed ownership, was disposed of, or has conflicting lifecycle evidence.")
            seen.add(unit.id)
            original = crypto.open(unit.id, "finished_original", unit.payload_ciphertext)
            group_index = next(i for i, group in enumerate(snapshot["groups"]) if group["id"] == use["suborderId"])
            if original["formulation"] != finished.formulation(snapshot, group_index):
                raise ValueError()
            units.append(unit)
        if not postings and not units:
            if disposition == "finished":
                fail("There are no evidenced physical deductions or bottles to register as prepared. Reconcile the physical confirmation before cancelling.")
            return [dict(kind="none", message="Committed consumption contains no physical deductions or bottles; no stock will be posted.")], []
        effects = [dict(kind="release_finished", unitId=str(unit.id), version=unit.version,
                        suborderId=unit.destination_suborder, expiryDate=unit.expiry.isoformat(),
                        message="Return the same physical bottle to Finished Floor; never restore its raw ingredients.")
                   for unit in units]
        if disposition == "restore":
            if snapshot.get("finishedPreparation") or snapshot.get("finishedReturn"):
                fail("Preparation evidence contradicts Restore inventory. Prepared bottles cannot be disassembled.")
            projected = {}
            for posting in postings:
                ml = -posting.delta
                if ml <= 0 or ml != inv.rounded_quantity(ml):
                    fail("A historical deduction cannot be represented exactly in current stock precision. No rounding is allowed.")
                key = (posting.lot_id, posting.location_id)
                if key not in projected:
                    balance = inv.balance_at(db, posting.lot_id, posting.location_id)
                    projected[key] = balance.quantity if balance else Decimal(0)
                current = projected[key]
                if current + ml > 1000000:
                    fail("The original lot/location cannot hold this exact restoration without exceeding its stock limit.")
                allocation = next(a for a in consumption["allocations"]
                                  if a["lotId"] == str(posting.lot_id) and a["locationId"] == str(posting.location_id))
                effects.append(dict(kind="restore_raw", postingId=str(posting.id), lotId=str(posting.lot_id),
                    locationId=str(posting.location_id), quantityMl=format(ml, "f"),
                    currentQuantity=format(current, "f"), resultingQuantity=format(current + ml, "f"),
                    expiryDate=allocation["expiryDate"],
                    message="Increment the original lot/location. Expiry, cost and usability restrictions remain unchanged."))
                projected[key] = current + ml
            return effects, [(posting, lots[posting.lot_id]) for posting in postings]
        prospective = deepcopy(snapshot)
        finished.prepare_shipment(db, None, row, prospective, origin="cancellation")
        bottles = prospective["finishedPreparation"]["bottles"]
        if snapshot.get("finishedPreparation") and snapshot["finishedPreparation"].get("bottles") != bottles:
            fail("Retained preparation contradicts the exact supplying evidence. Reconcile the physical bottles before cancelling.")
        if (len(bottles) != len(snapshot["groups"]) or any(b["state"] != "prepared" for b in bottles)):
            fail("Exact bottle composition, supplying portions or expiry are unavailable. No Finished Floor units can be registered.")
        for bottle in bottles:
            if bottle.get("reusedUnitId"):
                continue
            identity = uuid.uuid5(row.id, f"finished:{bottle['suborderId']}")
            if db.get(finished.Unit, identity):
                fail("This persistent SUB already has a physical finished unit. Reconcile its lifecycle instead of creating another.")
            effects.append(dict(kind="register_finished", unitId=str(identity), suborderId=bottle["suborderId"],
                expiryDate=bottle["expiryDate"], actualValue=bottle["actualValue"], costState=bottle["costState"],
                sources=bottle["sources"], message="Retain raw consumption and register the explicitly confirmed prepared bottle."))
        return effects, bottles
    except (ValueError, KeyError, TypeError, ArithmeticError, IndexError, StopIteration):
        fail("Committed raw postings, persistent bottle identity or supplying portions do not reconcile. No stock can be moved.")
    except inv.PRError as error:
        fail(error.message)


def apply(db, actor, row, snapshot, disposition, effects, prepared):
    crypto = finished.crypto_for(db)
    now = utcnow()
    # Reused bottles always keep their original physical identity/provenance.
    for effect in effects:
        if effect["kind"] == "release_finished":
            unit = db.get(finished.Unit, uuid.UUID(effect["unitId"]))
            unit.status, unit.version = "available", unit.version + 1
            unit.destination_order_id = unit.destination_suborder = None
            finished.record_event(db, crypto, actor, unit, "cancellation_released",
                dict(cancellationOrderId=str(row.id), cancellationSuborder=effect["suborderId"],
                     cancellationVersion=row.version + 1))
    if disposition == "restore":
        for posting, lot in prepared:
            # Source links to the original immutable negative posting; costs and
            # lot payloads are not changed. post() increments today's balance.
            inv.post(db, lot, posting.location_id, -posting.delta,
                     f"it-cancel:{row.id}:{posting.id}", actor)
    elif disposition == "finished":
        for bottle in prepared:
            if bottle.get("reusedUnitId"):
                continue
            sid = bottle["suborderId"]
            identity = uuid.uuid5(row.id, f"finished:{sid}")
            original = dict(bottle, sourceOrderId=str(row.id), sourceOrderNumber=row.number,
                sourceSuborder=sid, sourceKind="cancellation", preparedConfirmedAt=now.isoformat(),
                preparedConfirmedBy=str(actor.user.id))
            unit = finished.Unit(id=identity, source_order_id=row.id, source_suborder=sid, version=1,
                formula_index=finished.formula_hashes(crypto, bottle["formulation"])[crypto.active],
                expiry=finished.date.fromisoformat(bottle["expiryDate"]), status="available",
                returned_at=None, registered_at=now, source_kind="cancellation",
                payload_ciphertext=crypto.seal(identity, "finished_original", original))
            db.add(unit)
            db.flush()
            finished.record_event(db, crypto, actor, unit, "cancellation_prepared",
                dict(cancellationOrderId=str(row.id), cancellationSuborder=sid, cancellationVersion=row.version + 1))
