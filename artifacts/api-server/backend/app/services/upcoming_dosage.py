"""Scoped booster notifications and conversion reporting.

All order evidence is read from submitted, encrypted Immunotherapy snapshots.
Stop actions are append-only audit events bound to their source order.
"""
import calendar
import uuid
from datetime import date, datetime, timedelta
from typing import get_args
from zoneinfo import ZoneInfo

from sqlalchemy import ARRAY, Uuid, any_, func, literal, or_, select, text
from sqlalchemy.exc import SQLAlchemyError

from app.db.immunotherapy_models import ImmunotherapyOrder as Order
from app.db.models import AuditEvent, MRProfile, Patient
from app.db.mr_models import MRDirectory, MRZoneAssignment
from app.db.patient_models import PatientDirectory
from app.schemas.immunotherapy import Dosage
from app.services import immunotherapy, settlements, shipments
from app.services.auth import revalidate_identity
from app.services.capability_policy import allowed, is_super_admin, readable
from app.services.directory_runtime import crypto_scope, read_name
from app.services.immunotherapy import ImmError
from app.services.order_lifecycle import effective_status
from app.services.patient_transfer import DIAL
from app.services.zone_policy import lock_policy

SCAN_LIMIT = 20000
EXPORT_LIMIT = 5000
IGNORED = ("Draft", "Rejected", "Returned", "Cancelled")
NEXT_DOSES = tuple(f"B{n}" for n in range(1, 9))
STOP_ACTION = "booster_notification_stop"
STOP_ENDED_ACTION = "booster_notification_stop_ended"
STOP_RESOURCE = "booster_notification"
KOLKATA = ZoneInfo("Asia/Kolkata")
TEAM_LIMIT = 20000
MONTH_LIMIT = 240


UPCOMING, BOOSTER = "report_upcoming_dosage", "report_booster"


def due_date(delivered):
    """Six calendar months; a missing month-end day becomes that month's last day."""
    years, month = divmod(delivered.month - 1 + 6, 12)
    year, month = delivered.year + years, month + 1
    return date(year, month, min(delivered.day, calendar.monthrange(year, month)[1]))


def add_calendar_months(value, months):
    """Add calendar months without rolling an end-of-month day forward."""
    years, month = divmod(value.month - 1 + months, 12)
    year, month = value.year + years, month + 1
    day = min(value.day, calendar.monthrange(year, month)[1])
    return value.replace(year=year, month=month, day=day)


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
    if not delivered or shipments.is_future_date(delivered):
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
        dueDate=due_date(delivered_on).isoformat(), state="open", canStop=False,
        patientId=str(row.patient_id),
        _patient_id=row.patient_id, _mr_id=row.mr_id, _row=row, _saved=saved)


def searchable(record):
    values = [record["orderNumber"], record["dosage"], record["orderStatus"],
              record["paymentStatus"], record["nextDosage"] or ""]
    for key in ("patient", "mr", "doctor"):
        values.extend(record[key].values())
    return " ".join(values).casefold()


def _authorize(db, actor, *, manager_ok=False, grants=()):
    """`grants` are the admin-report (resource, action) alternatives for staff."""
    lock_policy(db)
    from app.services.order_eligibility import lock as financial_lock
    financial_lock(db)
    current = revalidate_identity(db, actor, lock=True)
    if current.role == "mr":
        if not current.mr or not current.mr.is_active:
            raise ImmError("Your saved MR identity is unavailable.", 403, "dosage_report_identity")
        from app.services import mrs
        mrs.graph_lock(db)
        if not manager_ok and not is_super_admin(current):
            return current
        return current
    if not (is_super_admin(current) or any(
            readable(current, resource) if action is None else allowed(current, resource, action)
            for resource, action in grants)):
        raise ImmError("Report access is required.", 403, "access_denied")
    return current


