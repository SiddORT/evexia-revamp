"""Targeted tests for unpadded Allergen import HSN matching and XLSX Text formatting."""
import io
import uuid
from openpyxl import Workbook, load_workbook
from pydantic import SecretStr
from sqlalchemy import select
from app.bootstrap import bootstrap_super_admin
from app.core.security import hash_password
from app.db.allergen_models import AllergenProduct
from app.db.models import User
from app.services import allergen_transfer as transfer
from test_sessions import PASSWORD, client, login  # noqa: F401

BASE = "/api/v1/admin/allergens"
HSN_BASE = "/api/v1/admin/hsn"


def super_admin_headers(api, db):
    result = bootstrap_super_admin(db, SecretStr(PASSWORD))
    user = db.get(User, result.user_id)
    user.password_hash = hash_password(PASSWORD)
    user.is_active = True
    db.commit()
    identifier = user.email or user.username
    response = login(api, identifier)
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}, user


def setup_references(api, headers):
    suffix = uuid.uuid4().hex[:8]
    category = api.post(
        "/api/v1/admin/product-categories",
        headers=headers,
        json={"name": f"Pollens {suffix}", "description": "", "status": "active"},
    )
    location = api.post(
        "/api/v1/admin/storage-locations",
        headers=headers,
        json={"name": f"Main Store {suffix}", "address": "Lab", "status": "active"},
    )
    assert category.status_code == location.status_code == 201, (category.text, location.text)
    return category.json(), location.json()


def create_hsn(api, headers, code, gst, status="active"):
    response = api.post(HSN_BASE, headers=headers, json={"code": code, "gst": gst, "status": status})
    assert response.status_code == 201, response.text
    return response.json()


def review(api, headers, data, filename):
    return api.post(
        BASE + "/import/review",
        headers={**headers, "Content-Type": "application/octet-stream"},
        params={"filename": filename},
        content=data,
    )


def commit(api, headers, data, digest, filename):
    return api.post(
        BASE + "/import/commit",
        headers={**headers, "Content-Type": "application/octet-stream"},
        params={"filename": filename, "digest": digest, "confirm": "true"},
        content=data,
    )


def make_csv(category_name, location_name, rows_data):
    table = [transfer.HEADERS[:9]]
    for name, gst, hsn_code in rows_data:
        table.append([name, category_name, gst, location_name, "10 mg/mL", "5.00", "active", "Mix", hsn_code])
    return transfer.encode(table, "csv")


def make_numeric_hsn_xlsx(category_name, location_name, rows_data):
    book = Workbook()
    sheet = book.active
    sheet.append(transfer.HEADERS[:9])
    for name, gst, hsn_value in rows_data:
        sheet.append([name, category_name, gst, location_name, "10 mg/mL", "5.00", "active", "Mix", hsn_value])
    output = io.BytesIO()
    book.save(output)
    book.close()
    return output.getvalue()


def test_unpadded_hsn_single_match_csv_and_xlsx_commit(client):
    api, db, _ = client
    headers, _ = super_admin_headers(api, db)
    category, location = setup_references(api, headers)
    create_hsn(api, headers, "09182736", "13.11", "active")
    create_hsn(api, headers, "009182736", "13.12", "inactive")

    suffix = uuid.uuid4().hex[:8]
    csv_name = f"Dust Mite CSV {suffix}"
    xlsx_name = f"Dust Mite XLSX {suffix}"

    # CSV with leading zero stripped by Excel
    csv_bytes = make_csv(category["name"], location["name"], [(csv_name, "13.11", "9182736")])
    rev = review(api, headers, csv_bytes, "allergens.csv")
    assert rev.status_code == 200, rev.text
    body = rev.json()
    assert body["valid"] is True
    assert body["rows"][0]["hsn_code"] == "09182736"
    assert body["rows"][0]["errors"] == []

    done = commit(api, headers, csv_bytes, body["digest"], "allergens.csv")
    assert done.status_code == 200, done.text
    assert done.json()["imported"] == 1

    # XLSX with Excel numeric integer cell (leading zero stripped)
    xlsx_bytes = make_numeric_hsn_xlsx(category["name"], location["name"], [(xlsx_name, "13.11", 9182736)])
    rev_x = review(api, headers, xlsx_bytes, "allergens.xlsx")
    assert rev_x.status_code == 200, rev_x.text
    body_x = rev_x.json()
    assert body_x["valid"] is True
    assert body_x["rows"][0]["hsn_code"] == "09182736"
    assert body_x["rows"][0]["errors"] == []

    done_x = commit(api, headers, xlsx_bytes, body_x["digest"], "allergens.xlsx")
    assert done_x.status_code == 200, done_x.text
    assert done_x.json()["imported"] == 1

    saved = list(
        db.scalars(
            select(AllergenProduct)
            .where(AllergenProduct.name.in_([csv_name, xlsx_name]))
            .order_by(AllergenProduct.name)
        )
    )
    assert [(item.name, item.hsn_code) for item in saved] == [
        (csv_name, "09182736"),
        (xlsx_name, "09182736"),
    ]


def test_unpadded_hsn_gst_mismatch_and_overpadded_rejection(client):
    api, db, _ = client
    headers, _ = super_admin_headers(api, db)
    category, location = setup_references(api, headers)
    create_hsn(api, headers, "09182736", "13.11", "active")

    suffix = uuid.uuid4().hex[:8]
    # Resolved unpadded code with wrong GST is rejected; over-padded code is rejected
    csv_bytes = make_csv(category["name"], location["name"], [
        (f"Wrong GST {suffix}", "13.99", "9182736"),
        (f"Overpadded {suffix}", "13.11", "009182736"),
    ])
    rev = review(api, headers, csv_bytes, "mismatch.csv")
    assert rev.status_code == 200, rev.text
    body = rev.json()
    assert body["valid"] is False
    assert body["rows"][0]["hsn_code"] == "09182736"
    assert "HSN code and GST do not match the saved HSN mapping." in body["rows"][0]["errors"]
    assert body["rows"][1]["hsn_code"] == "009182736"
    assert "HSN code must match an active shared HSN mapping; obsolete file values are not trusted." in body["rows"][1]["errors"]


