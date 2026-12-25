"""Report grants: View (any report grant) reads; only Export releases a file."""
from sqlalchemy import text

from app.services import mr_orders
from app.services.capability_policy import allowed, readable


def ready(db):
    """Readiness guard for the saved-role grants added at 0166."""
    if not db.scalar(text("""
        SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='custom_roles'::regclass
          AND conname='ck_custom_roles_permissions'
          AND pg_get_constraintdef(oid) LIKE '%report_order_details.view%')
    """)):
        raise RuntimeError("Report permission contract required")


def authorize(db, actor, resource, *, export=False):
    """Keeps the financial-writer locks; no Settlements grant is involved."""
    from app.services.immunotherapy import ImmError
    current = mr_orders.authorize(db, actor, resource, "export" if export else None)
    # MR identities pass the shared order workflow but hold no report grant.
    if not (allowed(current, resource, "export") if export else readable(current, resource)):
        raise ImmError("Access denied", 403, "access_denied")
    return current
