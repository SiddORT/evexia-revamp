"""Focused tests for Manual Adjustment and Manual Consumption audited edits."""
import uuid
from decimal import Decimal
import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError

from app.core.master_catalogue import ASSIGNABLE_ACTIONS
from app.db.inventory_models import (
    InventoryAdjustmentRevision,
    InventoryBalance,
    InventoryLot,
    InventoryManualConsumptionRevision,
)
from app.db.role_models import CustomRole
from test_sessions import client, login, PASSWORD as USER_PASSWORD
from test_allergens import add as add_allergen, references
from test_staff import seed_designation
from staff_number_fixture import seed_staff, PASSWORD
from app.core.security import hash_password
from app.db.models import User

STOCK = "/api/v1/admin/inventory"


def _login_staff(api, db, admin_id, designation, name, permissions, slug):
    role = CustomRole(
        id=uuid.uuid4(),
        name=name,
        permissions=permissions,
        created_by=admin_id,
        updated_by=admin_id,
    )
    db.add(role)
    db.commit()
    seed_staff(db, admin_id, designation, role.id, slug, label=f"EVX-{slug[:4].upper()}", code=f"CODE-{slug}")
    res = api.post(
        "/api/v1/auth/login",
        headers={"Origin": "http://testserver"},
        json=dict(identifier=f"staff-{slug}@example.com", password=PASSWORD),
    )
    assert res.status_code == 200, res.text
    return {"Authorization": "Bearer " + res.json()["access_token"]}


def _create_adjustment(api, headers, body):
    rev = api.post(STOCK + "/adjustments/preview", headers=headers, json=body)
    assert rev.status_code == 200, rev.text
    token = rev.json()["reviewToken"]
    res = api.post(
        STOCK + "/adjustments",
        headers=headers,
        json={**body, "reviewToken": token, "idempotencyKey": str(uuid.uuid4())},
    )
    assert res.status_code == 201, res.text
    return res.json()


def _edit_adjustment(api, headers, record_id, body):
    rev = api.post(f"{STOCK}/adjustments/{record_id}/edit/preview", headers=headers, json=body)
    assert rev.status_code == 200, rev.text
    token = rev.json()["reviewToken"]
    res = api.post(
        f"{STOCK}/adjustments/{record_id}/edit",
        headers=headers,
        json={**body, "reviewToken": token, "idempotencyKey": str(uuid.uuid4())},
    )
    assert res.status_code == 200, res.text
    return res.json()


