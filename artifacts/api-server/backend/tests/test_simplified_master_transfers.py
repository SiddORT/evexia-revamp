"""Tests for simplified Master CSV/XLSX exports, samples, round-trip and legacy compatibility."""
import csv
import io
import json
import re
import uuid
from datetime import date

from openpyxl import load_workbook

from app.db.allergen_models import AllergenProduct
from app.db.designation_models import Designation
from app.db.doctor_models import DoctorDirectory
from app.db.headquarter_models import Headquarter, HeadquarterArea
from app.db.language_models import Language
from app.db.location_models import StorageLocation
from app.db.mr_models import MRDirectory
from app.db.opening_balance_models import OpeningBalance
from app.db.patient_models import PatientDirectory
from app.db.product_category_models import ProductCategory
from app.db.sales_target_models import SalesTarget
from app.db.stellergo_models import StellergoAllergen
from app.db.zone_models import Zone
from app.schemas.allergens import AllergenFields
from app.schemas.combination_pricing import CombinationScope
from app.schemas.doctors import DoctorFields
from app.schemas.headquarters import HeadquarterAreaInput, HeadquarterFields
from app.schemas.mrs import MRFields
from app.schemas.opening_balances import OpeningBalanceFields
from app.schemas.opening_stock import OpeningCreate, OpeningInput, OpeningRow
from app.schemas.patients import PatientFields
from app.schemas.product_categories import ProductCategoryFields
from app.schemas.products import ProductCreate
from app.schemas.sales_targets import SalesTargetFields
from app.services import (
    allergen_transfer,
    allergens,
    combination_pricing,
    doctor_transfer,
    doctors,
    headquarter_transfer,
    headquarters,
    mr_transfer,
    mrs,
    opening_balance_transfer,
    opening_balances,
    opening_stock,
    opening_stock_transfer,
    patient_transfer,
    patients,
    pricing_transfer,
    product_categories,
    product_category_transfer,
    product_transfer,
    products,
    sales_target_transfer,
    sales_targets,
    stellergo_transfer,
)
from app.core.security import utcnow
from app.services.auth import identity_from_token
from tests.test_reporting import admin_headers, client  # noqa: F401


def admin_actor(api, db, settings):
    headers, _ = admin_headers(api, db)
    token = headers["Authorization"].removeprefix("Bearer ").strip()
    return headers, identity_from_token(db, token, settings)

UUID_RE = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.I)
BOILERPLATE_RE = re.compile(
    r"REPLACE[_-]WITH|Replace with|Your active|Your saved|Enter an? |Location guidance|\buser:",
    re.I,
)


def parse_csv_bytes(data: bytes) -> list[list[str]]:
    return list(csv.reader(io.StringIO(data.decode("utf-8-sig"))))


def parse_xlsx_bytes(data: bytes) -> tuple[list[list[str]], list]:
    wb = load_workbook(io.BytesIO(data))
    try:
        ws = wb.active
        rows = [["" if c.value is None else str(c.value) for c in row] for row in ws.iter_rows()]
        comments = [c.comment for row in ws.iter_rows() for c in row if c.comment is not None]
        return rows, comments
    finally:
        wb.close()


def assert_clean_rows(rows: list[list[str]], label: str, *, expect_single_example: bool = False):
    assert len(rows) >= 2, f"{label} should have header and at least one data row"
    if expect_single_example:
        assert len(rows) == 2, f"{label} sample must have header + exactly 1 example row, got {len(rows) - 1}"
    joined = "\n".join(",".join(r) for r in rows)
    assert not UUID_RE.search(joined), f"{label} leaked a UUID:\n{joined}"
    assert not BOILERPLATE_RE.search(joined), f"{label} leaked boilerplate/prefix:\n{joined}"


def test_all_static_master_samples_clean_csv_and_xlsx():
    static_samples = [
        ("mr", mr_transfer.sample),
        ("doctor", doctor_transfer.sample),
        ("patient", patient_transfer.sample),
        ("headquarter", headquarter_transfer.sample),
        ("product", product_transfer.sample),
        ("allergen", allergen_transfer.sample),
        ("allergen_category", product_category_transfer.sample),
        ("opening_balance", opening_balance_transfer.sample),
    ]
    for name, fn in static_samples:
        csv_rows = parse_csv_bytes(fn("csv"))
        assert_clean_rows(csv_rows, f"{name} CSV sample", expect_single_example=True)
        xlsx_rows, comments = parse_xlsx_bytes(fn("xlsx"))
        assert_clean_rows(xlsx_rows, f"{name} XLSX sample", expect_single_example=True)
        assert comments == [], f"{name} XLSX sample must have zero Excel header comments"


