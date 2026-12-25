"""MR-self dashboard: current directories, selected orders, full-year achievement."""
from decimal import Decimal
from time import monotonic
from sqlalchemy import func, select, text
from sqlalchemy.exc import SQLAlchemyError
from app.db.doctor_models import DoctorDirectory
from app.db.patient_models import PatientDirectory
from app.db.models import Patient
from app.services import doctors, mr_orders, mr_sales
from app.services.directory_inventory import DirectoryCryptoError
from app.services.directory_runtime import crypto_scope
from app.services.immunotherapy import ImmError
from app.services.order_lifecycle import status
from app.services.settlements import fmt
from app.services.shipments import SOURCES

KINDS = ("IT", "Kit", "SPT", "Lupin")
STATUSES = ("Pending", "In process", "Shipped", "Delivered", "Rejected", "Returned")
RECENT_LIMIT = 6


def presented_status(value):
    value = "Pending" if value in ("Confirmed", "Saved") else status(value)
    if value not in STATUSES:
        raise ImmError("An order has an unsupported saved status. Dashboard counts are unavailable.",
                       503, "mr_dashboard_status")
    return value


def count_card(label, counts):
    total = sum(counts.values())
    return dict(label=label, total=total, byType=[
        dict(kind=kind, count=counts[kind],
             percentage=mr_sales.percentage(Decimal(counts[kind]), Decimal(total)) if total else "0.00")
        for kind in KINDS])


def begin_snapshot(db):
    # Before the first query/authorization lock: every widget is read from one
    # PostgreSQL snapshot, including targets whose writers use different locks.
    # This is a SELECT-only operation, but not SET TRANSACTION READ ONLY because
    # existing authorization deliberately uses row/advisory locks.
    try:
        db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"))
        db.execute(text("SET LOCAL lock_timeout = '5s'"))
        db.execute(text("SET LOCAL statement_timeout = '15s'"))
        db.info["mr_dashboard_snapshot"] = True
    except SQLAlchemyError:
        db.rollback()
        raise ImmError("Dashboard is unavailable. Refresh or retry; no estimates are shown.",
                       503, "mr_dashboard_unavailable") from None


