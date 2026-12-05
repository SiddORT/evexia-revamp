"""Synthetic catalogue only, guarded to the private authenticated-preview DB."""
import os
import uuid
from sqlalchemy import select
from sqlalchemy.engine import make_url
from app.core.config import get_settings
from app.db.session import session_factory
from app.db.models import User
from app.db.product_category_models import ProductCategory
from app.db.location_models import StorageLocation
from app.db.allergen_models import AllergenProduct


def seed():
    url = make_url(get_settings().database_url)
    socket = url.query.get("host", "")
    if (get_settings().app_env != "test" or os.environ.get("EVEXIA_ISOLATED_AUTH_PREVIEW") != "1"
            or url.database != "evexia_auth_preview_test" or url.host
            or not socket.startswith("/tmp/evexia-auth-preview.") or not socket.endswith("/socket")):
        raise RuntimeError("Product preview requires the private socket-only fixture.")
    with session_factory()() as db:
        owner = db.scalar(select(User).where(User.is_protected_system_admin.is_(True)))
        c = ProductCategory(id=uuid.uuid4(), name="Product reference fixture", description="", unit_price=0,
                            status="active", version=1, created_by=owner.id, updated_by=owner.id)
        l = StorageLocation(id=uuid.uuid4(), name="Product reference fixture", address="Synthetic laboratory",
                            status="active", version=1, created_by=owner.id, updated_by=owner.id)
        db.add_all([c, l])
        db.flush()
        for index in range(55):
            db.add(AllergenProduct(id=uuid.uuid4(), code=f"ALG-{80000+index}", name=f"Fixture pollen {index:03}",
                category_id=c.id, storage_location_id=l.id, category_name=c.name, storage_location_name=l.name,
                selling_price=None, gst=0, hsn_code=None, concentration="1:100",
                threshold_limit=0, mix=False, status="active", version=1,
                created_by=owner.id, updated_by=owner.id))
        db.commit()
        return owner.email


if __name__ == "__main__":
    print(seed())
