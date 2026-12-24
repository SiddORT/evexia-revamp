"""MR Mini Dashboard: figures, hover split, access denial and PDF (disposable PostgreSQL only).

Run: EVEXIA_ELIGIBILITY_DISPOSABLE=approved-private-fixture \
     sh scripts/test-api-foundation.sh tests/test_mr_mini_dashboard.py
"""
import io
import uuid
from datetime import date
from decimal import Decimal
from types import SimpleNamespace

import pytest
from pypdf import PdfReader
from sqlalchemy import delete, select, text
from sqlalchemy.orm import Session

from app.api.deps import current_identity
from app.core.security import utcnow
from app.db.download_models import DownloadLog
from app.db.mr_models import MRDirectory
from app.db.sales_target_models import SalesAchievementHistory, SalesTarget
from app.main import app
from app.services import admin_dashboard, mr_mini_dashboard as service, sales_target_report
from app.services.immunotherapy import ImmError
from app.services.mr_mini_dashboard_export import count, rupees
from test_sessions import client  # noqa: F401

BASE = "/api/v1/admin/mr-mini-dashboard"
YEAR = 2026


@pytest.fixture
def budgets(financial_store):
    store = financial_store
    with Session(store.engine) as db:
        db.execute(text("SET LOCAL session_replication_role = 'replica'"))  # disposable cleanup
        db.execute(delete(SalesTarget))
        db.execute(delete(SalesAchievementHistory))
        common = dict(mrId=store.actor.mr.id, startYear=YEAR, endYear=YEAR + 1, status="active",
                      created_by=store.admin.user.id, updated_by=store.admin.user.id)
        db.add(SalesTarget(q1=Decimal("1000"), q2=Decimal("2000"), q3=Decimal("0"), q4=Decimal("1234567"), **common))
        db.commit()
    return store


def history(store, **values):
    with Session(store.engine) as db:
        db.add(SalesAchievementHistory(mr_id=store.actor.mr.id, start_year=YEAR, version=1,
                                       request_id=uuid.uuid4(), actor_id=store.admin.user.id,
                                       recorded_at=utcnow(), **values))
        db.commit()


def sale(store, kind, amount, day):
    store.settings("100000000")
    order = store.place(kind, store.body(kind, amount, doctor=store.doctor))
    changes = dict(status="In process", date=day)
    if kind == "kits":
        changes["businessParking"] = amount
    store.rewrite(kind, order["id"], **changes)
    return order


def read(store, **filters):
    with Session(store.engine) as db:
        return service.report(db, store.admin, filters)


def lines(card):
    return {line["type"]: (line["amount"], line["share"]) for line in card["split"]}


def test_figures_split_and_agreement_with_existing_reports(budgets):
    store = budgets
    sale(store, "kits", "300.00", date(YEAR, 5, 1))
    sale(store, "lupin", "100.00", date(YEAR, 6, 1))
    sale(store, "lupin", "250.00", date(YEAR + 1, 2, 1))
    sale(store, "lupin", "999.00", date(YEAR - 1, 6, 1))  # other financial year
    history(store, q1_sales=Decimal("600"), q1_returns=Decimal("0"), q2_sales=Decimal("10"), q2_returns=Decimal("50"))
    data = read(store, year=YEAR)
    q1, q2, q3, q4 = data["quarters"]
    assert [q["target"] for q in data["quarters"]] == ["1000.00", "2000.00", "0.00", "1234567.00"]
    assert [q["achieved"] for q in data["quarters"]] == ["1000.00", "-40.00", "0.00", "250.00"]
    assert lines(q1) == {"IT": ("0.00", "0.0"), "Kit": ("300.00", "30.0"), "SPT": ("0.00", "0.0"),
                         "Lupin": ("100.00", "10.0"), "Historical": ("600.00", "60.0")}
    # Negative or zero: amounts only.
    assert lines(q2)["Historical"] == ("-40.00", None)
    assert all(share is None for card in (q2, q3) for _, share in lines(card).values())
    annual = data["annual"]
    assert annual["target"] == "1237567.00" and annual["achieved"] == "1210.00"
    assert lines(annual)["Historical"] == ("560.00", "46.3")
    for card in [*data["quarters"], annual]:
        assert sum(Decimal(line["amount"]) for line in card["split"]) == Decimal(card["achieved"])

    with Session(store.engine) as db:
        db.info["mr_dashboard_snapshot"] = True
        dashboard = admin_dashboard.report(db, store.admin, year=YEAR)
    with Session(store.engine) as db:
        listing = sales_target_report.listing(db, store.admin, dict(year=YEAR), offset=0, limit=25)
    for field, value in dashboard["totals"].items():
        assert data["cards"][field] == value["amount"], field
    assert data["cards"]["totalSales"] == "650.00" and data["cards"]["totalOrders"] == dashboard["orders"]["total"] == 3
    assert data["cards"]["totalDoctors"] == dashboard["directory"]["doctors"]
    assert data["cards"]["totalPatients"] == dashboard["directory"]["patients"]
    assert annual["achieved"] == listing["summary"]["achieved"]
    assert annual["target"] == listing["summary"]["target"]