def report(db, actor, start_year=None, period="all"):
    if db.info.pop("mr_dashboard_snapshot", False) is not True:
        raise ImmError("Dashboard snapshot was not initialized. Retry later.",
                       503, "mr_dashboard_unavailable")

    def work(current):
        year = mr_sales.current_year() if start_year is None else start_year
        start, end = mr_sales.bounds(year, period)
        full_start, full_end = mr_sales.bounds(year, "all")
        mr_id = current.mr.id
        # Match the ordinary MR Doctor listing (including inactive nondeleted
        # Doctors), not historical order associations or active order choices.
        doctor_count = db.scalar(select(func.count()).select_from(DoctorDirectory).where(
            *doctors.predicates(), *doctors.owned_clauses(current)))
        # Retained MR ownership remains visible when a Patient is intentionally
        # unmapped, but does not make them eligible for new order references.
        from sqlalchemy import or_
        patient_count = db.scalar(select(func.count()).select_from(PatientDirectory).where(
            PatientDirectory.deleted_at.is_(None), PatientDirectory.status == "active",
            PatientDirectory.id.in_(select(Patient.id).where(
                Patient.assigned_mr_id == mr_id, Patient.is_active.is_(True))),
            or_(PatientDirectory.doctorId.is_(None),
                PatientDirectory.doctorId.in_(select(DoctorDirectory.id).where(
                    DoctorDirectory.mrId == mr_id, DoctorDirectory.deleted_at.is_(None),
                    DoctorDirectory.status == "active")))))
        counts = {kind: 0 for kind in KINDS}
        status_counts = {value: {kind: 0 for kind in KINDS} for value in STATUSES}
        recent = []
        for kind in KINDS:
            model = SOURCES[kind].Order
            clauses = (model.mr_id == mr_id, model.date >= start, model.date <= end,
                       model.status.notin_(("Draft", "Cancelled")))
            # SQL aggregates count every submitted order, including Kits-to-MR;
            # there is intentionally no Doctor join or recipient restriction.
            for saved_status, total in db.execute(select(model.status, func.count()).where(
                    *clauses).group_by(model.status)):
                label = presented_status(saved_status)
                counts[kind] += total
                status_counts[label][kind] += total
            rows = db.execute(select(model.id, model.number, model.date, model.status, model.snapshot_ciphertext).where(
                *clauses).order_by(model.date.desc(), model.id.desc()).limit(RECENT_LIMIT))
            with crypto_scope(db) as keys:
                for row in rows:
                    from app.services.free_kits import is_free
                    free = kind == "Kit" and is_free(SOURCES[kind].unseal(keys, "orders", row.id, row.snapshot_ciphertext))
                    recent.append(dict(key=f"{kind}:{row.id}", number=row.number, kind=kind,
                        classification="Free kit" if free else None,
                        date=row.date.isoformat(), status=presented_status(row.status)))
        recent.sort(key=lambda row: (row["date"], row["key"]), reverse=True)

        target_row, target_state = mr_sales.target_for_year(db, mr_id, year)
        from app.services.sales_targets import direct_report_rollups
        target_rollup = direct_report_rollups(db, [(mr_id, year)])[(mr_id, year)] if target_state == "active" else None
        months = [dict(month=f"{year + (i >= 9):04d}-{(i + 3) % 12 + 1:02d}",
                       known=mr_sales.ZERO, unavailable=0, total=0) for i in range(12)]
        by_month = {row["month"]: row for row in months}
        from app.services.order_reporting import project, achievement_rows
        evidence = {}  # This request only: the selected period lies inside the year.
        projection = project(db, full_start, full_end, mr_ids=[mr_id], reuse=evidence)
        achievement_rows(projection, full_start, full_end)  # Reject unlocated scan failures.
        for family in projection.values():
            for event in family["events"]:
                month = by_month[event["date"][:7]]
                # Count contributing orders separately below, not allocations.
                if event["amount"] is None:
                    month["unavailable"] += 1
                else:
                    month["known"] += event["amount"]
            for row in family["items"]:
                by_month[row["date"][:7]]["total"] += 1

        def achievement(name, selected):
            known = sum((row["known"] for row in selected), mr_sales.ZERO)
            selected_months = {row["month"] for row in selected}
            order_keys = {e["key"] for p in projection.values() for e in p["events"]
                          if e["date"][:7] in selected_months}
            unavailable = len({e["key"] for p in projection.values() for e in p["events"]
                               if e["date"][:7] in selected_months and e["amount"] is None})
            return mr_sales.achievement_summary(year, name, target_row, target_state, history,
                known, unavailable, len(order_keys), rollup=target_rollup)

        history = mr_sales.achievement_history.latest(db, mr_id, year)
        from app.services.mr_dashboard_financials import financial_cards
        financial = financial_cards(db, mr_id, start, end, reuse=evidence)
        return dict(mrId=str(mr_id), startYear=year, currentYear=mr_sales.current_year(), period=period,
                    dateFrom=start.isoformat(), dateTo=end.isoformat(),
                    directory=dict(doctors=doctor_count, patients=patient_count),
                    orders=count_card("Total Orders", counts),
                    statuses=[count_card(label, status_counts[label]) for label in STATUSES],
                    recent=recent[:RECENT_LIMIT], recentLimit=RECENT_LIMIT,
                    financial=financial, annual=achievement("all", months),
                    quarters=[achievement(f"Q{i + 1}", months[i * 3:i * 3 + 3]) for i in range(4)],
                    monthly=[dict(month=row["month"], knownSales=fmt(row["known"]),
                                  amount=None if row["unavailable"] else fmt(row["known"]),
                                  unavailableOrders=row["unavailable"]) for row in months])
    return mr_sales.transaction(db, actor, work)