def test_db_backed_master_samples_clean_csv_and_xlsx(client):
    api, db, settings = client
    headers, actor = admin_actor(api, db, settings)
    # Seed one active Language for Stellergo sample
    lang = Language(id=uuid.uuid4(), name="English", status="active", created_by=actor.user.id, updated_by=actor.user.id)
    db.add(lang)
    db.commit()

    for name, fn in [
        ("opening_stock", opening_stock_transfer.sample),
        ("pricing_rules", pricing_transfer.sample),
        ("stellergo", stellergo_transfer.sample),
        ("sales_target", sales_target_transfer.sample),
    ]:
        for fmt in ("csv", "xlsx"):
            raw = fn(db, actor, fmt)
            if fmt == "csv":
                rows = parse_csv_bytes(raw)
                assert_clean_rows(rows, f"{name} CSV sample", expect_single_example=True)
            else:
                rows, comments = parse_xlsx_bytes(raw)
                assert_clean_rows(rows, f"{name} XLSX sample", expect_single_example=True)
                assert comments == [], f"{name} XLSX sample must have zero Excel comments"


def test_sales_target_sample_populates_all_mrs_and_roundtrips(client):
    api, db, settings = client
    headers, actor = admin_actor(api, db, settings)
    now = sales_targets.datetime.now(sales_targets.timezone.utc)
    expected_start = str(now.year - (now.month < 4))
    expected_end = str(int(expected_start) + 1)

    # Empty system falls back to a single example row
    for fmt in ("csv", "xlsx"):
        res = api.get(f"/api/v1/admin/sales-targets/sample?format={fmt}", headers=headers)
        assert res.status_code == 200, res.text
        rows = parse_csv_bytes(res.content) if fmt == "csv" else parse_xlsx_bytes(res.content)[0]
        assert rows == [
            sales_target_transfer.HEADERS[:8],
            ["MR-001", expected_start, expected_end, "0.00", "0.00", "0.00", "0.00", "active"],
        ]

    # Seed Zone, HQ, Designation, and MRs (out-of-order codes, inactive MR, formula-prefixed code, deleted MR)
    zone = Zone(id=uuid.uuid4(), name="West Zone", status="active", created_by=actor.user.id, updated_by=actor.user.id)
    db.add(zone)
    db.commit()
    res = api.post("/api/v1/admin/designations", headers=headers, json={
        "name": "Medical Representative", "shortName": "MR", "status": "active",
    })
    assert res.status_code == 201, res.text
    hq = headquarters.insert(db, actor, HeadquarterFields(name="North Mumbai", state_code="NM", status="active"))
    headquarters.assign_zone(db, hq, zone.id)
    headquarters.save_areas(db, actor, hq, [HeadquarterAreaInput(name="Central", code="NM1")])
    db.commit()

    def make_mr_row(code, name, phone, user_id, email, status="active"):
        row = {
            "employeeCode": code, "name": name, "phone": phone, "userId": user_id,
            "email": email, "hq": "North Mumbai", "zoneId": "West Zone", "entryAreas": "Central",
            "dateOfJoining": "2026-01-10", "designation_id": "Medical Representative", "reportingManagerId": "",
            "paymentLimit": "50000.00", "doctorDaysLimit": "30", "status": status,
            "addressLine1": "12 MG Road", "addressLine2": "", "landmark": "Park",
            "pincode": "110001", "city": "Delhi", "state": "Delhi", "country": "India", "dialCountry": "IN",
        }
        return [row[k] for k, _ in mr_transfer.SIMPLE_COLUMNS]

    mr_csv = mr_transfer.encode([
        make_mr_row("EMP-200", "Zara Khan", "9876543220", "MR-2001", "zara@example.com", "active"),
        make_mr_row("emp-050", "Aarav Patel", "9876543221", "MR-2002", "aarav@example.com", "inactive"),
        make_mr_row("EMP-DEL", "Deleted MR", "9876543222", "MR-2003", "deleted@example.com", "active"),
        make_mr_row("EMP-SAFE", "Formula MR", "9876543223", "MR-2004", "formula@example.com", "active"),
    ], "csv", simple=True)
    mr_rev = mr_transfer.transfer(db, actor, mr_csv, "mrs.csv", confirm=False)
    assert mr_rev["valid"] and len(mr_rev["rows"]) == 4 and all(not r["errors"] for r in mr_rev["rows"]), mr_rev
    mr_transfer.transfer(db, actor, mr_csv, "mrs.csv", confirm=True, digest=mr_rev["digest"])

    actor_id = actor.user.id
    deleted_mr = db.query(MRDirectory).filter_by(employeeCode="EMP-DEL").one()
    deleted_mr.deleted_at = utcnow()
    deleted_mr.deleted_by = actor_id
    formula_mr = db.query(MRDirectory).filter_by(employeeCode="EMP-SAFE").one()
    formula_mr.employeeCode = "+EMP-010"
    db.commit()

    expected_rows = [
        sales_target_transfer.HEADERS[:8],
        ["'+EMP-010", expected_start, expected_end, "0.00", "0.00", "0.00", "0.00", "active"],
        ["emp-050", expected_start, expected_end, "0.00", "0.00", "0.00", "0.00", "active"],
        ["EMP-200", expected_start, expected_end, "0.00", "0.00", "0.00", "0.00", "active"],
    ]

    for fmt in ("csv", "xlsx"):
        res = api.get(f"/api/v1/admin/sales-targets/sample?format={fmt}", headers=headers)
        assert res.status_code == 200, res.text
        rows = parse_csv_bytes(res.content) if fmt == "csv" else parse_xlsx_bytes(res.content)[0]
        assert rows == expected_rows

    # Edited sample file reviews and imports cleanly through existing flow
    edited_rows = [expected_rows[0]] + [
        [r[0], r[1], r[2], "25000.00", "30000.00", "35000.00", "40000.00", r[7]]
        for r in expected_rows[1:]
    ]
    edited_xlsx = sales_target_transfer.encode(edited_rows, "xlsx")
    rev = sales_target_transfer.transfer(db, actor, edited_xlsx, "edited-sample.xlsx", confirm=False)
    assert rev["valid"] and rev["validCount"] == 3 and rev["invalidCount"] == 0, rev
    out = sales_target_transfer.transfer(db, actor, edited_xlsx, "edited-sample.xlsx", confirm=True, digest=rev["digest"])
    assert out["imported"] == 3


