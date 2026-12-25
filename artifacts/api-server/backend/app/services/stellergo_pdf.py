"""Explicit saved-version PDF custody; file verification is NOT semantic proof."""
import io
import logging
import re
import uuid
from app.core.security import utcnow
from app.services.storage import get_storage
from app.services.verification import verify
from app.services.stellergo import authorize, fail, version_row, view, read_private

RENDERER = "stellergo-a4-v1"
logger = logging.getLogger(__name__)
_PARSER_STATUS_RE = re.compile(r"parser_status=([a-z0-9_]+)")


def _diagnostic_reason(stage: str, exc: Exception, scanner_status: str | None = None) -> str:
    if stage == "size_limit":
        return "exceeds_10mib"
    if stage == "scanner":
        return f"scanner_{scanner_status or 'unknown'}"
    if stage == "storage_put":
        return "storage_put_failed"
    if stage == "storage_head":
        return "stored_metadata_mismatch" if isinstance(exc, ValueError) else "storage_head_failed"
    message = str(exc) if isinstance(exc, ValueError) else ""
    match = _PARSER_STATUS_RE.search(message)
    if match:
        return f"parser_{match.group(1)}"
    lowered = message.lower()
    if "active or embedded content" in lowered:
        return "active_content"
    if "size limit" in lowered:
        return "upload_size_limit"
    if "time limit" in lowered:
        return "parser_timeout"
    if "unavailable" in lowered:
        return "parser_unavailable"
    return "verification_failed"


def bound_row(db, actor, template_id, version, source_digest):
    # Saving or exporting a version may be the first request for its retained PDF.
    authorize(db, actor, ("add", "edit", "export"))
    row = version_row(db, template_id, version, lock=True)
    if row.source_digest != source_digest:
        fail("PDF source does not match this immutable saved version.", 409)
    return row


def failed(db, actor, template_id, version, body):
    row = bound_row(db, actor, template_id, version, body.source_digest)
    if row.pdf["status"] != "ready":
        row.pdf = dict(status="failed", failure="Rendering failed. The template is saved; explicitly retry PDF generation.")
        db.commit()
    return view(db, row)


def persist(db, actor, template_id, version, source_digest, renderer, data, settings):
    row = bound_row(db, actor, template_id, version, source_digest)
    # The row lock serializes verification and publication. Ready is terminal,
    # including delayed duplicate submissions with different bytes.
    if row.pdf["status"] == "ready":
        return view(db, row)
    if renderer != RENDERER:
        fail("Unsupported Stellergo renderer identity.", 422)
    stage = "verify"
    scanner_status = None
    try:
        result = verify(io.BytesIO(data), "stellergo.pdf", "application/pdf", settings)
        scanner_status = result.scanner_status
        if result.size > 10 * 1024 * 1024:
            stage = "size_limit"
            raise ValueError("Unverified PDF")
        if result.scanner_status != "clean":
            stage = "scanner"
            raise ValueError("Unverified PDF")
        stage = "storage_put"
        key = f"stellergo/templates/{template_id}/versions/{version}/pdf/{uuid.uuid4()}.pdf"
        storage = get_storage(settings)
        metadata = storage.put(key, io.BytesIO(data), "application/pdf")
        stage = "storage_head"
        if (metadata.content_type, metadata.size, metadata.checksum) != (
                "application/pdf", result.size, result.checksum) or storage.head(key) != metadata:
            raise ValueError("Stored metadata mismatch")
        # Renderer and source_digest are a client assertion binding this exact
        # version. Scanning/format checks do NOT attest rendered text or layout.
        row.pdf = dict(status="ready", key=key, checksum=result.checksum, size=result.size,
            content_type="application/pdf", renderer=renderer, source_digest=source_digest,
            saved_at=utcnow().isoformat())
    except Exception as exc:
        # No provider/parser exception text or private paths reach the client.
        logger.warning(
            "stellergo_pdf_persist_failed template_id=%s version=%s stage=%s error_type=%s reason=%s size=%s",
            template_id,
            version,
            stage,
            type(exc).__name__,
            _diagnostic_reason(stage, exc, scanner_status),
            len(data),
        )
        row.pdf = dict(status="failed", failure="PDF verification or private storage failed. The template is saved; explicitly retry PDF generation.")
    db.commit()
    return view(db, row)


def read(db, actor, template_id, version, settings):
    authorize(db, actor)
    row = version_row(db, template_id, version)
    if row.pdf["status"] != "ready":
        fail("This version is saved but has no ready retained PDF. Generate it explicitly.", 409)
    return read_private(row.pdf, settings, "PDF")