def _mr_scope(db, current, *, selected=None, require_manager=False):
    # `_authorize` admits non-MR identities only with global report authority.
    if current.role != "mr":
        if selected:
            return list(dict.fromkeys(selected)), True, []
        return None, True, []
    own_id = current.mr.id
    reports = list(db.scalars(select(MRDirectory.id).where(
        MRDirectory.reportingManagerId == own_id,
        MRDirectory.reportingStaffId.is_(None),
        MRDirectory.deleted_at.is_(None),
    ).order_by(MRDirectory.id).limit(TEAM_LIMIT + 1)))
    if len(reports) > TEAM_LIMIT:
        raise ImmError("Your reporting team exceeds the safe read limit. No partial report is shown.",
                       422, "dosage_report_team_limit")
    team = [own_id, *reports]
    if require_manager and not reports:
        raise ImmError("Manager access is required for this team report.", 403, "access_denied")
    requested = list(dict.fromkeys(selected or []))
    if requested and not set(requested).issubset(set(team)):
        raise ImmError("The selected MR is outside your booster reporting scope.", 403, "access_denied")
    return requested or team, False, team


def scope(db, actor):
    """Minimal scope summary used to render Manager-only navigation."""
    try:
        current = _authorize(db, actor, manager_ok=True)
        if is_super_admin(current):
            db.commit()
            return dict(mrId=None, manager=True, team=[])
        ids, _admin, team = _mr_scope(db, current)
        db.commit()
        return dict(mrId=str(current.mr.id), manager=len(ids) > 1, team=[str(x) for x in team])
    except SQLAlchemyError:
        db.rollback()
        raise ImmError("Booster notifications are unavailable. Retry.", 503, "dosage_report_unavailable") from None
    except Exception:
        db.rollback()
        raise


def report(db, actor, *, search="", zone_id=None, mr_ids=None, mr_id=None, next_dosage=None,
           from_date=None, to_date=None, category="active", offset=0, limit=25,
           complete=False, audience="admin", keys_selected=None):
    if from_date and to_date and from_date > to_date:
        raise ImmError("Due-date From must not follow To.", 422, "dosage_report_dates")
    if category == "reengagement_due":
        category = "reengagement"
    if category not in ("active", "reengagement"):
        raise ImmError("Choose a valid booster category.", 422, "dosage_report_category")
    selected = list(mr_ids or [])
    if mr_id:
        selected.append(mr_id)
    try:
        current = _authorize(db, actor, manager_ok=audience == "mr", grants=(
            ((UPCOMING, "export" if complete else None),) if audience == "admin" else ()))
        if audience == "admin" and current.role == "mr":
            raise ImmError("Report access is required.", 403, "access_denied")
        scoped_mrs, admin, team = _mr_scope(db, current, selected=selected)
        if audience == "mr" and is_super_admin(current):
            raise ImmError("MR portal access is required.", 403, "access_denied")
        with crypto_scope(db) as keys:
            matches = _matches(db, keys, current=current, scoped_mrs=scoped_mrs,
                search=search, zone_id=zone_id if admin else None, next_dosage=next_dosage,
                from_date=from_date, to_date=to_date, category=category,
                audience=audience, manager_view=(audience == "mr" and len(team) > 1))
            # Only the rows going into this page or file need their payments read.
            total = len(matches)
            if not complete:
                matches = matches[offset:offset + limit]
            elif keys_selected is not None:
                # The row limit applies to what goes in the file, not what was searched.
                wanted = {str(key) for key in keys_selected}
                matches = [entry for entry in matches if entry[2]["id"] in wanted]
                if len(matches) != len(wanted):
                    raise ImmError("Some selected notifications are no longer in the report. No file was created. "
                                   "Clear the selection and select again.", 409, "dosage_report_selection")
            if complete and len(matches) > EXPORT_LIMIT:
                raise ImmError("Export exceeds 5,000 matching patients. Narrow the filters; no file was prepared.",
                               422, "dosage_report_export_limit")
            _payment_status(db, keys, [entry for entry in matches if not entry[2]["paymentStatus"]])
            matches = [_public_record(record) for _, _, record in matches]
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise ImmError("The report is unavailable. Retry.", 503, "dosage_report_unavailable") from None
    except Exception:
        db.rollback()
        raise
    if complete:
        return dict(items=matches, total=len(matches),
                    scope=dict(mrId=str(current.mr.id) if current.mr else None,
                               manager=len(team) > 1, team=[str(x) for x in team]))
    return dict(items=matches, total=total,
                scope=dict(mrId=str(current.mr.id) if current.mr else None,
                           manager=len(team) > 1, team=[str(x) for x in team]))


