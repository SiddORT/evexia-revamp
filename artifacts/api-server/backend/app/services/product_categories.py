from decimal import Decimal
import uuid
from sqlalchemy import delete, func, select, or_
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from app.core.security import utcnow
from app.db.models import AuditEvent
from app.db.product_category_models import ProductCategory, ProductCategoryTag, ProductCategoryTagAssignment, normalized_name
from app.schemas.product_categories import exact_price, normalize_category_tag
from app.schemas.rates import display_rate
from app.services.zones import label
from app.services.master_policy import authorize_master


class ProductCategoryError(Exception):
    def __init__(self, message="Allergen category persistence is unavailable. Your draft is preserved; retry later.",
                 status=503, code="product_category_unavailable"):
        self.message, self.status, self.code = message, status, code


def transaction(db, work):
    try:
        return work()
    except IntegrityError as exc:
        db.rollback()
        if getattr(getattr(exc.orig, "diag", None), "constraint_name", None) == "uq_product_category_live_name":
            raise ProductCategoryError("A non-deleted allergen category already uses this name. Review current records.",
                                   409, "product_category_duplicate") from None
        raise ProductCategoryError() from None
    except SQLAlchemyError:
        db.rollback()
        raise ProductCategoryError() from None
    except Exception:
        db.rollback()
        raise


def authorize(db, actor, action=None):
    return authorize_master(db, actor, "product_category", action, error=ProductCategoryError)


def projection(db, row):
    from app.services.record_updates import record_update
    tags = list(db.scalars(select(ProductCategoryTag.name).join(
        ProductCategoryTagAssignment, ProductCategoryTagAssignment.tag_id == ProductCategoryTag.id).where(
        ProductCategoryTagAssignment.category_id == row.id).order_by(ProductCategoryTagAssignment.position)))
    return dict(id=row.id, name=row.name, description=row.description, tags=tags, unit_price=display_rate(row.unit_price), status=row.status, version=row.version,
                createdBy=label(db, row.created_by), updatedBy=label(db, row.updated_by),
                createdAt=row.created_at, updatedAt=row.updated_at, **record_update(db, row, "product_category"))


def normalize_filter_tags(tags):
    if not tags:
        return []
    if len(tags) > 20:
        raise ProductCategoryError("Filter by at most 20 tags.", 422, "product_category_invalid_tags")
    keys, seen = [], set()
    for raw in tags:
        try:
            key = normalize_category_tag(raw).casefold()
        except ValueError as exc:
            raise ProductCategoryError(str(exc), 422, "product_category_invalid_tags") from None
        if key not in seen:
            keys.append(key)
            seen.add(key)
    return keys


def predicates(query="", status="all", min_price=None, max_price=None, tags=None):
    try:
        low = Decimal(exact_price(min_price)) if min_price not in (None, "") else None
        high = Decimal(exact_price(max_price)) if max_price not in (None, "") else None
    except ValueError:
        raise ProductCategoryError("Price bounds must be non-negative decimals with at most 12 integer and 6 fractional digits.", 422, "product_category_invalid_bounds") from None
    if low is not None and high is not None and low > high:
        raise ProductCategoryError("Minimum price must not exceed maximum price.", 422, "product_category_invalid_bounds")
    result = [ProductCategory.deleted_at.is_(None)]
    term = " ".join(query.split())
    if term:
        term = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        result.append(or_(ProductCategory.name.ilike("%" + term + "%", escape="\\"),
                          ProductCategory.description.ilike("%" + term + "%", escape="\\")))
    if status != "all":
        result.append(ProductCategory.status == status)
    if low is not None:
        result.append(ProductCategory.unit_price >= low)
    if high is not None:
        result.append(ProductCategory.unit_price <= high)
    tag_keys = normalize_filter_tags(tags)
    if tag_keys:
        result.append(
            select(ProductCategoryTagAssignment.category_id)
            .join(ProductCategoryTag, ProductCategoryTag.id == ProductCategoryTagAssignment.tag_id)
            .where(
                ProductCategoryTagAssignment.category_id == ProductCategory.id,
                ProductCategoryTag.normalized_key.in_(tag_keys),
            )
            .exists()
        )
    return result


