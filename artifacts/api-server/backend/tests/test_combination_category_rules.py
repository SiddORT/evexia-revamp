"""Category-level combination pricing rules, precedence, and retry compatibility."""
import uuid
from datetime import date
from decimal import Decimal
import pytest
from app.core.config import get_settings
from app.db.allergen_models import AllergenProduct
from app.db.location_models import StorageLocation
from app.db.product_category_models import ProductCategory
from app.services import combination_order_pricing as order_pricing
from app.services.pricing_rules import PricingRuleError
from app.services.purchase_received_crypto import ReceiptCrypto
from test_reporting import admin_headers
from test_sessions import client

BASE = "/api/v1/admin/pricing-rules/combinations"


def seed_category_with_allergens(db, actor_id, name, mix_count=0, nomix_count=0, storage=None):
    if storage is None:
        storage = StorageLocation(
            name=f"Vault {uuid.uuid4().hex[:6]}",
            address="123 Lab Road",
            status="active",
            created_by=actor_id,
            updated_by=actor_id,
        )
        db.add(storage)
        db.flush()
    category = ProductCategory(
        name=name,
        unit_price=Decimal("100.00"),
        status="active",
        created_by=actor_id,
        updated_by=actor_id,
    )
    db.add(category)
    db.flush()
    allergens = []
    for i in range(mix_count):
        row = AllergenProduct(
            name=f"{name} Mix {i:03d}",
            category_id=category.id,
            storage_location_id=storage.id,
            category_name=category.name,
            storage_location_name=storage.name,
            selling_price=Decimal("50.00"),
            gst=Decimal("5.00"),
            concentration="10 mg/mL",
            mix=True,
            status="active",
            created_by=actor_id,
            updated_by=actor_id,
        )
        db.add(row)
        allergens.append(row)
    for i in range(nomix_count):
        row = AllergenProduct(
            name=f"{name} NoMix {i:03d}",
            category_id=category.id,
            storage_location_id=storage.id,
            category_name=category.name,
            storage_location_name=storage.name,
            selling_price=Decimal("50.00"),
            gst=Decimal("5.00"),
            concentration="10 mg/mL",
            mix=False,
            status="active",
            created_by=actor_id,
            updated_by=actor_id,
        )
        db.add(row)
        allergens.append(row)
    db.flush()
    return category, allergens, storage


def order_item(allergen):
    return {
        "allergenId": str(allergen.id),
        "allergen": {"name": allergen.name},
        "groupingBasis": {"mix": allergen.mix, "categoryId": str(allergen.category_id)},
    }


def save_single_rule(api, headers, category_id, dosage, size, rate, effective_from="2026-01-01",
                     allergen_type="both", allergen_ids=None, category_rule=False, idempotency_key=None):
    gen_body = {
        "categoryId": str(category_id),
        "dosage": dosage,
        "size": size,
        "allergenType": allergen_type,
        "allergenIds": sorted(str(i) for i in allergen_ids) if allergen_ids is not None else None,
    }
    if category_rule:
        gen_body["categoryRule"] = True
    gen = api.post(f"{BASE}/generate", headers=headers, json=gen_body)
    assert gen.status_code == 200, gen.text
    page = gen.json()
    save_body = {
        **gen_body,
        "eligibilityVersion": page["eligibilityVersion"],
        "scopeVersion": page["scopeVersion"],
        "effectiveFrom": effective_from,
        "copyRate": rate,
        "edits": [],
        "idempotencyKey": str(idempotency_key or uuid.uuid4()),
    }
    res = api.post(f"{BASE}/save", headers=headers, json=save_body)
    assert res.status_code == 200, res.text
    return page, res.json()


