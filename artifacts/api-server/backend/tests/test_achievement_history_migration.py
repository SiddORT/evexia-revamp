"""Fresh non-staged/staged history ancestry in private disposable databases."""
import json
import os
from pathlib import Path
import uuid
from decimal import Decimal
import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, text, inspect
from sqlalchemy.engine import make_url
from app.core.config import get_settings
from app.services.fresh_catalog import digest

ROOT = Path(__file__).resolve().parents[4]


@pytest.mark.parametrize("revision", ["0116_achievement_history", "0117_history_staged_merge"])
def test_fresh_history_successor_catalog_and_predecessor_preservation(monkeypatch, revision):
    source = os.environ.get("TEST_DATABASE_URL")
    if not source:
        pytest.skip("requires the private PostgreSQL test runner")
    url = make_url(source)
    assert "test" in url.database and get_settings().app_env == "test"
    name = "history_test_" + uuid.uuid4().hex
    admin = create_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT", hide_parameters=True)
    with admin.connect() as db:
        db.execute(text(f'CREATE DATABASE "{name}"'))
    engine = create_engine(url.set(database=name), hide_parameters=True)
    try:
        monkeypatch.setenv("DATABASE_URL", url.set(database=name).render_as_string(hide_password=False))
        get_settings.cache_clear()
        config = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
        predecessor = "0114_free_kit_limits" if revision == "0116_achievement_history" else "0115_free_kit_staged_merge"
        command.upgrade(config, predecessor)
        with engine.begin() as db:
            before = set(inspect(db).get_table_names())
            # Schema-only sentinel independent of account/directory encryption.
            db.execute(text("CREATE TABLE history_migration_sentinel (value numeric NOT NULL)"))
            db.execute(text("INSERT INTO history_migration_sentinel VALUES (123.45)"))
        command.upgrade(config, revision)
        with engine.begin() as db:
            assert db.scalar(text("SELECT value FROM history_migration_sentinel")) == Decimal("123.45")
            db.execute(text("DROP TABLE history_migration_sentinel"))
            after = set(inspect(db).get_table_names())
            assert after == before | {"sales_achievement_history"}
            assert db.scalar(text("SELECT count(*) FROM sales_achievement_history")) == 0
            assert db.scalar(text("SELECT version_num FROM alembic_version")) == revision
            observed = dict(sha256=digest(db), tables=sorted(after))
            if os.environ.get("EVEXIA_CAPTURE_HISTORY_CATALOG") == "1":
                print("HISTORY_CATALOG " + json.dumps({revision: observed}))
            else:
                expected = json.loads((ROOT / "scripts/fresh-install-catalog.json").read_text())[revision]
                assert observed == expected
    finally:
        engine.dispose()
        with admin.connect() as db:
            db.execute(text(f'DROP DATABASE "{name}" WITH (FORCE)'))
        admin.dispose()
        get_settings.cache_clear()