def test_headquarter_simplified_export_roundtrip_and_legacy_import(client):
    api, db, settings = client
    _, actor = admin_actor(api, db, settings)
    zone = Zone(id=uuid.uuid4(), name="West Zone", status="active", created_by=actor.user.id, updated_by=actor.user.id)
    db.add(zone)
    db.commit()

    # Import simplified CSV (no Zone ID column)
    csv_data = headquarter_transfer.encode([
        headquarter_transfer.SIMPLE_BASIC_HEADERS,
        ["North Mumbai", "NM", "active", "West Zone", "Central", "NM1"],
        ["North Mumbai", "NM", "active", "West Zone", "West", ""],
    ], "csv")
    rev = headquarter_transfer.transfer(db, actor, csv_data, "hq.csv", confirm=False)
    assert rev["valid"] and len(rev["rows"]) == 1 and rev["rows"][0]["errors"] == []
    assert rev["rows"][0]["zone_name"] == "West Zone"
    out = headquarter_transfer.transfer(db, actor, csv_data, "hq.csv", confirm=True, digest=rev["digest"])
    assert out["imported"] == 1 and out["imported_areas"] == 2

    # Export CSV & XLSX: clean headers, no Zone ID, no status suffixes, no UUIDs
    for fmt in ("csv", "xlsx"):
        exported = headquarter_transfer.export(db, actor, "", "all", fmt)
        rows = parse_csv_bytes(exported) if fmt == "csv" else parse_xlsx_bytes(exported)[0]
        assert "Zone ID" not in rows[0]
        assert "Zone Name" in rows[0]
        assert_clean_rows(rows, f"headquarter {fmt} export")
        assert rows[1][3] == "West Zone"

    # Missing zone rejected cleanly
    bad_csv = headquarter_transfer.encode([
        headquarter_transfer.SIMPLE_BASIC_HEADERS,
        ["Bad HQ", "BH", "active", "Nonexistent Zone", "", ""],
    ], "csv")
    bad_rev = headquarter_transfer.transfer(db, actor, bad_csv, "bad.csv", confirm=False)
    assert not bad_rev["valid"] and bad_rev["rows"][0]["errors"]

    # Legacy UUID-based BASIC_HEADERS still imports
    legacy_csv = headquarter_transfer.encode([
        headquarter_transfer.BASIC_HEADERS,
        ["South Mumbai", "SM", "active", str(zone.id), "West Zone", "Harbour", "SM1"],
    ], "csv")
    leg_rev = headquarter_transfer.transfer(db, actor, legacy_csv, "legacy.csv", confirm=False)
    assert leg_rev["valid"] and leg_rev["rows"][0]["errors"] == []
    leg_out = headquarter_transfer.transfer(db, actor, legacy_csv, "legacy.csv", confirm=True, digest=leg_rev["digest"])
    assert leg_out["imported"] == 1


