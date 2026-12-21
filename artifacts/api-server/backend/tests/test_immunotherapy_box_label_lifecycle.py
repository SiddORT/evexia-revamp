"""Focused lifecycle tests for durable Immunotherapy box-label jobs."""
import hashlib
import uuid
from contextlib import nullcontext
from datetime import datetime, timedelta, timezone
from io import BytesIO
from types import SimpleNamespace

import pytest

from app.services import immunotherapy, immunotherapy_box_download, immunotherapy_box_labels as labels
from app.services import immunotherapy_box_worker as worker


NOW = datetime(2026, 12, 21, 7, 0, tzinfo=timezone.utc)
ORDER_ID = uuid.UUID("5b075ba6-6aa7-4027-b535-1bbdcd68cb27")
REVISION = uuid.UUID("35cb9410-5129-44e6-b84d-8f1e6402ce15")
TOKEN = uuid.UUID("b857e081-2b5d-4b39-85f1-e436acd4167b")
PDF = b"%PDF-1.4\nbox label fixture\n%%EOF"


class _Column:
    def __eq__(self, _other):
        return True

    def __le__(self, _other):
        return True

    def __lt__(self, _other):
        return True

    def __and__(self, _other):
        return True


class _Query:
    def where(self, *_args):
        return self

    def order_by(self, *_args):
        return self

    def limit(self, *_args):
        return self

    def with_for_update(self, **_kwargs):
        return self


class _State:
    order_id = _Column()
    kind = _Column()
    state = _Column()
    next_attempt = _Column()
    lease_until = _Column()

    def __init__(self, **values):
        self.__dict__.update(values)
        self.__dict__.setdefault("active_object", None)
        self.__dict__.setdefault("lease_token", None)
        self.__dict__.setdefault("lease_until", None)


class _Document:
    def __init__(self, **values):
        self.__dict__.update(values)


class _Order:
    id = _Column()


class _DB:
    def __init__(self, *, state=None, order=None, document=None):
        self.state, self.order, self.document = state, order, document
        self.added = []
        self.commits = 0
        self.info = {}

    def scalar(self, _query):
        return self.state

    def get(self, model, _identity):
        if model is _Order:
            return self.order
        if model is _Document:
            return self.document
        return None

    def add(self, value):
        self.added.append(value)

    def commit(self):
        self.commits += 1


def _row(status="In process"):
    return SimpleNamespace(id=ORDER_ID, number="IT-000005", status=status, snapshot_ciphertext="encrypted-order")


def test_approval_synchronization_queues_one_box_job(monkeypatch):
    db = _DB()
    monkeypatch.setattr(labels, "utcnow", lambda: NOW)
    monkeypatch.setattr(labels, "select", lambda *_args: _Query())
    monkeypatch.setattr(labels, "lock", lambda _db: None)
    monkeypatch.setattr(labels, "document_models", lambda _db: (_State, _Document))
    monkeypatch.setattr(labels, "supports_kind", lambda _db, kind: kind == "box-labels")
    monkeypatch.setattr(labels, "historical_copies_ready", lambda *_args: True)
    monkeypatch.setattr(labels, "box_prescription_error", lambda *_args: None)
    monkeypatch.setattr(labels, "company", lambda _db: {"company_name": "Company"})
    monkeypatch.setattr(labels, "inputs", lambda *_args: {"cards": [{"id": "SUB-001"}]})
    monkeypatch.setattr(labels, "preparation_error", lambda _data: None)
    monkeypatch.setattr(labels, "fingerprint", lambda _data: "saved-input-fingerprint")
    monkeypatch.setattr(labels, "seal", lambda *_args: "encrypted-input")

    labels.synchronize_all(db, object(), _row(), {"approval": {"approvedBy": "admin"}})

    assert len(db.added) == 1
    state = db.added[0]
    assert state.kind == "box-labels"
    assert state.state == "pending"
    assert state.attempts == 0
    assert state.next_attempt == NOW
    assert state.lease_token is None
    assert state.active_object is None