def test_assignable_permissions_and_boundaries(client):
    assert "stock_status.adjustment_edit" in ASSIGNABLE_ACTIONS
    assert "stock_status.consumption_edit" in ASSIGNABLE_ACTIONS

    api, db, settings = client
    admin = db.scalar(select(User).where(User.system_role == "super_admin"))
    assert admin is not None
    admin.password_hash = hash_password(USER_PASSWORD)
    admin.is_active = True
    db.commit()
    res_login = login(api, admin.email)
    assert res_login.status_code == 200, res_login.text
    admin_headers = {"Authorization": "Bearer " + res_login.json()["access_token"]}
    cat, loc = references(api, admin_headers)
    from app.db.hsn_models import HsnMapping
    hsn = db.scalar(select(HsnMapping).where(HsnMapping.status == "active").limit(1))
    if not hsn:
        hsn = HsnMapping(
            id=uuid.uuid4(), code="30029090", gst=Decimal("12.00"), status="active",
            version=1, created_by=admin.id, updated_by=admin.id,
        )
        db.add(hsn)
        db.commit()
    allergen = add_allergen(
        api, admin_headers, cat, loc,
        name="Birch Pollen", threshold_limit="5.00", hsn_code=hsn.code, gst=str(hsn.gst),
    )
    designation = seed_designation(db, admin.id)

    # Create an Add adjustment as Super Admin
    adj = _create_adjustment(
        api,
        admin_headers,
        dict(
            productId=allergen["id"],
            direction="add",
            quantity="10.00",
            reason="Initial count",
            locationId=loc["id"],
            lotId=None,
            batchNo="B-100",
            expiryDate="2028-12-31",
            correctionOf=None,
        ),
    )
    assert adj["version"] == 1

    # Staff with ONLY stock_status.adjustment_edit
    adj_editor = _login_staff(
        api, db, admin.id, designation, "Adjustment Editor Only",
        ["stock_status.adjustment_edit"], "adj1",
    )
    # Can view list, filter options, detail, choices
    assert api.get(STOCK + "/adjustments", headers=adj_editor).status_code == 200
    assert api.get(STOCK + "/adjustments/filter-options", headers=adj_editor).status_code == 200
    assert api.get(f"{STOCK}/adjustments/{adj['id']}", headers=adj_editor).status_code == 200
    assert api.get(f"{STOCK}/stock/{allergen['id']}/adjustment-choices", headers=adj_editor).status_code == 200
    # Cannot create, export, sample, or import
    assert api.post(STOCK + "/adjustments/preview", headers=adj_editor, json=dict(
        productId=allergen["id"], direction="add", quantity="1.00", reason="No access",
        locationId=loc["id"], lotId=None, batchNo=None, expiryDate=None, correctionOf=None,
    )).status_code == 403
    assert api.get(STOCK + "/adjustments/export", headers=adj_editor).status_code == 403
    assert api.get(STOCK + "/adjustments/sample", headers=adj_editor).status_code == 403

    # Staff WITHOUT adjustment_edit cannot list or edit
    no_edit = _login_staff(
        api, db, admin.id, designation, "Stock Viewer Only",
        ["stock_status.view", "stock_status.consumption"], "noed",
    )
    assert api.get(STOCK + "/adjustments", headers=no_edit).status_code == 403
    assert api.post(
        f"{STOCK}/adjustments/{adj['id']}/edit/preview",
        headers=no_edit,
        json=dict(
            productId=allergen["id"], direction="add", quantity="12.00", reason="Denied edit",
            locationId=loc["id"], lotId=None, batchNo="B-100", expiryDate="2028-12-31",
            correctionOf=None, expectedVersion=1,
        ),
    ).status_code == 403

    # Staff with adjustment_edit CAN edit the unused Add adjustment
    edited = _edit_adjustment(
        api,
        adj_editor,
        adj["id"],
        dict(
            productId=allergen["id"],
            direction="add",
            quantity="12.50",
            reason="Corrected physical count",
            locationId=loc["id"],
            lotId=None,
            batchNo="B-100-REV2",
            expiryDate="2028-12-31",
            correctionOf=None,
            expectedVersion=1,
        ),
    )
    assert edited["version"] == 2
    assert edited["quantity"] == "12.50"
    assert edited["batchNo"] == "B-100-REV2"
    assert edited["updatedBy"] is not None

    # Stale expectedVersion rejected with 409
    stale = api.post(
        f"{STOCK}/adjustments/{adj['id']}/edit/preview",
        headers=adj_editor,
        json=dict(
            productId=allergen["id"], direction="add", quantity="15.00", reason="Stale attempt",
            locationId=loc["id"], lotId=None, batchNo="B-100", expiryDate="2028-12-31",
            correctionOf=None, expectedVersion=1,
        ),
    )
    assert stale.status_code == 409

    # Stock balance reflects 12.50 (old lot reversed to 0, new rev-2 lot has 12.50)
    lots = list(db.scalars(select(InventoryLot).where(InventoryLot.adjustment_id == uuid.UUID(adj["id"])).order_by(InventoryLot.adjustment_revision)))
    assert len(lots) == 2
    assert lots[0].adjustment_revision == 1
    assert lots[1].adjustment_revision == 2
    bal_v1 = db.scalar(select(InventoryBalance.quantity).where(InventoryBalance.lot_id == lots[0].id))
    bal_v2 = db.scalar(select(InventoryBalance.quantity).where(InventoryBalance.lot_id == lots[1].id))
    assert bal_v1 == Decimal("0.00")
    assert bal_v2 == Decimal("12.50")

    # Ledger shows original, reversal, and revision 2
    ledger = api.get(f"{STOCK}/stock/{allergen['id']}/ledger", headers=admin_headers)
    assert ledger.status_code == 200, ledger.text
    refs = [entry["reference"] for entry in ledger.json()["items"]]
    assert any("revision 2 · reversal" in r for r in refs), refs
    assert any(r.endswith("revision 2") for r in refs), refs

    # Create a manual consumption on the rev-2 lot (now it has downstream usage!)
    mc_res = api.post(
        STOCK + "/consumption/manual",
        headers=no_edit,  # has stock_status.consumption
        json=dict(
            allergenId=allergen["id"],
            lotId=str(lots[1].id),
            locationId=loc["id"],
            quantity="3.00",
            orderId=None,
            suborder=None,
            reason="Bench test consumption",
        ),
    )
    assert mc_res.status_code == 201, mc_res.text
    mc = mc_res.json()
    assert mc["version"] == 1
    mc_uuid = mc["id"].removeprefix("manual:")

    # Now editing the Add adjustment MUST be blocked with 409 because its lot has downstream usage
    blocked = api.post(
        f"{STOCK}/adjustments/{adj['id']}/edit/preview",
        headers=adj_editor,
        json=dict(
            productId=allergen["id"], direction="add", quantity="20.00", reason="Should fail",
            locationId=loc["id"], lotId=None, batchNo="B-100-REV3", expiryDate="2028-12-31",
            correctionOf=None, expectedVersion=2,
        ),
    )
    assert blocked.status_code == 409
    assert blocked.json()["error"]["code"] == "adjustment_lot_used"

    # Staff with ONLY stock_status.consumption CANNOT edit manual consumption
    denied_mc = api.post(
        f"{STOCK}/consumption/manual/{mc_uuid}/edit",
        headers=no_edit,
        json=dict(
            allergenId=allergen["id"],
            lotId=str(lots[1].id),
            locationId=loc["id"],
            quantity="4.00",
            orderId=None,
            suborder=None,
            reason="Unauthorized edit",
            expectedVersion=1,
        ),
    )
    assert denied_mc.status_code == 403

    # Staff with stock_status.consumption_edit CAN edit manual consumption
    mc_editor = _login_staff(
        api, db, admin.id, designation, "Consumption Editor",
        ["stock_status.consumption_edit"], "mce1",
    )
    # Increase quantity to 11.00 (current balance is 9.50, restored balance is 12.50 -> allowed!)
    mc_edited_res = api.post(
        f"{STOCK}/consumption/manual/{mc_uuid}/edit",
        headers=mc_editor,
        json=dict(
            allergenId=allergen["id"],
            lotId=str(lots[1].id),
            locationId=loc["id"],
            quantity="11.00",
            orderId=None,
            suborder=None,
            reason="Updated bench test consumption",
            expectedVersion=1,
        ),
    )
    assert mc_edited_res.status_code == 200, mc_edited_res.text
    mc_edited = mc_edited_res.json()
    assert mc_edited["version"] == 2
    assert mc_edited["quantity"] == "11.00"
    assert mc_edited["before"] == "12.50"
    assert mc_edited["after"] == "1.50"

    # Verify balance on lot v2 is now 1.50
    db.expire_all()
    bal_after_mc = db.scalar(select(InventoryBalance.quantity).where(InventoryBalance.lot_id == lots[1].id))
    assert bal_after_mc == Decimal("1.50")

    # Verify consumption listing shows the revised manual row
    cons_list = api.get(STOCK + "/consumption", headers=mc_editor, params={"allergen_id": allergen["id"]})
    assert cons_list.status_code == 200, cons_list.text
    items = cons_list.json()["items"]
    assert len(items) == 1
    assert items[0]["quantity"] == "11.00"
    assert items[0]["reason"] == "Updated bench test consumption"
    assert items[0]["version"] == 2

    # Verify stale expectedVersion on manual consumption edit fails with 409
    stale_mc = api.post(
        f"{STOCK}/consumption/manual/{mc_uuid}/edit",
        headers=mc_editor,
        json=dict(
            allergenId=allergen["id"],
            lotId=str(lots[1].id),
            locationId=loc["id"],
            quantity="2.00",
            orderId=None,
            suborder=None,
            reason="Stale mc edit",
            expectedVersion=1,
        ),
    )
    assert stale_mc.status_code == 409

    # Test editing a Reduce adjustment (restored balance allows increasing reduction)
    red = _create_adjustment(
        api,
        admin_headers,
        dict(
            productId=allergen["id"],
            direction="reduce",
            quantity="1.00",
            reason="Spill write-off",
            locationId=loc["id"],
            lotId=str(lots[1].id),
            batchNo=None,
            expiryDate=None,
            correctionOf=None,
        ),
    )
    # Balance is now 0.50; editing reduce from 1.00 to 1.25 uses restored balance (1.50) -> after 0.25
    red_edited = _edit_adjustment(
        api,
        adj_editor,
        red["id"],
        dict(
            productId=allergen["id"],
            direction="reduce",
            quantity="1.25",
            reason="Exact spill write-off",
            locationId=loc["id"],
            lotId=str(lots[1].id),
            batchNo=None,
            expiryDate=None,
            correctionOf=None,
            expectedVersion=1,
        ),
    )
    assert red_edited["version"] == 2
    assert red_edited["before"] == "1.50"
    assert red_edited["after"] == "0.25"

    db.expire_all()
    assert db.scalar(select(InventoryBalance.quantity).where(InventoryBalance.lot_id == lots[1].id)) == Decimal("0.25")

    # Verify revision tables are immutable at the PostgreSQL trigger level
    with pytest.raises(DBAPIError):
        db.execute(text("DELETE FROM inventory_adjustment_revisions"))
    db.rollback()
    with pytest.raises(DBAPIError):
        db.execute(text("DELETE FROM inventory_manual_consumption_revisions"))
    db.rollback()