def test_mr_doctor_patient_simplified_exports_roundtrip_and_legacy(client):
    api, db, settings = client
    headers, actor = admin_actor(api, db, settings)
    zone = Zone(id=uuid.uuid4(), name="West Zone", status="active", created_by=actor.user.id, updated_by=actor.user.id)
    lang = Language(id=uuid.uuid4(), name="English", status="active", created_by=actor.user.id, updated_by=actor.user.id)
    db.add_all([zone, lang])
    db.commit()
    res = api.post("/api/v1/admin/designations", headers=headers, json={
        "name": "Medical Representative", "shortName": "MR", "status": "active",
    })
    assert res.status_code == 201, res.text

    hq = headquarters.insert(db, actor, HeadquarterFields(name="North Mumbai", state_code="NM", status="active"))
    headquarters.assign_zone(db, hq, zone.id)
    headquarters.save_areas(db, actor, hq, [HeadquarterAreaInput(name="Central", code="NM1")])
    db.commit()
    area = db.query(HeadquarterArea).filter_by(headquarter_id=hq.id).one()

    # 1. MR simplified import (XLSX)
    mr_row = {
        "employeeCode": "EMP-101", "name": "Priya Sharma", "phone": "9876543210", "userId": "MR-1001",
        "email": "priya@example.com", "hq": "North Mumbai", "zoneId": "West Zone", "entryAreas": "Central",
        "dateOfJoining": "2026-01-10", "designation_id": "Medical Representative", "reportingManagerId": "",
        "paymentLimit": "50000.00", "doctorDaysLimit": "30", "status": "active",
        "addressLine1": "12 MG Road", "addressLine2": "", "landmark": "Park",
        "pincode": "110001", "city": "Delhi", "state": "Delhi", "country": "India", "dialCountry": "IN",
    }
    mr_xlsx = mr_transfer.encode([[mr_row[k] for k, _ in mr_transfer.SIMPLE_COLUMNS]], "xlsx", simple=True)
    mr_rev = mr_transfer.transfer(db, actor, mr_xlsx, "mrs.xlsx", confirm=False)
    assert mr_rev["valid"] and mr_rev["rows"][0]["errors"] == []
    mr_out = mr_transfer.transfer(db, actor, mr_xlsx, "mrs.xlsx", confirm=True, digest=mr_rev["digest"])
    assert mr_out["imported"] == 1

    # MR export CSV & XLSX: clean, no UUIDs, no user: prefix, no Contact Requirement
    for fmt in ("csv", "xlsx"):
        exp = mr_transfer.export(db, actor, "", "all", None, None, fmt)
        rows = parse_csv_bytes(exp) if fmt == "csv" else parse_xlsx_bytes(exp)[0]
        assert "Contact Requirement" not in rows[0]
        assert "Assigned Zones JSON" not in rows[0]
        assert "Reporting Admin Account ID" not in rows[0]
        assert_clean_rows(rows, f"mr {fmt} export")

    # 2. Doctor simplified import (CSV) using plain MR username and Zone/HQ/Area names
    doc_row = {k: "" for k, _ in doctor_transfer.SIMPLE_COLUMNS}
    doc_row.update(
        name="Dr. Ananya Shah", phone="9876543211", dialCode="+91", dialCountry="IN",
        email="ananya@example.com", dateOfJoining="2026-01-15", registrationNumber="MCI-2026-101",
        qualification="MBBS", clinicName="City Clinic", mrId="MR-1001",
        zoneName="West Zone", hqName="North Mumbai", areaName="Central",
        invoiceType="normal", orderDiscount="5.00", daysLimit="30", paymentLimit="25000.00",
        status="active", verification="verified", addressLine1="12 Clinic Road",
        landmark="Park", pincode="110001", country="India", state="Delhi", city="Delhi",
    )
    doc_csv = doctor_transfer.encode([[doc_row[k] for k, _ in doctor_transfer.SIMPLE_COLUMNS]], "csv", simple=True)
    doc_rev = doctor_transfer.transfer(db, actor, doc_csv, "doctors.csv", confirm=False)
    assert doc_rev["valid"] and doc_rev["rows"][0]["errors"] == [], doc_rev
    doc_out = doctor_transfer.transfer(db, actor, doc_csv, "doctors.csv", confirm=True, digest=doc_rev["digest"])
    assert doc_out["imported"] == 1

    # Doctor export CSV & XLSX: clean, no Territory Zone ID / Location Intent / Contact Requirement / user:
    for fmt in ("csv", "xlsx"):
        exp = doctor_transfer.export(db, actor, format=fmt)
        rows = parse_csv_bytes(exp) if fmt == "csv" else parse_xlsx_bytes(exp)[0]
        for forbidden in ("Territory Zone ID", "Territory HQ ID", "Territory Area ID", "Location Intent", "Contact Requirement"):
            assert forbidden not in rows[0]
        assert_clean_rows(rows, f"doctor {fmt} export")

    # Legacy Doctor backup with Territory UUIDs & Location Intent still imports
    mr_obj = db.query(MRDirectory).filter_by(employeeCode="EMP-101").one()
    leg_doc = {k: "" for k, _ in doctor_transfer.COLUMNS}
    leg_doc.update(
        name="Dr. Legacy Shah", phone="9876543212", dialCode="+91", dialCountry="IN", contactRequirement="optional",
        email="legacy@example.com", dateOfJoining="2026-01-15", registrationNumber="MCI-2026-102",
        qualification="MD", clinicName="Legacy Clinic", mrId="user:MR-1001", zoneName="West Zone",
        invoiceType="normal", orderDiscount="0.00", daysLimit="30", paymentLimit="0.00",
        status="active", verification="verified", addressLine1="14 Clinic Road",
        landmark="Park", pincode="110001", country="India", state="Delhi", city="Delhi",
        zoneId=str(zone.id), hqId=str(hq.id), areaId=str(area.id), locationIntent="reviewed",
    )
    leg_doc_csv = doctor_transfer.encode([[leg_doc[k] for k, _ in doctor_transfer.COLUMNS]], "csv", simple=False)
    leg_doc_rev = doctor_transfer.transfer(db, actor, leg_doc_csv, "legacy_doctors.csv", confirm=False)
    assert leg_doc_rev["valid"] and leg_doc_rev["rows"][0]["errors"] == [], leg_doc_rev

    # 3. Patient simplified import (CSV) without Doctor ID column
    pat_row = {k: "" for k, _ in patient_transfer.SIMPLE_COLUMNS}
    pat_row.update(
        name="Aarav Mehta", gender="male", phone="9876543215", email="aarav@example.com",
        dateOfBirth="1995-04-15", doctorRegistrationNumber="MCI-2026-101", instructionsLanguage="English",
        status="active", addressLine1="12 Park St", landmark="City Park",
        pincode="110001", city="Delhi", state="Delhi", country="India", dialCountry="IN",
    )
    pat_csv = patient_transfer.encode([[pat_row[k] for k, _ in patient_transfer.SIMPLE_COLUMNS]], "csv", simple=True)
    pat_rev = patient_transfer.transfer(db, actor, pat_csv, "patients.csv", confirm=False)
    assert pat_rev["valid"] and pat_rev["rows"][0]["errors"] == [], pat_rev
    pat_out = patient_transfer.transfer(db, actor, pat_csv, "patients.csv", confirm=True, digest=pat_rev["digest"])
    assert pat_out["imported"] == 1

    # Patient export CSV & XLSX: no Doctor ID column, no UUIDs
    for fmt in ("csv", "xlsx"):
        exp = patient_transfer.export(db, actor, format=fmt)
        rows = parse_csv_bytes(exp) if fmt == "csv" else parse_xlsx_bytes(exp)[0]
        assert "Doctor ID" not in rows[0]
        assert_clean_rows(rows, f"patient {fmt} export")


