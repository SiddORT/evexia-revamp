"""Read-only Super Admin MR Mini Dashboard.

No formulas of its own. Sales, Due and Total Orders are the Admin Dashboard's;
Target, Achieved, quarterly history and territory matching are the Sales Target
Report's. None always means "cannot be shown", never zero.
"""
from decimal import Decimal, ROUND_HALF_UP, localcontext

from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError

from app.services import report_access
from app.db.doctor_models import DoctorDirectory
from app.db.headquarter_models import Headquarter, HeadquarterArea
from app.db.mr_models import MRDirectory
from app.db.patient_models import PatientDirectory
from app.db.zone_models import Zone
from app.services import mr_orders, mr_sales, settlements
from app.services import order_details_report as base
from app.services import sales_target_report as targets
from app.services.admin_dashboard_financials import add
from app.services.admin_dashboard_scope import clauses, normalized
from app.services.directory_runtime import crypto_scope
from app.services.immunotherapy import ImmError
from app.services.mr_dashboard_financials import FIELDS
from app.services.order_reporting import KINDS, project
from app.services.shipments import SOURCES

ZERO = settlements.ZERO
QUARTERS = targets.QUARTERS
TYPE_LABELS = {"IT": "Immunotherapy", "Kit": "KIT", "SPT": "SPT", "Lupin": "Lupin"}
FILTER_KEYS = ("zone_id", "hq_id", "area_id", "mr_id")


def read(db, actor, work, *, export=False):
    """Super Admin only; same financial writer serialization as the reports."""
    try:
        report_access.authorize(db, actor, "report_mr_dashboard", export=export)
        with crypto_scope(db), localcontext() as context:
            context.prec = 50
            result = work()
        db.commit()
        return result
    except SQLAlchemyError:
        db.rollback()
        raise ImmError("The MR Mini Dashboard could not be read. Retry.",
                       503, "mr_mini_dashboard_unavailable") from None
    except Exception:
        db.rollback()
        raise


def _money(value):
    return None if value is None else settlements.fmt(value)


def _sum(values):
    values = list(values)
    return None if any(v is None for v in values) else sum(values, ZERO)


def _split(by_kind, historical):
    """Order-type lines plus history that add up to the card's Achieved figure."""
    lines = [(kind, TYPE_LABELS[kind], by_kind[kind]) for kind in KINDS]
    lines.append(("Historical", "Historical", historical))
    total = _sum(amount for _, _, amount in lines)
    # Shares of a zero, negative or partly unknown figure would mislead.
    shares = total is not None and total > 0 and all(amount >= 0 for _, _, amount in lines)
    return total, [dict(type=key, label=label, amount=_money(amount),
                        share=str((amount * 100 / total).quantize(Decimal("0.1"), ROUND_HALF_UP))
                        if shares else None)
                   for key, label, amount in lines]


def _sales(db, filters, start, end, budget):
    """The Admin Dashboard's money totals and Total Orders over the selected owners."""
    projection = project(db, start, end, filters=filters, budget=budget)
    money = {field: add([projection[kind]["totals"][field] for kind in KINDS])["amount"]
             for field in FIELDS}
    orders = 0
    try:
        for kind in KINDS:
            model = SOURCES[kind].Order
            for status, count in db.execute(select(model.status, func.count()).where(
                    *clauses(model, filters, start, end)).group_by(model.status)):
                normalized(status)  # An unsupported saved status is never counted.
                orders += count
    except ImmError:
        orders = None
    return money, orders


def _directory(db, ids):
    """Current non-deleted Doctors and Patients; ids None means no territory filter."""
    doctors = [DoctorDirectory.deleted_at.is_(None)]
    patients = select(func.count()).select_from(PatientDirectory).where(PatientDirectory.deleted_at.is_(None))
    if ids is not None:
        doctors.append(DoctorDirectory.mrId.in_(ids))
        patients = patients.join(DoctorDirectory, DoctorDirectory.id == PatientDirectory.doctorId).where(*doctors)
    return (db.scalar(select(func.count()).select_from(DoctorDirectory).where(*doctors)),
            db.scalar(patients))


