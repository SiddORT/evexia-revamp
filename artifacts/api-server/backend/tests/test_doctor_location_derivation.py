"""Focused tests for deriving Doctor location from a single-location mapped MR."""
import csv
import io
import uuid
from pydantic import SecretStr
from sqlalchemy import select
from datetime import datetime, timezone
from app.core.security import hash_password
from app.db.doctor_models import DoctorDirectory
from app.db.models import User
from app.db.mr_models import MRDirectory, MRZoneAssignment
from app.services import doctor_transfer, territories
from app.bootstrap import bootstrap_super_admin
from test_sessions import PASSWORD, client, login  # noqa: F401
from test_mrs import fields as mr_fields, add as add_mr, seed_designation
from test_doctors import BASE, fields as doctor_fields, review, commit


def _setup(api, db, area_names=("North Area", "South Area")):
    suffix = uuid.uuid4().hex[:8]
    result = bootstrap_super_admin(db, SecretStr(PASSWORD))
    user = db.get(User, result.user_id)
    user.password_hash = hash_password(PASSWORD)
    db.commit()
    resp = login(api, user.email)
    assert resp.status_code == 200, resp.text
    headers = {"Authorization": f"Bearer {resp.json()['access_token']}"}
    seed_designation(db, user.id)
    zone_name = f"Derive Zone {suffix}"
    zone = api.post("/api/v1/admin/zones", headers=headers,
                    json=dict(name=zone_name, status="active"))
    assert zone.status_code == 201, zone.text
    zone_id = zone.json()["id"]
    hq_name = f"Derive HQ {suffix}"
    hq = api.post("/api/v1/admin/headquarters", headers=headers,
                  json=dict(name=hq_name, zone_id=zone_id, status="active",
                            areas=[dict(name=name) for name in area_names]))
    assert hq.status_code == 201, hq.text
    hq_body = hq.json()
    return headers, user, hq_body["id"], hq_name, zone_id, zone_name, hq_body["areas"], suffix


def _simple_csv(rows):
    stream = io.StringIO()
    writer = csv.writer(stream)
    writer.writerow(doctor_transfer.SIMPLE_HEADERS)
    for row in rows:
        writer.writerow([row.get(key, "") for key, _ in doctor_transfer.SIMPLE_COLUMNS])
    return stream.getvalue().encode()


def _base_simple_row(mr_ref, reg_no, name="Dr. Derived"):
    return dict(
        name=name, phone="9876543210", dialCode="+91", dialCountry="IN",
        alternatePhone="", email="", dateOfJoining="2025-01-10",
        registrationNumber=reg_no, qualification="MBBS", clinicName="City Clinic",
        mrId=mr_ref, zoneName="", hqName="", areaName="",
        invoiceType="normal", gstNumber="", drugLicenceNumber="",
        orderDiscount="0.00", daysLimit="0", paymentLimit="0.00",
        status="active", verification="verified",
        addressLine1="12 Clinic Road", addressLine2="", landmark="",
        pincode="110001", country="India", state="Delhi", city="Delhi", website="",
    )


def _make_mr(api, headers, hq_id, zone_id, code, email, phone, **territory):
    body = mr_fields(hq_id, zone_id, code=code, username=f"u_{code.lower().replace('-', '_')}")
    body.update(email=email, phone=phone, **territory)
    return add_mr(api, headers, body)["record"]