def listing(db, actor, query, status, limit, offset, min_price=None, max_price=None, tags=None):
    def work():
        authorize(db, actor)
        total = db.scalar(select(func.count()).select_from(ProductCategory).where(ProductCategory.deleted_at.is_(None)))
        filters = predicates(query, status, min_price, max_price, tags)
        filtered = db.scalar(select(func.count()).select_from(ProductCategory).where(*filters))
        rows = db.scalars(select(ProductCategory).where(*filters).order_by(
            ProductCategory.created_at.desc(), ProductCategory.id.desc()).limit(limit).offset(offset))
        result = dict(items=[projection(db, row) for row in rows], total=total, filtered=filtered,
                      limit=limit, offset=offset)
        db.commit()
        return result
    return transaction(db, work)


def audit(db, actor, row, operation):
    db.add(AuditEvent(actor_id=actor.user.id, session_id=actor.session_id, action="product_category_" + operation,
                      resource_type="product_category", resource_id=row.id, outcome="success",
                      request_id=db.info.get("request_id"), created_at=row.updated_at))


def assign_tags(db, row, names):
    # Lock vocabulary keys in a consistent order across concurrent categories.
    # ON CONFLICT waits for a racing committed spelling; never overwrites it.
    by_key = {name.casefold(): name for name in names}
    ids = {}
    for key in sorted(by_key):
        db.execute(pg_insert(ProductCategoryTag).values(
            id=uuid.uuid4(), name=by_key[key], normalized_key=key
        ).on_conflict_do_nothing(index_elements=["normalized_key"]))
        ids[key] = db.scalar(select(ProductCategoryTag.id).where(ProductCategoryTag.normalized_key == key))
    db.execute(delete(ProductCategoryTagAssignment).where(ProductCategoryTagAssignment.category_id == row.id))
    for position, key in enumerate(by_key):
        db.add(ProductCategoryTagAssignment(category_id=row.id, tag_id=ids[key], position=position))
    db.flush()


def tag_suggestions(db, actor, query, limit, excluded):
    def work():
        authorize(db, actor)
        # Literal substring matching, never SQL wildcard interpretation.
        term = " ".join(query.split()).casefold()
        term = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        statement = select(ProductCategoryTag).where(
            ProductCategoryTag.normalized_key.like("%" + term + "%", escape="\\"))
        if excluded:
            keys = [" ".join(name.split()).casefold() for name in excluded]
            statement = statement.where(ProductCategoryTag.normalized_key.not_in(keys))
        rows = list(db.scalars(statement.order_by(ProductCategoryTag.normalized_key).limit(limit + 1)))
        result = dict(items=[row.name for row in rows[:limit]], has_more=len(rows) > limit)
        db.commit()
        return result
    return transaction(db, work)


def insert(db, actor, body):
    now = utcnow()
    row = ProductCategory(name=body.name, description=body.description, unit_price=Decimal(body.unit_price), status=body.status,
                      created_by=actor.user.id, updated_by=actor.user.id, created_at=now, updated_at=now)
    db.add(row)
    db.flush()
    assign_tags(db, row, body.tags)
    audit(db, actor, row, "create")
    return row


def create(db, actor, body):
    def work():
        current = authorize(db, actor, "add")
        result = projection(db, insert(db, current, body))
        db.commit()
        return result
    return transaction(db, work)


def find(db, record_id):
    row = db.scalar(select(ProductCategory).where(ProductCategory.id == record_id, ProductCategory.deleted_at.is_(None))
                    .execution_options(populate_existing=True).with_for_update())
    if not row:
        raise ProductCategoryError("Allergen category not found. It may have been deleted.", 404, "not_found")
    return row


def detail(db, actor, record_id):
    def work():
        authorize(db, actor)
        result = projection(db, find(db, record_id))
        db.commit()
        return result
    return transaction(db, work)


def mutate(db, actor, record_id, body, operation):
    def work():
        current = authorize(db, actor, "delete" if operation == "delete" else "edit")
        row = find(db, record_id)
        if row.version != body.expected_version:
            raise ProductCategoryError("Allergen category changed. Your draft is not saved. Review current details before retrying.",
                                   409, "product_category_stale")
        now = utcnow()
        if operation == "delete":
            row.deleted_at, row.deleted_by = now, current.user.id
        else:
            row.status = body.status
            if operation == "edit":
                row.name = body.name
                row.description = body.description
                # Hidden form fields must not rewrite historical saved prices.
                if "unit_price" in body.model_fields_set:
                    row.unit_price = Decimal(body.unit_price)
                if "tags" in body.model_fields_set:
                    assign_tags(db, row, body.tags)
        row.version += 1
        row.updated_at, row.updated_by = now, current.user.id
        audit(db, current, row, operation)
        db.flush()
        result = projection(db, row)
        db.commit()
        return result
    return transaction(db, work)