def _year_achieved(db, ids, periods, single, budget):
    """{kind: [achievement per quarter]} from one reading of the whole year.

    A kind is left out when the year's reading cannot speak for each quarter on
    its own, so that the caller reads that kind quarter by quarter.
    """
    start, end = periods[0]["start"], periods[-1]["end"]
    try:
        projection = project(db, start, end, mr_ids=ids, budget=budget,
                             manifest_filters=dict(mrId=single, zoneId=None, kind=None, status=None))
    except ImmError as error:
        if error.code != "order_reporting_limit":
            raise
        return {}  # A year can exceed a limit that each quarter is within.
    result = {}
    for kind in KINDS:
        family = projection[kind]
        # An unknown order amount stays with its own quarter. Unread credits, a
        # failed reading or doubtful SPT payment evidence could be year-wide.
        if family["failed"] or not family["credits_read"] or (kind == "SPT" and (
                not family["manifest"] or not family["achieved"]["complete"])):
            continue
        figures = []
        for period in periods:
            first, last = period["start"].isoformat(), period["end"].isoformat()
            orders = {}
            for event in family["events"]:
                if first <= event["date"] <= last:
                    orders.setdefault((event["owner"], event["key"]), []).append(event["amount"])
            figure = dict.fromkeys(ids, ZERO)
            for (owner, _), amounts in orders.items():
                if any(amount is None for amount in amounts):
                    figure[owner] = None
                elif figure[owner] is not None:
                    figure[owner] += Decimal(settlements.fmt(sum(amounts, ZERO)))
            figures.append(_sum(figure.values()))
        result[kind] = figures
    return result


def _quarters(db, ids, year, budget):
    single = str(ids[0]) if len(ids) == 1 else None
    periods = [targets.resolve_period(dict(year=year, period=quarter.upper())) for quarter in QUARTERS]
    achieved, target_rows, history_rows = {}, {}, {}
    if ids:
        # One year of targets, history and orders serves all four quarters.
        target_rows = targets._target_rows(db, ids, periods[0])
        history_rows = targets._history_rows(db, ids, periods[0])
        achieved = _year_achieved(db, ids, periods, single, budget)
    result = []
    for index, (quarter, period) in enumerate(zip(QUARTERS, periods)):
        saved = [v for v in targets._targets(db, ids, period, target_rows).values() if v is not None] if ids else []
        by_kind = dict.fromkeys(KINDS, ZERO)
        historical = ZERO
        if ids:
            for kind in KINDS:
                by_kind[kind] = achieved[kind][index] if kind in achieved else _sum(
                    targets._achieved(db, ids, period, (kind,), single, budget).values())
            historical = sum(targets._history(db, ids, period, None, history_rows)[0].values(), ZERO)
        result.append(dict(key=quarter, target=sum(saved, ZERO) if saved else None,
                           by_kind=by_kind, historical=historical))
    return result


def collect(db, filters):
    """Every card figure for one financial year and territory selection."""
    year = filters.get("year") or mr_sales.current_year()
    start, end = mr_sales.bounds(year, "all")
    ids = [entry["row"].id for entry in targets.assigned_mrs(db, filters)]
    owners = ids if any(filters.get(key) for key in FILTER_KEYS) else None
    budget = base._budget()
    money, orders = _sales(db, dict(mrId=None, zoneId=None, kind=None, status=None, mrIds=owners),
                           start, end, budget)
    doctors, patients = _directory(db, owners)
    quarters = _quarters(db, ids, year, budget)
    cards = dict(**money, totalOrders=orders, totalPatients=patients, totalDoctors=doctors)

    shown = []
    for item in quarters:
        achieved, split = _split(item["by_kind"], item["historical"])
        shown.append(dict(key=item["key"], target=_money(item["target"]),
                          achieved=_money(achieved), split=split))
    achieved, split = _split({kind: _sum(q["by_kind"][kind] for q in quarters) for kind in KINDS},
                             sum((q["historical"] for q in quarters), ZERO))
    saved = [q["target"] for q in quarters if q["target"] is not None]
    annual = dict(target=_money(sum(saved, ZERO)) if saved else None,
                  achieved=_money(achieved), split=split)
    return dict(year=year, currentYear=mr_sales.current_year(), dateFrom=start.isoformat(),
                dateTo=end.isoformat(), cards=cards, quarters=shown, annual=annual)


def report(db, actor, filters):
    return read(db, actor, lambda: collect(db, filters))


def options(db, actor):
    def work():
        result = targets.option_lists(db)
        # Each MR carries its current saved territory so the page narrows exactly as matching does.
        result["mrs"] = [dict(id=str(entry["row"].id), name=f"{entry['name']} ({entry['row'].employeeCode})",
                              **entry["assigned"]) for entry in targets.matching_mrs(db, {})]
        return result
    return read(db, actor, work)


def _selected_labels(db, filters):
    def name(model, identity, empty):
        if not identity:
            return empty
        return db.scalar(select(model.name).where(model.id == identity)) or targets.UNAVAILABLE

    mr = "All"
    if filters.get("mr_id"):
        row = db.get(MRDirectory, filters["mr_id"])
        mr = f"{targets._name(row)} ({row.employeeCode})" if row else targets.UNAVAILABLE
    return dict(zone=name(Zone, filters.get("zone_id"), "Pan India"),
                hq=name(Headquarter, filters.get("hq_id"), "All"),
                area=name(HeadquarterArea, filters.get("area_id"), "All"), mr=mr)


def export_data(db, actor, filters):
    """The screen's calculation plus the selected filter names, for the PDF."""
    return read(db, actor, lambda: (collect(db, filters), _selected_labels(db, filters)), export=True)