def test_large_category_single_and_bulk_category_rules(client):
    api, db, _ = client
    headers, actor = admin_headers(api, db)
    food, _, storage = seed_category_with_allergens(db, actor.id, "Food", mix_count=50)
    pollens, _, _ = seed_category_with_allergens(db, actor.id, "Pollens", mix_count=30, storage=storage)
    db.commit()

    # Exact expansion on 50 Mix allergens still hits the 1,000-rule atomic limit for pairs and triples.
    for size in (2, 3):
        blocked = api.post(f"{BASE}/generate", headers=headers, json={
            "categoryId": str(food.id),
            "dosage": "PD",
            "size": size,
        })
        assert blocked.status_code == 422, blocked.text

    # Single-category categoryRule=True saves 1 rule for sizes 1, 2, 3 without hitting the limit.
    for size, rate in ((1, "100.00"), (2, "180.00"), (3, "250.00")):
        page, saved = save_single_rule(api, headers, food.id, "PD", size, rate, category_rule=True)
        assert page["scopeTotal"] == 1
        assert page["categories"][0]["categoryMapped"] is True
        assert page["categories"][0]["eligibleMembers"] == 0
        assert page["categories"][0]["ruleCount"] == 1
        assert page["scopeKeys"] == [f"category-rule-s{size}-both"]
        assert len(saved["saved"]) == 1
        assert saved["saved"][0]["memberKey"] == f"category-rule-s{size}-both"
        assert saved["saved"][0]["memberIds"] == []
        assert saved["saved"][0]["ruleSize"] == size
        assert saved["saved"][0]["totalMrp"] == rate

    # Bulk multi-category and multi-dosage categoryRule=True saves 1 rule per (category, dosage) pair.
    cat_ids = sorted([str(food.id), str(pollens.id)])
    dosages = sorted(["PD", "DD", "B1"])
    bulk_gen = api.post(f"{BASE}/bulk-generate", headers=headers, json={
        "categoryScope": "selected",
        "categoryIds": cat_ids,
        "dosages": dosages,
        "size": 2,
        "allergenType": "both",
        "categoryRule": True,
    })
    assert bulk_gen.status_code == 200, bulk_gen.text
    bulk_page = bulk_gen.json()
    assert bulk_page["scopeTotal"] == 6
    assert len(bulk_page["categories"]) == 2
    assert all(c["categoryMapped"] is True and c["eligibleMembers"] == 0 and c["ruleCount"] == 3 for c in bulk_page["categories"])

    bulk_save = api.post(f"{BASE}/bulk-save", headers=headers, json={
        "categoryScope": "selected",
        "categoryIds": cat_ids,
        "dosages": dosages,
        "size": 2,
        "allergenType": "both",
        "categoryRule": True,
        "eligibilityVersion": bulk_page["eligibilityVersion"],
        "scopeVersion": bulk_page["scopeVersion"],
        "effectiveFrom": "2026-02-01",
        "copyRate": "195.00",
        "edits": [],
        "idempotencyKey": str(uuid.uuid4()),
    })
    assert bulk_save.status_code == 200, bulk_save.text
    saved_rows = bulk_save.json()["saved"]
    assert len(saved_rows) == 6
    assert {(r["categoryId"], r["dosage"], r["memberKey"]) for r in saved_rows} == {
        (cid, d, "category-rule-s2-both") for cid in cat_ids for d in dosages
    }
    # Food/PD s2 was already version 1, so bulk save creates version 2; others are version 1.
    versions = {(r["categoryId"], r["dosage"]): r["version"] for r in saved_rows}
    assert versions[(str(food.id), "PD")] == 2
    assert versions[(str(pollens.id), "PD")] == 1

    # Saved listing, group details, status toggle (deactivate + reactivate), and edit work on large category rules.
    details = api.get(f"{BASE}/groups/{food.id}/PD", headers=headers)
    assert details.status_code == 200, details.text
    items_by_key = {item["latest"]["memberKey"]: item for item in details.json()["items"]}
    s2_rule = items_by_key["category-rule-s2-both"]
    assert s2_rule["status"] == "active"
    assert s2_rule["latest"]["totalMrp"] == "195.00"

    deact = api.post(f"{BASE}/rules/{s2_rule['latest']['id']}/status", headers=headers, json={
        "status": "inactive",
        "expectedVersion": s2_rule["statusVersion"],
        "idempotencyKey": str(uuid.uuid4()),
    })
    assert deact.status_code == 200, deact.text
    assert deact.json()["rule"]["status"] == "inactive"

    react = api.post(f"{BASE}/rules/{s2_rule['latest']['id']}/status", headers=headers, json={
        "status": "active",
        "expectedVersion": deact.json()["rule"]["statusVersion"],
        "idempotencyKey": str(uuid.uuid4()),
    })
    assert react.status_code == 200, react.text
    assert react.json()["rule"]["status"] == "active"

    # Edit existing category rule via single generate/save with categoryRule=True and edits payload.
    edit_gen = api.post(f"{BASE}/generate", headers=headers, json={
        "categoryId": str(food.id),
        "dosage": "PD",
        "size": 2,
        "allergenType": "both",
        "categoryRule": True,
    }).json()
    edit_save = api.post(f"{BASE}/save", headers=headers, json={
        "categoryId": str(food.id),
        "dosage": "PD",
        "size": 2,
        "allergenType": "both",
        "categoryRule": True,
        "eligibilityVersion": edit_gen["eligibilityVersion"],
        "scopeVersion": edit_gen["scopeVersion"],
        "effectiveFrom": "2026-03-01",
        "copyRate": None,
        "edits": [{"memberIds": [], "memberKey": "category-rule-s2-both", "totalMrp": "210.00"}],
        "idempotencyKey": str(uuid.uuid4()),
    })
    assert edit_save.status_code == 200, edit_save.text
    assert edit_save.json()["saved"][0]["version"] == 3
    assert edit_save.json()["saved"][0]["totalMrp"] == "210.00"