def test_territory_and_mr_filters(budgets):
    store = budgets
    sale(store, "lupin", "100.00", date(YEAR, 6, 1))
    with Session(store.engine) as db:
        options = service.options(db, store.admin)
    own = next(m for m in options["mrs"] if m["id"] == str(store.actor.mr.id))
    zone = uuid.UUID(own["zoneIds"][0])
    for filters in (dict(mr_id=store.actor.mr.id), dict(zone_id=zone)):
        data = read(store, year=YEAR, **filters)
        assert data["cards"]["totalSales"] == "100.00" and data["cards"]["totalOrders"] == 1
        assert data["cards"]["totalDoctors"] == 2 and data["cards"]["totalPatients"] == 2
    other = read(store, year=YEAR, mr_id=store.other.mr.id)
    assert other["cards"] == dict(totalSales="0.00", grossSales="0.00", actualSales="0.00", dueAmount="0.00",
                                  totalOrders=0, totalPatients=0, totalDoctors=0)
    assert other["annual"]["target"] is None and other["annual"]["achieved"] == "0.00"
    empty = read(store, year=YEAR, zone_id=uuid.uuid4())
    assert empty["cards"]["totalDoctors"] == 0 and empty["cards"]["totalSales"] == "0.00"


def test_uncalculable_type_is_unavailable_not_zero(budgets):
    store = budgets
    sale(store, "immunotherapy", "500.00", date(YEAR, 5, 1))  # no confirmed financial breakdown
    sale(store, "lupin", "100.00", date(YEAR, 5, 2))
    data = read(store, year=YEAR)
    q1 = data["quarters"][0]
    assert q1["achieved"] is None and data["annual"]["achieved"] is None
    assert data["cards"]["totalSales"] is None
    assert lines(q1)["IT"] == (None, None) and lines(q1)["Lupin"] == ("100.00", None)
    assert data["quarters"][1]["achieved"] == "0.00"


def test_super_admin_only(budgets, client):
    store = budgets
    for actor in (store.actor, store.other):
        for call in (lambda db: service.report(db, actor, {}), lambda db: service.options(db, actor),
                     lambda db: service.export_data(db, actor, {})):
            with Session(store.engine) as db, pytest.raises(ImmError) as denied:
                call(db)
            assert denied.value.status == 403
    api, db, _ = client
    for path in (BASE, BASE + "/options"):
        assert api.get(path).status_code == 401
    assert api.post(BASE + "/export", json={}).status_code == 401
    staff = SimpleNamespace(user=store.other.user, role="staff", mr=None, staff=SimpleNamespace(is_active=True),
                            permissions=["admin.access", "dashboard.view"], is_protected_system_admin=False)
    for identity in (store.actor, staff):  # the real routes with a signed-in non Super Admin
        app.dependency_overrides[current_identity] = lambda: identity
        for path in (BASE, BASE + "/options"):
            assert api.get(path).status_code == 403
        assert api.post(BASE + "/export", json={}).status_code == 403
    app.dependency_overrides.pop(current_identity)


def test_http_and_pdf_match(budgets, client):
    from test_staff import admin_headers
    store = budgets
    sale(store, "lupin", "1234567.00", date(YEAR, 6, 1))
    api, db, _ = client
    headers, _ = admin_headers(api, db)
    data = api.get(BASE, headers=headers, params=dict(year=YEAR, mr_id=str(store.actor.mr.id)))
    assert data.status_code == 200 and data.headers["cache-control"] == "no-store", data.text
    assert api.get(BASE + "/options", headers=headers).json()["mrs"]
    response = api.post(BASE + "/export", headers=headers,
                        json=dict(filters=dict(year=YEAR, mr_id=str(store.actor.mr.id))))
    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == "application/pdf" and response.headers["x-download-log"]
    assert db.scalar(select(DownloadLog.source).where(
        DownloadLog.id == uuid.UUID(response.headers["x-download-log"]))) == "mr_mini_dashboard"
    reader = PdfReader(io.BytesIO(response.content))
    assert len(reader.pages) == 1
    text = " ".join(reader.pages[0].extract_text().split())
    row = db.get(MRDirectory, store.actor.mr.id)
    for expected in ("MR Mini Dashboard", "2026-2027", "Zone: Pan India", "HQ: All", "Area: All", row.employeeCode,
                     "Total Sales", "Gross Sales", "Actual Sales", "Due Amount", "Total Orders", "Total Patients",
                     "Total Doctors", "Q1 Target", "Q4 Achieved Target", "Sales Target", "INR 12,34,567.00",
                     "INR 12,37,567.00"):
        assert expected in text, expected
    assert rupees("-1234567.50") == "-INR 12,34,567.50" and rupees(None) == "Unavailable" and count(123456) == "1,23,456"
