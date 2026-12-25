"""Protected snapshot reporting; no writes to business data, no MR impersonation."""
from decimal import localcontext
from time import monotonic
from sqlalchemy import case, extract, func, literal, select, union
from sqlalchemy.exc import SQLAlchemyError
from app.db.mr_models import MRDirectory
from app.db.zone_models import Zone
from app.db.doctor_models import DoctorDirectory
from app.db.patient_models import PatientDirectory
from app.services import mr_orders, mr_sales
from app.services.admin_dashboard_scope import clauses, normalized, selected
from app.services.capability_policy import readable
from app.services.directory_runtime import crypto_scope, read_name
from app.services.immunotherapy import ImmError
from app.services.mr_dashboard import KINDS, STATUSES, count_card
from app.services.mr_dashboard_financials import EVIDENCE_ERRORS
from app.services.shipments import SOURCES

SCOPE = [
    "Orders linked to deleted MRs, Doctors or master Patients are excluded from all dashboard counts and financial values. Multi-patient orders are excluded in full if any linked master Patient is deleted; saved orders and payments are unchanged.",
    "Zone uses the saved MR owner's CURRENT saved assignments, including legacy multi-Zone assignments. Moving an MR changes historical Zone reporting. Missing attribution remains in All Zones only.",
    "Operational counts use saved order dates and saved MR ownership; Drafts are excluded. Financial sales and achievement require approval; Returned orders contribute neither.",
    "All four types are configured. IT Total Sales uses its saved taxable amount; KIT uses saved Parking; Lupin uses its saved final total; SPT uses verified payments. Gross uses saved final totals, never inferred GST/discount. Missing financial components remain unavailable.",
    "Actual uses verified allocations for IT/KIT orders in the order-date period, saved final totals for Lupin, and verified payment-date allocations for SPT.",
    "Due includes IT/KIT/SPT only, using order dates and all-date history: payable minus verified allocations minus active credits. Returned payable obligations remain. Lupin never contributes Due.",
    "Achievement: IT (order amount + GST) minus twice saved discount; KIT Parking without discount deduction; Lupin saved final total; SPT verified payment-date allocations. IT MRP alone cannot establish GST/discount.",
    "Each active credit reduces every sales metric and achievement once. IT/KIT/Lupin use original order dates; SPT uses credit issue dates independently of payments. Reverted notes and Returned sales are excluded. Historical manual achievement remains separate.",
]


def transaction(db, actor, work, *, resources=("dashboard",)):
    try:
        if db.info.pop("mr_dashboard_snapshot", False) is not True:
            raise ImmError("Dashboard snapshot is unavailable.", 503, "admin_dashboard_snapshot")
        current = mr_orders.authorize(db, actor, resource=resources)
        if not any(readable(current, name) for name in resources):
            raise ImmError("Dashboard read permission is required.",
                           403, "access_denied")
        with localcontext() as ctx:
            ctx.prec = 50
            result = work()
        # Release authorization locks without committing even incidental writes.
        db.rollback()
        return result
    except SQLAlchemyError:
        db.rollback()
        raise ImmError("Dashboard is unavailable. Retry; no estimated values are shown.",
                       503, "admin_dashboard_unavailable") from None
    except Exception:
        db.rollback()
        raise


def order_counts(db, filters, start, end):
    """Orders by type, and by presented status. Caller owns authorization."""
    status = filters["status"]
    counts = dict.fromkeys(KINDS, 0)
    statuses = {s: dict.fromkeys(KINDS, 0) for s in STATUSES}
    for family in KINDS:
        if not selected(family, filters):
            continue
        model = SOURCES[family].Order
        # Detect unsupported statuses BEFORE filtering by a normalized label.
        broad = {**filters, "status": None}
        grouped = list(db.execute(select(model.status, func.count()).where(
            *clauses(model, broad, start, end)).group_by(model.status)))
        for saved_status, total in grouped:
            label = normalized(saved_status)
            if status and label != status:
                continue
            counts[family] += total
            statuses[label][family] += total
    return counts, statuses