def _matches(db, keys, *, current, scoped_mrs, search, zone_id, next_dosage,
             from_date, to_date, category, audience, manager_view):
    # Choose each patient's latest order first. Deleted records and Zone/MR
    # filters then apply to that order; they never promote an older one.
    ranked = select(Order.id, func.row_number().over(
        partition_by=Order.patient_id,
        order_by=(Order.date.desc(), Order.created_at.desc().nulls_last(), Order.id.desc()),
    ).label("position")).where(Order.status.notin_(IGNORED)).subquery()
    conditions = [
        Order.id.in_(select(ranked.c.id).where(ranked.c.position == 1)),
        Order.patient_id.in_(select(Patient.id).join(
            PatientDirectory, PatientDirectory.id == Patient.id).where(
                PatientDirectory.deleted_at.is_(None),
                *([Patient.is_active.is_(True), PatientDirectory.status == "active",
                   Patient.assigned_mr_id.is_not(None)] if audience == "mr" else []),
                *([Patient.assigned_mr_id.in_(scoped_mrs)] if scoped_mrs is not None else []),
                *([Patient.assigned_mr_id.in_(select(MRDirectory.id).where(
                    MRDirectory.deleted_at.is_(None),
                    or_(
                        MRDirectory.id.in_(select(MRZoneAssignment.mr_id).where(
                            MRZoneAssignment.zone_id == zone_id)),
                        (MRDirectory.zoneId == zone_id) & ~select(MRZoneAssignment.mr_id).where(
                            MRZoneAssignment.mr_id == MRDirectory.id).exists(),
                    ),
                ))] if zone_id is not None else []),
        )),
    ]
    candidates = list(db.scalars(select(Order.id).where(*conditions).limit(SCAN_LIMIT + 1)))
    if len(candidates) > SCAN_LIMIT:
        raise ImmError("The report exceeds 20,000 candidate orders. Narrow by Zone or MR.",
                       422, "dosage_report_scan_limit")
    live_at = datetime.now(KOLKATA)
    visible_after = live_at.date() + timedelta(days=30)
    # Stop history alone rules many orders out, so it is applied before any
    # order is decrypted. Audit rows are the only durable source of that history;
    # no patient or directory record is changed. An event is tied to its order.
    stops = _stop_events(db, candidates)
    states = {}
    for identity in candidates:
        events = stops.get(identity, [])
        has_stop = bool(events and events[-1].action == STOP_ACTION)
        active_stop = _active_stop(events, None, live_at)
        state = "open"
        if category == "reengagement":
            if (audience == "mr" and not manager_view) or not has_stop or active_stop is not None:
                continue
            state = "reengagement_due"
        elif has_stop and active_stop is None and (audience == "admin" or manager_view):
            # Expired stops remain separate from the active Super Admin and
            # Manager category, even though they reappear for their own MR.
            continue
        elif active_stop is not None:
            continue
        # After the calendar interval, the MR sees the same open booster again
        # and can Stop it once more.
        states[identity] = state
    rows = []
    for row in db.scalars(select(Order).where(Order.id == _among(states))):
        saved = immunotherapy.unseal(keys, "orders", row.id, row.snapshot_ciphertext)
        record = candidate(row, saved)
        if record is None or (next_dosage and record["nextDosage"] != next_dosage):
            continue
        due = date.fromisoformat(record["dueDate"])
        if (from_date and due < from_date) or (to_date and due > to_date):
            continue
        if audience == "mr" and due > visible_after:
            continue
        rows.append((row, saved, record))
    current_owners = dict(db.execute(select(Patient.id, Patient.assigned_mr_id).where(
        Patient.id.in_({row.patient_id for row, _, _ in rows})
    )).all()) if rows else {}
    mr_records = {}
    owner_ids = {owner for owner in current_owners.values() if owner}
    if owner_ids:
        mr_records = {record.id: record for record in db.scalars(
            select(MRDirectory).where(MRDirectory.id.in_(owner_ids)))}
    keep, mr_names = [], {}
    for row, saved, record in rows:
        record["state"] = states[row.id]
        owner = current_owners.get(row.patient_id)
        record["canStop"] = bool(audience == "mr" and owner == current.mr.id)
        if audience == "mr":
            # Never expose patient or Doctor phone numbers in MR/team views.
            record["patient"]["phone"] = ""
            record["doctor"]["phone"] = ""
        # Open boosters follow the patient's current MR, not the source order's
        # historical MR snapshot.
        if owner:
            if owner not in mr_names:
                mr = mr_records.get(owner)
                mr_names[owner] = read_name(mr, "mr_directory") if mr else ""
            record["mr"] = dict(name=mr_names[owner], phone="")
        keep.append((row, saved, record))
    rows = keep
    term = search.strip().casefold()
    if term:
        # A search can match the payment status, so every row needs it first.
        _payment_status(db, keys, rows)
        rows = [entry for entry in rows if term in searchable(entry[2])]
    rows.sort(key=lambda e: (e[2]["dueDate"], e[2]["patient"]["name"].casefold(), e[2]["id"]))
    return rows


