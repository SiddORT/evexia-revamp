#!/usr/bin/env python3
"""One requested product operation, not a check, sweep, migration or approval.

Run from the project root with the application's normal configured environment.
Host-operator access is required. No credential or browser session is created,
replaced or impersonated. Output excludes all patient/Doctor/file details.
"""
import argparse
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "artifacts/api-server/backend"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--order", required=True, choices=["IT-0003", "IT-000003"])
    args = parser.parse_args()
    from sqlalchemy import select, text
    from app.db import models  # Register mappings without app startup.
    from app.db.immunotherapy_models import ImmunotherapyOrder
    from app.services.immunotherapy_document_compat import document_models
    from app.services.immunotherapy_document_scope import requested_box_order
    from app.db.session import session_factory
    from app.services.immunotherapy import ImmError
    from app.services.immunotherapy_box_labels import prepare_requested, status_view
    from app.services.immunotherapy_box_worker import process_one
    from app.services.immunotherapy_box_download import current_requested
    try:
        with session_factory()() as db:
            # This is a prerequisite of the explicitly requested operation, not
            # application readiness or a broader migration/release inspection.
            if not db.scalar(text("SELECT to_regclass('public.imm_label_states') IS NOT NULL"
                                  " AND to_regclass('public.imm_document_scopes') IS NOT NULL"
                                  " AND to_regclass('public.imm_document_objects') IS NOT NULL")):
                print(f"BLOCKED: {args.order} preparation requires the order-document schema (0124_it_order_documents). "
                      "No migration, approval, order edit or prescription copy was performed.")
                return 2
            def access():
                row = db.scalar(select(ImmunotherapyOrder).where(
                    ImmunotherapyOrder.number == args.order).with_for_update())
                if not row:
                    raise ImmError(f"{args.order} does not exist in the configured application database.", 404, "imm_not_found")
                if args.order == "IT-000003" and not requested_box_order(row):
                    raise ImmError("The saved order does not match the explicitly requested immutable identity.",
                                   403, "imm_document_scope")
                return row
            row = access()
            identity = row.id
            business_before = tuple(getattr(row, column.name) for column in row.__table__.columns)
            # Use the exact supported schema without starting the app, upgrading
            # the database, or enabling the shared worker.
            document_models(db)
            prepare_requested(db, access)
        # The exact same worker used after approval, restricted to this order.
        process_one(identity, kind="box-labels")
        with session_factory()() as db:
            ImmLabelState, _ = document_models(db)
            result = status_view(db.scalar(select(ImmLabelState).where(
                ImmLabelState.order_id == identity, ImmLabelState.kind == "box-labels")), can_recover=True)
            print(f"{args.order}: {result['state']}. {result['message']}")
            if result["state"] == "ready" and args.order == "IT-000003":
                # Shared checksum/current-revision retrieval, without writing
                # patient bytes to logs, public assets, or a second workspace copy.
                content, revision = current_requested(db, access)
                row = access()
                if tuple(getattr(row, column.name) for column in row.__table__.columns) != business_before:
                    raise ImmError("The saved order changed during preparation; inspect its current state.",
                                   409, "imm_order_changed")
                print(f"Private PDF retrieved: {len(content)} bytes; current revision {revision}. "
                      "Saved order business fields are unchanged. Open Print box labels on this order.")
            return 0 if result["state"] == "ready" else 2
    except ImmError as error:
        print("BLOCKED: " + error.message)
        return 2
    except Exception as error:
        print(f"BLOCKED: {args.order} preparation could not finish ({type(error).__name__}). "
              "No approval or order business-state change was requested; retained copy/job intents are recoverable.")
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