def test_single_location_helper_and_mr_choices(client):
    api, db, _ = client
    headers, _actor, hq_id, hq_name, zone_id, zone_name, areas, s = _setup(api, db, ("North Area", "South Area"))
    actor_id = _actor.id
    hq_uuid = uuid.UUID(hq_id)
    zone_uuid = uuid.UUID(zone_id)
    area1, area2 = areas[0], areas[1]

    mr_single = _make_mr(api, headers, hq_id, zone_id, f"MR-S-{s}", f"single.{s}@example.com", "9111111111",
                         coverageScope="area", hqIds=[hq_id], areaIds=[area1["id"]])
    mr_multi = _make_mr(api, headers, hq_id, zone_id, f"MR-M-{s}", f"multi.{s}@example.com", "9111111112",
                        coverageScope="area", hqIds=[hq_id], areaIds=[area1["id"], area2["id"]])
    mr_hq = _make_mr(api, headers, hq_id, zone_id, f"MR-H-{s}", f"hq.{s}@example.com", "9111111113",
                     coverageScope="hq", hqIds=[hq_id], areaIds=[])
    mr_zone = _make_mr(api, headers, None, zone_id, f"MR-Z-{s}", f"zone.{s}@example.com", "9111111114",
                       coverageScope="zone", hqIds=[], areaIds=[])
    mr_legacy = _make_mr(api, headers, hq_id, zone_id, f"MR-L-{s}", f"legacy.{s}@example.com", "9111111115",
                         coverageScope="hq", hqIds=[hq_id], areaIds=[])
    legacy_row = db.get(MRDirectory, uuid.UUID(mr_legacy["id"]))
    legacy_row.coverageScope = None
    legacy_row.hqIds = []
    legacy_row.areaIds = []
    db.commit()

    # Helper checks
    assert territories.single_location(db, db.get(MRDirectory, uuid.UUID(mr_single["id"]))) == (
        zone_uuid, hq_uuid, uuid.UUID(area1["id"]),
    )
    assert territories.single_location(db, db.get(MRDirectory, uuid.UUID(mr_multi["id"]))) is None
    assert territories.single_location(db, db.get(MRDirectory, uuid.UUID(mr_hq["id"]))) is None
    assert territories.single_location(db, db.get(MRDirectory, uuid.UUID(mr_zone["id"]))) is None
    assert territories.single_location(db, db.get(MRDirectory, uuid.UUID(mr_legacy["id"]))) is None

    # MR choices endpoint metadata (use include_saved to guarantee presence regardless of existing rows)
    def fetch_choice(mr_id):
        resp = api.get(BASE + "/references", headers=headers, params={"limit": 1, "include_saved": mr_id})
        assert resp.status_code == 200, resp.text
        return next(item for item in resp.json()["items"] if item["id"] == mr_id)

    assert fetch_choice(mr_single["id"])["singleLocation"] == {
        "zoneId": zone_id, "zoneName": zone_name,
        "hqId": hq_id, "hqName": hq_name,
        "areaId": area1["id"], "areaName": "North Area",
    }
    for ambiguous_id in (mr_multi["id"], mr_hq["id"], mr_zone["id"], mr_legacy["id"]):
        assert fetch_choice(ambiguous_id)["singleLocation"] is None

    # defaultLocation resolves every unambiguous active level for zone, hq, multi-area, and single-area MRs
    assert fetch_choice(mr_single["id"])["defaultLocation"] == {
        "zoneId": zone_id, "zoneName": zone_name,
        "hqId": hq_id, "hqName": hq_name,
        "areaId": area1["id"], "areaName": "North Area",
    }
    assert fetch_choice(mr_multi["id"])["defaultLocation"] == {
        "zoneId": zone_id, "zoneName": zone_name,
        "hqId": hq_id, "hqName": hq_name,
        "areaId": None, "areaName": None,
    }
    assert fetch_choice(mr_hq["id"])["defaultLocation"] == {
        "zoneId": zone_id, "zoneName": zone_name,
        "hqId": hq_id, "hqName": hq_name,
        "areaId": None, "areaName": None,
    }
    assert fetch_choice(mr_zone["id"])["defaultLocation"] == {
        "zoneId": zone_id, "zoneName": zone_name,
        "hqId": None, "hqName": None,
        "areaId": None, "areaName": None,
    }
    assert fetch_choice(mr_legacy["id"])["defaultLocation"] is None

    # Inactive, deleted, and multi-Zone MRs never expose defaultLocation
    mr_inactive = _make_mr(api, headers, hq_id, zone_id, f"MR-IN-{s}", f"inact.{s}@example.com", "9111111116",
                           coverageScope="hq", hqIds=[hq_id], areaIds=[])
    inact_row = db.get(MRDirectory, uuid.UUID(mr_inactive["id"]))
    inact_row.status = "inactive"
    db.commit()
    assert territories.default_location_detail(db, inact_row) is None
    assert fetch_choice(mr_inactive["id"])["defaultLocation"] is None

    mr_deleted = _make_mr(api, headers, hq_id, zone_id, f"MR-DL-{s}", f"del.{s}@example.com", "9111111117",
                          coverageScope="hq", hqIds=[hq_id], areaIds=[])
    del_row = db.get(MRDirectory, uuid.UUID(mr_deleted["id"]))
    del_row.deleted_by = actor_id
    del_row.deleted_at = datetime.now(timezone.utc)
    db.commit()
    assert territories.default_location_detail(db, del_row) is None
    del_resp = api.get(BASE + "/references", headers=headers, params={"limit": 1, "include_saved": mr_deleted["id"]})
    assert del_resp.status_code == 200, del_resp.text
    del_match = next((item for item in del_resp.json()["items"] if item["id"] == mr_deleted["id"]), None)
    assert del_match is None or del_match["defaultLocation"] is None

    zone2 = api.post("/api/v1/admin/zones", headers=headers,
                     json=dict(name=f"Derive Zone Two {s}", status="active"))
    assert zone2.status_code == 201, zone2.text
    mr_multizone = _make_mr(api, headers, hq_id, zone_id, f"MR-MZ-{s}", f"mz.{s}@example.com", "9111111118",
                            coverageScope="zone", hqIds=[], areaIds=[])
    db.add(MRZoneAssignment(
        mr_id=uuid.UUID(mr_multizone["id"]),
        zone_id=uuid.UUID(zone2.json()["id"]),
        position=1,
        zone_name=zone2.json()["name"],
    ))
    db.commit()
    mz_row = db.get(MRDirectory, uuid.UUID(mr_multizone["id"]))
    assert territories.default_location_detail(db, mz_row) is None
    assert fetch_choice(mr_multizone["id"])["defaultLocation"] is None