def _among(identities):
    """Many ids as one array value; thousands of separate parameters are slow to send."""
    return any_(literal(list(identities), ARRAY(Uuid)))


def _payment_status(db, keys, rows):
    """Payment status comes from the settlement projection used elsewhere."""
    for start in range(0, len(rows), 500):
        batch = rows[start:start + 500]
        receipts = settlements.history(db, keys, {"IT": [row.id for row, _, _ in batch]})
        for row, saved, record in batch:
            record["paymentStatus"] = settlements.projection(
                "IT", row, saved, receipts[("IT", row.id)],
                credits=receipts.credits[("IT", row.id)])["paymentStatus"]


def _public_record(record):
    return {key: value for key, value in record.items() if not key.startswith("_")}


def _stop_events(db, source_ids):
    if not source_ids:
        return {}
    count = db.scalar(select(func.count()).select_from(AuditEvent).where(
        AuditEvent.action.in_((STOP_ACTION, STOP_ENDED_ACTION)),
        AuditEvent.resource_type == STOP_RESOURCE,
        AuditEvent.resource_id == _among(source_ids),
    ))
    if count > SCAN_LIMIT:
        raise ImmError("Stop history exceeds the safe report size. Narrow the filters; no partial list is shown.",
                       422, "dosage_report_stop_limit")
    events = {}
    for event in db.scalars(select(AuditEvent).where(
        AuditEvent.action.in_((STOP_ACTION, STOP_ENDED_ACTION)),
        AuditEvent.resource_type == STOP_RESOURCE,
        AuditEvent.resource_id == _among(source_ids),
    ).order_by(AuditEvent.created_at, AuditEvent.id)):
        events.setdefault(event.resource_id, []).append(event)
    return events


def _active_stop(events, _source_order, now):
    """Latest Stop applies until a later submitted order or calendar expiry."""
    latest = events[-1] if events else None
    if latest is None or latest.action != STOP_ACTION:
        return None
    created = latest.created_at
    if created is None:
        raise ImmError("Stop history is unreadable. No partial report is shown.",
                       503, "dosage_report_evidence")
    created = created.astimezone(KOLKATA) if created.tzinfo else created.replace(tzinfo=KOLKATA)
    return latest if now < add_calendar_months(created, 3) else None


def end_stops_for_patient(db, actor, patient_id, at):
    """Append a Stop-ending audit event when a new order is submitted.

    The original Stop remains in history. If the new order is later rejected,
    returned, or cancelled, the old booster can return as open rather than
    inheriting a Stop that was already ended by the submission.
    """
    order_ids = select(Order.id).where(Order.patient_id == patient_id)
    events = list(db.execute(select(AuditEvent.resource_id, AuditEvent.action,
        func.max(AuditEvent.created_at).label("latest_at")).where(
            AuditEvent.resource_type == STOP_RESOURCE,
            AuditEvent.outcome == "success",
            AuditEvent.action.in_((STOP_ACTION, STOP_ENDED_ACTION)),
            AuditEvent.resource_id.in_(order_ids),
        ).group_by(AuditEvent.resource_id, AuditEvent.action).order_by(AuditEvent.resource_id)))
    latest_by_source = {}
    for event in events:
        existing = latest_by_source.get(event.resource_id)
        if existing is None or event.latest_at >= existing[0]:
            latest_by_source[event.resource_id] = (event.latest_at, event.action)
    for source_id, (_created, action) in latest_by_source.items():
        if action == STOP_ACTION:
            db.add(AuditEvent(actor_id=actor.user.id, session_id=actor.session_id,
                action=STOP_ENDED_ACTION, resource_type=STOP_RESOURCE, resource_id=source_id,
                outcome="success", request_id=db.info.get("request_id"), created_at=at))


