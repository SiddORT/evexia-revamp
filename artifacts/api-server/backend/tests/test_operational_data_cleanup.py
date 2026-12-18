"""Automated tests for scripts/cleanup-operational-data.py on a disposable PG cluster.

Never connects to the workspace database. Starts an ephemeral local PostgreSQL
cluster via initdb/pg_ctl in a private temporary directory, runs real Alembic
migrations to head, seeds operational + preserved settings data and files, and
verifies dry-run accuracy, full transactional cleanup with immutability triggers,
Super Admin login, sequence resets, local/S3 storage cleanup, and fail-closed guards.
"""

from __future__ import annotations

import getpass
import importlib.util
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import uuid

from alembic import command as alembic_command
from alembic.config import Config as AlembicConfig
from botocore.exceptions import ClientError
import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

REPO_ROOT = Path(__file__).resolve().parents[4]
BACKEND_ROOT = REPO_ROOT / "artifacts" / "api-server" / "backend"
SCRIPT_PATH = REPO_ROOT / "scripts" / "cleanup-operational-data.py"

if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

# Load cleanup module dynamically for direct unit/S3 checks alongside subprocess CLI tests.
_spec = importlib.util.spec_from_file_location("cleanup_operational_data", SCRIPT_PATH)
assert _spec and _spec.loader
cleanup_mod = importlib.util.module_from_spec(_spec)
sys.modules["cleanup_operational_data"] = cleanup_mod
_spec.loader.exec_module(cleanup_mod)


SYNTHETIC_ENV_BASE = {
    "SESSION_SECRET": "synthetic-cleanup-test-signing-secret-at-least-32-chars",
    "SUPER_ADMIN_INITIAL_PASSWORD": "SyntheticAdminPass#2026",
    "STAFF_ENCRYPTION_KEYS": '{"primary":"QUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUE="}',
    "STAFF_EMAIL_INDEX_KEY": "QkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkI=",
    "DIRECTORY_ENCRYPTION_KEYS": '{"primary":"Q0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0M="}',
    "DIRECTORY_INDEX_KEY": "RUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUU=",
    "COMMUNICATION_ENCRYPTION_KEYS": '{"primary":"REREREREREREREREREREREREREREREREREREREREREQ="}',
    "COMMUNICATION_ENCRYPTION_KEY_ID": "primary",
    "PR_ENCRYPTION_KEYS": '{"primary":"RkZGRkZGRkZGRkZGRkZGRkZGRkZGRkZGRkZGRkZGRkY="}',
    "PR_ENCRYPTION_KEY_ID": "primary",
    "CORS_ORIGINS": "https://uat.allergyevexia.in",
    "PORTAL_BOOTSTRAP_HOSTS": "uat.allergyevexia.in",
}


@pytest.fixture(scope="module")
def pg_cluster():
    """Private ephemeral PostgreSQL cluster with a migrated template DB."""
    for tool in ("initdb", "pg_ctl", "createdb", "dropdb"):
        if not shutil.which(tool):
            pytest.skip(f"Missing PostgreSQL tool: {tool}")
    root = Path(tempfile.mkdtemp(prefix="evexia-cleanup-test."))
    os.chmod(root, 0o700)
    data_dir = root / "data"
    socket_dir = root / "socket"
    socket_dir.mkdir(mode=0o700)
    cli_env = _pg_cli_env(root)
    subprocess.run(
        ["initdb", "-D", str(data_dir), "-A", "trust", "--no-locale", "--encoding=UTF8"],
        env=cli_env,
        check=True,
        capture_output=True,
    )
    subprocess.run(
        [
            "pg_ctl", "-D", str(data_dir), "-l", str(root / "pg.log"),
            "-o", f"-k {socket_dir} -p 5432 -c listen_addresses=''",
            "start",
        ],
        env=cli_env,
        check=True,
        capture_output=True,
    )
    try:
        template_db = "evexia_cleanup_template"
        template_storage = root / "template_storage"
        template_storage.mkdir(mode=0o700)
        _build_template_db(root, template_db, socket_dir, template_storage)
        yield root, socket_dir, template_db
    finally:
        subprocess.run(
            ["pg_ctl", "-D", str(data_dir), "-m", "immediate", "stop"],
            env=cli_env,
            check=False,
            capture_output=True,
        )
        shutil.rmtree(root, ignore_errors=True)