def test_unpadded_hsn_ambiguous_inactive_missing_and_precision_risk(client):
    api, db, _ = client
    headers, _ = super_admin_headers(api, db)
    category, location = setup_references(api, headers)
    create_hsn(api, headers, "09182736", "13.11", "active")
    create_hsn(api, headers, "009182736", "13.12", "active")
    create_hsn(api, headers, "501019", "13.13", "inactive")
    create_hsn(api, headers, "0501019", "13.14", "active")

    suffix = uuid.uuid4().hex[:8]
    csv_bytes = make_csv(category["name"], location["name"], [
        (f"Ambiguous {suffix}", "13.11", "9182736"),
        (f"Exact Inactive {suffix}", "13.13", "501019"),
        (f"Missing {suffix}", "13.11", "987654321"),
    ])
    rev = review(api, headers, csv_bytes, "edge-cases.csv")
    assert rev.status_code == 200, rev.text
    rows = rev.json()["rows"]
    assert rev.json()["valid"] is False

    # Ambiguous multiple-match error names both active codes and asks for full code as text
    assert rows[0]["hsn_code"] == "9182736"
    assert any(
        "09182736" in err and "009182736" in err and "text" in err.lower()
        for err in rows[0]["errors"]
    ), rows[0]["errors"]

    # Exact inactive match is rejected without falling back to active 0501019
    assert rows[1]["hsn_code"] == "501019"
    assert "HSN code must match an active shared HSN mapping; obsolete file values are not trusted." in rows[1]["errors"]

    # Genuinely missing code is rejected with existing message
    assert rows[2]["hsn_code"] == "987654321"
    assert "HSN code must match an active shared HSN mapping; obsolete file values are not trusted." in rows[2]["errors"]

    # 16-digit precision-risk numeric Excel cell remains rejected
    xlsx_bytes = make_numeric_hsn_xlsx(
        category["name"], location["name"], [(f"Precision Risk {suffix}", "13.11", 1234567890123456)]
    )
    rev_x = review(api, headers, xlsx_bytes, "precision.xlsx")
    assert rev_x.status_code == 200, rev_x.text
    assert rev_x.json()["valid"] is False
    assert any("Precision-risk numeric identifier" in err for err in rev_x.json()["rows"][0]["errors"])


def test_unpadded_hsn_commit_conflict_when_mapping_changes_after_review(client):
    api, db, _ = client
    headers, _ = super_admin_headers(api, db)
    category, location = setup_references(api, headers)
    create_hsn(api, headers, "09182736", "13.11", "active")

    suffix = uuid.uuid4().hex[:8]
    csv_bytes = make_csv(category["name"], location["name"], [(f"Conflict Row {suffix}", "13.11", "9182736")])
    rev = review(api, headers, csv_bytes, "conflict.csv")
    assert rev.status_code == 200 and rev.json()["valid"] is True
    digest = rev.json()["digest"]

    # Adding a second active padded mapping invalidates the prior review digest
    create_hsn(api, headers, "009182736", "13.12", "active")
    conflict = commit(api, headers, csv_bytes, digest, "conflict.csv")
    assert conflict.status_code == 409, conflict.text


def test_allergen_xlsx_sample_and_export_format_hsn_column_as_text(client):
    api, db, _ = client
    headers, _ = super_admin_headers(api, db)
    category, location = setup_references(api, headers)
    create_hsn(api, headers, "09182736", "13.11", "active")

    suffix = uuid.uuid4().hex[:8]
    product_name = f"Leading Zero Allergen {suffix}"
    created = api.post(
        BASE,
        headers=headers,
        json={
            "name": product_name,
            "category_id": category["id"],
            "storage_location_id": location["id"],
            "selling_price": None,
            "gst": "13.11",
            "hsn_code": "09182736",
            "concentration": "10 mg/mL",
            "threshold_limit": "5.00",
            "status": "active",
            "mix": True,
        },
    )
    assert created.status_code == 201, created.text

    sample_resp = api.get(
        BASE + "/sample",
        headers={**headers, "X-Download-Initiation": str(uuid.uuid4())},
        params={"format": "xlsx"},
    )
    assert sample_resp.status_code == 200, sample_resp.text
    sample_book = load_workbook(io.BytesIO(sample_resp.content))
    sample_sheet = sample_book.active
    assert sample_sheet["I1"].value == "HSN code"
    assert sample_sheet.column_dimensions["I"].number_format == "@"
    assert sample_sheet["I1"].number_format == "@"
    assert sample_sheet["I2"].number_format == "@"
    sample_book.close()

    export_resp = api.get(
        BASE + "/export",
        headers={**headers, "X-Download-Initiation": str(uuid.uuid4())},
        params={"query": product_name, "format": "xlsx"},
    )
    assert export_resp.status_code == 200, export_resp.text
    export_book = load_workbook(io.BytesIO(export_resp.content))
    export_sheet = export_book.active
    assert export_sheet["I1"].value == "HSN code"
    assert export_sheet.column_dimensions["I"].number_format == "@"
    assert export_sheet["I1"].number_format == "@"
    assert export_sheet["I2"].number_format == "@"
    assert export_sheet["I2"].value == "09182736"
    export_book.close()
