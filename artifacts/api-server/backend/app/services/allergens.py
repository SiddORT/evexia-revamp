"""Protected singleton catalogue, optimistic writes and transaction-held references."""
from decimal import Decimal, InvalidOperation
import re
from sqlalchemy import func, select, or_
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from app.core.security import utcnow
from app.db.models import AuditEvent
from app.db.allergen_models import AllergenProduct, normalized_name
from app.db.product_category_models import ProductCategory
from app.db.location_models import StorageLocation
from app.schemas.allergens import BUSINESS_FIELDS
from app.schemas.product_categories import exact_price
from app.schemas.rates import display_rate
from app.services.zones import label
from app.services.auth import revalidate_identity
from app.services.allergen_choices import category_choice, is_dilution_category

REFERENCE_MODELS = {"categories": ProductCategory, "locations": StorageLocation}
ALLOWED_CONCENTRATIONS = ("0.2", "0.5", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10")
ALLOWED_CONCENTRATION_DECIMALS = {Decimal(value): value for value in ALLOWED_CONCENTRATIONS}
CONCENTRATION_VALUE = re.compile(r"([0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:\s*mg/ml)?", re.IGNORECASE)


def canonical_concentration(value):
    if value is None:
        return None
    trimmed = " ".join(str(value).split())
    if trimmed and len(trimmed) <= 32:
        match = CONCENTRATION_VALUE.fullmatch(trimmed)
        if match:
            try:
                return ALLOWED_CONCENTRATION_DECIMALS.get(Decimal(match.group(1)))
            except InvalidOperation:
                pass
    return None


class AllergenError(Exception):
    def __init__(self, message="Allergen persistence is unavailable. Your draft is preserved; retry later.",
                 status=503, code="allergen_unavailable"):
        self.message, self.status, self.code = message, status, code


def transaction(db, work):
    try:
        return work()
    except IntegrityError as exc:
        db.rollback()
        if getattr(getattr(exc.orig, "diag", None), "constraint_name", None) == "uq_allergen_live_name":
            raise AllergenError("A non-deleted product already uses this name. Review current records.", 409, "allergen_duplicate") from None
        raise AllergenError() from None
    except SQLAlchemyError:
        db.rollback()
        raise AllergenError() from None
    except Exception:
        db.rollback()
        raise


def authorize(db, actor):
    from app.services.zone_policy import lock_policy
    lock_policy(db)
    current = revalidate_identity(db, actor, lock=True)
    if not current.user.is_protected_system_admin or current.role != "super_admin" or "admin.access" not in current.permissions:
        raise AllergenError("Access denied", 403, "access_denied")
    return current


def authorize_catalogue(db, actor, action=None):
    from app.services.master_policy import authorize_master
    return authorize_master(db, actor, "allergen", action, error=AllergenError)


def reference_status(row):
    return "deleted" if row.deleted_at is not None else row.status


def projection(db, row):
    from app.services.record_updates import record_update
    from app.db.allergen_models import ImmunotherapyDilutionMaterial
    binding = db.get(ImmunotherapyDilutionMaterial, 1)
    category = db.get(ProductCategory, row.category_id)
    location = db.get(StorageLocation, row.storage_location_id)
    values = {field: getattr(row, field) for field in BUSINESS_FIELDS}
    for field in ("selling_price", "gst", "threshold_limit"):
        values[field] = display_rate(values[field]) if values[field] is not None else None
    return dict(id=row.id, code=row.code, inventoryOnly=bool(binding and binding.product_id == row.id), **values, version=row.version,
                category_name=row.category_name, storage_location_name=row.storage_location_name,
                category_status=reference_status(category), storage_location_status=reference_status(location),
                createdBy=label(db, row.created_by), updatedBy=label(db, row.updated_by),
                createdAt=row.created_at, updatedAt=row.updated_at, **record_update(db, row, "allergen"))


def literal_term(query):
    return " ".join(query.split()).replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def predicates(query="", status="all", min_price=None, max_price=None, category_id=None, storage_location_id=None, mix="all"):
    try:
        low = Decimal(exact_price(min_price)) if min_price not in (None, "") else None
        high = Decimal(exact_price(max_price)) if max_price not in (None, "") else None
    except ValueError:
        raise AllergenError("Price bounds must be non-negative decimals with at most 12 integer and 6 fractional digits.", 422, "allergen_invalid_bounds") from None
    if low is not None and high is not None and low > high:
        raise AllergenError("Minimum price must not exceed maximum price.", 422, "allergen_invalid_bounds")
    result = [AllergenProduct.deleted_at.is_(None)]
    term = literal_term(query)
    if term:
        pattern = "%" + term + "%"
        search_terms = [
            AllergenProduct.code.ilike(pattern, escape="\\"),
            AllergenProduct.name.ilike(pattern, escape="\\"),
            AllergenProduct.concentration.ilike(pattern, escape="\\"),
            AllergenProduct.category_name.ilike(pattern, escape="\\"),
            AllergenProduct.storage_location_name.ilike(pattern, escape="\\"),
        ]
        canonical = canonical_concentration(query)
        if canonical is not None:
            search_terms.append(AllergenProduct.concentration == canonical)
            search_terms.append(func.lower(AllergenProduct.concentration) == f"{canonical} mg/ml")
        result.append(or_(*search_terms))
    if status != "all":
        result.append(AllergenProduct.status == status)
    if category_id:
        result.append(AllergenProduct.category_id == category_id)
    if storage_location_id:
        result.append(AllergenProduct.storage_location_id == storage_location_id)
    if mix != "all":
        result.append(AllergenProduct.mix.is_(mix == "mix"))
    if low is not None:
        result.append(AllergenProduct.selling_price >= low)
    if high is not None:
        result.append(AllergenProduct.selling_price <= high)
    return result


def listing(db, actor, query="", status="all", limit=10, offset=0, **filters):
    def work():
        authorize_catalogue(db, actor)
        total = db.scalar(select(func.count()).select_from(AllergenProduct).where(AllergenProduct.deleted_at.is_(None)))
        conditions = predicates(query, status, **filters)
        filtered = db.scalar(select(func.count()).select_from(AllergenProduct).where(*conditions))
        rows = db.scalars(select(AllergenProduct).where(*conditions).order_by(
            AllergenProduct.created_at.desc(), AllergenProduct.id.desc()).limit(limit).offset(offset))
        result = dict(items=[projection(db, row) for row in rows], total=total, filtered=filtered, limit=limit, offset=offset)
        db.commit()
        return result
    return transaction(db, work)


def references(db, actor, kind, query="", limit=20, offset=0, include_unusable=False, include_dilution=False):
    def work():
        authorize_catalogue(db, actor)
        model = REFERENCE_MODELS[kind]
        conditions = [] if include_unusable else [model.deleted_at.is_(None), model.status == "active"]
        if kind == "categories" and not include_dilution:
            conditions.append(category_choice())
        term = literal_term(query)
        if term:
            conditions.append(model.name.ilike("%" + term + "%", escape="\\"))
        count = db.scalar(select(func.count()).select_from(model).where(*conditions))
        rows = db.scalars(select(model).where(*conditions).order_by(normalized_name(model.name), model.id).limit(limit).offset(offset))
        result = dict(items=[dict(id=row.id, name=row.name, status=reference_status(row)) for row in rows],
                      total=count, limit=limit, offset=offset)
        db.commit()
        return result
    return transaction(db, work)


def validate_references(db, body, existing=None, *, dilution=False):
    # SHARE locks serialize against reference edit/status/delete, held until the
    # catalogue commit. Never trust preflight choices or a prior import review.
    snapshots = {}
    for model, field, title in ((ProductCategory, "category_id", "Category"),
                                (StorageLocation, "storage_location_id", "Storage Location")):
        record_id = getattr(body, field)
        row = db.scalar(select(model).where(model.id == record_id).execution_options(populate_existing=True).with_for_update(read=True))
        retained = existing is not None and getattr(existing, field) == record_id
        if row is None or (not retained and reference_status(row) != "active"):
            raise AllergenError(f"{title} must be an active, non-deleted shared record. An unchanged saved reference may be retained.",
                               409, "allergen_reference_changed")
        if model is ProductCategory and not retained and not dilution and is_dilution_category(row.name):
            raise AllergenError("Dilution is an inventory category, not a selectable Allergen Category.",
                               409, "allergen_reference_changed")
        if not retained:
            snapshots["category_name" if field == "category_id" else "storage_location_name"] = row.name
    return snapshots


def audit(db, actor, row, operation):
    db.add(AuditEvent(actor_id=actor.user.id, session_id=actor.session_id, action="allergen_" + operation,
                      resource_type="allergen", resource_id=row.id, outcome="success", request_id=db.info.get("request_id"),
                      created_at=row.updated_at))


def assignments(body):
    values = {field: getattr(body, field) for field in BUSINESS_FIELDS}
    for field in ("selling_price", "gst", "threshold_limit"):
        values[field] = Decimal(values[field]) if values[field] is not None else None
    return values


def validate_hsn(db, body, existing=None, *, dilution=False):
    """Retain unchanged historical snapshots, never infer or rewrite them."""
    if existing is not None and body.hsn_code == existing.hsn_code and Decimal(body.gst) == existing.gst:
        return
    if body.hsn_code is None:
        if dilution:
            return
        raise AllergenError("HSN is required. Select an active HSN/GST mapping.", 422, "allergen_hsn_required")
    from app.db.hsn_models import HsnMapping
    mapping = db.scalar(select(HsnMapping).where(HsnMapping.code == body.hsn_code)
                        .execution_options(populate_existing=True).with_for_update(read=True))
    if mapping is None or mapping.status != "active" or mapping.gst != Decimal(body.gst):
        raise AllergenError("HSN and GST must match one active saved HSN mapping. Refresh choices; nothing was saved.",
                            409, "allergen_hsn_mismatch")


def insert(db, actor, body, *, dilution=False):
    if not dilution and body.threshold_limit is None:
        raise AllergenError("Low stock alert (ml) is required for a new product; zero is valid.",
                            422, "allergen_threshold_required")
    validate_hsn(db, body, dilution=dilution)
    snapshots = validate_references(db, body, dilution=dilution)
    now = utcnow()
    row = AllergenProduct(**assignments(body), **snapshots, created_by=actor.user.id, updated_by=actor.user.id,
                          created_at=now, updated_at=now)
    db.add(row)
    db.flush()
    audit(db, actor, row, "create")
    return row


def create(db, actor, body):
    def work():
        current = authorize_catalogue(db, actor, "add")
        result = projection(db, insert(db, current, body))
        db.commit()
        return result
    return transaction(db, work)


def setup_dilution(db, actor, body):
    """Explicit master setup; unchanged retry returns the original saved identity."""
    import hashlib
    from sqlalchemy import text
    from app.db.allergen_models import ImmunotherapyDilutionMaterial
    from app.services.immunotherapy import encode
    from app.services.zone_policy import lock_policy
    from app.services.pricing_rules import LOCK
    def work():
        lock_policy(db)
        db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": LOCK})
        current = authorize(db, actor)
        digest_payload = body.model_dump(mode="json")
        if "remark" not in body.model_fields_set:
            digest_payload.pop("remark", None)
        digest = hashlib.sha256(encode(digest_payload).encode()).hexdigest()
        binding = db.get(ImmunotherapyDilutionMaterial, 1)
        if binding:
            if (binding.request_id == body.idempotencyKey and binding.created_by == current.user.id
                    and binding.request_digest == digest):
                result = projection(db, db.get(AllergenProduct, binding.product_id))
                db.commit()
                return result
            raise AllergenError("A Dilution material is already bound. Manage that saved material in Allergens and Pricing Rules; setup cannot replace it.",
                                409, "allergen_dilution_bound")
        # Keep the original request digest/replay above fresh setup policy:
        # older committed No Mix requests must still recover their saved identity.
        if body.selling_price is not None or not body.mix or body.status != "active":
            raise AllergenError("Dilution setup requires Active, Mix and blank selling price. An optional nonnegative low stock alert in ml, including zero, is allowed; blank disables alerts. Enter the required concentration and GST explicitly. No prices or stock are seeded.",
                                422, "allergen_dilution_setup")
        row = insert(db, current, body, dilution=True)
        db.add(ImmunotherapyDilutionMaterial(id=1, product_id=row.id, request_id=body.idempotencyKey,
                                            request_digest=digest, created_by=current.user.id))
        db.flush()
        result = projection(db, row)
        db.commit()
        return result
    return transaction(db, work)


def find(db, record_id):
    row = db.scalar(select(AllergenProduct).where(AllergenProduct.id == record_id, AllergenProduct.deleted_at.is_(None))
                    .execution_options(populate_existing=True).with_for_update())
    if row is None:
        raise AllergenError("Product not found. It may have been deleted.", 404, "not_found")
    return row


def detail(db, actor, record_id):
    def work():
        authorize_catalogue(db, actor)
        result = projection(db, find(db, record_id))
        db.commit()
        return result
    return transaction(db, work)


def mutate(db, actor, record_id, body, operation):
    def work():
        current = authorize_catalogue(db, actor, "delete" if operation == "delete" else "edit")
        row = find(db, record_id)
        if row.version != body.expected_version:
            raise AllergenError("Product changed. Your draft is not saved. Review current details before retrying.", 409, "allergen_stale")
        now = utcnow()
        if operation == "delete":
            row.deleted_at, row.deleted_by = now, current.user.id
        else:
            row.status = body.status
            if operation == "edit":
                from app.db.allergen_models import ImmunotherapyDilutionMaterial
                binding = db.get(ImmunotherapyDilutionMaterial, 1)
                if binding and binding.product_id == row.id and not body.mix:
                    raise AllergenError("The bound Dilution material must remain Mix. Your draft is not saved.",
                                        422, "allergen_dilution_mix")
                dilution = bool(binding and binding.product_id == row.id)
                validate_hsn(db, body, row, dilution=dilution)
                if not dilution and row.threshold_limit is not None and body.threshold_limit is None:
                    raise AllergenError("A saved low stock threshold cannot be cleared for an ordinary product. Zero is valid.",
                                        422, "allergen_threshold_required")
                snapshots = validate_references(db, body, row, dilution=dilution)
                for field, value in assignments(body).items():
                    if field in ("selling_price", "remark") and field not in body.model_fields_set:
                        continue
                    setattr(row, field, value)
                for field, value in snapshots.items():
                    setattr(row, field, value)
        row.version += 1
        row.updated_at, row.updated_by = now, current.user.id
        audit(db, current, row, operation)
        db.flush()
        result = projection(db, row)
        db.commit()
        return result
    return transaction(db, work)
