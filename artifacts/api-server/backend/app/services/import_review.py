"""Bind create-only confirmation to the complete, freshly validated review.

The file/session/reference signature remains part of the binding. Eligibility
and normalized aggregate content are added only after all validation finishes.
No uploaded bytes, plaintext records or reusable review state are persisted.
"""
import hashlib
import hmac
import json

from app.core.config import get_settings


def review_stamp(signature, rows):
    message = json.dumps(
        ["eligible-import-v1", signature, rows],
        sort_keys=True, ensure_ascii=True, default=str, separators=(",", ":"),
    ).encode()
    return hmac.new(get_settings().signing_key.encode(), message, hashlib.sha256).hexdigest()


def eligible(rows):
    return [row for row in rows if not row["errors"]]


def outcome(rows, imported, skipped_count=None, **extra):
    skipped = [dict(row=row["row"], errors=list(row["errors"])) for row in rows if row["errors"]]
    return dict(imported=imported, skipped=len(skipped) if skipped_count is None else skipped_count,
                skippedRows=skipped, **extra)
