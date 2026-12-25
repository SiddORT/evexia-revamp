from sqlalchemy import func, select, or_, text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from app.core.security import utcnow
from app.db.models import AuditEvent
from app.db.vendor_models import Vendor
from app.services.zones import label
from app.services.auth import revalidate_identity
from app.schemas.vendors import ADDRESS_FIELDS, BUSINESS_FIELDS
from app.services import directory_runtime as encrypted
from app.services.directory_inventory import DirectoryCryptoError

SEARCH_FIELDS = (
    "vendorName", "gstNo", "registeredAddress",
    *ADDRESS_FIELDS,
    "contactPersonName", "emailId", "phoneNo",
)


def require_split_address(db):
    columns = tuple(f"{field}_ciphertext" for field in ADDRESS_FIELDS)
    present = set(db.scalars(text(
        "SELECT attname FROM pg_attribute "
        "WHERE attrelid=to_regclass('vendors') "
        "AND attname = ANY(:columns) AND NOT attisdropped "
        "AND atttypid='text'::regtype"
    ), {"columns": list(columns)}))
    if present != set(columns):
        raise VendorError("Vendor split address storage is not active.", 503, "vendor_address_unavailable")


class VendorError(Exception):
    def __init__(self, message="Vendor persistence is unavailable. Your draft is preserved; retry later.",
                 status=503, code="vendor_unavailable"):
        self.message, self.status, self.code = message, status, code


def transaction(db, work):
    try:
        return work()
    except IntegrityError as exc:
        db.rollback()
        constraint = getattr(getattr(exc.orig, "diag", None), "constraint_name", None)
        if constraint in ("uq_vendor_live_name", "uq_vendor_live_gst"):
            field = "name" if constraint.endswith("name") else "GST number"
            raise VendorError(f"A non-deleted vendor already uses this {field}. Review current records.",
                              409, "vendor_duplicate") from None
        raise VendorError() from None
    except DirectoryCryptoError:
        db.rollback()
        raise VendorError() from None
    except SQLAlchemyError:
        db.rollback()
        raise VendorError() from None
    except Exception:
        db.rollback()
        raise


def authorize(db, actor, action=None):
    from app.services.master_policy import authorize_master
    current = authorize_master(db, actor, "vendor", action, error=VendorError)
    encrypted.ready(db)
    return current


def projection(db, row):
    from app.services.record_updates import record_update
    values = {field: getattr(row, field) for field in BUSINESS_FIELDS}
    for field in ADDRESS_FIELDS:
        if values[field] is None:
            values[field] = ""
    return dict(id=row.id, **values, version=row.version,
                createdBy=label(db, row.created_by), updatedBy=label(db, row.updated_by),
                createdAt=row.created_at, updatedAt=row.updated_at, **record_update(db, row, "vendor"))


def predicates(query="", status="all"):
    result = [Vendor.deleted_at.is_(None)]
    if query.strip():
        raise VendorError("Encrypted searches must use the bounded authorized scan.", 503)
    if status != "all":
        result.append(Vendor.status == status)
    return result


FILTER_CHOICE_LIMIT = 10000


def has_encrypted_filters(query="", state="", city=""):
    return bool(query.strip() or state.strip() or city.strip())


def search_records(db, query="", status="all", state="", city=""):
    q = " ".join(query.split())
    st = state.strip().casefold()
    ct = city.strip().casefold()

    def matches(row):
        if st and (row.state or "").strip().casefold() != st:
            return False
        if ct and (row.city or "").strip().casefold() != ct:
            return False
        # One field at a time, so a match stops further decryption. Name and GST
        # number come first and are not encrypted.
        return not q or any(encrypted.match(q, getattr(row, field)) for field in SEARCH_FIELDS)

    try:
        with encrypted.crypto_scope(db):
            rows = encrypted.complete(db, Vendor, predicates("", status),
                matches, result_limit=encrypted.EXPORT_SCAN_LIMIT, authenticate=False)
    except encrypted.ExportLimitError:
        raise VendorError("Search exceeds the secure scan limit. Narrow status filters; no partial results returned.",
                          409, "vendor_search_limit") from None
    return sorted(rows, key=lambda row: (row.created_at, row.id), reverse=True)