def test_product_opening_stock_pricing_stellergo_simplified_and_legacy(client):
    api, db, settings = client
    _, actor = admin_actor(api, db, settings)
    zone = Zone(id=uuid.uuid4(), name="West Zone", status="active", created_by=actor.user.id, updated_by=actor.user.id)
    lang = Language(id=uuid.uuid4(), name="English", status="active", created_by=actor.user.id, updated_by=actor.user.id)
    loc = StorageLocation(id=uuid.uuid4(), name="Main Store", address="Room 1", status="active", created_by=actor.user.id, updated_by=actor.user.id)
    cat = product_categories.insert(db, actor, ProductCategoryFields(name="Pollens", description="", unit_price="", status="active"))
    db.add_all([zone, lang, loc])
    db.commit()

    from app.db.hsn_models import HsnMapping
    now = utcnow()
    hsn = HsnMapping(
        id=uuid.uuid4(), code="30029090", gst="12.00", status="active",
        created_by=actor.user.id, updated_by=actor.user.id, created_at=now, updated_at=now,
    )
    db.add(hsn)
    db.commit()

    a1 = allergens.insert(db, actor, AllergenFields(
        name="Grass Pollen", category_id=cat.id, storage_location_id=loc.id, selling_price=None,
        gst="12.00", concentration="10 mg/mL", hsn_code="30029090", threshold_limit="5.00", status="active", mix=True,
    ))
    a2 = allergens.insert(db, actor, AllergenFields(
        name="Tree Pollen", category_id=cat.id, storage_location_id=loc.id, selling_price=None,
        gst="12.00", concentration="10 mg/mL", hsn_code="30029090", threshold_limit="5.00", status="active", mix=True,
    ))
    db.commit()

    # 1. Product simplified import (no Allergen ID, no Recipe Format)
    prod_csv = product_category_transfer.encode([
        product_transfer.SIMPLE_HEADERS,
        ["Pollen Combo", "200.00", "180.00", "active", "Grass Pollen", "1.00"],
        ["Pollen Combo", "200.00", "180.00", "active", "Tree Pollen", "2.00"],
    ], "csv", "ProductRecipes")
    prod_rev = product_transfer.transfer(db, actor, prod_csv, "products.csv", confirm=False)
    assert prod_rev["valid"] and all(not r["errors"] for r in prod_rev["rows"]), prod_rev
    prod_out = product_transfer.transfer(db, actor, prod_csv, "products.csv", confirm=True, digest=prod_rev["digest"], key=uuid.uuid4())
    assert prod_out["imported"] == 1

    # Product export: clean, no Allergen ID, no Recipe Format, no UUIDs
    for fmt in ("csv", "xlsx"):
        exp = product_transfer.export(db, actor, "", "all", fmt)
        rows = parse_csv_bytes(exp) if fmt == "csv" else parse_xlsx_bytes(exp)[0]
        assert rows[0] == product_transfer.SIMPLE_HEADERS
        assert_clean_rows(rows, f"product {fmt} export")

    # Legacy 7-col Product import with Allergen ID still works
    leg_prod = product_category_transfer.encode([
        product_transfer.HEADERS,
        ["Legacy Combo", "220.00", "190.00", "active", str(a1.id), "Grass Pollen", "1.00"],
        ["Legacy Combo", "220.00", "190.00", "active", str(a2.id), "Tree Pollen", "1.00"],
    ], "csv", "ProductRecipes")
    leg_prod_rev = product_transfer.transfer(db, actor, leg_prod, "legacy_prod.csv", confirm=False)
    assert leg_prod_rev["valid"]

    # 2. Opening Stock simplified import & export
    os_csv = opening_stock_transfer.encoded([
        opening_stock_transfer.SIMPLE_HEADERS,
        ["allergen", "Grass Pollen", "procurement quantity units", "10.00", "25.00", "Main Store", "2026-04-01", "2027-04-01"],
    ], "csv")
    os_rev = opening_stock_transfer.review(db, actor, os_csv, "opening.csv")
    assert os_rev["valid"] and os_rev["validCount"] == 1, os_rev
    opening_stock.create(
        db, actor,
        OpeningCreate(idempotencyKey=str(uuid.uuid4()), reviewToken=os_rev["reviewToken"], **os_rev["command"]),
    )
    for fmt in ("csv", "xlsx"):
        exp = opening_stock_transfer.export(db, actor, "", fmt)
        rows = parse_csv_bytes(exp) if fmt == "csv" else parse_xlsx_bytes(exp)[0]
        assert rows[0] == opening_stock_transfer.SIMPLE_HEADERS
        assert_clean_rows(rows, f"opening_stock {fmt} export")

    # 3. Pricing Rules simplified import & export (CSV + XLSX)
    pr_xlsx = product_category_transfer.encode([
        pricing_transfer.SIMPLE_HEADERS,
        ["Pollens", "B1", "Grass Pollen", "", "", "150.00", "2027-01-01", "active"],
    ], "xlsx", "PricingRules")
    pr_rev = pricing_transfer.transfer(db, actor, pr_xlsx, "pricing.xlsx")
    assert pr_rev["valid"] and pr_rev["rows"][0]["errors"] == [], pr_rev
    pr_out = pricing_transfer.transfer(db, actor, pr_xlsx, "pricing.xlsx", digest=pr_rev["digest"], request_id=uuid.uuid4())
    assert pr_out["outcome"] == "imported" and pr_out["imported"] == 1
    pr_exp = pricing_transfer.export(db, actor, "", "all", "", None)
    pr_rows = parse_csv_bytes(pr_exp)
    assert pr_rows[0] == pricing_transfer.SIMPLE_HEADERS
    assert_clean_rows(pr_rows, "pricing_rules CSV export")

    # Legacy 12-col Pricing Rules import still works
    leg_pr = product_category_transfer.encode([
        pricing_transfer.HEADERS,
        [str(cat.id), "Pollens", "B2", str(a1.id), "Grass Pollen", "", "", "", "", "160.00", "2027-01-01", "active"],
    ], "csv", "PricingRules")
    leg_pr_rev = pricing_transfer.transfer(db, actor, leg_pr, "legacy_pricing.csv")
    assert leg_pr_rev["valid"]

    # 4. Stellergo simplified import & export + legacy 5-col compatibility
    stg_csv = stellergo_transfer.encode([
        stellergo_transfer.SIMPLE_HEADERS,
        ["Dust Mite", "active", json.dumps({"English": "Dust Mite"}), "West Zone"],
    ], "csv")
    req_id = uuid.uuid4()
    stg_rev = stellergo_transfer.transfer(db, actor, stg_csv, "stellergo.csv", req_id)
    assert stg_rev["valid"] == 1 and stg_rev["rows"][0]["errors"] == [], stg_rev
    stg_out = stellergo_transfer.transfer(db, actor, stg_csv, "stellergo.csv", req_id, digest=stg_rev["digest"])
    assert stg_out["imported"] == 1

    for fmt in ("csv", "xlsx"):
        exp = stellergo_transfer.export(db, actor, "", None, "all", None, fmt)
        rows = parse_csv_bytes(exp) if fmt == "csv" else parse_xlsx_bytes(exp)[0]
        assert rows[0] == stellergo_transfer.SIMPLE_HEADERS
        assert_clean_rows(rows, f"stellergo {fmt} export")
        assert json.loads(rows[1][2]) == {"English": "Dust Mite"}
        assert rows[1][3] == "West Zone"

    # Legacy 5-column Stellergo JSON-ID backup still imports
    leg_stg_csv = stellergo_transfer.encode([
        stellergo_transfer.HEADERS,
        ["leg-1", "Legacy Mite", "active",
         json.dumps([{"id": str(lang.id), "name": "English", "text": "Legacy Mite"}]),
         json.dumps([{"id": str(zone.id), "name": "West Zone"}])],
    ], "csv")
    leg_stg_rev = stellergo_transfer.transfer(db, actor, leg_stg_csv, "legacy_stg.csv", uuid.uuid4())
    assert leg_stg_rev["valid"] == 1 and leg_stg_rev["rows"][0]["errors"] == [], leg_stg_rev


