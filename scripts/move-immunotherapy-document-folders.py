#!/usr/bin/env python3
"""Explicit bounded host operation; no app startup, DDL, approval or rendering.

Requires the separately authorized enable-readable-it-document-folders.sql.
Use the saved UUID AND exact saved number. Repeat a successful bounded batch
until it reports zero. Originals are retained; never delete them by directory.
"""
import argparse
from pathlib import Path
import sys
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "artifacts/api-server/backend"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--order-id", required=True, type=uuid.UUID)
    parser.add_argument("--saved-number", required=True)
    parser.add_argument("--limit", type=int, default=25, choices=range(1, 101))
    parser.add_argument("--apply", action="store_true", required=True)
    args = parser.parse_args()
    from app.db import models  # noqa: F401 -- register mappings, not application startup
    from app.db.session import session_factory
    from app.core.config import get_settings
    from app.services.storage import get_storage
    from app.services.immunotherapy_box_labels import MAX_PDF_BYTES
    from app.services.immunotherapy_document_namespace import transition_batch
    try:
        settings = get_settings()
        storage = get_storage(settings.model_copy(update={"max_upload_bytes": max(settings.max_upload_bytes, MAX_PDF_BYTES)}))
        with session_factory()() as db:
            moved = transition_batch(db, storage, args.order_id, args.saved_number, limit=args.limit)
            db.commit()
        print(f"Moved {moved} retained document references. Original objects retained. No PDFs generated.")
        return 0
    except Exception as error:
        print(f"Move blocked ({type(error).__name__}). No batch references committed; originals retained. "
              "Resolve the prerequisite or storage failure, then repeat the same bounded operation.", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
