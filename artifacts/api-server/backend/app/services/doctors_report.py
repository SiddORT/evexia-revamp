"""Read-only Super Admin Doctors Report: saved order facts aggregated per Doctor.

Order matching, Count and Revenue are the Order Details report's own. The MR,
Zone, HQ and Area filters use each Doctor's current Doctor Master mapping.
"""
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError

from app.db.doctor_models import DoctorDirectory
from app.db.mr_models import MRDirectory
from app.services import mr_orders, settlements
from app.services import order_details_report as base
from app.services.capability_policy import is_super_admin
from app.services.directory_runtime import crypto_scope
from app.services.immunotherapy import ImmError
from app.services.mr_dashboard_financials import EVIDENCE_ERRORS
from app.services.shipments import SOURCES

UNAVAILABLE = base.UNAVAILABLE
KINDS = base.KINDS
ZERO = settlements.ZERO


def fail(message, status=422, code="doctors_report"):
    raise ImmError(message, status, code)


def read(db, actor, work):
    try:
        current = mr_orders.authorize(db, actor, "settlement")
        if not is_super_admin(current):
            fail("Access denied", 403, "access_denied")
        with crypto_scope(db) as keys:
            result = work(keys)
        db.commit()
        return result
    except SQLAlchemyError:
        db.rollback()
        fail("The Doctors Report could not be read. Retry.", 503, "doctors_report_unavailable")
    except Exception:
        db.rollback()
        raise


def _kinds(filters):
    return [filters["order_type"]] if filters.get("order_type") else list(KINDS)


def _period(filters):
    return {key: filters.get(key) for key in ("order_type", "date_from", "date_to")}


def _name(row):
    try:
        return str(row.name), True
    except EVIDENCE_ERRORS:
        return UNAVAILABLE, False


def _doctors(db, filters):
    """Matching Doctors with their current MR, in name order.

    Doctors removed from Doctor Master appear only while they have matching
    orders, so figures still reconcile with Order Details.
    """
    clauses = [column == filters[key] for key, column in (
        ("doctor_id", DoctorDirectory.id), ("mr_id", DoctorDirectory.mrId),
        ("zone_id", DoctorDirectory.zoneId), ("hq_id", DoctorDirectory.hqId),
        ("area_id", DoctorDirectory.areaId)) if filters.get(key)]
    rows = db.scalars(select(DoctorDirectory).where(*clauses).limit(base.SCAN_LIMIT + 1)).all()
    if len(rows) > base.SCAN_LIMIT:
        fail("The report exceeds 20,000 doctors. Narrow the filters.", 422, "doctors_report_limit")
    if any(row.deleted_at is not None for row in rows):
        removed = select(DoctorDirectory.id).where(DoctorDirectory.deleted_at.is_not(None), *clauses)
        ordered = set()
        for kind in _kinds(filters):
            model = SOURCES[kind].Order
            ordered.update(db.scalars(select(model.doctor_id).where(
                *base._clauses(model, _period(filters)), model.doctor_id.in_(removed)).distinct()))
        rows = [row for row in rows if row.deleted_at is None or row.id in ordered]

    identities = list({row.mrId for row in rows})
    mrs = {}
    for start in range(0, len(identities), 1000):
        for row in db.scalars(select(MRDirectory).where(MRDirectory.id.in_(identities[start:start + 1000]))):
            name, readable = _name(row)
            mrs[row.id] = dict(id=str(row.id), name=name, code=row.employeeCode, readable=readable)

    term = (filters.get("search") or "").strip().casefold()
    doctors = []
    for row in rows:
        name, readable = _name(row)
        mr = mrs.get(row.mrId)
        if term:
            values = [name if readable else "", row.doctorNumber]
            if mr:
                values += [mr["name"] if mr["readable"] else "", mr["code"]]
            if not any(term in value.casefold() for value in values):
                if not readable or (mr and not mr["readable"]):
                    fail("An unreadable name prevents a complete search result.",
                         503, "doctors_report_unavailable")
                continue
        doctors.append(dict(identity=row.id, name=name, code=row.doctorNumber, mr=mr))
    doctors.sort(key=lambda d: (d["name"].casefold(), d["code"], str(d["identity"])))
    return doctors


