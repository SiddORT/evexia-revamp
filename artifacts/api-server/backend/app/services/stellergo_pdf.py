"""Explicit saved-version PDF custody; file verification is NOT semantic proof."""
import io
import uuid
from app.core.security import utcnow
from app.services.storage import get_storage
from app.services.verification import verify
from app.services.stellergo import authorize, fail, version_row, view, read_private

RENDERER = "stellergo-a4-v1"


def bound_row(db, actor, template_id, version, source_digest):
    authorize(db, actor)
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
    try:
        result = verify(io.BytesIO(data), "stellergo.pdf", "application/pdf", settings)
        if result.size > 10 * 1024 * 1024 or result.scanner_status != "clean":
            raise ValueError("Unverified PDF")
        key = f"stellergo/templates/{template_id}/versions/{version}/pdf/{uuid.uuid4()}.pdf"
        storage = get_storage(settings)
        metadata = storage.put(key, io.BytesIO(data), "application/pdf")
        if (metadata.content_type, metadata.size, metadata.checksum) != (
                "application/pdf", result.size, result.checksum) or storage.head(key) != metadata:
            raise ValueError("Stored metadata mismatch")
        # Renderer and source_digest are a client assertion binding this exact
        # version. Scanning/format checks do NOT attest rendered text or layout.
        row.pdf = dict(status="ready", key=key, checksum=result.checksum, size=result.size,
            content_type="application/pdf", renderer=renderer, source_digest=source_digest,
            saved_at=utcnow().isoformat())
    except Exception:
        # No provider/parser exception text or private paths reach the client.
        row.pdf = dict(status="failed", failure="PDF verification or private storage failed. The template is saved; explicitly retry PDF generation.")
    db.commit()
    return view(db, row)


def read(db, actor, template_id, version, settings):
    authorize(db, actor)
    row = version_row(db, template_id, version)
    if row.pdf["status"] != "ready":
        fail("This version is saved but has no ready retained PDF. Generate it explicitly.", 409)
    return read_private(row.pdf, settings, "PDF")
