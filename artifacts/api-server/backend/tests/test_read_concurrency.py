"""Reads take no shared locks; writers still do. Disposable PostgreSQL only."""
import json
import logging
import uuid
from concurrent.futures import ThreadPoolExecutor
from time import monotonic, sleep

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import column, create_engine, make_url, select, table, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db import read_snapshot, request_timing
from app.db.session import get_db, session_factory
from app.main import app
from app.services.order_eligibility import lock as financial_lock
from app.services.zone_policy import lock_policy
from test_concurrent_staff_sessions import setup, sign_in

API = "/api/v1/admin"


@pytest.mark.parametrize("method,path,snapshot", [
    ("GET", f"{API}/kits-orders", True),
    ("GET", f"{API}/kits-orders/export", True),
    ("GET", "/api/v1/mr/sales-achievement/dashboard", True),
    ("POST", f"{API}/kits-orders", False),
    ("GET", f"{API}/settlements/requests/abc", False),
    ("GET", f"{API}/zones/export", False),
    ("GET", f"{API}/immunotherapy-orders/abc/box-labels", False),
    ("GET", f"{API}/invoice-settings", False),
    ("GET", "/api/v1/files/abc/download", False),
])
def test_get_classification(method, path, snapshot):
    assert read_snapshot.uses_snapshot(method, path) is snapshot


def test_snapshot_reads_neither_wait_nor_see_partial_writes():
    engine = session_factory().kw["bind"]
    name = "read_probe_" + uuid.uuid4().hex
    probe = table(name, column("value"))
    with engine.begin() as conn:
        conn.execute(text(f"CREATE TABLE {name} (value int)"))
        conn.execute(text(f"INSERT INTO {name} VALUES (1)"))
    try:
        with Session(engine) as writer, Session(engine) as first, Session(engine) as second, \
                Session(engine) as other_writer:
            lock_policy(writer)
            financial_lock(writer)
            writer.execute(text(f"UPDATE {name} SET value = 2"))
            request_timing.start()
            for reader in (first, second):
                read_snapshot.begin(reader)
                reader.execute(text("SET LOCAL lock_timeout = '500ms'"))
                lock_policy(reader)
                financial_lock(reader)
                assert reader.scalar(select(probe.c.value).with_for_update()) == 1
                assert reader.scalar(text("SHOW transaction_isolation")) == "repeatable read"
            # Another writer is still excluded by the first one.
            for take in (lock_policy, financial_lock):
                other_writer.execute(text("SET LOCAL lock_timeout = '200ms'"))
                with pytest.raises(OperationalError):
                    take(other_writer)
                other_writer.rollback()
            writer.commit()
            # The open snapshot stays whole; the next one sees the commit.
            assert first.scalar(select(probe.c.value)) == 1
            first.commit()
            assert first.scalar(select(probe.c.value)) == 2
            # The mark belongs to one request: a reused Session locks again.
            request_timing.start()
            assert not read_snapshot.active(first)
    finally:
        with engine.begin() as conn:
            conn.execute(text(f"DROP TABLE {name}"))


@pytest.fixture
def committed_app(monkeypatch):
    """A private copy of the disposable database, so requests really commit."""
    url = make_url(get_settings().database_url)
    copy = "read_concurrency_" + uuid.uuid4().hex[:12]
    admin_engine = create_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT")
    session_factory().kw["bind"].dispose()
    with admin_engine.connect() as conn:
        conn.execute(text(f'CREATE DATABASE {copy} TEMPLATE "{url.database}"'))
    monkeypatch.setenv("DATABASE_URL", url.set(database=copy).render_as_string(hide_password=False))
    get_settings.cache_clear()
    session_factory.cache_clear()
    try:
        with TestClient(app, base_url="http://testserver") as api:
            yield api, session_factory().kw["bind"]
    finally:
        app.dependency_overrides.clear()
        session_factory().kw["bind"].dispose()
        monkeypatch.undo()
        get_settings.cache_clear()
        session_factory.cache_clear()
        with admin_engine.connect() as conn:
            conn.execute(text(f"DROP DATABASE {copy} WITH (FORCE)"))
        admin_engine.dispose()


def wait_until_blocked(engine):
    deadline = monotonic() + 10
    while monotonic() < deadline:
        with engine.connect() as conn:
            if conn.scalar(text("SELECT count(*) FROM pg_locks WHERE locktype='advisory' AND NOT granted "
                                "AND database=(SELECT oid FROM pg_database WHERE datname=current_database())")):
                return
        sleep(.02)
    pytest.fail("The write never waited for the held lock")


def test_http_reads_pass_held_locks_writes_wait_and_revocation_applies(committed_app, caplog):
    api, engine = committed_app
    with Session(engine, expire_on_commit=False) as db:
        app.dependency_overrides[get_db] = lambda: db
        admin, _owner, role, record, password = setup(api, db, ["zone.view"])
        token, _ = sign_in(api, record["email"], password)
        db.commit()
    app.dependency_overrides.clear()
    staff = {"Authorization": f"Bearer {token}"}
    caplog.set_level(logging.INFO, logger="evexia.api")
    caplog.clear()
    body = {"name": "Held zone", "status": "active"}
    with ThreadPoolExecutor(2) as pool:
        with Session(engine) as holder:
            lock_policy(holder)  # a writer in progress elsewhere
            financial_lock(holder)
            # A read passes the held locks.
            read = pool.submit(api.get, f"{API}/zones", headers=staff).result(timeout=10)
            assert read.status_code == 200, read.text
            write = pool.submit(api.post, f"{API}/zones", headers=admin, json=body)
            wait_until_blocked(engine)
            sleep(.3)
            assert not write.done()
            holder.commit()
        assert write.result(timeout=10).status_code == 201, write.result().text
    lines = [json.loads(r.getMessage()) for r in caplog.records if '"http_request"' in r.getMessage()]
    assert lines[0]["lock_wait_ms"] == 0 and lines[0]["duration_ms"] > 0
    assert lines[1]["lock_wait_ms"] >= 300
    assert len(api.get(f"{API}/zones", headers=staff).json()["items"]) == 1
    revoked = api.post(f"{API}/roles/{role['id']}/permissions", headers=admin,
                       json={"permissions": [], "expected_version": role["version"]})
    assert revoked.status_code == 200, revoked.text
    assert api.get(f"{API}/zones", headers=staff).status_code == 403