def test_order_pricing_resolution_precedence(client):
    api, db, _ = client
    headers, actor = admin_headers(api, db)
    food, allergens, _ = seed_category_with_allergens(db, actor.id, "Food Precedence", mix_count=3, nomix_count=1)
    a, b, c, nomix = allergens
    db.commit()
    crypto = ReceiptCrypto(get_settings())
    eff = date(2026, 5, 1)

    # 1. Save individual 1-allergen rules for A (100), B (150), C (200).
    save_single_rule(api, headers, food.id, "PD", 1, "100.00", allergen_ids=[a.id])
    save_single_rule(api, headers, food.id, "PD", 1, "150.00", allergen_ids=[b.id])
    save_single_rule(api, headers, food.id, "PD", 1, "200.00", allergen_ids=[c.id])

    # Without 2-allergen exact or category rule, pair resolves to individual_sum (100 + 150 = 250).
    ab_items = [order_item(a), order_item(b)]
    ac_items = [order_item(a), order_item(c)]
    abc_items = [order_item(a), order_item(b), order_item(c)]
    quote = order_pricing.applicable(db, crypto, food.id, "PD", ab_items, eff)
    assert quote["kind"] == "individual_sum"
    assert quote["totalMrp"] == "250.00"
    order_pricing.validate_quote(quote, str(food.id), "PD", sorted([str(a.id), str(b.id)]), eff, items=ab_items)

    # 2. Save future-dated 2-allergen category rule (effective 2026-06-01): on 2026-05-01, falls through to individual_sum.
    save_single_rule(api, headers, food.id, "PD", 2, "215.00", effective_from="2026-06-01", category_rule=True)
    quote_before = order_pricing.applicable(db, crypto, food.id, "PD", ab_items, eff)
    assert quote_before["kind"] == "individual_sum"
    assert quote_before["totalMrp"] == "250.00"

    # On 2026-06-01, active 2-allergen category rule takes precedence over individual_sum!
    eff_june = date(2026, 6, 1)
    quote_cat = order_pricing.applicable(db, crypto, food.id, "PD", ab_items, eff_june)
    assert quote_cat["memberKey"] == "category-rule-s2-both"
    assert quote_cat["totalMrp"] == "215.00"
    order_pricing.validate_quote(quote_cat, str(food.id), "PD", sorted([str(a.id), str(b.id)]), eff_june, items=ab_items)

    # 3. Save exact 2-allergen rule for A + B = 190.00: overrides category rule for A+B, while A+C still uses category rule.
    save_single_rule(api, headers, food.id, "PD", 2, "190.00", effective_from="2026-06-01", allergen_ids=[a.id, b.id])
    quote_exact = order_pricing.applicable(db, crypto, food.id, "PD", ab_items, eff_june)
    assert quote_exact["memberKey"] == ",".join(sorted([str(a.id), str(b.id)]))
    assert quote_exact["totalMrp"] == "190.00"
    quote_ac = order_pricing.applicable(db, crypto, food.id, "PD", ac_items, eff_june)
    assert quote_ac["memberKey"] == "category-rule-s2-both"
    assert quote_ac["totalMrp"] == "215.00"

    # 4. 3-allergen precedence: individual_sum (450) -> category rule (380) -> exact triple (350).
    quote_3_sum = order_pricing.applicable(db, crypto, food.id, "PD", abc_items, eff_june)
    assert quote_3_sum["kind"] == "individual_sum"
    assert quote_3_sum["totalMrp"] == "450.00"

    save_single_rule(api, headers, food.id, "PD", 3, "380.00", effective_from="2026-06-01", category_rule=True)
    quote_3_cat = order_pricing.applicable(db, crypto, food.id, "PD", abc_items, eff_june)
    assert quote_3_cat["memberKey"] == "category-rule-s3-both"
    assert quote_3_cat["totalMrp"] == "380.00"
    order_pricing.validate_quote(quote_3_cat, str(food.id), "PD", sorted([str(a.id), str(b.id), str(c.id)]), eff_june, items=abc_items)

    save_single_rule(api, headers, food.id, "PD", 3, "350.00", effective_from="2026-06-01", allergen_ids=[a.id, b.id, c.id])
    quote_3_exact = order_pricing.applicable(db, crypto, food.id, "PD", abc_items, eff_june)
    assert quote_3_exact["memberKey"] == ",".join(sorted([str(a.id), str(b.id), str(c.id)]))
    assert quote_3_exact["totalMrp"] == "350.00"

    # 5. Size-1 behavior preserved: exact > mix/no-mix category rule > both category rule.
    nomix_items = [order_item(nomix)]
    save_single_rule(api, headers, food.id, "PD", 1, "80.00", effective_from="2026-06-01", allergen_type="both", category_rule=True)
    q1_both = order_pricing.applicable(db, crypto, food.id, "PD", nomix_items, eff_june)
    assert q1_both["memberKey"] == "category-rule-s1-both"
    assert q1_both["totalMrp"] == "80.00"

    save_single_rule(api, headers, food.id, "PD", 1, "75.00", effective_from="2026-06-01", allergen_type="no-mix", category_rule=True)
    q1_nomix = order_pricing.applicable(db, crypto, food.id, "PD", nomix_items, eff_june)
    assert q1_nomix["memberKey"] == "category-rule-s1-no-mix"
    assert q1_nomix["totalMrp"] == "75.00"
    order_pricing.validate_quote(q1_nomix, str(food.id), "PD", [str(nomix.id)], eff_june, items=nomix_items)

    # 6. Inactive category rule fails closed instead of falling back to individual_sum.
    details = api.get(f"{BASE}/groups/{food.id}/PD", headers=headers).json()["items"]
    s2_cat = next(i for i in details if i["latest"]["memberKey"] == "category-rule-s2-both")
    assert api.post(f"{BASE}/rules/{s2_cat['latest']['id']}/status", headers=headers, json={
        "status": "inactive",
        "expectedVersion": s2_cat["statusVersion"],
        "idempotencyKey": str(uuid.uuid4()),
    }).status_code == 200
    with pytest.raises(PricingRuleError) as exc:
        order_pricing.applicable(db, crypto, food.id, "PD", ac_items, eff_june)
    assert exc.value.code == "combination_inactive"


