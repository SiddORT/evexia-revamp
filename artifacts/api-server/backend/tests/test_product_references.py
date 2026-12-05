"""Product member choices, using only the disposable API fixture."""
import uuid
import pytest
from sqlalchemy import select, text
from app.core.security import utcnow
from app.db.allergen_models import AllergenProduct
from app.services import inventory
from test_sessions import client
from test_reporting import admin_headers
from test_allergens import references, add
from test_concurrent_staff_sessions import setup
from test_zone_permissions import staff_login, bearer

BASE = "/api/v1/admin/products"


def seed(api, db, count=3):
    headers, actor = admin_headers(api, db)
    c, l = references(api, headers)
    source = AllergenProduct(id=uuid.uuid4(), code="ALG-9000", name="Choice 0000",
        category_id=uuid.UUID(c["id"]), storage_location_id=uuid.UUID(l["id"]),
        category_name=c["name"], storage_location_name=l["name"], selling_price=None,
        gst="12", hsn_code=None, concentration="10 mg/mL", threshold_limit="0",
        status="active", mix=False, version=1, created_by=actor.id, updated_by=actor.id)
    db.add(source)
    db.flush()
    first = {"id": str(source.id)}
    fields = {col.name: getattr(source, col.name) for col in AllergenProduct.__table__.columns
              if col.name not in {"id", "code", "name"}}
    for index in range(1, count):
        db.add(AllergenProduct(**fields, id=uuid.uuid4(), code=f"ALG-{index+10000}",
                               name=f"Choice {index:04}"))
    db.commit()
    return headers, actor, first


def test_reference_catalogue_exceeds_inventory_scan_limit_and_pages(client):
    api, db, _ = client
    headers, _, first = seed(api, db, inventory.LIMIT + 3)
    rows = list(db.scalars(select(AllergenProduct).order_by(AllergenProduct.name)))
    rows[1].status = "inactive"
    rows[2].deleted_at, rows[2].deleted_by = utcnow(), rows[2].created_by
    rows[3].name = "Literal %_\\ choice"
    db.commit()
    page = api.get(BASE + "/references", headers=headers, params={"limit": 50}).json()
    assert page["filtered"] == inventory.LIMIT + 1
    assert len(page["items"]) == 50
    later = api.get(BASE + "/references", headers=headers, params={"offset": 50, "limit": 50}).json()
    assert len(later["items"]) == 50
    assert not ({x["id"] for x in page["items"]} & {x["id"] for x in later["items"]})
    found = api.get(BASE + "/references", headers=headers, params={"query": "choice 2002"}).json()
    assert found["filtered"] == 1 and found["items"][0]["name"].startswith("Choice 2002 · ")
    assert api.get(BASE + "/references", headers=headers, params={"query": "%_\\"}).json()["filtered"] == 1
    assert api.get(BASE + "/references", headers=headers, params={"query": "no such reagent"}).json()["items"] == []
    assert api.get(BASE + "/references", headers=headers, params={"limit": 101}).status_code == 422
    assert api.get(BASE + "/references").status_code == 401
    assert first["id"] in {x["id"] for x in page["items"]}


def test_reference_permissions_and_explicit_storage_failures(client, monkeypatch):
    api, db, _ = client
    headers, _, _ = seed(api, db)
    _, _, _, staff, password = setup(api, db, ["product.add"])
    staff_headers = bearer(staff_login(api, staff, password))
    assert api.get(BASE + "/references", headers=staff_headers).status_code == 200
    # Inventory readiness remains mandatory, even though the catalogue is paged.
    def unavailable(_):
        raise inventory.PRError("Synthetic readiness failure", 503, "quantity_precision_unavailable")
    with monkeypatch.context() as m:
        m.setattr(inventory, "lock", unavailable)
        failed = api.get(BASE + "/references", headers=headers)
        assert failed.status_code == 503 and "items" not in failed.json()
    assert api.get(BASE + "/references", headers=headers).status_code == 200
    # A real SQL failure is explicit too; never an empty-success fallback.
    db.execute(text("ALTER TABLE allergen_products RENAME TO hidden_allergen_products"))
    failed = api.get(BASE + "/references", headers=headers)
    assert failed.status_code == 503 and failed.json()["error"]["code"] == "inventory_unavailable"


def test_reference_ungranted_staff_is_denied(client):
    api, db, _ = client
    _, _, _, staff, password = setup(api, db, [])
    assert api.get(BASE + "/references", headers=bearer(staff_login(api, staff, password))).status_code == 403


def test_reference_recipe_identity_validation_and_edit_retention(client):
    api, db, _ = client
    headers, _, first = seed(api, db)
    choices = api.get(BASE + "/references", headers=headers).json()["items"]
    body = dict(name="Synthetic recipe", mrp="10", sellingPrice="5", status="active",
                idempotencyKey=str(uuid.uuid4()),
                members=[dict(allergenId=row["id"], quantity="0.25") for row in choices[:2]])
    created = api.post(BASE, headers=headers, json=body)
    assert created.status_code == 201, created.text
    assert {m["allergenId"] for m in created.json()["members"]} == {m["allergenId"] for m in body["members"]}
    assert api.post(BASE, headers=headers, json=body).json() == created.json()
    for members in [body["members"][:1], [body["members"][0]] * 2,
                    [{**m, "quantity": "0"} for m in body["members"]]]:
        assert api.post(BASE, headers=headers, json={**body, "idempotencyKey": str(uuid.uuid4()), "members": members}).status_code == 422
    db.get(AllergenProduct, uuid.UUID(first["id"])).status = "inactive"
    db.commit()
    assert first["id"] not in {x["id"] for x in api.get(BASE + "/references", headers=headers).json()["items"]}
    saved = api.get(BASE + "/" + created.json()["id"], headers=headers).json()
    assert any(m["allergenId"] == first["id"] for m in saved["members"])
    edit = api.put(BASE + "/" + saved["id"], headers=headers,
                  json={**body, "idempotencyKey": str(uuid.uuid4()), "expected_version": saved["version"]})
    assert edit.status_code == 200, edit.text