def _figures(db, keys, doctors, filters):
    """Present each Doctor with counts and revenue. None marks a filtered-out type."""
    kinds = _kinds(filters)
    counts = {d["identity"]: dict.fromkeys(kinds, 0) for d in doctors}
    revenue = {d["identity"]: dict.fromkeys(kinds, ZERO) for d in doctors}
    if doctors:
        orders, _ = base.collect(db, keys, dict(_period(filters), doctor_ids=list(counts)))
        for order in orders:
            identity, kind = order["doctor_id"], order["kind"]
            counts[identity][kind] += 1
            value = order["revenue"]
            if value is False:  # Nothing to add: not approved, rejected or Free KIT.
                continue
            total = revenue[identity][kind]
            revenue[identity][kind] = None if value is None or total is None else total + value

    def money(value):
        return UNAVAILABLE if value is None else settlements.fmt(value)

    result = []
    for doctor in doctors:
        own_counts, own_revenue = counts[doctor["identity"]], revenue[doctor["identity"]]
        known = None if any(v is None for v in own_revenue.values()) else sum(own_revenue.values(), ZERO)
        mr = doctor["mr"]
        result.append(dict(
            key=str(doctor["identity"]),
            doctor=dict(name=doctor["name"], code=doctor["code"]),
            mr=dict(name=mr["name"], code=mr["code"]) if mr else None,
            counts=dict({k: own_counts.get(k) for k in KINDS}, total=sum(own_counts.values())),
            revenue=dict({k: money(own_revenue[k]) if k in own_revenue else None for k in KINDS},
                         total=money(known))))
    return result


def _check_dates(filters):
    if filters.get("date_from") and filters.get("date_to") and filters["date_from"] > filters["date_to"]:
        fail("From date must be on or before To date.", 422, "doctors_report_dates")


# --- operations --------------------------------------------------------------

def listing(db, actor, filters, *, offset, limit):
    def work(keys):
        _check_dates(filters)
        doctors = _doctors(db, filters)
        # Only the requested page's orders are opened; figures are still complete per Doctor.
        return dict(items=_figures(db, keys, doctors[offset:offset + limit], filters),
                    total=len(doctors), offset=offset, limit=limit)
    return read(db, actor, work)


def options(db, actor):
    result = base.options(db, actor)

    def work(keys):
        doctors = _doctors(db, {})
        mrs = {d["mr"]["id"]: d["mr"] for d in doctors if d["mr"]}
        label = lambda person: f"{person['name']} ({person['code']})"
        return dict(
            result,
            mrs=sorted((dict(id=i, name=label(m)) for i, m in mrs.items()),
                       key=lambda m: (m["name"].casefold(), m["id"])),
            doctors=[dict(id=str(d["identity"]), name=label(d)) for d in doctors])
    return read(db, actor, work)


def export_doctors(db, actor, filters, *, scope, keys_selected, limit):
    """Presented Doctors for a complete file, or a clear failure."""
    def work(keys):
        _check_dates(filters)
        doctors = _doctors(db, filters)
        if scope == "selected":
            wanted = set(keys_selected)
            doctors = [d for d in doctors if str(d["identity"]) in wanted]
            if len(doctors) != len(wanted):
                fail("Some selected doctors no longer match. No file was created. Select the doctors again.",
                     409, "doctors_report_selection")
        if not doctors:
            fail("No doctors to export.", 422, "doctors_report_empty")
        if len(doctors) > limit:
            fail(f"An export holds at most {limit:,} doctors. Narrow the filters or select fewer doctors.",
                 422, "doctors_report_export_limit")
        return _figures(db, keys, doctors, filters)
    return read(db, actor, work)