def report(db, actor, year=None, mr_id=None, zone_id=None, kind=None, status=None,
           search="", offset=0, limit=25):
    def work():
        from app.db.product_models import ComboProduct
        from app.services.admin_dashboard_financials import financials
        start_year = mr_sales.current_year() if year is None else year
        start, end = mr_sales.bounds(start_year, "all")
        filters = dict(startYear=start_year, mrId=str(mr_id) if mr_id else None,
                       zoneId=str(zone_id) if zone_id else None, kind=kind, status=status)
        counts, statuses = order_counts(db, filters, start, end)
        directory = {}
        for label, model in (("products", ComboProduct), ("doctors", DoctorDirectory),
                             ("patients", PatientDirectory), ("mrs", MRDirectory)):
            directory[label] = db.scalar(select(func.count()).select_from(model).where(
                model.deleted_at.is_(None)))
        directory["scope"] = "All nondeleted ordinary Super Admin directory records, active and inactive; independent of order filters. Products are Product Master records."
        deadline = monotonic() + 15
        def budget():
            if monotonic() > deadline:
                raise ImmError("Protected evidence read exceeded its budget. Narrow filters.",
                               503, "admin_dashboard_budget")
        money = financials(db, filters, start, end, search, offset, limit, budget)
        for row in money["byType"]:
            row["orders"] = counts[row["kind"]]
        doses = dict(primary=0, booster=0, unclassified=0, unavailable=0, complete=True)
        total_it = counts["IT"]
        try:
            with db.begin_nested(), crypto_scope(db) as keys:
                if total_it > mr_sales.SCAN_LIMIT:
                    raise ValueError("Dose evidence limit")
                if total_it:
                    model = SOURCES["IT"].Order
                    rows = db.execute(select(model.id, model.mr_id, model.status, model.snapshot_ciphertext).where(
                        *clauses(model, filters, start, end)).order_by(model.id)
                        .limit(mr_sales.SCAN_LIMIT + 1).execution_options(yield_per=200))
                    try:
                        for row in rows:
                            budget()
                            try:
                                saved = SOURCES["IT"].unseal(keys, "orders", row.id, row.snapshot_ciphertext)
                                if saved.get("mrId") != str(row.mr_id) or saved.get("status") != row.status:
                                    raise ValueError("Conflicting saved order evidence")
                                dose = saved.get("dosage")
                                # PD is explicit Primary; DD has no approved
                                # Primary/Booster interpretation and stays unclassified.
                                key = "primary" if dose == "PD" else "booster" if dose in (
                                    "B1", "B2", "B3", "B4", "B5", "B6", "B7", "B8") else "unclassified"
                                doses[key] += 1
                            except EVIDENCE_ERRORS:
                                doses["unavailable"] += 1
                    finally:
                        rows.close()
        except (*EVIDENCE_ERRORS, SQLAlchemyError):
            doses = dict(primary=0, booster=0, unclassified=0, unavailable=total_it, complete=False)
        doses["complete"] = doses["unavailable"] == 0
        return dict(filters=filters, currentYear=mr_sales.current_year(),
                    asOf=db.scalar(select(func.transaction_timestamp())).isoformat(),
                    dateFrom=start.isoformat(), dateTo=end.isoformat(), scope=SCOPE,
                    orders=count_card("Total Orders", counts),
                    statuses=[count_card(s, statuses[s]) for s in STATUSES],
                    directory=directory, doses=doses, **money)
    return transaction(db, actor, work)


def options(db, actor, resource, query="", cursor=None, limit=50):
    def work():
        from app.db.settlement_models import SettlementBatch
        from app.db.credit_note_models import CreditNote
        current = mr_sales.current_year()
        if resource == "years":
            selections = [select(literal(current).label("year"))]
            for model in [s.Order for s in SOURCES.values()] + [SettlementBatch, CreditNote]:
                year = extract("year", model.date) - case(
                    (extract("month", model.date) < 4, 1), else_=0)
                selections.append(select(year.label("year")))
            years = union(*selections).subquery()
            statement = select(years.c.year).where(years.c.year.between(1, 9998))
            if cursor:
                try:
                    statement = statement.where(years.c.year < int(cursor))
                except ValueError:
                    raise ImmError("Invalid year cursor.", 422, "invalid_request") from None
            if query.strip():
                from sqlalchemy import String, cast
                statement = statement.where(cast(years.c.year, String).contains(query.strip(), autoescape=True))
            rows = list(db.scalars(statement.order_by(years.c.year.desc()).limit(limit + 1)))
            items = [dict(value=str(int(y)), label=f"FY {int(y)}-{str(int(y)+1)[-2:]}") for y in rows[:limit]]
            next_cursor = str(int(rows[limit - 1])) if len(rows) > limit else None
        else:
            import uuid
            model = MRDirectory if resource == "mrs" else Zone
            statement = select(model).where(model.deleted_at.is_(None)).order_by(model.id)
            if cursor:
                try:
                    statement = statement.where(model.id > uuid.UUID(cursor))
                except ValueError:
                    raise ImmError("Invalid directory cursor.", 422, "invalid_request") from None
            # Bounded encrypted-name scan. Empty match pages may still have a
            # next cursor; no global totals/order are inferred from this page.
            rows = list(db.scalars(statement.limit(501)))
            items, last = [], None
            with crypto_scope(db):
                for row in rows[:500]:
                    last = row.id
                    name = read_name(row, "mr_directory") if resource == "mrs" else row.name
                    if query.strip().casefold() in name.casefold():
                        items.append(dict(value=str(row.id), label=name))
                    if len(items) == limit:
                        break
            next_cursor = str(last) if last and (len(rows) > 500 or last != rows[-1].id) else None
        return dict(resource=resource, items=items, nextCursor=next_cursor, currentYear=current)
    # The Upcoming Dosage report filters by Zone without a Dashboard grant.
    return transaction(db, actor, work, resources=(
        ("dashboard", "report_upcoming_dosage") if resource == "zones" else ("dashboard",)))