def filters(db, actor):
    def work():
        authorize(db, actor)
        rows = list(db.execute(select(
            Vendor.id, Vendor.state_ciphertext, Vendor.city_ciphertext,
        ).where(Vendor.deleted_at.is_(None))
            .order_by(Vendor.id).limit(FILTER_CHOICE_LIMIT + 1)))
        if len(rows) > FILTER_CHOICE_LIMIT:
            raise VendorError("Vendor filters exceed 10,000 vendor records. No partial choices were loaded.",
                              409, "vendor_filter_limit")
        states_set, cities_set = set(), set()
        state_cities = {}
        with encrypted.crypto_scope(db) as crypto:
            for row in rows:
                st = (crypto.decrypt("vendors", row.id, "state", row.state_ciphertext) or "").strip()
                ct = (crypto.decrypt("vendors", row.id, "city", row.city_ciphertext) or "").strip()
                if st:
                    states_set.add(st)
                if ct:
                    cities_set.add(ct)
                if st and ct:
                    state_cities.setdefault(st, set()).add(ct)
        key_sort = lambda v: (v.casefold(), v)
        result = dict(
            states=sorted(states_set, key=key_sort),
            cities=sorted(cities_set, key=key_sort),
            citiesByState={
                st: sorted(cts, key=key_sort)
                for st, cts in sorted(state_cities.items(), key=lambda pair: key_sort(pair[0]))
            },
            limit=FILTER_CHOICE_LIMIT,
        )
        db.commit()
        return result
    return transaction(db, work)


def listing(db, actor, query, status, limit, offset, state="", city=""):
    def work():
        authorize(db, actor)
        total = db.scalar(select(func.count()).select_from(Vendor).where(Vendor.deleted_at.is_(None)))
        if has_encrypted_filters(query, state, city):
            matches = search_records(db, query, status, state=state, city=city)
            filtered, rows = len(matches), matches[offset:offset + limit]
        else:
            clauses = predicates("", status)
            filtered = db.scalar(select(func.count()).select_from(Vendor).where(*clauses))
            rows = db.scalars(select(Vendor).where(*clauses).order_by(
                Vendor.created_at.desc(), Vendor.id.desc()).limit(limit).offset(offset))
        result = dict(items=[projection(db, row) for row in rows], total=total, filtered=filtered,
                      limit=limit, offset=offset)
        db.commit()
        return result
    return transaction(db, work)


def audit(db, actor, row, operation):
    db.add(AuditEvent(actor_id=actor.user.id, session_id=actor.session_id, action="vendor_" + operation,
                      resource_type="vendor", resource_id=row.id, outcome="success",
                      request_id=db.info.get("request_id"), created_at=row.updated_at))


def insert(db, actor, body):
    now = utcnow()
    row = Vendor(**{field: getattr(body, field, None) for field in BUSINESS_FIELDS},
                 created_by=actor.user.id, updated_by=actor.user.id, created_at=now, updated_at=now)
    db.add(row)
    db.flush()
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
    row = db.scalar(select(Vendor).where(Vendor.id == record_id, Vendor.deleted_at.is_(None))
                    .execution_options(populate_existing=True).with_for_update())
    if not row:
        raise VendorError("Vendor not found. It may have been deleted.", 404, "not_found")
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
            raise VendorError("Vendor changed. Your draft is not saved. Reload current details or discard explicitly.",
                              409, "vendor_stale")
        now = utcnow()
        if operation == "delete":
            row.deleted_at, row.deleted_by = now, current.user.id
        else:
            row.status = body.status
            if operation == "edit":
                for field in BUSINESS_FIELDS:
                    setattr(row, field, getattr(body, field))
        row.version += 1
        row.updated_at, row.updated_by = now, current.user.id
        audit(db, current, row, operation)
        db.flush()
        result = projection(db, row)
        db.commit()
        return result
    return transaction(db, work)