def test_doctor_import_derives_only_from_single_location_mr(client):
    api, db, _ = client
    headers, _actor, hq_id, _hq_name, zone_id, _zone_name, areas, s = _setup(api, db, ("Central Area", "West Area"))
    area1, area2 = areas[0], areas[1]

    _make_mr(api, headers, hq_id, zone_id, f"MR-I1-{s}", f"imp1.{s}@example.com", "9222222221",
             coverageScope="area", hqIds=[hq_id], areaIds=[area1["id"]])
    _make_mr(api, headers, hq_id, zone_id, f"MR-I2-{s}", f"imp2.{s}@example.com", "9222222222",
             coverageScope="area", hqIds=[hq_id], areaIds=[area1["id"], area2["id"]])
    _make_mr(api, headers, hq_id, zone_id, f"MR-IH-{s}", f"imphq.{s}@example.com", "9222222223",
             coverageScope="hq", hqIds=[hq_id], areaIds=[])

    reg_single = f"REG-IMP-S-{s}"
    reg_multi = f"REG-IMP-M-{s}"
    reg_hq = f"REG-IMP-H-{s}"
    payload = _simple_csv([
        _base_simple_row(f"employee:MR-I1-{s}", reg_single, "Dr. Single"),
        _base_simple_row(f"employee:MR-I2-{s}", reg_multi, "Dr. Multi"),
        _base_simple_row(f"employee:MR-IH-{s}", reg_hq, "Dr. WholeHQ"),
    ])
    rev = review(api, headers, payload)
    assert rev.status_code == 200, rev.text
    body = rev.json()
    assert body["valid"] is True, body
    assert all(r["errors"] == [] for r in body["rows"])

    com = commit(api, headers, payload, body["digest"])
    assert com.status_code == 200, com.text
    assert com.json()["imported"] == 3

    db.expire_all()
    docs = {
        d.registrationNumber: d
        for d in db.scalars(select(DoctorDirectory).where(DoctorDirectory.registrationNumber.in_([reg_single, reg_multi, reg_hq])))
    }
    single_doc = docs[reg_single]
    assert (str(single_doc.zoneId), str(single_doc.hqId), str(single_doc.areaId)) == (zone_id, hq_id, area1["id"])

    for reg in (reg_multi, reg_hq):
        doc = docs[reg]
        assert (doc.zoneId, doc.hqId, doc.areaId) == (None, None, None)