def test_box_input_cards_follow_each_saved_suborder():
    saved = {
        "pricingBasis": "suborder_mrp_v1",
        "patient": {"name": "Saved patient"},
        "doctor": {"name": "Saved Doctor"},
        "groups": [
            {"id": "SUB-001", "dosage": "PD",
             "items": [{"allergenId": "allergen-1", "allergen": {"name": "Saved allergen one"}}]},
            {"id": "SUB-002", "dosage": "DD",
             "items": [{"allergenId": "allergen-2", "allergen": {"name": "Saved allergen two"}}]},
        ],
    }
    data = labels.inputs(
        SimpleNamespace(id=ORDER_ID, number="IT-000005", date=NOW.date()),
        saved,
        {key: "Saved invoice detail" for key in labels.COMPANY_FIELDS},
    )

    assert [card["id"] for card in data["cards"]] == ["SUB-001", "SUB-002"]
    assert [card["allergens"][0]["name"] for card in data["cards"]] == [
        "Saved allergen one", "Saved allergen two",
    ]


def test_due_shared_schema_job_offers_authorized_retry(monkeypatch):
    monkeypatch.setattr(labels, "utcnow", lambda: NOW)
    state = SimpleNamespace(
        state="pending", error=None, revision=REVISION, next_attempt=NOW - timedelta(minutes=1),
        lease_token=None, lease_until=None,
    )

    view = labels.status_view(state, can_recover=True)

    assert view["state"] == "pending"
    assert view["preparationAction"] == "retry"
    assert "no active preparation lease" in view["message"]
    assert "Generate box labels" in view["message"]


@pytest.mark.parametrize(
    ("state", "message_fragment"),
    [
        (SimpleNamespace(state="leased", lease_until=NOW + timedelta(minutes=1),
                         next_attempt=NOW - timedelta(minutes=1), error=None, revision=REVISION),
         "active preparation lease"),
        (SimpleNamespace(state="pending", lease_until=None,
                         next_attempt=NOW + timedelta(minutes=1), error=None, revision=REVISION),
         "waiting until"),
    ],
)
def test_live_lease_and_backoff_never_offer_retry(monkeypatch, state, message_fragment):
    monkeypatch.setattr(labels, "utcnow", lambda: NOW)

    view = labels.status_view(state, can_recover=True)

    assert view["preparationAction"] is None
    assert message_fragment in view["message"]


def test_worker_claims_due_order_and_creates_lease(monkeypatch):
    state = SimpleNamespace(
        order_id=ORDER_ID, kind="box-labels", state="pending", attempts=0,
        next_attempt=NOW, revision=REVISION, input_ciphertext="encrypted",
        lease_token=None, lease_until=None,
    )
    db = _DB(state=state, order=_row())
    monkeypatch.setattr(worker, "document_models", lambda _db: (_State, _Document))
    monkeypatch.setattr(worker, "ImmunotherapyOrder", _Order)
    monkeypatch.setattr(worker, "select", lambda *_args: _Query())
    monkeypatch.setattr(worker, "or_", lambda *_args: True)
    monkeypatch.setattr(worker, "utcnow", lambda: NOW)
    monkeypatch.setattr(worker, "crypto_scope", lambda _db: nullcontext(object()))
    monkeypatch.setattr(worker, "unseal", lambda *_args: {"cards": [{"id": "SUB-001"}]})
    monkeypatch.setattr(worker, "immunotherapy_key", lambda *_args, **_kwargs: "private/key.pdf")
    monkeypatch.setattr(
        "app.services.immunotherapy_document_namespace.saved_number",
        lambda _db, _order: "IT-000005",
    )

    job = worker.claim(db, ORDER_ID, kind="box-labels")

    assert job is not None
    assert job[:4] == (ORDER_ID, "box-labels", REVISION, state.lease_token)
    assert state.state == "leased"
    assert state.attempts == 1
    assert state.lease_until == NOW + worker.LEASE
    assert len(db.added) == 1
    assert db.added[0].state == "writing"
    assert db.commits == 1