def stop(db, actor, patient_id, source_order_id):
    """Stop the current open booster for its assigned MR, atomically."""
    try:
        current = _authorize(db, actor)
        if current.role != "mr" or not current.mr:
            raise ImmError("Only the patient's own MR can stop this notification.", 403, "access_denied")
        # Match order-write lock order so a concurrent submitted order cannot
        # race the Stop action or leave a stale notification stopped.
        db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
                   {"key": f"booster-stop:{patient_id}"})
        patient = db.execute(select(Patient.id, Patient.assigned_mr_id, Patient.is_active,
            PatientDirectory.status, PatientDirectory.deleted_at).join(
                PatientDirectory, PatientDirectory.id == Patient.id).where(
                    Patient.id == patient_id,
            ).with_for_update()).one_or_none()
        if (not patient or patient.assigned_mr_id != current.mr.id or not patient.is_active
                or patient.status != "active" or patient.deleted_at):
            raise ImmError("This patient's booster notification is unavailable.", 404, "dosage_report_missing")
        ranked = select(Order.id, func.row_number().over(
            partition_by=Order.patient_id,
            order_by=(Order.date.desc(), Order.created_at.desc().nulls_last(), Order.id.desc()),
        ).label("position")).where(
            Order.patient_id == patient_id, Order.status.notin_(IGNORED),
        ).subquery()
        latest = db.scalar(select(Order).where(
            Order.id.in_(select(ranked.c.id).where(ranked.c.position == 1))).limit(1))
        if not latest or str(latest.id) != str(source_order_id):
            raise ImmError("A newer submitted order changed this notification. Refresh the list.",
                           409, "dosage_report_changed")
        with crypto_scope(db) as keys:
            saved = immunotherapy.unseal(keys, "orders", latest.id, latest.snapshot_ciphertext)
            record = candidate(latest, saved)
            if record is None:
                raise ImmError("A newer submitted order has ended this notification.", 409, "dosage_report_changed")
            if date.fromisoformat(record["dueDate"]) > datetime.now(KOLKATA).date() + timedelta(days=30):
                raise ImmError("This notification is outside the MR list window. Refresh the list.",
                               409, "dosage_report_changed")
            events = _stop_events(db, [latest.id]).get(latest.id, [])
            if _active_stop(events, latest, datetime.now(KOLKATA)) is not None:
                raise ImmError("This booster notification is already stopped.", 409, "dosage_report_stopped")
            db.add(AuditEvent(
                actor_id=current.user.id, session_id=current.session_id,
                action=STOP_ACTION, resource_type=STOP_RESOURCE, resource_id=latest.id,
                outcome="success", request_id=db.info.get("request_id"),
            ))
        db.commit()
        return dict(patientId=str(patient_id), state="stopped")
    except SQLAlchemyError:
        db.rollback()
        raise ImmError("The Stop action could not be saved. Retry.", 503, "dosage_report_unavailable") from None
    except Exception:
        db.rollback()
        raise


def mr_choices(db, actor, *, search="", offset=0, limit=25):
    try:
        current = _authorize(db, actor, manager_ok=True,
                             grants=((UPCOMING, None), (BOOSTER, None)))
        if current.role != "mr":
            rows = list(db.execute(select(MRDirectory.id, MRDirectory.name_ciphertext).where(
                MRDirectory.deleted_at.is_(None)).order_by(MRDirectory.id).limit(TEAM_LIMIT + 1)))
            if len(rows) > TEAM_LIMIT:
                raise ImmError("MR choices exceed the safe read limit. Search to narrow the list.",
                               422, "dosage_report_team_limit")
        else:
            ids, _admin, _team = _mr_scope(db, current)
            rows = list(db.execute(select(MRDirectory.id, MRDirectory.name_ciphertext).where(
                MRDirectory.id.in_(ids), MRDirectory.deleted_at.is_(None)).order_by(MRDirectory.id)))
        term = search.strip().casefold()
        with crypto_scope(db):
            choices = [{"value": str(row.id), "label": read_name(row, "mr_directory")}
                       for row in rows]
        choices = [item for item in choices if not term or term in item["label"].casefold()]
        db.commit()
        return dict(items=choices[offset:offset + limit], total=len(choices))
    except SQLAlchemyError:
        db.rollback()
        raise ImmError("MR choices are unavailable. Retry.", 503, "dosage_report_unavailable") from None
    except Exception:
        db.rollback()
        raise


