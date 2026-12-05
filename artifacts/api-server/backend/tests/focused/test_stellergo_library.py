"""Prepared database-free cases; not executed as part of source-only delivery.

Disposable PostgreSQL/browser cases are specified in docs/stellergo-library-handoff.md.
"""
import unittest
import uuid
from types import SimpleNamespace
from unittest.mock import Mock, patch

from pydantic import ValidationError
from app.schemas.stellergo import StellergoSave, StellergoAllergenSave
from app.services import stellergo, stellergo_pdf
from app.services.storage import _validate_key, ObjectMetadata


class SourceContracts(unittest.TestCase):
    def setUp(self):
        self.ids = [uuid.uuid4() for _ in range(5)]
        self.body = dict(request_id=self.ids[0], id=self.ids[1], expected_version=0,
            name="Authored form", heading="Blank test", language_ids=self.ids[2:],
            items=[dict(id=uuid.uuid4(), revision=1)])

    def test_exactly_three_distinct_languages(self):
        StellergoSave(**self.body)
        for languages in (self.ids[2:4], [self.ids[2]] * 3, self.ids):
            with self.assertRaises(ValidationError):
                StellergoSave(**dict(self.body, language_ids=languages))

    def test_duplicate_allergen_and_mixed_legacy_rows_rejected(self):
        item = self.body["items"][0]
        with self.assertRaises(ValidationError):
            StellergoSave(**dict(self.body, items=[item, item]))
        legacy = dict(id=uuid.uuid4(), photo_id=uuid.uuid4(),
                      texts={str(i): "Authored" for i in self.ids[2:]})
        with self.assertRaises(ValidationError):
            StellergoSave(**dict(self.body, items=[item, legacy]))

    def test_no_automatic_translation_or_symbol_only_authored_names(self):
        for texts in ({}, {self.ids[2]: "!!!"}):
            with self.assertRaises(ValidationError):
                StellergoAllergenSave(id=self.ids[1], expected_revision=0,
                                     name="Entry", texts=texts)

    def test_private_namespaces_and_hostile_paths(self):
        owner, photo = self.ids[:2]
        self.assertEqual(_validate_key(f"stellergo/allergens/{owner}/photos/{photo}.png"), ("png", str(photo)))
        self.assertEqual(_validate_key(f"stellergo/{owner}/photos/{photo}.jpg"), ("jpg", str(photo)))
        self.assertEqual(_validate_key(f"stellergo/templates/{owner}/versions/1/pdf/{photo}.pdf"), ("pdf", str(photo)))
        for key in (f"stellergo/allergens/{owner}/photos/../{photo}.png",
                    f"stellergo/templates/{owner}/versions/0/pdf/{photo}.pdf",
                    f"stellergo/allergens/{owner}/photos/{photo}.pdf",
                    f"stellergo/templates/{owner}/versions/1/pdf/{photo}.png"):
            with self.assertRaises(ValueError):
                _validate_key(key)


class PdfCustody(unittest.TestCase):
    def setUp(self):
        self.db = Mock()
        self.template_id = uuid.uuid4()
        self.row = SimpleNamespace(snapshot={"id": str(self.template_id), "version": 1},
                                   source_digest="a" * 64, pdf={"status": "pending"})
        self.settings = SimpleNamespace(max_upload_bytes=10485760)

    def persist(self, data=b"untrusted", source=None):
        return stellergo_pdf.persist(self.db, object(), self.template_id, 1,
            source or self.row.source_digest, stellergo_pdf.RENDERER, data, self.settings)

    def test_source_mismatch_never_verifies_or_stores(self):
        with patch.object(stellergo_pdf, "authorize"), patch.object(stellergo_pdf, "version_row", return_value=self.row), \
                patch.object(stellergo_pdf, "verify") as verify:
            with self.assertRaises(stellergo.StellergoError) as error:
                self.persist(source="b" * 64)
            self.assertEqual(error.exception.status_code, 409)
            verify.assert_not_called()

    def test_ready_is_terminal_and_replay_returns_first_pdf(self):
        self.row.pdf = dict(status="ready", key="retained")
        with patch.object(stellergo_pdf, "authorize"), patch.object(stellergo_pdf, "version_row", return_value=self.row) as locked, \
                patch.object(stellergo_pdf, "verify") as verify:
            self.assertEqual(self.persist()["pdf"], self.row.pdf)
            locked.assert_called_once_with(self.db, self.template_id, 1, lock=True)
            verify.assert_not_called()
            self.db.commit.assert_not_called()

    def test_scanner_failure_does_not_turn_saved_template_into_failed_save(self):
        verified = SimpleNamespace(size=12, scanner_status="unavailable")
        with patch.object(stellergo_pdf, "authorize"), patch.object(stellergo_pdf, "version_row", return_value=self.row), \
                patch.object(stellergo_pdf, "verify", return_value=verified), \
                patch.object(stellergo_pdf, "get_storage") as storage:
            result = self.persist()
            self.assertEqual(result["pdf"]["status"], "failed")
            self.assertEqual(result["version"], 1)
            storage.assert_not_called()
            self.db.commit.assert_called_once()

    def test_metadata_mismatch_never_marks_ready(self):
        verified = SimpleNamespace(size=12, scanner_status="clean", checksum="b" * 64)
        storage = Mock()
        storage.put.return_value = ObjectMetadata("application/pdf", 12, "c" * 64)
        with patch.object(stellergo_pdf, "authorize"), patch.object(stellergo_pdf, "version_row", return_value=self.row), \
                patch.object(stellergo_pdf, "verify", return_value=verified), \
                patch.object(stellergo_pdf, "get_storage", return_value=storage):
            self.assertEqual(self.persist()["pdf"]["status"], "failed")
            storage.head.assert_not_called()