def test_worker_publishes_only_the_current_leased_revision(monkeypatch):
    state = SimpleNamespace(
        order_id=ORDER_ID, kind="box-labels", state="leased", attempts=1,
        next_attempt=NOW, revision=REVISION, input_ciphertext="encrypted",
        lease_token=TOKEN, lease_until=NOW + worker.LEASE,
        active_object=None, error=None,
    )
    row = _row()
    obj = SimpleNamespace(id=TOKEN, order_id=ORDER_ID, kind="box-labels", state="writing")
    db = _DB(order=row, document=obj)
    db.state = row
    job = (ORDER_ID, "box-labels", REVISION, TOKEN, "private/key.pdf", {"cards": [{"id": "SUB-001"}]})
    meta = SimpleNamespace(checksum=hashlib.sha256(PDF).hexdigest(), size=len(PDF))

    class _Storage:
        def put(self, _key, stream, _content_type):
            assert stream.read() == PDF
            return meta

    class _Settings:
        def model_copy(self, update):
            return SimpleNamespace(**update)

    class _DBContext:
        def __enter__(self):
            return db

        def __exit__(self, *_args):
            return False

    class _Stream:
        def __enter__(self):
            return BytesIO(PDF)

        def __exit__(self, *_args):
            return False

    monkeypatch.setattr(worker, "session_factory", lambda: lambda: _DBContext())
    monkeypatch.setattr(worker, "claim", lambda *_args, **_kwargs: job)
    monkeypatch.setattr(worker, "document_models", lambda _db: (_State, _Document))
    monkeypatch.setattr(worker, "ImmunotherapyOrder", _Order)
    monkeypatch.setattr(worker, "select", lambda *_args: _Query())
    monkeypatch.setattr(worker, "crypto_scope", lambda _db: nullcontext(object()))
    monkeypatch.setattr(worker, "unseal", lambda *_args: {"approval": {"approvedBy": "admin"}})
    monkeypatch.setattr(worker, "synchronize", lambda *_args, **_kwargs: state)
    monkeypatch.setattr(worker, "utcnow", lambda: NOW)
    monkeypatch.setattr(worker, "get_settings", lambda: _Settings())
    monkeypatch.setattr(worker, "get_storage", lambda _settings: _Storage())
    monkeypatch.setattr("app.services.immunotherapy_box_pdf.render", lambda _data: _Stream())

    assert worker.process_one(ORDER_ID, kind="box-labels") is True

    assert state.state == "ready"
    assert state.active_object == TOKEN
    assert state.lease_token is None
    assert state.lease_until is None
    assert obj.state == "active"
    assert obj.checksum == meta.checksum
    assert obj.size == meta.size


def test_print_permission_is_required_for_label_status(monkeypatch):
    from app.services import capability_policy

    monkeypatch.setattr(immunotherapy, "authorize", lambda *_args: SimpleNamespace(role="staff"))
    monkeypatch.setattr(capability_policy, "allowed", lambda *_args: False)

    with pytest.raises(immunotherapy.ImmError) as denied:
        labels.authorize_labels(object(), object())

    assert denied.value.status == 403
    assert denied.value.code == "access_denied"


def test_ready_pdf_is_retrieved_only_from_the_current_private_object(monkeypatch):
    state = SimpleNamespace(state="ready", revision=REVISION, active_object=TOKEN)
    obj = SimpleNamespace(
        id=TOKEN, order_id=ORDER_ID, kind="box-labels", state="active",
        key="private/key.pdf", checksum=hashlib.sha256(PDF).hexdigest(), size=len(PDF),
    )
    row = _row()
    actor = SimpleNamespace(user=SimpleNamespace(id=uuid.uuid4()), session_id=None)
    db = _DB(order=row, document=obj)

    class _Storage:
        def get(self, _key):
            return BytesIO(PDF)

    class _Settings:
        def model_copy(self, update):
            return SimpleNamespace(**update)

    monkeypatch.setattr(immunotherapy_box_download, "authorize_labels", lambda *_args: actor)
    monkeypatch.setattr(immunotherapy_box_download, "find", lambda *_args: row)
    monkeypatch.setattr(immunotherapy_box_download, "document_models", lambda _db: (_State, _Document))
    monkeypatch.setattr(immunotherapy_box_download, "crypto_scope", lambda _db: nullcontext(object()))
    monkeypatch.setattr(immunotherapy_box_download, "unseal", lambda *_args: {"approval": {"approvedBy": "admin"}})
    monkeypatch.setattr(immunotherapy_box_download, "synchronize", lambda *_args, **_kwargs: state)
    monkeypatch.setattr(immunotherapy_box_download, "get_settings", lambda: _Settings())
    monkeypatch.setattr(immunotherapy_box_download, "get_storage", lambda _settings: _Storage())

    content, revision = immunotherapy_box_download.current(db, actor, ORDER_ID)

    assert content == PDF
    assert revision == REVISION
    assert db.commits == 2
