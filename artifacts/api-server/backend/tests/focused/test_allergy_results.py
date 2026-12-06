"""Synthetic, disposable PostgreSQL and parser checks; never uses configured DATABASE_URL.

Run: PYTHONPATH=artifacts/api-server/backend python -m unittest discover \
  -s artifacts/api-server/backend/tests/focused -p test_allergy_results.py -v
"""
import base64
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
import getpass
import importlib.util
from io import BytesIO
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from types import SimpleNamespace
import unittest
import uuid
from unittest.mock import patch

from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi import HTTPException, FastAPI
from fastapi.testclient import TestClient
from pydantic import SecretStr, ValidationError
from reportlab.pdfgen.canvas import Canvas
from sqlalchemy import create_engine, text, select
from sqlalchemy.orm import Session
from app.core.config import Settings
from app.core.security import utcnow
from app.db import models  # register metadata only; no DB connection
from app.db.allergy_schedule_models import AllergyAppointment
from app.db.allergy_result_models import AllergyConducted, AllergyReport, AllergyResultRevision
from app.schemas.allergy_results import AllergyResultInput, AllergyReviewInput, AllergyConductInput
from app.services import allergy_results as service
from app.services.allergy_schedule_contract import AppointmentCrypto
from app.services.allergy_extraction import inspect_pdf
from app.services.storage import LocalStorage, _validate_key

BACKEND = Path(__file__).resolve().parents[2]


def pdf_bytes(pages=1, content=True):
    data = BytesIO()
    pdf = Canvas(data, pagesize=(600, 800))
    for _ in range(pages):
        if content:
            for x, word in ((80, "Allergens"), (370, "Wheal"), (470, "Erythema")):
                pdf.drawString(x, 700, word)
            for y, name, wheal, erythema in ((660, "Synthetic Alpha", "9", "11"),
                                             (630, "Synthetic Beta", "", "3"),
                                             (600, "Synthetic Gamma", "7.5", "")):
                for x, value in ((80, name), (375, wheal), (475, erythema)):
                    pdf.drawString(x, y, value)
        pdf.showPage()
    pdf.save()
    return data.getvalue()


def result_body(revision=0, **updates):
    values = dict(expected_revision=revision, request_id=uuid.uuid4(), reviewed=True,
                  histamine=dict(wheal="10"), saline=dict(wheal="0"), rows=[
                      dict(name=f"Synthetic {i}", wheal=w, erythema="99")
                      for i, w in enumerate(("6", "9", "8", "7", "9.5", "10", "11", None, "0", "7.000001", "9.000000"))])
    values.update(updates)
    return AllergyResultInput(**values)


class ParserTests(unittest.TestCase):
    def test_real_text_page_row_alignment_and_missing_cells(self):
        value = inspect_pdf(pdf_bytes(pages=2))
        self.assertEqual(value["state"], "proposed")
        self.assertEqual(len(value["proposals"]), 6)
        for page in (1, 2):
            rows = [r for r in value["proposals"] if r["source_page"] == page]
            self.assertEqual([r["wheal"] for r in rows], ["9", None, "7.5"])
            self.assertEqual([r["erythema"] for r in rows], ["11", "3", None])
            self.assertTrue(all(r["uncertain"] for r in rows))
            for row in rows:
                self.assertTrue(any(e["page"] == page and e["row"] == row["source_row"]
                                    and e["text"] == row["raw_text"] for e in value["evidence"]))

    def test_encrypted_active_malformed_and_page_limit(self):
        from pypdf import PdfReader, PdfWriter
        for kind in ("encrypted", "active"):
            writer = PdfWriter()
            writer.append(PdfReader(BytesIO(pdf_bytes())))
            if kind == "encrypted":
                writer.encrypt("synthetic-test-password")
            else:
                writer.add_js("app.alert('synthetic')")
            data = BytesIO()
            writer.write(data)
            with self.assertRaises(ValueError):
                inspect_pdf(data.getvalue(), validate=True)
        for content in (b"not a PDF", pdf_bytes(pages=13), b"%PDF-" + b"0" * (10 * 1024 * 1024)):
            with self.assertRaises(ValueError):
                inspect_pdf(content, validate=True)

    def test_blank_pdf_manual_fallback(self):
        value = inspect_pdf(pdf_bytes(content=False))
        self.assertEqual(value["state"], "manual_required")
        self.assertEqual(value["proposals"], [])

    def test_decimal_and_review_contract(self):
        for wrong in ("-1", "NaN", "1e1", "1.0000001", "1001", "09"):
            with self.assertRaises(ValidationError):
                result_body(histamine=dict(wheal=wrong))
        for wrong in (dict(reviewed=False), dict(reviewed=1), dict(rows=[dict(name="!!!")]),
                      dict(rows=[dict(name="Histamine")]),
                      dict(rows=[dict(name="same"), dict(name="Same")])):
            with self.assertRaises(ValidationError):
                result_body(**wrong)
        body = result_body(histamine=dict(wheal=""), saline=dict(wheal="0"))
        self.assertIsNone(body.histamine.wheal)
        self.assertEqual(body.saline.wheal, "0")


class ResultDatabaseTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not shutil.which("initdb"):
            raise RuntimeError("Disposable PostgreSQL binaries required; configured databases are never a fallback.")
        cls.cluster = tempfile.TemporaryDirectory(prefix="allergy-results-db-")
        root = Path(cls.cluster.name)
        cls.pgdata, cls.socket = root / "data", root / "socket"
        cls.socket.mkdir()
        env = {k: os.environ[k] for k in ("PATH", "LANG", "LC_ALL", "LD_LIBRARY_PATH", "HOME") if k in os.environ}
        subprocess.run(["initdb", "-D", str(cls.pgdata), "-A", "trust", "--no-locale", "-E", "UTF8"],
                       stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, env=env, check=True)
        subprocess.run(["pg_ctl", "-D", str(cls.pgdata), "-l", str(root / "postgres.log"),
                        "-o", f"-F -h '' -k {cls.socket} -p 16588", "-w", "start"],
                       stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, env=env, check=True)
        cls.engine = create_engine(f"postgresql+psycopg://{getpass.getuser()}@/postgres?host={cls.socket}&port=16588",
                                   hide_parameters=True)

    @classmethod
    def tearDownClass(cls):
        cls.engine.dispose()
        subprocess.run(["pg_ctl", "-D", str(cls.pgdata), "-m", "immediate", "-w", "stop"],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
        cls.cluster.cleanup()

    def setUp(self):
        self.storage = tempfile.TemporaryDirectory(prefix="allergy-report-files-")
        os.chmod(self.storage.name, 0o700)
        self.addCleanup(self.storage.cleanup)
        key = base64.b64encode(bytes(range(32))).decode()
        index = base64.b64encode(bytes(range(32, 64))).decode()
        self.settings = Settings.model_construct(
            database_url="unused-disposable-only", jwt_secret=SecretStr("synthetic-signing-key-not-for-deployment"),
            directory_encryption_keys=SecretStr(json.dumps({"primary": key})),
            directory_encryption_key_id="primary", directory_index_key=SecretStr(index),
            storage_backend="local", local_storage_root=self.storage.name,
            max_upload_bytes=10 * 1024 * 1024, scanner_backend="unavailable",
        )
        self.addCleanup(patch.stopall)
        patch.object(service, "get_settings", return_value=self.settings).start()
        # Only pre-existing auth/directory readiness is replaced. Every new
        # ownership query, row lock, retention trigger and encryption is real.
        patch.object(service.schedules, "authorize", side_effect=lambda db, actor, **kw: actor).start()
        patch.object(service.schedules, "audit").start()
        patch.object(service.schedules, "public", side_effect=lambda row: dict(
            id=row.id, patient_name="Synthetic Patient", doctor_name="Synthetic Doctor", mr_name="Synthetic MR",
            venue="Synthetic venue", scheduled_at=row.scheduled_at, status=row.status, version=row.version)).start()
        self.db = Session(self.engine, expire_on_commit=False)
        self.addCleanup(self.db.close)
        with self.engine.begin() as con:
            con.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public"))
            for table in ("users", "doctor_directory", "mr_profiles", "patient_directory"):
                con.execute(text(f"CREATE TABLE {table}(id uuid PRIMARY KEY)"))
            con.execute(text("CREATE FUNCTION inventory_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ "
                             "BEGIN RAISE EXCEPTION 'immutable'; END $$"))
            AllergyAppointment.__table__.create(con)
            path = BACKEND / "alembic/versions/0135_allergy_results.py"
            spec = importlib.util.spec_from_file_location("allergy_results_migration_test", path)
            migration = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(migration)
            with Operations.context(MigrationContext.configure(con)):
                migration.upgrade()
        self.appointment = uuid.uuid4()
        self.doctor_id, self.mr_id, self.patient = (uuid.uuid4() for _ in range(3))
        self.doctor = SimpleNamespace(role="doctor", user=SimpleNamespace(id=uuid.uuid4()),
                                      doctor=SimpleNamespace(id=self.doctor_id, mrId=self.mr_id))
        self.mr = SimpleNamespace(role="mr", user=SimpleNamespace(id=uuid.uuid4()), mr=SimpleNamespace(id=self.mr_id))
        with self.engine.begin() as con:
            for table, values in (("users", [self.doctor.user.id, self.mr.user.id]),
                                  ("doctor_directory", [self.doctor_id]), ("mr_profiles", [self.mr_id]),
                                  ("patient_directory", [self.patient])):
                for value in values:
                    con.execute(text(f"INSERT INTO {table}(id) VALUES (:v)"), {"v": value})
            con.execute(AllergyAppointment.__table__.insert().values(
                id=self.appointment, request_id=uuid.uuid4(), doctor_id=self.doctor_id, patient_id=self.patient,
                mr_id=self.mr_id, doctor_user_id=self.doctor.user.id, mr_user_id=self.mr.user.id,
                scheduled_at=utcnow() + timedelta(days=1), status="confirmed", version=2,
                created_by=self.doctor.user.id, created_at=utcnow(), confirmed_by=self.mr.user.id,
                confirmed_at=utcnow(), payload_ciphertext="v1:synthetic-schedule-fixture"))

    def test_original_participants_after_remapping_and_guessed_identity(self):
        self.doctor.doctor.mrId = uuid.uuid4()  # current mapping never replaces saved ownership
        self.assertEqual(service.detail(self.db, self.doctor, self.appointment)["revision"], 0)
        self.assertEqual(service.detail(self.db, self.mr, self.appointment)["revision"], 0)
        intruder = SimpleNamespace(role="mr", user=SimpleNamespace(id=uuid.uuid4()), mr=SimpleNamespace(id=self.mr_id))
        with self.assertRaises(HTTPException) as error:
            service.detail(self.db, intruder, self.appointment)
        self.assertEqual(error.exception.status_code, 404)

    def test_conducted_repeat_and_competing_participants(self):
        def mark(actor):
            with Session(self.engine) as db:
                return service.conduct(db, actor, self.appointment, AllergyConductInput(expected_version=2))
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(mark, (self.doctor, self.mr)))
        self.assertEqual(results[0]["conducted"], results[1]["conducted"])
        first = service.conduct(self.db, self.doctor, self.appointment, AllergyConductInput(expected_version=2))
        self.assertEqual(first["appointment"]["status"], "confirmed")
        self.assertEqual(len(list(self.db.scalars(select(AllergyConducted)))), 1)

    def test_pending_cannot_be_conducted_or_silently_confirmed(self):
        self.db.execute(text("UPDATE allergy_appointments SET status='pending',version=1,confirmed_by=NULL,confirmed_at=NULL"))
        self.db.commit()
        with self.assertRaises(HTTPException):
            service.conduct(self.db, self.doctor, self.appointment, AllergyConductInput(expected_version=2))
        self.db.rollback()
        self.assertEqual(self.db.get(AllergyAppointment, self.appointment).status, "pending")

    def test_manual_exact_ranking_review_and_stale_edits(self):
        body = result_body()
        value = service.save(self.db, self.mr, self.appointment, body)
        ranked = value["results"]["ranked_rows"]
        self.assertEqual([r["wheal"] for r in ranked], ["11", "10", "9.5", "9", "9.000000", "8", "7.000001", "7", "6", "0", None])
        self.assertEqual([r["wheal"] for r in ranked if r["rule_match"]], ["9", "9.000000", "8", "7"])
        self.assertIsNone(value["doctor_review"])
        service.review(self.db, self.doctor, self.appointment, AllergyReviewInput(expected_revision=1))
        self.assertIsNotNone(service.detail(self.db, self.mr, self.appointment)["doctor_review"])
        next_body = result_body(1, histamine=dict(wheal=None))
        value = service.save(self.db, self.doctor, self.appointment, next_body)
        self.assertIsNone(value["doctor_review"])
        self.assertTrue(all(r["rule_match"] is None for r in value["results"]["ranked_rows"]))
        self.assertEqual(len(value["history"]), 2)
        for action in (
                lambda: service.save(self.db, self.mr, self.appointment, result_body()),
                lambda: service.review(self.db, self.doctor, self.appointment, AllergyReviewInput(expected_revision=1)),
                lambda: service.review(self.db, self.mr, self.appointment, AllergyReviewInput(expected_revision=2))):
            with self.assertRaises(HTTPException):
                action()
            self.db.rollback()
        self.assertEqual(service.save(self.db, self.mr, self.appointment, body)["revision"], 2)
        cipher = self.db.scalar(select(AllergyResultRevision.payload_ciphertext).limit(1))
        self.assertTrue(cipher.startswith("v1:"))
        self.assertNotIn("Synthetic", cipher)

    def test_report_failure_is_private_and_retry_is_digest_bound(self):
        request = uuid.uuid4()
        value = service.upload(self.db, self.mr, self.appointment, request, b"bad PDF", self.settings)
        self.assertEqual(value["reports"][0]["state"], "failed")
        again = service.upload(self.db, self.mr, self.appointment, request, b"bad PDF", self.settings)
        self.assertEqual(len(again["reports"]), 1)
        with self.assertRaises(HTTPException):
            service.upload(self.db, self.mr, self.appointment, request, b"different PDF", self.settings)
        self.db.rollback()
        with self.assertRaises(HTTPException):
            service.source(self.db, self.mr, self.appointment, value["reports"][0]["id"], self.settings)

    def test_clean_pdf_custody_source_and_provenance(self):
        data = pdf_bytes()
        from app.services.verification import verify as real_verify
        scanner = SimpleNamespace(scan=lambda data, settings: "clean")
        with patch.object(service, "verify", side_effect=lambda stream, name, media, settings:
                          real_verify(stream, name, media, settings, scanner=scanner)):
            value = service.upload(self.db, self.mr, self.appointment, uuid.uuid4(), data, self.settings)
        report = value["reports"][0]
        self.assertEqual(report["state"], "ready")
        self.assertEqual(service.source(self.db, self.doctor, self.appointment, report["id"], self.settings), data)
        p = report["extraction"]["proposals"][0]
        body = result_body(rows=[dict(name=p["name"], wheal=p["wheal"], erythema=p["erythema"],
            source_report_id=report["id"], source_page=p["source_page"], source_row=p["source_row"])])
        saved = service.save(self.db, self.doctor, self.appointment, body)
        evidence = saved["results"]["provenance"]["entries"][0]
        self.assertEqual(evidence["kind"], "participant_corrected_extraction")
        self.assertEqual(evidence["raw_text"], p["raw_text"])
        # Generic file routes have no corresponding metadata; even an Admin
        # cannot resolve the report ID into the generic table.
        from app.services.files import get_record
        fake_db = SimpleNamespace(scalar=lambda query: None)
        with self.assertRaises(Exception) as error:
            get_record(fake_db, SimpleNamespace(role="super_admin"), report["id"], "download")
        self.assertEqual(error.exception.status, 404)
        self.assertEqual(_validate_key(service.report_key(self.appointment, report["id"])), ("pdf", str(report["id"])))

    def test_missing_scan_never_attaches_source(self):
        value = service.upload(self.db, self.doctor, self.appointment, uuid.uuid4(), pdf_bytes(), self.settings)
        self.assertEqual(value["reports"][0]["state"], "failed")
        self.assertIn("scan", value["reports"][0]["message"])

    def test_request_boundaries_and_doctor_path_allowlist(self):
        from app.api.v1.allergy_schedules import router, participant
        from app.api.deps import require_cookie_origin, _doctor_allergy_results_allowed
        from app.db.session import get_db
        from app.core.request_limits import RequestSizeLimit, body_limit
        app = FastAPI()
        app.include_router(router, prefix="/api/v1")
        app.add_middleware(RequestSizeLimit, max_upload_bytes=self.settings.max_upload_bytes)
        app.dependency_overrides[participant] = lambda: self.mr
        app.dependency_overrides[get_db] = lambda: self.db
        app.dependency_overrides[get_settings] = lambda: self.settings
        app.dependency_overrides[require_cookie_origin] = lambda: None
        with patch.object(service, "authorized", return_value=(self.mr, None)), patch("app.services.files.quota"):
            client = TestClient(app)
            base = f"/api/v1/allergy-tests/{self.appointment}/reports?request_id={uuid.uuid4()}"
            self.assertEqual(client.post(base, content=b"{}", headers={"Content-Type": "application/json"}).status_code, 415)
            self.assertEqual(client.post(base, content=b"0" * (10 * 1024 * 1024 + 1),
                                         headers={"Content-Type": "application/pdf"}).status_code, 413)
            detail = service.snapshot(self.db, self.db.get(AllergyAppointment, self.appointment))
            with patch.object(service, "upload", return_value=detail) as uploaded:
                size = 2 * 1024 * 1024
                self.assertEqual(client.post(base, content=b"0" * size,
                                 headers={"Content-Type": "application/pdf"}).status_code, 200)
                self.assertEqual(len(uploaded.call_args.args[4]), size)
            self.assertEqual(body_limit("POST", f"/api/v1/allergy-tests/{self.appointment}/results",
                                        20 * 1024 * 1024), 1048576)
        prefix = f"/api/v1/allergy-tests/{self.appointment}"
        for suffix in ("conducted", "results", "review", "reports"):
            self.assertTrue(_doctor_allergy_results_allowed("POST", f"{prefix}/{suffix}"))
        for method, path in (("POST", prefix + "/confirm"), ("DELETE", prefix),
                             ("GET", prefix + "/files"), ("GET", prefix + "/reports/x/source")):
            self.assertFalse(_doctor_allergy_results_allowed(method, path))

    def test_competing_edits_retain_one_revision_and_reject_stale_writer(self):
        def save(actor):
            with Session(self.engine) as db:
                try:
                    return service.save(db, actor, self.appointment, result_body())["revision"]
                except HTTPException as error:
                    db.rollback()
                    return error.status_code
        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = sorted(pool.map(save, (self.doctor, self.mr)))
        self.assertEqual(outcomes, [1, 409])

    def test_cross_appointment_source_and_retention(self):
        with self.assertRaises(HTTPException):
            service.save(self.db, self.mr, self.appointment, result_body(rows=[
                dict(name="Synthetic source", source_report_id=uuid.uuid4(), source_page=1, source_row=1)]))
        self.db.rollback()
        service.save(self.db, self.mr, self.appointment, result_body())
        from sqlalchemy.exc import DBAPIError
        with self.assertRaises(DBAPIError):
            self.db.execute(text("DELETE FROM allergy_result_revisions"))
        self.db.rollback()
        # Missing new guards fail readiness rather than allowing unretained writes.
        self.db.execute(text("DROP TRIGGER allergy_conducted_guard ON allergy_conducted"))
        self.db.commit()
        with self.assertRaises(service.schedules.SchedulingUnavailable):
            service.detail(self.db, self.doctor, self.appointment)

    def test_interrupted_processing_closes_explicitly_and_cannot_publish_later(self):
        row = AllergyReport(id=uuid.uuid4(), appointment_id=self.appointment,
            actor_id=self.mr.user.id, request_id=uuid.uuid4(), recorded_at=utcnow() - timedelta(minutes=4),
            state="processing", checksum="a" * 64, size=10)
        row.payload_ciphertext = service.crypto().seal(row.id, {"message": "Synthetic interrupted processing"})
        self.db.add(row)
        self.db.commit()
        value = service.reconcile_report(self.db, self.doctor, self.appointment, row.id)
        self.assertEqual(value["reports"][0]["state"], "failed")
        from sqlalchemy.exc import DBAPIError
        with self.assertRaises(DBAPIError):
            self.db.execute(text("UPDATE allergy_reports SET state='ready' WHERE id=:id"), dict(id=row.id))
        self.db.rollback()

    def test_unresolved_histamine_saves_incomplete_entry_without_flags(self):
        value = service.save(self.db, self.doctor, self.appointment,
            result_body(histamine=dict(wheal=None, raw_wheal="unreadable synthetic control")))
        self.assertEqual(value["results"]["histamine"]["raw_wheal"], "unreadable synthetic control")
        self.assertTrue(all(r["rule_match"] is None for r in value["results"]["ranked_rows"]))

    def test_predecessor_details_and_existing_mr_confirmation_without_activation(self):
        for table in ("allergy_clinical_reviews", "allergy_result_revisions", "allergy_reports", "allergy_conducted"):
            self.db.execute(text(f"DROP TABLE {table} CASCADE"))
        self.db.execute(text("CREATE TABLE alembic_version(version_num text NOT NULL)"))
        self.db.execute(text("INSERT INTO alembic_version VALUES ('0134_spotlight_category_merge')"))
        self.db.execute(text("UPDATE allergy_appointments SET status='pending', version=1, confirmed_by=NULL, confirmed_at=NULL"))
        self.db.commit()
        value = service.detail(self.db, self.mr, self.appointment)
        self.assertFalse(value["results_available"])
        self.assertEqual(value["appointment"]["status"], "pending")
        from app.schemas.allergy_schedules import Confirmation
        from app.services import allergy_schedule_mail
        with patch.object(service.schedules.AppointmentCrypto, "open", return_value={}), \
             patch.object(service.schedules, "get_settings", return_value=self.settings), \
             patch.object(allergy_schedule_mail, "intent", return_value=uuid.uuid4()) as intent:
            appointment, event = service.schedules.confirm(self.db, self.mr, self.appointment,
                                                          Confirmation(expected_version=1))
            self.assertEqual(appointment["status"], "confirmed")
            self.assertIsNotNone(event)
            self.assertEqual(intent.call_count, 1)
            # Existing retry does not enqueue another confirmation notification.
            _, repeated = service.schedules.confirm(self.db, self.mr, self.appointment,
                                                    Confirmation(expected_version=1))
            self.assertIsNone(repeated)
            self.assertEqual(intent.call_count, 1)
        value = service.detail(self.db, self.mr, self.appointment)
        self.assertFalse(value["results_available"])
        self.assertEqual(value["appointment"]["status"], "confirmed")
        self.assertEqual(self.db.scalars(text("SELECT version_num FROM alembic_version")).all(),
                         ["0134_spotlight_category_merge"])
        self.assertIsNone(self.db.scalar(text("SELECT to_regclass('allergy_result_revisions')")))


from app.core.config import get_settings  # dependency override key, no invocation

if __name__ == "__main__":
    unittest.main()