def test_unchanged_request_retry_compatibility(client):
    api, db, _ = client
    headers, actor = admin_headers(api, db)
    cat_a, _, storage = seed_category_with_allergens(db, actor.id, "Retry Cat A", mix_count=2)
    cat_b, _, _ = seed_category_with_allergens(db, actor.id, "Retry Cat B", mix_count=2, storage=storage)
    db.commit()

    cat_ids = sorted([str(cat_a.id), str(cat_b.id)])
    dosages = sorted(["PD", "DD"])
    gen = api.post(f"{BASE}/bulk-generate", headers=headers, json={
        "categoryScope": "selected",
        "categoryIds": cat_ids,
        "dosages": dosages,
        "size": 2,
        "allergenType": "both",
    })
    assert gen.status_code == 200, gen.text
    page = gen.json()

    key = str(uuid.uuid4())
    base_payload = {
        "categoryScope": "selected",
        "categoryIds": cat_ids,
        "dosages": dosages,
        "size": 2,
        "allergenType": "both",
        "eligibilityVersion": page["eligibilityVersion"],
        "scopeVersion": page["scopeVersion"],
        "effectiveFrom": "2026-04-01",
        "copyRate": "120.00",
        "edits": [],
        "idempotencyKey": key,
    }
    first = api.post(f"{BASE}/bulk-save", headers=headers, json=base_payload)
    assert first.status_code == 200, first.text

    # Retry with explicit categoryRule=False matches the canonical payload of omitted categoryRule.
    retry_false = api.post(f"{BASE}/bulk-save", headers=headers, json={**base_payload, "categoryRule": False})
    assert retry_false.status_code == 200, retry_false.text
    assert retry_false.json() == first.json()

    # Retry with categoryRule=True on the same idempotencyKey must conflict.
    retry_true = api.post(f"{BASE}/bulk-save", headers=headers, json={**base_payload, "categoryRule": True})
    assert retry_true.status_code == 409, retry_true.text