def _submitted_orders(db, keys):
    total = db.scalar(select(func.count()).select_from(Order).where(Order.status.notin_(IGNORED)))
    if total > SCAN_LIMIT:
        raise ImmError("Conversion reporting exceeds 20,000 submitted orders. Narrow the month range.",
                       422, "dosage_report_scan_limit")
    rows = list(db.scalars(select(Order).where(Order.status.notin_(IGNORED)).order_by(
        Order.patient_id, Order.date, Order.created_at.asc().nulls_first(), Order.id)))
    saved = {}
    for row in rows:
        saved[row.id] = immunotherapy.unseal(keys, "orders", row.id, row.snapshot_ciphertext)
    return rows, saved


def _key(row):
    created = row.created_at.timestamp() if row.created_at else float("-inf")
    return row.date.toordinal(), created, str(row.id)


def _booster_dose(saved):
    return any(value in NEXT_DOSES for value in dosages(saved) if isinstance(value, str))


def _month_end(month):
    year, number = map(int, month.split("-"))
    return date(year, number, calendar.monthrange(year, number)[1])


def _parse_month(value, label):
    if not value:
        return None
    try:
        parsed = date.fromisoformat(f"{value}-01")
        if parsed.strftime("%Y-%m") != value:
            raise ValueError()
        return parsed
    except (TypeError, ValueError):
        raise ImmError(f"Choose a valid {label} month.", 422, "dosage_report_dates") from None


def conversion_report(db, actor, *, month_from=None, month_to=None, mr_ids=None,
                      search="", offset=0, limit=25, audience="admin", complete=False):
    start_month, end_month = _parse_month(month_from, "From"), _parse_month(month_to, "To")
    if start_month and end_month and start_month > end_month:
        raise ImmError("From month must not follow To month.", 422, "dosage_report_dates")
    selected = list(mr_ids or [])
    try:
        current = _authorize(db, actor, manager_ok=audience == "mr", grants=(
            ((BOOSTER, "export" if complete else None),) if audience == "admin" else ()))
        if audience == "admin" and current.role == "mr":
            raise ImmError("Report access is required.", 403, "access_denied")
        if audience == "mr" and (is_super_admin(current) or current.role != "mr"):
            raise ImmError("Manager access is required for this team report.", 403, "access_denied")
        scoped_mrs, _admin, team = _mr_scope(
            db, current, selected=selected, require_manager=(audience == "mr"))
        with crypto_scope(db) as keys:
            aggregates = _conversion_rows(db, keys, scoped_mrs, start_month, end_month, search)
        db.commit()
        items = aggregates
        if complete:
            if len(items) > EXPORT_LIMIT:
                raise ImmError("Export exceeds 5,000 report rows. Narrow the month or MR filters.",
                               422, "dosage_report_export_limit")
            return dict(items=items, total=len(items), scope=dict(
                mrId=str(current.mr.id) if current.mr else None, manager=bool(team),
                team=[str(x) for x in team]))
        return dict(items=items[offset:offset + limit], total=len(items), scope=dict(
            mrId=str(current.mr.id) if current.mr else None, manager=bool(team),
            team=[str(x) for x in team]))
    except SQLAlchemyError:
        db.rollback()
        raise ImmError("Conversion report is unavailable. Retry.", 503, "dosage_report_unavailable") from None
    except Exception:
        db.rollback()
        raise