def test_opening_stock_sample_populates_active_allergens_and_roundtrips(client, monkeypatch):
    api, db, settings = client
    headers, actor = admin_actor(api, db, settings)

    # 1. Empty catalogue falls back to the single example row in CSV and XLSX
    fallback_expected = [
        opening_stock_transfer.SIMPLE_HEADERS,
        ["allergen", "Dust Mite Extract", "procurement quantity units", "10.00", "25.00", "Main Store", "2026-04-01", "2027-04-01"],
    ]
    for fmt in ("csv", "xlsx"):
        res = api.get(f"/api/v1/admin/opening-stock/sample?format={fmt}", headers=headers)
        assert res.status_code == 200, res.text
        rows = parse_csv_bytes(res.content) if fmt == "csv" else parse_xlsx_bytes(res.content)[0]
        assert rows == fallback_expected

    # 2. Seed storage location, category, HSN, and allergens (out of order, case variants, formula-prefixed, inactive, deleted)
    loc = StorageLocation(
        id=uuid.uuid4(), name="Main Store", address="Room 1", status="active",
        created_by=actor.user.id, updated_by=actor.user.id,
    )
    cat = product_categories.insert(
        db, actor, ProductCategoryFields(name="Pollens", description="", unit_price="", status="active")
    )
    db.add(loc)
    db.commit()

    from app.db.hsn_models import HsnMapping
    now = utcnow()
    db.add(HsnMapping(
        id=uuid.uuid4(), code="30029090", gst="12.00", status="active",
        created_by=actor.user.id, updated_by=actor.user.id, created_at=now, updated_at=now,
    ))
    db.commit()

    def seed_allergen(name, concentration, status="active"):
        return allergens.insert(db, actor, AllergenFields(
            name=name, category_id=cat.id, storage_location_id=loc.id, selling_price=None,
            gst="12.00", concentration=concentration, hsn_code="30029090",
            threshold_limit="5.00", status=status, mix=True,
        ))

    seed_allergen("Zebra Pollen", "10 mg/mL", status="active")
    seed_allergen("apple pollen", "5 mg/mL", status="active")
    seed_allergen("Birch Pollen", "20 mg/mL", status="active")
    seed_allergen("Inactive Pollen", "10 mg/mL", status="inactive")
    deleted = seed_allergen("Deleted Pollen", "10 mg/mL", status="active")
    formula = seed_allergen("AA Formula Mite", "15 mg/mL", status="active")
    db.commit()

    actor_id = actor.user.id
    deleted_row = db.get(AllergenProduct, deleted.id)
    deleted_row.deleted_at = utcnow()
    deleted_row.deleted_by = actor_id
    formula_row = db.get(AllergenProduct, formula.id)
    formula_row.name = "+AA Formula Mite"
    db.commit()

    expected_rows = [
        opening_stock_transfer.SIMPLE_HEADERS,
        ["allergen", "'+AA Formula Mite · 15 mg/mL", "procurement quantity units", "", "", "", "", ""],
        ["allergen", "apple pollen · 5 mg/mL", "procurement quantity units", "", "", "", "", ""],
        ["allergen", "Birch Pollen · 20 mg/mL", "procurement quantity units", "", "", "", "", ""],
        ["allergen", "Zebra Pollen · 10 mg/mL", "procurement quantity units", "", "", "", "", ""],
    ]

    downloaded = {}
    for fmt in ("csv", "xlsx"):
        res = api.get(f"/api/v1/admin/opening-stock/sample?format={fmt}", headers=headers)
        assert res.status_code == 200, res.text
        downloaded[fmt] = res.content
        if fmt == "csv":
            rows = parse_csv_bytes(res.content)
        else:
            rows, comments = parse_xlsx_bytes(res.content)
            assert comments == []
        assert rows == expected_rows

    # 3. Round-trip XLSX upload: fill 2 rows (including formula-escaped allergen), leave 2 untouched -> 2 ready, 2 skipped
    wb = load_workbook(io.BytesIO(downloaded["xlsx"]))
    ws = wb.active
    for row_idx, qty, rate, expiry in [(2, "12.50", "40.00", "2027-06-30"), (4, "5.00", "30.00", "")]:
        ws.cell(row=row_idx, column=4, value=qty)
        ws.cell(row=row_idx, column=5, value=rate)
        ws.cell(row=row_idx, column=6, value="Main Store")
        ws.cell(row=row_idx, column=7, value="2026-04-01")
        ws.cell(row=row_idx, column=8, value=expiry)
    buf = io.BytesIO()
    wb.save(buf)
    wb.close()

    rev_res = api.post(
        "/api/v1/admin/opening-stock/import/review?filename=opening-sample.xlsx",
        headers={**headers, "Content-Type": "application/octet-stream"},
        content=buf.getvalue(),
    )
    assert rev_res.status_code == 200, rev_res.text
    rev = rev_res.json()
    assert rev["valid"] is True
    assert rev["validCount"] == 2
    assert rev["invalidCount"] == 0
    assert rev["skippedCount"] == 2
    assert [r["state"] for r in rev["rows"]] == ["ready", "skipped", "ready", "skipped"]

    # Confirm reviewed command imports cleanly
    created = opening_stock.create(
        db, actor,
        OpeningCreate(idempotencyKey=str(uuid.uuid4()), reviewToken=rev["reviewToken"], **rev["command"]),
    )
    assert created["postedCount"] == 2

    # 4. Reject clearly when active allergens exceed the 1,000-row import limit (no partial file)
    monkeypatch.setattr(opening_stock_transfer, "MAX_ROWS", 2)
    for fmt in ("csv", "xlsx"):
        limit_res = api.get(f"/api/v1/admin/opening-stock/sample?format={fmt}", headers=headers)
        assert limit_res.status_code == 422, limit_res.text
        assert "partial" in limit_res.text.lower() or "active allergens" in limit_res.text.lower()