def _make_env(db_url: str, storage_root: Path, app_env: str = "development") -> dict[str, str]:
    env = {
        "PATH": os.environ.get("PATH", ""),
        "HOME": str(storage_root.parent),
        "PYTHONPATH": f"{BACKEND_ROOT}:{REPO_ROOT / '.pythonlibs/lib/python3.13/site-packages'}",
        "APP_ENV": app_env,
        "DATABASE_URL": db_url,
        "STORAGE_BACKEND": "local",
        "LOCAL_STORAGE_ROOT": str(storage_root),
        **SYNTHETIC_ENV_BASE,
    }
    return env


def _run_cli(env: dict[str, str], *args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-B", str(SCRIPT_PATH), *args],
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )


def _pg_cli_env(root: Path) -> dict[str, str]:
    return {"PATH": os.environ.get("PATH", ""), "HOME": str(root)}


def _build_template_db(root: Path, db_name: str, socket_dir: Path, storage_root: Path) -> None:
    subprocess.run(
        ["createdb", "-h", str(socket_dir), "-p", "5432", "-U", getpass.getuser(), db_name],
        env=_pg_cli_env(root),
        check=True,
        capture_output=True,
    )
    db_url = f"postgresql+psycopg://{getpass.getuser()}@/{db_name}?host={socket_dir}&port=5432"
    init_env = _make_env(db_url, storage_root, app_env="development")
    init_script = f"""
from alembic import op
from alembic.config import Config
from alembic.runtime.environment import EnvironmentContext
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session
from app.bootstrap import bootstrap_super_admin
from app.core.config import get_settings
from app.services import account_crypto, directory_runtime

settings = get_settings()
cfg = Config("{BACKEND_ROOT / 'alembic.ini'}")
cfg.set_main_option("script_location", "{BACKEND_ROOT / 'alembic'}")
script = ScriptDirectory.from_config(cfg)

def empty_retirement():
    op.drop_constraint("refresh_sessions_organization_id_fkey", "refresh_sessions", type_="foreignkey")
    op.drop_index("ix_audit_events_organization_created", table_name="audit_events")
    op.drop_column("refresh_sessions", "organization_id")
    op.drop_column("audit_events", "organization_id")
    op.drop_table("memberships")
    op.drop_table("organizations")

def steps(current, context):
    planned = script._upgrade_revs("head", current)
    for step in planned:
        if step.revision.revision == "0031_remove_organizations":
            step.migration_fn = empty_retirement
    return planned

with EnvironmentContext(cfg, script, fn=steps, as_sql=False, destination_rev="head"):
    script.run_env()

engine = create_engine(settings.database_url, hide_parameters=True)
with Session(engine) as db:
    bootstrap_super_admin(db, settings.super_admin_initial_password)
with Session(engine) as db:
    account_crypto.ready(db)
    directory_runtime.ready(db)
engine.dispose()
"""
    res = subprocess.run(
        [sys.executable, "-B", "-c", init_script],
        env=init_env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert res.returncode == 0, f"Template DB init failed:\nSTDOUT:\n{res.stdout}\nSTDERR:\n{res.stderr}"


@pytest.fixture
def disposable_db(pg_cluster):
    root, socket_dir, template_db = pg_cluster
    db_name = f"evexia_cleanup_{uuid.uuid4().hex[:10]}"
    storage_root = root / f"storage_{db_name}"
    storage_root.mkdir(mode=0o700)
    subprocess.run(
        ["createdb", "-h", str(socket_dir), "-p", "5432", "-U", getpass.getuser(), "-T", template_db, db_name],
        env=_pg_cli_env(root),
        check=True,
        capture_output=True,
    )
    db_url = f"postgresql+psycopg://{getpass.getuser()}@/{db_name}?host={socket_dir}&port=5432"
    env = _make_env(db_url, storage_root, app_env="development")
    engine = create_engine(db_url, hide_parameters=True)
    try:
        yield db_name, db_url, env, storage_root, engine
    finally:
        engine.dispose()
        subprocess.run(
            ["dropdb", "-h", str(socket_dir), "-p", "5432", "-U", getpass.getuser(), "--if-exists", db_name],
            env=_pg_cli_env(root),
            check=False,
            capture_output=True,
        )
        shutil.rmtree(storage_root, ignore_errors=True)


def _seed_rich_operational_and_settings_data(env: dict[str, str], storage_root: Path) -> dict[str, str]:
    """Populate masters, non-SA staff, MR/Doctor/Patient, triggers, settings & files."""
    script = """
import io, json, uuid
from datetime import datetime, timezone
from decimal import Decimal
from sqlalchemy import select, text
from app.core.config import get_settings
from app.core.security import hash_password
from app.db.models import AuditEvent, AuthSession, LoginAttempt, MRProfile, Patient, User
from app.db.file_models import FileRecord
from app.db.session import session_factory
from app.services.storage import LocalStorage

settings = get_settings()
storage = LocalStorage(settings)
now = datetime.now(timezone.utc)

with session_factory()() as db, db.begin():
    sa = db.scalar(select(User).where(User.is_protected_system_admin.is_(True)))
    assert sa is not None

    # 1. Create a non-Super-Admin staff user + MR user
    staff_user = User(
        email="ops.staff@example.com",
        username="EVX-002",
        password_hash=hash_password("StaffPass#2026"),
        is_active=True,
        token_version=0,
        system_role=None,
        identity_version=1,
        is_protected_system_admin=False,
    )
    mr_user = User(
        email="field.mr@example.com",
        username="MR-0001",
        password_hash=hash_password("MrPass#2026"),
        is_active=True,
        token_version=0,
        system_role="mr",
        identity_version=1,
        is_protected_system_admin=False,
    )
    db.add_all([staff_user, mr_user])
    db.flush()

    # 2. Preserved settings authored by the non-Super-Admin staff user (to test FK reconciliation!)
    db.execute(text('''
        INSERT INTO domain_policies (id, hostname, kind, version, active, status, created_by, updated_by)
        VALUES (:id, 'ops.allergyevexia.in', 'primary', 1, true, 'verified', :actor, :actor)
    '''), {"id": uuid.uuid4(), "actor": staff_user.id})

    db.execute(text('''
        INSERT INTO role_hostnames (id, role, hostname, enabled, version, created_by, updated_by)
        VALUES (:id, 'admin', 'admin.allergyevexia.in', true, 1, :actor, :actor)
    '''), {"id": uuid.uuid4(), "actor": staff_user.id})

    db.execute(text('''
        INSERT INTO communication_configurations
            (id, channel, type, is_default, version, payload_ciphertext, secret_ciphertext, created_by, updated_by)
        VALUES (:id, 'email', 'smtp', true, 1, 'v1:synthetic-payload', 'v1:synthetic-secret', :actor, :actor)
    '''), {"id": uuid.uuid4(), "actor": staff_user.id})

    db.execute(text('''
        INSERT INTO email_templates
            (id, name, description, subject, html, text, version, provenance, created_by, updated_by)
        VALUES (:id, 'Custom Ops Notice', 'Ops template', 'Notice', '<p>Hi</p>', 'Hi', 1, 'administrator', :actor, :actor)
    '''), {"id": uuid.uuid4(), "actor": staff_user.id})

    db.execute(text('''
        INSERT INTO gst_policy_revisions (request_id, actor_id, actor_label, payload)
        VALUES (:req, :actor, 'EVX-002', '{"rate": 12}'::jsonb)
    '''), {"req": uuid.uuid4(), "actor": staff_user.id})

    inv_req_id = uuid.uuid4()
    db.execute(text('''
        INSERT INTO invoice_settings_revisions (actor_id, payload_ciphertext)
        VALUES (:actor, 'v1:invoice-rev')
    '''), {"actor": staff_user.id})
    ver = db.scalar(text("SELECT max(version) FROM invoice_settings_revisions"))
    db.execute(text('''
        INSERT INTO invoice_settings_requests (key, actor_id, state, version, payload_ciphertext)
        VALUES (:key, :actor, 'committed', :ver, 'v1:invoice-req')
    '''), {"key": inv_req_id, "actor": staff_user.id, "ver": ver})

    db.execute(text('''
        INSERT INTO free_kit_policy (request_id, actor_id, mr_cap, mr_period, doctor_cap, doctor_period, request_payload)
        VALUES (:req, :actor, 2, 'month', 3, 'financial_year', CAST(:payload AS jsonb))
    '''), {"req": uuid.uuid4(), "actor": sa.id, "payload": '{"mr_cap": 2}'})

    # Stellergo library records (must be preserved!)
    stellergo_allergen_id = uuid.uuid4()
    stellergo_template_id = uuid.uuid4()
    db.execute(text('''
        INSERT INTO stellergo_allergens (id, revision, name, snapshot)
        VALUES (:id, 1, 'Dust Mite', CAST(:snap AS jsonb))
    '''), {
        "id": stellergo_allergen_id,
        "snap": json.dumps({"id": str(stellergo_allergen_id), "revision": 1, "name": "Dust Mite"}),
    })
    stellergo_req_id = uuid.uuid4()
    stellergo_snap = {"id": str(stellergo_template_id), "version": 1}
    db.execute(text('''
        INSERT INTO stellergo_templates (id, version, snapshot, source_digest, request_ids, receipts, pdf)
        VALUES (:id, 1, CAST(:snap AS jsonb), :dig, ARRAY[:req]::uuid[], CAST(:receipts AS jsonb), CAST(:pdf AS jsonb))
    '''), {
        "id": stellergo_template_id,
        "snap": json.dumps(stellergo_snap),
        "dig": "a" * 64,
        "req": stellergo_req_id,
        "receipts": json.dumps([{
            "id": str(stellergo_req_id),
            "digest": "a" * 64,
            "actor_id": str(sa.id),
            "snapshot": stellergo_snap,
        }]),
        "pdf": json.dumps({"status": "pending"}),
    })

    # 3. Operational masters + master-dependent settings
    zone_id = uuid.uuid4()
    loc_id = uuid.uuid4()
    cat_id = uuid.uuid4()
    prod_id = uuid.uuid4()
    db.execute(text('''
        INSERT INTO zones (id, name, status, version, created_by, updated_by)
        VALUES (:id, 'West Zone', 'active', 1, :actor, :actor)
    '''), {"id": zone_id, "actor": staff_user.id})
    db.execute(text('''
        INSERT INTO storage_locations (id, name, address, status, version, created_by, updated_by)
        VALUES (:id, 'Main Store', '100 Main Road', 'active', 1, :actor, :actor)
    '''), {"id": loc_id, "actor": staff_user.id})
    db.execute(text('''
        INSERT INTO product_categories (id, name, description, unit_price, status, version, created_by, updated_by)
        VALUES (:id, 'Pollen', 'Pollen allergens', 100.00, 'active', 1, :actor, :actor)
    '''), {"id": cat_id, "actor": staff_user.id})
    db.execute(text('''
        INSERT INTO allergen_products
            (id, code, name, category_id, category_name, storage_location_id, storage_location_name,
             gst, concentration, mix, status, version, created_by, updated_by)
        VALUES (:id, 'ALG-0001', 'Bermuda Grass', :cat, 'Pollen', :loc, 'Main Store',
                12, '10 mg/mL', true, 'active', 1, :actor, :actor)
    '''), {"id": prod_id, "cat": cat_id, "loc": loc_id, "actor": staff_user.id})

    # Master-dependent setting rows (must be deleted!)
    db.execute(text('''
        INSERT INTO immunotherapy_extract_settings (category_id, version, payload_ciphertext)
        VALUES (:cat, 1, 'v1:extract')
    '''), {"cat": cat_id})
    db.execute(text('''
        INSERT INTO immunotherapy_dilution_material (product_id, request_id, request_digest, created_by)
        VALUES (:prod, :req, :dig, :actor)
    '''), {"prod": prod_id, "req": uuid.uuid4(), "dig": "b" * 64, "actor": staff_user.id})
    db.execute(text('''
        INSERT INTO pr_batch_counters (scope, value) VALUES ('2026-12', 42)
    '''))
    db.execute(text('''
        INSERT INTO immunotherapy_batch_counters (month, last_ordinal) VALUES ('2026-12-01', 19)
    '''))

    # 4. Operational MRProfile + Patient + immutable audit/download/session + self-FK files
    mr_profile = MRProfile(id=uuid.uuid4(), user_id=mr_user.id, is_active=True)
    db.add(mr_profile)
    db.flush()
    patient = Patient(id=uuid.uuid4(), assigned_mr_id=mr_profile.id, is_active=True, version=1)
    db.add(patient)
    db.flush()

    sess_id = "sess-" + uuid.uuid4().hex
    db.execute(text('''
        INSERT INTO auth_sessions (id, user_id, family_id, status, token_version, identity_version, created_at, expires_at, persistent)
        VALUES (:id, :uid, :fam, 'ACTIVE', 0, 1, now(), now() + interval '1 hour', false)
    '''), {"id": sess_id, "uid": staff_user.id, "fam": uuid.uuid4()})
    db.execute(text('''
        INSERT INTO download_logs (id, actor_id, session_id, initiation_id, source, kind, format, provenance, created_at)
        VALUES (:id, :uid, :sid, :init_id, 'patients', 'export', 'CSV', 'server_prepared', now())
    '''), {"id": uuid.uuid4(), "uid": staff_user.id, "sid": sess_id, "init_id": uuid.uuid4()})
    db.add(AuditEvent(actor_id=staff_user.id, action="test_seed", outcome="success", session_id=sess_id))
    db.add(LoginAttempt(identifier_hash="c" * 64))

    # Files with self-referential replaces_id + one missing-on-disk key
    f1_id = uuid.uuid4()
    f2_id = uuid.uuid4()
    f3_id = uuid.uuid4()
    key1 = f"patients/{patient.id}/documents/{f1_id}.pdf"
    key2 = f"patients/{patient.id}/documents/{f2_id}.pdf"
    key3_missing = f"mrs/{mr_profile.id}/documents/{f3_id}.pdf"
    storage.put(key1, io.BytesIO(b"%PDF-1.4 op1"), "application/pdf")
    storage.put(key2, io.BytesIO(b"%PDF-1.4 op2"), "application/pdf")
    # key3_missing intentionally NOT written to storage to test 'missing' reporting

    db.add(FileRecord(
        id=f1_id, patient_id=patient.id, category="documents", object_key=key1,
        display_name="rx1.pdf", content_type="application/pdf", size=12,
        checksum="d" * 64, uploader_id=staff_user.id, state="verified", scanner_status="clean", version=1,
    ))
    db.flush()
    db.add(FileRecord(
        id=f2_id, patient_id=patient.id, category="documents", object_key=key2,
        display_name="rx2.pdf", content_type="application/pdf", size=12,
        checksum="e" * 64, uploader_id=staff_user.id, state="verified", scanner_status="clean", version=2,
        replaces_id=f1_id, replaces_version=1,
    ))
    db.add(FileRecord(
        id=f3_id, mr_id=mr_profile.id, category="documents", object_key=key3_missing,
        display_name="id.pdf", content_type="application/pdf", size=12,
        checksum="f" * 64, uploader_id=staff_user.id, state="verified", scanner_status="clean", version=1,
    ))

    # Preserved storage assets (Stellergo + Invoice Settings) — MUST survive!
    stellergo_photo_key = f"stellergo/allergens/{stellergo_allergen_id}/photos/{uuid.uuid4()}.png"
    stellergo_pdf_key = f"stellergo/templates/{stellergo_template_id}/versions/1/pdf/{uuid.uuid4()}.pdf"
    invoice_enc_key = f"invoice-settings/{uuid.uuid4()}/documents/{inv_req_id}.enc"
    storage.put(stellergo_photo_key, io.BytesIO(b"PNGDATA"), "image/png")
    storage.put(stellergo_pdf_key, io.BytesIO(b"%PDF-1.4 stellergo"), "application/pdf")
    storage.put(invoice_enc_key, io.BytesIO(b"ENCRYPTEDQR"), "application/octet-stream")

    # 5. Advance numbering sequences
    for seq in (
        "allergen_number_seq", "doctor_number_seq", "immunotherapy_order_number_seq",
        "kits_order_number_seq", "lupin_order_number_seq", "mr_login_number_seq",
        "patient_number_seq", "purchase_order_number_seq", "purchase_receipt_number_seq",
        "settlement_credit_number_seq", "spt_order_number_seq", "spt_patient_number_seq",
        "staff_account_number_seq", "staff_employee_number_seq",
    ):
        for _ in range(5):
            db.execute(text(f"SELECT nextval('public.{seq}')"))

    print(json.dumps({
        "op_key_1": key1,
        "op_key_2": key2,
        "op_key_missing": key3_missing,
        "stellergo_photo_key": stellergo_photo_key,
        "stellergo_pdf_key": stellergo_pdf_key,
        "invoice_enc_key": invoice_enc_key,
    }))
"""
    res = subprocess.run(
        [sys.executable, "-B", "-c", script],
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert res.returncode == 0, f"Seed failed:\nSTDOUT:\n{res.stdout}\nSTDERR:\n{res.stderr}"
    return json.loads(res.stdout.strip())


def test_dry_run_is_read_only_and_accurate(disposable_db):
    db_name, _db_url, env, storage_root, engine = disposable_db
    keys = _seed_rich_operational_and_settings_data(env, storage_root)

    res = _run_cli(env, "--json")
    assert res.returncode == 0, res.stderr
    plan = json.loads(res.stdout)

    assert plan["mode"] == "dry_run"
    assert plan["database"] == db_name
    assert plan["app_env"] == "development"
    assert plan["delete_counts"]["zones"] == 1
    assert plan["delete_counts"]["allergen_products"] == 1
    assert plan["delete_counts"]["immunotherapy_extract_settings"] == 1
    assert plan["delete_counts"]["immunotherapy_dilution_material"] == 1
    assert plan["delete_counts"]["pr_batch_counters"] == 1
    assert plan["delete_counts"]["immunotherapy_batch_counters"] == 1
    assert plan["delete_counts"]["files"] == 3
    assert plan["partial_delete_counts"]["users"] == {"delete": 2, "preserve": 1}
    assert plan["preserve_counts"]["stellergo_allergens"] == 1
    assert plan["preserve_counts"]["stellergo_templates"] == 1
    assert plan["preserve_counts"]["gst_policy_revisions"] == 1
    assert plan["preserve_counts"]["invoice_settings_revisions"] == 1
    assert plan["reconciliation_counts"]["gst_policy_revisions.actor_id"] == 1
    assert plan["reconciliation_counts"]["communication_configurations.created_by"] == 1
    assert set(plan["storage"]["keys"]) == {keys["op_key_1"], keys["op_key_2"], keys["op_key_missing"]}

    # Verify dry run modified nothing in DB or storage
    with engine.connect() as conn:
        assert conn.execute(text("SELECT count(*) FROM zones")).scalar_one() == 1
        assert conn.execute(text("SELECT count(*) FROM users")).scalar_one() == 3
    assert (storage_root / keys["op_key_1"]).is_file()
    assert (storage_root / keys["stellergo_photo_key"]).is_file()


def test_full_cleanup_preserves_super_admin_settings_and_resets_sequences(disposable_db):
    _db_name, _db_url, env, storage_root, engine = disposable_db
    keys = _seed_rich_operational_and_settings_data(env, storage_root)

    dry = json.loads(_run_cli(env, "--json").stdout)
    fp = dry["fingerprint"]

    res = _run_cli(env, "--execute", "--confirm-database-fingerprint", fp, "--json")
    assert res.returncode == 0, res.stderr
    report = json.loads(res.stdout)

    assert report["mode"] == "execute"
    assert report["fingerprint"] == fp
    assert report["storage"]["deleted"] == 2
    assert report["storage"]["missing"] == 1
    assert report["storage"]["failed"] == []

    # 1. All DELETE_TABLES are empty, Super Admin & its reservations survive, settings survive
    with engine.connect() as conn:
        for table in sorted(cleanup_mod.DELETE_TABLES):
            cnt = conn.execute(text(f'SELECT count(*) FROM public."{table}"')).scalar_one()
            assert cnt == 0, f"Expected 0 rows in {table}, found {cnt}"

        users = conn.execute(text("SELECT id, system_role, is_protected_system_admin, is_active FROM users")).all()
        assert len(users) == 1
        sa_id = users[0][0]
        assert users[0][1] == "super_admin" and users[0][2] is True and users[0][3] is True

        # Super Admin's identifier reservations are preserved; others removed
        res_users = set(conn.execute(text("SELECT DISTINCT user_id FROM account_identifier_reservations")).scalars())
        assert res_users == {sa_id}

        # Preserved settings still exist and actor FKs point to Super Admin
        assert conn.execute(text("SELECT count(*) FROM domain_policies")).scalar_one() == 1
        assert conn.execute(text("SELECT count(*) FROM role_hostnames")).scalar_one() == 1
        assert conn.execute(text("SELECT count(*) FROM communication_configurations")).scalar_one() == 1
        assert conn.execute(text("SELECT count(*) FROM gst_policy_revisions")).scalar_one() == 1
        assert conn.execute(text("SELECT count(*) FROM invoice_settings_revisions")).scalar_one() == 1
        assert conn.execute(text("SELECT count(*) FROM invoice_settings_requests")).scalar_one() == 1
        assert conn.execute(text("SELECT count(*) FROM free_kit_policy")).scalar_one() == 1
        assert conn.execute(text("SELECT count(*) FROM stellergo_allergens")).scalar_one() == 1
        assert conn.execute(text("SELECT count(*) FROM stellergo_templates")).scalar_one() == 1
        assert conn.execute(text("SELECT actor_id FROM gst_policy_revisions")).scalar_one() == sa_id
        assert conn.execute(text("SELECT created_by FROM communication_configurations")).scalar_one() == sa_id

        # 2. All user triggers are re-enabled (none left disabled)
        disabled = conn.execute(text("""
            SELECT c.relname || '.' || t.tgname
            FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
            JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND NOT t.tgisinternal AND t.tgenabled = 'D'
        """)).scalars().all()
        assert disabled == []

        # 3. Sequences restart from their initial values
        for seq in sorted(cleanup_mod.RESET_SEQUENCES):
            nxt = conn.execute(text(f"SELECT nextval('public.\"{seq}\"')")).scalar_one()
            expected = 2 if seq == "staff_account_number_seq" else 1
            assert nxt == expected, f"Sequence {seq} returned {nxt}, expected {expected}"

    # 4. Operational storage files deleted; Stellergo & invoice-settings files untouched
    assert not (storage_root / keys["op_key_1"]).exists()
    assert not (storage_root / keys["op_key_2"]).exists()
    assert (storage_root / keys["stellergo_photo_key"]).is_file()
    assert (storage_root / keys["stellergo_pdf_key"]).is_file()
    assert (storage_root / keys["invoice_enc_key"]).is_file()

    # 5. Readiness check passes AND protected Super Admin can log in through the real API!
    login_check = subprocess.run(
        [
            sys.executable, "-B", "-c",
            "from fastapi.testclient import TestClient; "
            "from app.main import app; "
            "from app.bootstrap import SUPER_ADMIN_EMAIL; "
            "from app.core.config import get_settings; "
            "client = TestClient(app); "
            "r_ready = client.get('/api/v1/health/readiness'); "
            "assert r_ready.status_code == 200, r_ready.text; "
            "origin = get_settings().allowed_origins[0]; "
            "r_login = client.post('/api/v1/auth/login', headers={'Origin': origin}, json={"
            "  'identifier': SUPER_ADMIN_EMAIL, "
            "  'password': get_settings().super_admin_initial_password.get_secret_value()"
            "}); "
            "assert r_login.status_code == 200, r_login.text; "
            "print('LOGIN_OK')",
        ],
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert login_check.returncode == 0, login_check.stderr + login_check.stdout
    assert "LOGIN_OK" in login_check.stdout


def test_fail_closed_guards_fingerprint_uat_and_unclassified_schema(disposable_db):
    db_name, _db_url, env, _storage_root, engine = disposable_db
    dry = json.loads(_run_cli(env, "--json").stdout)
    fp = dry["fingerprint"]

    # 1. Missing fingerprint
    r_missing = _run_cli(env, "--execute")
    assert r_missing.returncode == 1
    assert "fingerprint" in r_missing.stderr.lower()

    # 2. Wrong fingerprint
    r_wrong = _run_cli(env, "--execute", "--confirm-database-fingerprint", "0" * 32)
    assert r_wrong.returncode == 1
    assert "fingerprint" in r_wrong.stderr.lower()

    # 3. Production env blocked without --allow-uat + --confirm-uat-target
    prod_env = {**env, "APP_ENV": "production"}
    r_prod_block = _run_cli(prod_env, "--execute", "--confirm-database-fingerprint", fp)
    assert r_prod_block.returncode == 1
    assert "production" in r_prod_block.stderr.lower()

    r_prod_wrong_target = _run_cli(
        prod_env, "--execute", "--confirm-database-fingerprint", fp,
        "--allow-uat", "--confirm-uat-target", "wrong_db_name",
    )
    assert r_prod_wrong_target.returncode == 1
    assert "does not match" in r_prod_wrong_target.stderr.lower()

    # 4. Unclassified table fails closed on BOTH dry run and execute
    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE public.unclassified_drift_probe (id integer PRIMARY KEY)"))
    try:
        r_drift_dry = _run_cli(env)
        assert r_drift_dry.returncode == 1
        assert "unclassified_drift_probe" in r_drift_dry.stderr

        r_drift_exec = _run_cli(env, "--execute", "--confirm-database-fingerprint", fp)
        assert r_drift_exec.returncode == 1
        assert "unclassified_drift_probe" in r_drift_exec.stderr
    finally:
        with engine.begin() as conn:
            conn.execute(text("DROP TABLE public.unclassified_drift_probe"))

    # 5. Production env WITH explicit --allow-uat and exact --confirm-uat-target succeeds
    r_uat_ok = _run_cli(
        prod_env, "--execute", "--confirm-database-fingerprint", fp,
        "--allow-uat", "--confirm-uat-target", db_name, "--json",
    )
    assert r_uat_ok.returncode == 0, r_uat_ok.stderr
    assert json.loads(r_uat_ok.stdout)["mode"] == "execute"


def test_s3_storage_deletion_reports_deleted_missing_failed_and_blocks_preserved():
    from app.core.config import Settings
    from app.services.storage import S3Storage

    uid1 = str(uuid.uuid4())
    uid2 = str(uuid.uuid4())
    k_present = f"patients/{uid1}/documents/{uid2}.pdf"
    k_missing = f"mrs/{uid1}/documents/{uid2}.pdf"
    k_fail = f"kits/{uid1}/documents/{uid2}.pdf"
    k_stellergo = f"stellergo/allergens/{uid1}/photos/{uid2}.png"
    k_invoice = f"invoice-settings/{uid1}/documents/{uid2}.enc"

    class FakeS3Client:
        def __init__(self):
            self.objects = {k_present, k_fail, k_stellergo, k_invoice}
            self.deleted_calls = []

        def head_object(self, Bucket, Key):
            if Key not in self.objects:
                raise ClientError({"Error": {"Code": "404"}, "ResponseMetadata": {"HTTPStatusCode": 404}}, "HeadObject")
            return {"ContentLength": 10}

        def delete_object(self, Bucket, Key):
            if Key == k_fail:
                raise RuntimeError("transient S3 error")
            self.deleted_calls.append(Key)
            self.objects.discard(Key)

    fake_client = FakeS3Client()
    settings = Settings(
        database_url="postgresql://unused",
        storage_backend="s3",
        s3_bucket="evexia-uat-bucket",
        s3_region="ap-south-1",
    )
    storage = S3Storage(settings, client=fake_client)

    report = cleanup_mod._delete_storage_objects(
        storage, [k_present, k_missing, k_fail, k_stellergo, k_invoice]
    )
    assert report["deleted"] == 1
    assert report["missing"] == 1
    assert len(report["failed"]) == 3
    assert fake_client.deleted_calls == [k_present]
    assert k_stellergo in fake_client.objects
    assert k_invoice in fake_client.objects