def test_doctor_mapping_transfer_applies_single_location_and_records_history(client):
    api, db, _ = client
    headers, _actor, hq_id, _hq_name, zone_id, _zone_name, areas, s = _setup(api, db, ("Area One", "Area Two"))
    area1, area2 = areas[0], areas[1]

    mr_src = _make_mr(api, headers, hq_id, zone_id, f"MR-SRC-{s}", f"src.{s}@example.com", "9333333331",
                      coverageScope="area", hqIds=[hq_id], areaIds=[area1["id"], area2["id"]])
    mr_dest_single = _make_mr(api, headers, hq_id, zone_id, f"MR-DS-{s}", f"dests.{s}@example.com", "9333333332",
                              coverageScope="area", hqIds=[hq_id], areaIds=[area2["id"]])
    mr_dest_multi = _make_mr(api, headers, hq_id, zone_id, f"MR-DM-{s}", f"destm.{s}@example.com", "9333333333",
                             coverageScope="area", hqIds=[hq_id], areaIds=[area1["id"], area2["id"]])

    reg_legacy = f"REG-X1-{s}"
    reg_area1 = f"REG-X2-{s}"
    payload = _simple_csv([_base_simple_row(f"employee:MR-SRC-{s}", reg_legacy, "Dr. Legacy")])
    rev = review(api, headers, payload)
    assert rev.status_code == 200 and rev.json()["valid"], rev.text
    assert commit(api, headers, payload, rev.json()["digest"]).status_code == 200

    doc_area1 = api.post(BASE, headers=headers, json=doctor_fields(
        mr_src, registrationNumber=reg_area1, email=f"xfer2.{s}@example.com", phone="9444444442",
        zoneId=zone_id, hqId=hq_id, areaId=area1["id"],
    ))
    assert doc_area1.status_code == 201, doc_area1.text
    doc_area1 = doc_area1.json()

    db.expire_all()
    legacy_row = db.scalar(select(DoctorDirectory).where(DoctorDirectory.registrationNumber == reg_legacy))
    assert legacy_row.areaId is None
    initial_legacy_area_ver = legacy_row.areaVersion
    initial_area1_ver = doc_area1["areaVersion"]

    # Transferring legacy blank-location Doctor to multi-area MR must NOT auto-fill and must reject
    reject = api.post(BASE + "/bulk", headers=headers, json={
        "selected": [{"id": str(legacy_row.id), "expected_version": legacy_row.version}],
        "operation": "shift",
        "mrId": mr_dest_multi["id"],
        "reason": "Reassigning Doctor to another multi-area MR",
    })
    assert reject.status_code == 409

    # Transferring both Doctors (blank-location and Area One) to single-location MR (Area Two) succeeds and sets Area Two
    ok = api.post(BASE + "/bulk", headers=headers, json={
        "selected": [
            {"id": str(legacy_row.id), "expected_version": legacy_row.version},
            {"id": doc_area1["id"], "expected_version": doc_area1["version"]},
        ],
        "operation": "shift",
        "mrId": mr_dest_single["id"],
        "reason": "Reassigning Doctors to single-location MR",
    })
    assert ok.status_code == 200, ok.text
    moved = {item["id"]: item for item in ok.json()}
    assert moved[str(legacy_row.id)]["zoneId"] == zone_id
    assert moved[str(legacy_row.id)]["hqId"] == hq_id
    assert moved[str(legacy_row.id)]["areaId"] == area2["id"]
    assert moved[str(legacy_row.id)]["areaVersion"] == initial_legacy_area_ver + 1

    assert moved[doc_area1["id"]]["areaId"] == area2["id"]
    assert moved[doc_area1["id"]]["areaVersion"] == initial_area1_ver + 1

    # Verify assignment history records previousArea -> newArea on transfer event
    hist = api.get(f"{BASE}/{doc_area1['id']}/assignment-history", headers=headers).json()["items"]
    transfer_event = next(e for e in hist if e["kind"] == "transfer")
    assert transfer_event["details"]["previousArea"]["id"] == area1["id"]
    assert transfer_event["details"]["newArea"]["id"] == area2["id"]
