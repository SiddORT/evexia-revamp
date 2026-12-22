"""Approved Instructions and Invoice documents from saved order facts."""
import io
import uuid
from contextlib import nullcontext
from datetime import date
from types import SimpleNamespace

import pytest
from pypdf import PdfReader

from app.services import immunotherapy_print as printing
from app.services import invoice_settings, purchase_received_crypto
from app.services.immunotherapy import ImmError
from app.services.immunotherapy_invoice_pdf import amount_in_words

ORDER_ID = uuid.UUID("5b075ba6-6aa7-4027-b535-1bbdcd68cb27")
COMPANY = {"company_name": "Saved Company", "address": "Saved address", "bank_name": "Saved Bank"}


def _row(status="In process"):
    return SimpleNamespace(id=ORDER_ID, number="IT-000005", status=status, date=date(2026, 12, 22),
                           version=3, snapshot_ciphertext="sealed")


def _saved(dosage="DD"):
    return {
        "approval": {"approvedBy": str(uuid.uuid4()), "approvedAt": "2026-12-22T20:00:00+00:00"},
        "invoiceAuthority": {
            "schema": "order_invoice_reference_v1", "kind": "IT", "orderId": str(ORDER_ID),
            "orderNumber": "IT-000005", "orderDate": "2026-12-22", "reference": "2026-27/000005",
            "provenance": "approval", "recordedAt": "2026-12-22T20:00:00+00:00", "approvalVersion": 2,
        },
        "pricingBasis": "suborder_mrp_v1", "dosage": dosage, "totalMinor": 300000,
        "orderBatch": {"number": "BATCH-7"},
        "financialBreakdown": {
            "version": 1, "taxableAmount": "3000.00", "preDiscountAmount": "3000.00", "gstAmount": "360.00",
            "discountType": "flat", "discountValue": "60.00", "discountAmount": "60.00",
            "finalPayable": "3300.00", "roundOffEnabled": False, "roundOffAmount": "0.00",
            "lastAmount": "3300.00",
        },
        "patient": {"name": "Saved Patient", "phone": "9876543210", "email": "pat@example.com"},
        "doctor": {"name": "Saved Doctor", "phone": "9123456780", "address": {"city": "Pune"}},
        "groups": [
            {"id": "SUB-001", "mrp": "1500.00", "items": [{"allergenId": "a", "allergen": {"name": "Dust"}}]},
            {"id": "SUB-002", "mrp": "1500.00", "items": [{"allergenId": "b", "allergen": {"name": "Pollen"}}]},
        ],
    }


class _DB:
    def __init__(self):
        self.info, self.added, self.commits, self.rollbacks = {}, [], 0, 0

    def add(self, value):
        self.added.append(value)

    def commit(self):
        self.commits += 1

    def rollback(self):
        self.rollbacks += 1


def _open(monkeypatch, kind, *, saved=None, row=None, role="admin", super_admin=True, company=COMPANY):
    identity = SimpleNamespace(role=role, user=SimpleNamespace(id=uuid.uuid4()), session_id=uuid.uuid4())
    monkeypatch.setattr(printing, "authorize_labels", lambda *_args: identity)
    monkeypatch.setattr(printing, "is_super_admin", lambda _actor: super_admin)
    monkeypatch.setattr(printing, "find", lambda *_args: row or _row())
    monkeypatch.setattr(printing, "crypto_scope", lambda _db: nullcontext(object()))
    monkeypatch.setattr(printing, "unseal", lambda *_args: saved or _saved())
    monkeypatch.setattr(invoice_settings, "latest", lambda _db: object())
    monkeypatch.setattr(invoice_settings, "opened", lambda *_args: {"details": company, "qr": None})
    monkeypatch.setattr(purchase_received_crypto, "ReceiptCrypto", lambda _settings: object())
    db = _DB()
    content, number = printing.current(db, object(), ORDER_ID, kind=kind)
    assert number == "IT-000005" and db.commits == 1
    assert db.added[0].action == f"immunotherapy_{kind}_opened"
    return content


def _text(content):
    return "\n".join(page.extract_text() for page in PdfReader(io.BytesIO(content)).pages)


def test_invoice_prints_saved_order_and_invoice_details(monkeypatch):
    text = _text(_open(monkeypatch, "invoice"))
    for expected in ("Saved Company", "Saved Bank", "2026-27/000005", "IT-000005", "23-12-2026",
                     "SUB-001: Dust", "SUB-002: Pollen", "BATCH-7", "3,000.00", "360.00", "60.00",
                     "3,300.00", "Three Thousand Three Hundred Rupees Only", "9876543210"):
        assert expected in text
    assert "SAMPLE" not in text and "30049099" not in text


def test_mr_invoice_masks_contacts(monkeypatch):
    text = _text(_open(monkeypatch, "invoice", role="mr", super_admin=False))
    assert "9876543210" not in text and "pat@example.com" not in text and "********10" in text


def test_instructions_is_the_approved_dd_sheet(monkeypatch):
    content = _open(monkeypatch, "instructions")
    assert len(PdfReader(io.BytesIO(content)).pages) == 1
    assert "SCHEDULE" in _text(content) and "SAMPLE ONLY" not in _text(content)


def _changed(**changes):
    value = _saved()
    value.update(changes)
    return value


@pytest.mark.parametrize(("kind", "options", "message"), [
    ("instructions", {"saved": _saved("B1")}, "double dilution"),
    ("instructions", {"role": "mr", "super_admin": False}, "denied"),
    ("instructions", {"super_admin": False}, "denied"),
    ("invoice", {"super_admin": False}, "denied"),
    ("invoice", {"row": _row("Confirmed")}, "approved order"),
    ("invoice", {"saved": _changed(approval=None)}, "approved order"),
    ("invoice", {"saved": _changed(invoiceAuthority=None)}, "invoice number"),
    ("invoice", {"saved": _changed(financialBreakdown=None)}, "pricing and GST"),
    ("invoice", {"saved": _changed(totalMinor=1, groups=[])}, "pricing and GST"),
    ("invoice", {"company": {"company_name": "Saved Company"}}, "Invoice Details"),
])
def test_unavailable_documents_are_refused(monkeypatch, kind, options, message):
    with pytest.raises(ImmError) as error:
        _open(monkeypatch, kind, **options)
    assert message in error.value.message


def test_amount_in_words():
    assert amount_in_words("3360.00") == "Three Thousand Three Hundred Sixty Rupees Only"
    assert amount_in_words("100000000.05") == "Ten Crore Rupees and Five Paise Only"