def _conversion_rows(db, keys, scoped_mrs, start_month, end_month, search=""):
    rows, snapshots = _submitted_orders(db, keys)
    by_patient = {}
    for row in rows:
        by_patient.setdefault(row.patient_id, []).append(row)
    stop_count = db.scalar(select(func.count()).select_from(AuditEvent).where(
        AuditEvent.action == STOP_ACTION, AuditEvent.resource_type == STOP_RESOURCE))
    if stop_count > SCAN_LIMIT:
        raise ImmError("Stop history exceeds the safe report size. Narrow the month range.",
                       422, "dosage_report_stop_limit")
    stop_events = list(db.execute(select(
        AuditEvent.resource_id, AuditEvent.actor_id, AuditEvent.created_at,
        MRProfile.id.label("mr_id"),
    ).outerjoin(MRProfile, MRProfile.user_id == AuditEvent.actor_id).where(
        AuditEvent.action == STOP_ACTION, AuditEvent.resource_type == STOP_RESOURCE,
    ).order_by(AuditEvent.created_at, AuditEvent.id)))
    stops = {}
    for event in stop_events:
        stops.setdefault(event.resource_id, []).append(event)
    buckets = {}
    start_bound = start_month or date(1, 1, 1)
    end_bound = end_month or date(9998, 12, 1)
    if start_month and end_month and (
        (end_bound.year - start_bound.year) * 12 + end_bound.month - start_bound.month > MONTH_LIMIT
    ):
        raise ImmError("Month range exceeds 240 months. Narrow the report.", 422, "dosage_report_dates")
    for patient_id, patient_orders in by_patient.items():
        for source in patient_orders:
            source_saved = snapshots[source.id]
            due = candidate(source, source_saved)
            if not due:
                continue
            due_on = date.fromisoformat(due["dueDate"])
            month = due_on.strftime("%Y-%m")
            month_date = date(due_on.year, due_on.month, 1)
            if month_date < start_bound or month_date > end_bound:
                continue
            later_orders = [item for item in patient_orders if _key(item) > _key(source)]
            conversion = next((item for item in later_orders if _booster_dose(snapshots[item.id])), None)
            source_stops = stops.get(source.id, [])
            stopped = bool(source_stops)
            stop_event = source_stops[0] if source_stops else None
            owner = conversion.mr_id if conversion else (
                stop_event.mr_id if stop_event and stop_event.mr_id else
                db.scalar(select(Patient.assigned_mr_id).where(Patient.id == patient_id)) or source.mr_id)
            if scoped_mrs is not None and owner not in scoped_mrs:
                continue
            converted_due = bool(conversion and conversion.date <= _month_end(month))
            converted_later = bool(conversion and not converted_due)
            not_converted = not conversion
            key = (month, owner)
            item = buckets.setdefault(key, dict(month=month, mrId=str(owner), due=0,
                convertedDueMonth=0, convertedLater=0, notConverted=0, stopped=0))
            item["due"] += 1
            item["convertedDueMonth"] += int(converted_due)
            item["convertedLater"] += int(converted_later)
            item["notConverted"] += int(not_converted)
            item["stopped"] += int(stopped)
    ids = list({uuid.UUID(item["mrId"]) for item in buckets.values() if item["mrId"]})
    labels, codes = {}, {}
    if ids:
        directory = {row.id: row for row in db.scalars(select(MRDirectory).where(MRDirectory.id.in_(ids)))}
        codes = {key: value.employeeCode or "" for key, value in directory.items()}
        with crypto_scope(db):
            labels = {key: read_name(value, "mr_directory") for key, value in directory.items()}
    term = search.strip().casefold()
    results = []
    for (month, owner), item in sorted(buckets.items(), key=lambda pair: (pair[0][0], str(pair[0][1]))):
        if term and not any(term in value.casefold() for value in (labels.get(owner, ""), codes.get(owner, ""))):
            continue
        due_count = item["due"]
        converted = item["convertedDueMonth"] + item["convertedLater"]
        results.append(dict(
            **item, mrName=labels.get(owner, "Unavailable"), mrCode=codes.get(owner, ""),
            dueMonthPercent=round(item["convertedDueMonth"] * 100 / due_count, 1) if due_count else 0,
            overallPercent=round(converted * 100 / due_count, 1) if due_count else 0,
        ))
    return results


