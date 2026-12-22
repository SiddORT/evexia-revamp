import hashlib
import io
import unittest
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import Mock, patch

from pydantic import ValidationError

from app.api.deps import _doctor_best_practice_request_allowed
from app.core.admin_capabilities import ADMIN_RESOURCE_ACTIONS
from app.services.auth import Identity
from app.services.capability_policy import allowed
from app.db.episode_models import (
    BestPracticeAttachment, BestPracticeAudience, BestPracticeItem,
    BestPracticeProgress, BestPracticeRevision,
)
from app.schemas.best_practices import BestPracticeSave
from app.services import best_practices
from app.services.file_policy import FileError
from app.services.storage import ObjectMetadata, _validate_key
from app.services.verification import VerifiedUpload, _validate_video_container, validated_extension


class BestPracticeContracts(unittest.TestCase):
    def test_new_capability_is_explicitly_assignable(self):
        self.assertEqual(ADMIN_RESOURCE_ACTIONS["best_practices"], ("manage",))
        staff_user = SimpleNamespace(system_role="staff", is_active=True,
                                     is_protected_system_admin=False, token_version=1, identity_version=1)
        granted = Identity(staff_user, staff=object(), zone_grants=frozenset({"best_practices.manage"}))
        denied = Identity(staff_user, staff=object(), zone_grants=frozenset())
        self.assertTrue(allowed(granted, "best_practices", "manage"))
        self.assertFalse(allowed(denied, "best_practices", "manage"))
        super_admin_user = SimpleNamespace(system_role="super_admin", is_active=True,
                                           is_protected_system_admin=True, token_version=1, identity_version=1)
        self.assertTrue(allowed(Identity(super_admin_user), "best_practices", "manage"))

    def test_doctor_routes_allow_only_library_reads_and_progress(self):
        base = "/api/v1/doctor/best-practices"
        revision = str(uuid.uuid4())
        self.assertTrue(_doctor_best_practice_request_allowed("GET", f"{base}/{revision}/file"))
        self.assertTrue(_doctor_best_practice_request_allowed("POST", f"{base}/{revision}/open"))
        self.assertTrue(_doctor_best_practice_request_allowed("POST", f"{base}/{revision}/complete"))
        for method, path in (
            ("PUT", f"{base}/{revision}/complete"),
            ("GET", f"{base}/{revision}/complete"),
            ("POST", f"{base}/{revision}/file"),
            ("GET", f"{base}/{revision}/other"),
            ("POST", f"{base}/"),
        ):
            self.assertFalse(_doctor_best_practice_request_allowed(method, path))

    def test_editor_contract_requires_valid_content_and_target(self):
        common = dict(kind="faq", title="Safe storage", body="Keep materials dry.",
                      audienceAll=True, doctorIds=[])
        self.assertEqual(BestPracticeSave(**common).title, "Safe storage")
        invalid = [
            dict(common, title="!!!"),
            dict(common, audienceAll=False),
            dict(common, kind="pdf"),
            dict(common, kind="video_link", videoUrl="javascript:alert(1)"),
            dict(common, kind="video_upload", attachmentId=None),
        ]
        for values in invalid:
            with self.subTest(values=values), self.assertRaises(ValidationError):
                BestPracticeSave(**values)

    def test_video_container_signatures_and_private_keys(self):
        def box(kind, payload=b"data"):
            return (8 + len(payload)).to_bytes(4, "big") + kind + payload

        _validate_video_container(box(b"ftyp", b"isom0000") + box(b"moov") + box(b"mdat"), "mp4")
        webm = b"\x1a\x45\xdf\xa3" + b"\x18\x53\x80\x67" + b"\x16\x54\xae\x6b" + b"\x1f\x43\xb6\x75"
        _validate_video_container(webm, "webm")
        for data, ext in ((b"not a movie", "mp4"), (b"\x1a\x45\xdf\xa3" + b"x" * 24, "webm")):
            with self.assertRaises(ValueError):
                _validate_video_container(data, ext)

        attachment_id = uuid.uuid4()
        self.assertEqual(validated_extension("course.pdf"), "pdf")
        self.assertEqual(validated_extension("course.mp4"), "mp4")
        self.assertEqual(_validate_key(f"best-practices/{attachment_id}.webm"), ("webm", str(attachment_id)))
        with self.assertRaises(ValueError):
            _validate_key(f"best-practices/{attachment_id}.jpg")

    def test_approved_video_providers_embed_and_other_https_links_fall_back(self):
        _, youtube = best_practices._url_values("https://www.youtube.com/watch?v=abcdefghijk")
        _, vimeo = best_practices._url_values("https://vimeo.com/12345678")
        _, fallback = best_practices._url_values("https://videos.example.org/lesson")
        self.assertEqual(youtube, "https://www.youtube-nocookie.com/embed/abcdefghijk")
        self.assertEqual(vimeo, "https://player.vimeo.com/video/12345678")
        self.assertIsNone(fallback)
        for url in ("http://videos.example.org/lesson", "https://user:pass@videos.example.org/lesson"):
            with self.assertRaises(FileError):
                best_practices._url_values(url)
        self.assertIsNone(best_practices._url_values(
            "https://youtube.com.evil.example/watch?v=abcdefghijk")[1])

    def test_private_file_integrity_is_checked_and_audience_is_revalidated(self):
        revision = SimpleNamespace(attachment_id=uuid.uuid4())
        content = b"%PDF private course"
        asset = SimpleNamespace(
            id=revision.attachment_id, object_key=f"best-practices/{revision.attachment_id}.pdf",
            state="verified", scanner_status="clean", size=len(content),
            checksum=hashlib.sha256(content).hexdigest(), content_type="application/pdf",
            display_name="guide.pdf",
        )
        @contextmanager
        def source():
            yield io.BytesIO(content)
        storage = Mock()
        storage.get.return_value = source()
        db = Mock()
        db.get.return_value = asset
        with patch.object(best_practices, "_authorized_revision", return_value=(None, None, revision)) as authorize, \
                patch.object(best_practices, "get_storage", return_value=storage):
            data, media, name = best_practices.read_file(db, object(), uuid.uuid4(), SimpleNamespace())
        self.assertEqual((data, media, name), (content, "application/pdf", "guide.pdf"))
        self.assertEqual(authorize.call_count, 2)
        self.assertTrue(db.commit.called)

    def test_audience_query_requires_published_current_revision_or_matching_doctor(self):
        doctor = SimpleNamespace(id=uuid.uuid4())
        actor = object()
        db = Mock()
        db.scalar.return_value = None
        with patch.object(best_practices, "doctor_scope", return_value=(actor, doctor)):
            with self.assertRaises(FileError):
                best_practices._authorized_revision(db, actor, uuid.uuid4())
        query = str(db.scalar.call_args.args[0])
        self.assertIn("best_practice_items.state = :state_1", query)
        self.assertIn("best_practice_items.current_revision_id = best_practice_revisions.id", query)
        self.assertIn("best_practice_audiences.doctor_id = :doctor_id_1", query)

    def test_only_explicit_completion_sets_completed_timestamp(self):
        now = datetime.now(timezone.utc)
        doctor = SimpleNamespace(id=uuid.uuid4())
        user = SimpleNamespace(id=uuid.uuid4())
        actor = SimpleNamespace(user=user)
        revision = SimpleNamespace(id=uuid.uuid4())
        for complete, expected in ((False, "opened"), (True, "complete")):
            db = Mock()
            db.scalar.return_value = None
            with patch.object(best_practices, "_authorized_revision", return_value=(actor, doctor, revision)), \
                    patch.object(best_practices, "utcnow", return_value=now):
                result = best_practices.progress(db, actor, revision.id, complete=complete)
            self.assertEqual(result["status"], expected)
            self.assertEqual(result["openedAt"], now)
            self.assertEqual(result["completedAt"], now if complete else None)
            db.commit.assert_called_once()

    def test_doctor_payload_does_not_disclose_other_selected_recipients(self):
        revision = SimpleNamespace(id=uuid.uuid4(), attachment_id=None, video_url=None,
                                   audience_all=False, number=1, kind="faq", title="FAQ",
                                   body="Text", created_at=datetime.now(timezone.utc))
        item = SimpleNamespace(id=uuid.uuid4(), state="published", version=1, updated_at=revision.created_at)
        db = Mock()
        payload = best_practices._revision_view(db, revision, item, include_targets=False)
        self.assertEqual(payload["doctorIds"], [])
        self.assertEqual(payload["doctorTargets"], [])
        db.scalars.assert_not_called()

    def test_history_is_read_only_and_reports_only_recorded_states(self):
        now = datetime.now(timezone.utc)
        author = uuid.uuid4()
        item = SimpleNamespace(id=uuid.uuid4(), current_revision_id=None, state="archived",
                               version=4, updated_at=now)
        revisions = [SimpleNamespace(
            id=uuid.uuid4(), number=number, published=published, attachment_id=None, video_url=None,
            audience_all=True, kind="faq", title=f"V{number}", body="Text",
            created_at=now, created_by=author,
        ) for number, published in ((4, True), (3, True), (2, False), (1, None))]
        item.current_revision_id = revisions[0].id
        db = Mock()
        db.scalar.return_value = item
        db.scalars.return_value.all.return_value = revisions
        with patch.object(best_practices, "admin_scope") as scope, \
                patch.object(best_practices, "actor_labels", return_value={author: "EVX-1"}):
            result = best_practices.history(db, object(), item.id)
        scope.assert_called_once()
        self.assertEqual([row["state"] for row in result["items"]], ["archived", "published", "draft", None])
        self.assertEqual([row["current"] for row in result["items"]], [True, False, False, False])
        self.assertEqual({row["author"] for row in result["items"]}, {"EVX-1"})
        self.assertEqual((item.current_revision_id, item.state, item.version), (revisions[0].id, "archived", 4))
        db.add.assert_not_called()
        db.delete.assert_not_called()
        db.flush.assert_not_called()

    def test_history_and_revision_file_require_management_permission(self):
        db, storage = Mock(), Mock()
        denied = FileError(403, "denied", "Access denied")
        with patch.object(best_practices, "admin_scope", side_effect=denied), \
                patch.object(best_practices, "get_storage", return_value=storage):
            with self.assertRaises(FileError):
                best_practices.history(db, object(), uuid.uuid4())
            with self.assertRaises(FileError):
                best_practices.read_admin_file(db, object(), uuid.uuid4(), uuid.uuid4(), SimpleNamespace())
        db.scalar.assert_not_called()
        storage.get.assert_not_called()

    def test_unauthorized_private_file_never_reaches_storage(self):
        db = Mock()
        storage = Mock()
        with patch.object(best_practices, "_authorized_revision", side_effect=FileError(404, "not_found", "Unavailable")), \
                patch.object(best_practices, "get_storage", return_value=storage):
            with self.assertRaises(FileError):
                best_practices.read_file(db, object(), uuid.uuid4(), SimpleNamespace())
        storage.get.assert_not_called()

    def test_only_clean_scanned_uploads_are_saved_under_private_keys(self):
        content = b"%PDF verified course"
        checksum = hashlib.sha256(content).hexdigest()
        verified = VerifiedUpload("pdf", "application/pdf", len(content), checksum, "clean")
        metadata = ObjectMetadata("application/pdf", len(content), checksum)
        storage = Mock()
        storage.put.return_value = metadata
        storage.head.return_value = metadata
        current = SimpleNamespace(user=SimpleNamespace(id=uuid.uuid4()))
        settings = SimpleNamespace(max_upload_bytes=200 * 1024 * 1024,
                                   model_copy=lambda update: SimpleNamespace(**update))
        db = Mock()
        def persist_attachment(attachment):
            object_key = storage.put.call_args.args[0]
            attachment.id = uuid.UUID(object_key.split("/")[1].split(".")[0])
        db.add.side_effect = persist_attachment
        with patch.object(best_practices, "admin_scope", return_value=current), \
                patch.object(best_practices, "verify", return_value=verified) as scanner, \
                patch.object(best_practices, "get_storage", return_value=storage):
            result = best_practices.upload(db, object(), io.BytesIO(content), "course.pdf", "application/pdf", settings)
        key = storage.put.call_args.args[0]
        self.assertEqual(_validate_key(key)[0], "pdf")
        self.assertEqual(result["state"], "verified")
        self.assertEqual(result["scannerStatus"], "clean")
        scanner.assert_called_once()
        storage.head.assert_called_once_with(key)

    def test_upload_with_nonclean_scanner_result_never_reaches_storage(self):
        verified = VerifiedUpload("pdf", "application/pdf", 12, "a" * 64, "unavailable")
        current = SimpleNamespace(user=SimpleNamespace(id=uuid.uuid4()))
        settings = SimpleNamespace(max_upload_bytes=200 * 1024 * 1024,
                                   model_copy=lambda update: SimpleNamespace(**update))
        with patch.object(best_practices, "admin_scope", return_value=current), \
                patch.object(best_practices, "verify", return_value=verified), \
                patch.object(best_practices, "get_storage") as storage:
            with self.assertRaises(FileError):
                best_practices.upload(Mock(), object(), io.BytesIO(b"private"), "course.pdf", "application/pdf", settings)
        storage.assert_not_called()


if __name__ == "__main__":
    unittest.main()
