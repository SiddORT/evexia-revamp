"""Read-only Super Admin report of patients due for their next Immunotherapy dosage."""
import calendar
from datetime import date, datetime
from typing import get_args

from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError

from app.db.immunotherapy_models import ImmunotherapyOrder as Order
from app.schemas.immunotherapy import Dosage
from app.services import admin_dashboard_scope, immunotherapy, settlements, shipments
from app.services.auth import revalidate_identity
from app.services.capability_policy import is_super_admin
from app.services.directory_runtime import crypto_scope
from app.services.immunotherapy import ImmError
from app.services.order_lifecycle import effective_status
from app.services.patient_transfer import DIAL
from app.services.zone_policy import lock_policy

SCAN_LIMIT = 20000
EXPORT_LIMIT = 5000
IGNORED = ("Draft", "Rejected", "Returned", "Cancelled")
NEXT_DOSES = tuple(f"B{n}" for n in range(1, 9))


def due_date(delivered):
    """Six calendar months; a missing month-end day becomes that month's last day."""
    years, month = divmod(delivered.month - 1 + 6, 12)
    year, month = delivered.year + years, month + 1
    return date(year, month, min(delivered.day, calendar.monthrange(year, month)[1]))


def successor(dose):
    if dose in ("PD", "DD"):
        return "B1"
    if dose in get_args(Dosage) and dose != "B8":
        return f"B{int(dose[1:]) + 1}"
    return None


def dosages(saved):
    """Distinct saved SUB dosages; the order value applies only where a SUB has none."""
    order_dose = saved.get("dosage")
    values = []
    for group in saved.get("groups") or []:
        group_dose = group.get("dosage", order_dose)
        for item in group.get("items") or [{}]:
            value = item.get("dosage", group_dose)
            if value not in values:
                values.append(value)
    return values or [order_dose]


def next_dose(values):
    """(listed, next dosage). Differing SUB successors are never reduced to a guess."""
    following = [successor(value) if isinstance(value, str) else None for value in values]
    if not any(following):
        return False, None
    return True, following[0] if len(set(following)) == 1 else None


def contact(person):
    person = person if isinstance(person, dict) else {}
    phone = str(person.get("phone") or "")
    if phone:
        phone = f"{DIAL.get(person.get('dialCountry') or 'IN', '')}{phone}"
    return dict(name=str(person.get("name") or ""), phone=phone)


def candidate(row, saved):
    delivered = shipments.delivery_facts(saved)["actualDeliveryDate"]
    if not delivered:
        return None
    values = dosages(saved)
    listed, following = next_dose(values)
    if not listed:
        return None
    try:
        delivered_on = date.fromisoformat(delivered)
        shipped = shipments.delivery_facts(saved)["shippedAt"]
        if shipped:
            datetime.fromisoformat(shipped)
    except (TypeError, ValueError):
        raise ImmError(f"Order {row.number} has unreadable saved shipment dates. No partial report is shown.",
                       503, "dosage_report_evidence") from None
    shown = [value if isinstance(value, str) and value in get_args(Dosage) else "—" for value in values]
    return dict(
        id=str(row.id), patient=contact(saved.get("patient")), orderNumber=row.number,
        orderDate=row.date.isoformat(), dosage=", ".join(shown), mr=contact(saved.get("mr")),
        doctor=contact(saved.get("doctor")), orderStatus=effective_status(row.status, saved),
        shippedAt=shipped, deliveryDate=delivered, paymentStatus="", nextDosage=following,
        dueDate=due_date(delivered_on).isoformat())


def searchable(record):
    values = [record["orderNumber"], record["dosage"], record["orderStatus"],
              record["paymentStatus"], record["nextDosage"] or ""]
    for key in ("patient", "mr", "doctor"):
        values.extend(record[key].values())
    return " ".join(values).casefold()


def report(db, actor, *, search="", zone_id=None, mr_id=None, next_dosage=None,
           from_date=None, to_date=None, offset=0, limit=25, complete=False):
    if from_date and to_date and from_date > to_date:
        raise ImmError("Due-date From must not follow To.", 422, "dosage_report_dates")
    try:
        lock_policy(db)
        from app.services.order_eligibility import lock as financial_lock
        financial_lock(db)
        current = revalidate_identity(db, actor, lock=True)
        if not is_super_admin(current):
            raise ImmError("Super Admin access is required.", 403, "access_denied")
        with crypto_scope(db) as keys:
            matches = _matches(db, keys, search=search, zone_id=zone_id, mr_id=mr_id,
                               next_dosage=next_dosage, from_date=from_date, to_date=to_date)
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise ImmError("The report is unavailable. Retry.", 503, "dosage_report_unavailable") from None
    except Exception:
        db.rollback()
        raise
    if complete:
        if len(matches) > EXPORT_LIMIT:
            raise ImmError("Export exceeds 5,000 matching patients. Narrow the filters; no file was prepared.",
                           422, "dosage_report_export_limit")
        return dict(items=matches, total=len(matches))
    return dict(items=matches[offset:offset + limit], total=len(matches))


def _matches(db, keys, *, search, zone_id, mr_id, next_dosage, from_date, to_date):
    # Choose each patient's latest order first. Deleted records and Zone/MR
    # filters then apply to that order; they never promote an older one.
    ranked = select(Order.id, func.row_number().over(
        partition_by=Order.patient_id,
        order_by=(Order.date.desc(), Order.created_at.desc().nulls_last(), Order.id.desc()),
    ).label("position")).where(Order.status.notin_(IGNORED)).subquery()
    conditions = [
        Order.id.in_(select(ranked.c.id).where(ranked.c.position == 1)),
        *admin_dashboard_scope.clauses(Order, {"mrId": mr_id, "zoneId": zone_id, "status": None}),
    ]
    if db.scalar(select(func.count()).select_from(Order).where(*conditions)) > SCAN_LIMIT:
        raise ImmError("The report exceeds 20,000 candidate orders. Narrow by Zone or MR.",
                       422, "dosage_report_scan_limit")
    found = []
    for row in db.scalars(select(Order).where(*conditions).limit(SCAN_LIMIT + 1)):
        saved = immunotherapy.unseal(keys, "orders", row.id, row.snapshot_ciphertext)
        record = candidate(row, saved)
        if record is None or (next_dosage and record["nextDosage"] != next_dosage):
            continue
        due = date.fromisoformat(record["dueDate"])
        if (from_date and due < from_date) or (to_date and due > to_date):
            continue
        found.append((row, saved, record))
    # Payment status comes from the settlement projection used elsewhere.
    for start in range(0, len(found), 500):
        batch = found[start:start + 500]
        receipts = settlements.history(db, keys, {"IT": [row.id for row, _, _ in batch]})
        for row, saved, record in batch:
            record["paymentStatus"] = settlements.projection(
                "IT", row, saved, receipts[("IT", row.id)],
                credits=receipts.credits[("IT", row.id)])["paymentStatus"]
    term = search.strip().casefold()
    matches = [record for _, _, record in found if not term or term in searchable(record)]
    matches.sort(key=lambda r: (r["dueDate"], r["patient"]["name"].casefold(), r["id"]))
    return matches