def conversion_drilldown(db, actor, *, month, mr_id, metric, audience="admin", offset=0, limit=25):
    allowed_metrics = {"due", "convertedDueMonth", "convertedLater", "converted",
                       "notConverted", "stopped"}
    month_date = _parse_month(month, "report")
    if not month_date or metric not in allowed_metrics:
        raise ImmError("Choose a valid month and report figure.", 422, "dosage_report_drilldown")
    try:
        current = _authorize(db, actor, manager_ok=audience == "mr", grants=(
            ((BOOSTER, None),) if audience == "admin" else ()))
        if audience == "admin" and current.role == "mr":
            raise ImmError("Report access is required.", 403, "access_denied")
        if audience == "mr" and (is_super_admin(current) or current.role != "mr"):
            raise ImmError("Manager access is required for this team report.", 403, "access_denied")
        scoped_mrs, _admin, _team = _mr_scope(db, current, selected=[mr_id] if mr_id else None,
                                               require_manager=audience == "mr")
        with crypto_scope(db) as keys:
            rows = _conversion_drill_rows(db, keys, month_date, uuid.UUID(str(mr_id)) if mr_id else None,
                                          metric, scoped_mrs, audience)
        db.commit()
        return dict(items=rows[offset:offset + limit], total=len(rows))
    except SQLAlchemyError:
        db.rollback()
        raise ImmError("Conversion detail is unavailable. Retry.", 503, "dosage_report_unavailable") from None
    except Exception:
        db.rollback()
        raise


def _conversion_drill_rows(db, keys, month, mr_id, metric, scoped_mrs, audience):
    rows, snapshots = _submitted_orders(db, keys)
    by_patient = {}
    for row in rows:
        by_patient.setdefault(row.patient_id, []).append(row)
    stop_count = db.scalar(select(func.count()).select_from(AuditEvent).where(
        AuditEvent.action == STOP_ACTION, AuditEvent.resource_type == STOP_RESOURCE))
    if stop_count > SCAN_LIMIT:
        raise ImmError("Stop history exceeds the safe report size. Narrow the report.",
                       422, "dosage_report_stop_limit")
    events = list(db.scalars(select(AuditEvent).where(
        AuditEvent.action == STOP_ACTION, AuditEvent.resource_type == STOP_RESOURCE,
    ).order_by(AuditEvent.created_at, AuditEvent.id)))
    stops = {}
    for event in events:
        stops.setdefault(event.resource_id, []).append(event)
    result = []
    for patient_id, patient_orders in by_patient.items():
        for source in patient_orders:
            record = candidate(source, snapshots[source.id])
            if not record or date.fromisoformat(record["dueDate"]).strftime("%Y-%m") != month.strftime("%Y-%m"):
                continue
            later = [item for item in patient_orders if _key(item) > _key(source)]
            conversion = next((item for item in later if _booster_dose(snapshots[item.id])), None)
            source_stops = stops.get(source.id, [])
            stopped = bool(source_stops)
            stop_event = source_stops[0] if source_stops else None
            owner = conversion.mr_id if conversion else (
                stop_event.actor_id and db.scalar(select(MRProfile.id).where(
                    MRProfile.user_id == stop_event.actor_id)) if stop_event else None)
            if owner is None:
                owner = db.scalar(select(Patient.assigned_mr_id).where(Patient.id == patient_id)) or source.mr_id
            if owner != mr_id or (scoped_mrs is not None and owner not in scoped_mrs):
                continue
            converted_due = bool(conversion and conversion.date <= _month_end(record["dueDate"][:7]))
            converted_later = bool(conversion and not converted_due)
            matches = {
                "due": True,
                "convertedDueMonth": converted_due,
                "convertedLater": converted_later,
                "converted": conversion is not None,
                "notConverted": conversion is None,
                "stopped": stopped,
            }[metric]
            if not matches:
                continue
            saved = snapshots[source.id]
            patient = contact(saved.get("patient"))
            doctor = contact(saved.get("doctor"))
            if audience == "mr":
                patient["phone"] = ""
                doctor["phone"] = ""
            result.append(dict(patient=patient, doctor=doctor, dueDate=record["dueDate"],
                nextDosage=record["nextDosage"], sourceOrder=dict(id=str(source.id), number=source.number,
                    date=source.date.isoformat()), conversionOrder=(
                    dict(id=str(conversion.id), number=conversion.number, date=conversion.date.isoformat())
                    if conversion else None), stopped=stopped))
    result.sort(key=lambda item: (item["dueDate"], item["patient"]["name"].casefold(),
                                  item["sourceOrder"]["id"]))
    if len(result) > EXPORT_LIMIT:
        raise ImmError("The selected figure exceeds 5,000 patients. Narrow the report; no partial detail is shown.",
                       422, "dosage_report_export_limit")
    return result
