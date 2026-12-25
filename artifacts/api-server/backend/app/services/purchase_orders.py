"""Exact, transactionally audited procurement; no browser ledger is consulted."""
import hashlib
import json
import uuid
from decimal import Decimal
from app.schemas.rates import rate, display_rate, source_decimal
from sqlalchemy import select, func, or_, delete, text
from sqlalchemy.exc import SQLAlchemyError
from app.core.security import utcnow
from app.db.models import AuditEvent
from app.db.purchase_order_models import PurchaseOrder as PO, PurchaseOrderLine as Line, PurchaseOrderAudit as Meta, PurchaseOrderRequest as Retry
from app.db.vendor_models import Vendor
from app.db.location_models import StorageLocation
from app.db.allergen_models import AllergenProduct
from app.schemas.purchase_orders import POInput
from app.services.allergens import authorize
from app.services.zones import label
from app.services.purchase_order_tax import tax_basis, supplier_state, calculate_components, COMPONENTS
from app.services.location_geography import geography
from app.services import procurement_documents as documents

MAX_TOTAL = 10000000000
MODELS = {"vendors": (Vendor, Vendor.vendorName), "locations": (StorageLocation, StorageLocation.name),
          "products": (AllergenProduct, AllergenProduct.name)}


class POError(Exception):
    def __init__(self, message="Purchase orders are unavailable. Your draft is preserved; retry later.",
                 status=503, code="po_unavailable"):
        self.message, self.status, self.code = message, status, code


def transaction(db, actor, work, *, action=None):
    try:
        from app.services.capability_policy import authorize as check
        current = check(db, actor, "purchase_order", action, error=POError)
        result = work(current)
        from app.services.record_updates import present_records
        result = present_records(db, "purchase_order", result)
        db.commit()
        return result
    except SQLAlchemyError:
        db.rollback()
        raise POError() from None
    except Exception:
        db.rollback()
        raise


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), default=str).encode()).hexdigest()


def locked_reference(db, kind, record_id):
    model, _ = MODELS[kind]
    row = db.scalar(select(model).where(model.id == record_id).with_for_update())
    # Vendors retain their existing any-non-deleted eligibility convention.
    if not row or row.deleted_at or (kind != "vendors" and row.status != "active"):
        raise POError(f"Selected {kind} record is no longer available. Choose a current record and review again.",
                      409, "po_reference_stale")
    return row


def projection(db, row):
    lines = db.scalars(select(Line).where(Line.order_id == row.id, Line.position >= 0).order_by(Line.position)).all()
    product_ids = {line.product_id for line in lines}
    products = {
        pid: (code, category_name)
        for pid, code, category_name in db.execute(
            select(AllergenProduct.id, AllergenProduct.code, AllergenProduct.category_name).where(AllergenProduct.id.in_(product_ids))
        ).all()
    } if product_ids else {}
    installed = db.scalar(text("SELECT to_regclass('purchase_receipts') IS NOT NULL"))
    receipt_count = db.scalar(text("SELECT count(*) FROM purchase_receipts WHERE po_id=:id AND status='active'"), {"id": row.id}) if installed else 0
    current_document = documents.latest_row(db, "po", row.id)
    return dict(id=str(row.id), number=row.number, version=row.version, activeReceiptCount=receipt_count,
                documentRevision=current_document.record_version if current_document else None, poDate=row.po_date.isoformat(),
                expectedDate=row.expected_date.isoformat(), vendorId=str(row.vendor_id), vendorName=row.vendor_name,
                locationId=str(row.location_id), locationName=row.location_name, status=row.status,
                subtotal=row.subtotal, gstAmount=row.gst_amount, total=row.total,
                taxBasis=row.tax_basis, taxComponents=row.tax_components,
                createdAt=row.created_at.isoformat(), updatedAt=row.updated_at.isoformat(), deletedAt=row.deleted_at,
                lines=[{**operational_line(db, line), "id": str(line.id),
                        "productCode": products.get(line.product_id, (None, None))[0],
                        "productCategory": products.get(line.product_id, (None, None))[1]} for line in lines])


def operational_line(db, line):
    saved = db.execute(text("""
        SELECT original_digest,normalized_ciphertext FROM quantity_precision_snapshots
        WHERE purpose='po_line' AND record_id=:id
    """), {"id": line.id}).mappings().one_or_none()
    return _operational(line, saved)


def operational_lines(db, lines):
    """`operational_line` for many lines with one boundary lookup: {line id: snapshot}."""
    from app.services.quantity_precision import snapshots
    saved = snapshots(db, "po_line", [line.id for line in lines])
    return {line.id: _operational(line, saved[str(line.id)]) for line in lines}


def _operational(line, saved):
    import json
    from app.services.quantity_precision import source_digest
    from app.services.inventory import InventoryCrypto
    from app.core.config import get_settings
    raw = json.dumps(line.snapshot, sort_keys=True, separators=(",", ":"))
    if saved and saved["original_digest"] == source_digest(raw):
        return InventoryCrypto(get_settings()).open(line.id, "po_line", saved["normalized_ciphertext"])
    return line.snapshot


def accepted_rate(line, field, maximum, saved):
    value = getattr(line, field)
    # Exact retained source strings are not a new rate decision. Preserve
    # historical precision independently for each rate on each saved line.
    if saved and value == saved[field]:
        return Decimal(value)
    try:
        if source_decimal(value) > maximum:
            raise ValueError("Original rate exceeds its supported maximum")
        return Decimal(rate(value, maximum))
    except ValueError:
        name = "Unit price" if field == "unitPrice" else "GST percentage"
        raise POError(f"{name} must be a non-negative plain decimal with up to six fractional digits, not above {maximum}.",
                      422, "po_rate") from None


def preview_data(db, body, existing=None):
    if any("unitPrice" not in line.model_fields_set or "gst" not in line.model_fields_set for line in body.lines):
        raise POError("This request was reviewed before editable PO rates were introduced. No new save was made. Review again with explicit unit price and GST for every line.",
                      409, "po_review_stale")
    generation = documents.context(body)
    previous = projection(db, existing) if existing else None
    vendor = None if previous and previous["vendorId"] == str(body.vendorId) else locked_reference(db, "vendors", body.vendorId)
    # Retained vendors keep captured tax identity, never silently adopt master changes.
    # Legacy edits explicitly capture the current, available vendor tax identity.
    if vendor is None and not previous.get("taxBasis"):
        vendor = locked_reference(db, "vendors", body.vendorId)
    gstin = vendor.gstNo if vendor else previous["taxBasis"]["supplierGstin"]
    basis = tax_basis(gstin, body.placeOfSupplyCode)
    location = None if previous and previous["locationId"] == str(body.locationId) else locked_reference(db, "locations", body.locationId)
    products = {}
    retained = {line["productId"]: line for line in previous["lines"]} if previous else {}
    saved_lines = {line["id"]: line for line in previous["lines"]} if previous else {}
    used_lines = set()
    for line in body.lines:
        if line.lineId is not None:
            saved = saved_lines.get(str(line.lineId))
            if not saved or saved["productId"] != str(line.productId) or line.lineId in used_lines:
                raise POError("A retained product line no longer matches this order. Reload the saved order before editing.", 409, "po_stale")
            used_lines.add(line.lineId)
    for product_id in sorted({line.productId for line in body.lines}):
        if str(product_id) not in retained:
            products[product_id] = locked_reference(db, "products", product_id)
    lines = []
    revisions = []
    for line in body.lines:
        saved = saved_lines.get(str(line.lineId)) if line.lineId else None
        old = saved or retained.get(str(line.productId))
        product = products.get(line.productId)
        price = accepted_rate(line, "unitPrice", Decimal("999999999999.99"), saved)
        gst = accepted_rate(line, "gst", Decimal("100"), saved)
        lines.append(dict(productId=str(line.productId), productName=old["productName"] if old else product.name,
                          quantity=line.quantity, unitPrice=str(price), gst=str(gst),
                          **({"concentration": line.concentration} if "concentration" in line.model_fields_set
                             else {"concentration": saved["concentration"]} if saved and saved.get("concentration") is not None else {}),
                          **({"id": str(line.lineId)} if line.lineId else {}),
                          **calculate_components(line.quantity, price, gst, basis["treatment"])))
        revisions.append(product.version if product else None)
    figures = {field: sum(line[field] for line in lines) for field in ("subtotal", "gstAmount", "total")}
    if figures["total"] > MAX_TOTAL:
        raise POError("Order total exceeds ₹10 crore.", 422, "po_total")
    order = dict(poDate=body.poDate.isoformat(), expectedDate=body.expectedDate.isoformat(),
                 vendorId=str(body.vendorId), vendorName=previous["vendorName"] if previous and previous["vendorId"] == str(body.vendorId) else vendor.vendorName,
                 locationId=str(body.locationId), locationName=location.name if location else previous["locationName"],
                 lines=lines, **figures)
    order.update(taxBasis=basis, taxComponents={k: sum(line["taxComponents"][k] for line in lines) for k in COMPONENTS})
    crypto = documents.crypto_for(db)
    historical = documents.previous_model(db, "po", existing.id, crypto) if existing else None
    document_model = documents.po_supplement(db, order, historical)
    # Bind the exact submitted rate lexemes too: even an edit that rounds to the
    # same amount must be reviewed again. Never add these fields to old retries.
    token = digest([body.model_dump(mode="json", include=set(POInput.model_fields)), order, generation, document_model, vendor.version if vendor else None, location.version if location else None, revisions,
                    str(existing.id) if existing else None, existing.version if existing else None])
    return dict(order=order, reviewToken=token, documentModel=document_model)


def preview(db, actor, body, record_id=None):
    return transaction(db, actor, lambda _: preview_data(db, body, find(db, record_id) if record_id else None),
                       action="edit" if record_id else "add")


def find(db, record_id):
    row = db.scalar(select(PO).where(PO.id == record_id).with_for_update())
    if not row:
        raise POError("Purchase order not found.", 404, "po_not_found")
    return row


def audit(db, actor, row, action, summary, before=None, after=None):
    event = AuditEvent(actor_id=actor.user.id, session_id=actor.session_id, action=f"purchase_order_{action}",
                       resource_type="purchase_order", resource_id=row.id, outcome="success",
                       request_id=db.info.get("request_id"), created_at=utcnow())
    db.add(event)
    db.flush()
    crypto = documents.crypto_for(db)
    db.add(Meta(event_id=event.id, order_id=row.id, number=row.number, action=action,
                summary=summary, actor=label(db, actor.user.id),
                payload_ciphertext=crypto.seal(event.id, "po-history", dict(before=before, after=after))))
    return event


def persist_lines(db, row, lines):
    old = list(db.scalars(select(Line).where(Line.order_id == row.id, Line.position >= 0).order_by(Line.position)))
    retained_ids = {item["id"] for item in lines if item.get("id")}
    # Reuse matching server identities, including repeated products, once each.
    for position, data in enumerate(lines):
        if data.get("id"):
            match = next((line for line in old if str(line.id) == data["id"]), None)
        else:
            match = next((line for line in old if str(line.product_id) == data["productId"]
                          and str(line.id) not in retained_ids), None)
        snapshot = {key: value for key, value in data.items() if key != "id"}
        if match:
            old.remove(match)
            match.position, match.snapshot = position, snapshot
        else:
            db.add(Line(order_id=row.id, product_id=uuid.UUID(data["productId"]), position=position, snapshot=snapshot))
    for line in old:
        # Retain source identities for deleted receipt history; negative positions
        # are archived and never appear in the current PO or financial snapshot.
        line.position = -1


def mutation(db, actor, body, record_id=None, operation="created"):
    def work(current):
        payload = body.model_dump(mode="json")
        # Pre-upgrade requests omitted this field. Preserve their exact digest so
        # committed/lost-ack responses can be recovered before any new validation.
        if "placeOfSupplyCode" not in body.model_fields_set:
            payload.pop("placeOfSupplyCode", None)
        if "documentContext" not in body.model_fields_set:
            payload.pop("documentContext", None)
        if operation != "deleted":
            for source, target in zip(body.lines, payload["lines"]):
                for field in ("unitPrice", "gst", "lineId", "concentration"):
                    if field not in source.model_fields_set:
                        target.pop(field, None)
        payload_digest = digest([operation, record_id, payload])
        # Serialize retry key before existence check, including across requests.
        db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": int(body.idempotencyKey.int % (2**63 - 1))})
        prior = db.get(Retry, body.idempotencyKey)
        if prior:
            if prior.actor_id != current.user.id or prior.digest != payload_digest:
                raise POError("Retry identity belongs to different data. Check the saved order before continuing.", 409, "po_retry_conflict")
            return prior.response
        row = find(db, record_id) if record_id else None
        if row:
            # The additive receipt schema can be pending activation. No startup
            # DDL: pre-activation POs remain usable, but once installed the guard
            # participates in the same transaction-held PO lock as PR writes.
            installed = db.scalar(text("SELECT to_regclass('purchase_receipts') IS NOT NULL"))
            if installed and db.scalar(text("SELECT EXISTS (SELECT 1 FROM purchase_receipts WHERE po_id=:id AND status='active')"), {"id": row.id}):
                raise POError("Active Purchase Received records prevent editing or deleting this PO. View its linked receipts.", 409, "po_active_receipts")
        before = projection(db, row) if row else None
        if row and (row.status != "open" or row.version != body.expected_version):
            raise POError("Order changed or was deleted. Reload it before retrying.", 409, "po_stale")
        if operation == "deleted":
            row.status, row.deleted_at = "deleted", utcnow().isoformat()
            summary = f"Deleted order; open value removed: INR {Decimal(row.total) / 100:.2f}"
        else:
            review = preview_data(db, body, row)
            if review["reviewToken"] != body.reviewToken:
                raise POError("Order rates, catalogue or reference details changed since review. Your draft is preserved; review the order again.",
                              409, "po_review_stale")
            data = review["order"]
            if not row:
                from app.services.business_numbers import format_number
                sequence = db.scalar(text("SELECT nextval('purchase_order_number_seq')"))
                row = PO(id=uuid.uuid4(), number=format_number("purchase_order", sequence),
                         created_by=current.user.id, version=1, status="open")
                db.add(row)
            row.vendor_id, row.location_id = body.vendorId, body.locationId
            row.vendor_name, row.location_name = data["vendorName"], data["locationName"]
            row.po_date, row.expected_date = body.poDate, body.expectedDate
            row.subtotal, row.gst_amount, row.total = data["subtotal"], data["gstAmount"], data["total"]
            row.tax_basis, row.tax_components = data["taxBasis"], data["taxComponents"]
            db.flush()
            persist_lines(db, row, data["lines"])
            if before:
                changed = [name for key, name in (("poDate", "PO date"), ("expectedDate", "expected delivery"),
                           ("vendorId", "vendor"), ("locationId", "storage location"), ("taxBasis", "tax basis / place of supply"), ("lines", "product lines"))
                           if (before[key] if key != "lines" else [{k: v for k, v in l.items() if k not in ("id", "productCode", "productCategory")} for l in before[key]]) !=
                           (data[key] if key != "lines" else [{k: v for k, v in l.items() if k not in ("id", "productCode", "productCategory")} for l in data[key]])]
                if not changed:
                    raise POError("No changes to save.", 422, "po_no_change")
                summary = f"Updated {', '.join(changed)}; total INR {Decimal(before['total']) / 100:.2f} → {Decimal(row.total) / 100:.2f}"
            else:
                summary = f"Created with {len(data['lines'])} product lines; total INR {Decimal(row.total) / 100:.2f} including GST"
        if before:
            row.version += 1
        row.updated_at = utcnow()
        db.flush()
        result = projection(db, row)
        if operation != "deleted":
            result["documentRevision"] = row.version
        event = audit(db, current, row, operation, summary, before, result)
        if operation != "deleted":
            model = {**review["documentModel"], **result,
                "lines": [{**line, "hsnCode": source["hsnCode"]}
                    for line, source in zip(result["lines"], review["documentModel"]["lines"])]}
            documents.archive(db, "po", row, event, model, documents.context(body),
                documents.crypto_for(db))
        db.add(Retry(key=body.idempotencyKey, actor_id=current.user.id, digest=payload_digest, response=result))
        if operation == "created":
            from app.services import notification_events
            notification_events.purchase_order_placed(db, row.id, row.vendor_id, row.number,
                                                      row.po_date, row.expected_date)
        return result
    return transaction(db, actor, work, action="delete" if operation == "deleted" else "edit" if record_id else "add")


def page(db, statement, total_statement, limit, offset, project):
    filtered = db.scalar(select(func.count()).select_from(statement.order_by(None).subquery()))
    total = db.scalar(total_statement)
    return dict(items=[project(row) for row in db.execute(statement.limit(limit).offset(offset)).all()],
                filtered=filtered, total=total, limit=limit, offset=offset)


def pattern(query):
    return "%" + query.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


def listing(db, actor, query="", status="open", vendor_id=None, product_id=None,
            from_date=None, to_date=None, sort="recent", limit=10, offset=0, *, complete=False):
    def work(_):
        if from_date and to_date and from_date > to_date:
            raise POError("From PO date must not be later than To PO date.", 422, "po_date_range")
        statement = select(PO)
        if status != "all":
            statement = statement.where(PO.status == status)
        if vendor_id:
            statement = statement.where(PO.vendor_id == vendor_id)
        if product_id:
            statement = statement.where(select(Line.id).where(Line.order_id == PO.id, Line.position >= 0, Line.product_id == product_id).exists())
        if from_date:
            statement = statement.where(PO.po_date >= from_date)
        if to_date:
            statement = statement.where(PO.po_date <= to_date)
        if query.strip():
            p = pattern(query)
            statement = statement.where(or_(PO.number.ilike(p, escape="\\"), PO.vendor_name.ilike(p, escape="\\"),
                PO.location_name.ilike(p, escape="\\"),
                select(Line.id).where(Line.order_id == PO.id, Line.position >= 0, Line.snapshot["productName"].as_string().ilike(p, escape="\\")).exists()))
        ordering = (PO.po_date, PO.created_at, PO.id)
        statement = statement.order_by(*(col.asc() if sort == "oldest" else col.desc() for col in ordering))
        if complete:
            count = db.scalar(select(func.count()).select_from(statement.order_by(None).subquery()))
            if count > 10000:
                raise POError("Export is limited to 10,000 matching orders. Narrow the filters; no partial export was prepared.", 422, "po_export_scope")
            return page(db, statement, select(func.count()).select_from(PO), 10000, 0, lambda r: projection(db, r[0]))
        return page(db, statement, select(func.count()).select_from(PO), limit, offset, lambda r: projection(db, r[0]))
    return transaction(db, actor, work, action="export" if complete else None)


def overview_data(db):
    count, value, vendors = db.execute(select(func.count(), func.coalesce(func.sum(PO.total), 0),
        func.count(func.distinct(PO.vendor_id))).where(PO.status == "open")).one()
    lines = db.scalar(select(func.count()).select_from(Line).join(PO).where(PO.status == "open", Line.position >= 0))
    changes = db.scalar(select(func.count()).select_from(Meta))
    return dict(openValue=int(value), openCount=count, vendorCount=vendors, lineCount=lines, changes=changes)


def activity(db, actor, query="", limit=10, offset=0):
    def work(_):
        statement = select(Meta, AuditEvent).join(AuditEvent, AuditEvent.id == Meta.event_id)
        if query.strip():
            p = pattern(query)
            statement = statement.where(or_(*(col.ilike(p, escape="\\") for col in (Meta.number, Meta.action, Meta.summary, Meta.actor))))
        statement = statement.order_by(AuditEvent.created_at.desc(), AuditEvent.id.desc())
        return page(db, statement, select(func.count()).select_from(Meta), limit, offset,
            lambda r: dict(id=str(r[0].event_id), orderId=str(r[0].order_id), number=r[0].number,
                           action=r[0].action, summary=r[0].summary, actor=r[0].actor, at=r[1].created_at.isoformat()))
    return transaction(db, actor, work, action="activity")


def analytics(db, actor):
    def work(_):
        counts = dict(created=0, updated=0, deleted=0)
        counts.update(dict(db.execute(select(Meta.action, func.count()).group_by(Meta.action)).all()))
        # Group by historical name as well as identity; renaming cannot relabel
        # previous purchases. Sum of these groups equals the overview exactly.
        vendors = db.execute(select(PO.vendor_id, PO.vendor_name, func.count(), func.sum(PO.total))
            .where(PO.status == "open").group_by(PO.vendor_id, PO.vendor_name)
            .order_by(func.sum(PO.total).desc(), PO.vendor_name, PO.vendor_id)).all()
        return dict(counts=counts, vendors=[dict(id=f"{r[0]}:{r[1]}", name=r[1], count=r[2], amount=int(r[3])) for r in vendors])
    return transaction(db, actor, work, action="analytics")


def references(db, actor, kind, query="", limit=25, offset=0, selected_id=None, historical=False):
    def work(_):
        if historical:
            if kind == "vendors":
                choices = select(PO.vendor_id.label("id"), PO.vendor_name.label("name")).distinct().subquery()
            else:
                choices = select(Line.product_id.label("id"), Line.snapshot["productName"].as_string().label("name")).where(Line.position >= 0).distinct().subquery()
            # One choice per master identity, even after historical renames.
            # Search every retained label, but return a stable representative.
            grouped = select(choices.c.id, func.min(choices.c.name).label("name")).group_by(choices.c.id)
            if query.strip():
                grouped = grouped.having(func.bool_or(choices.c.name.ilike(pattern(query), escape="\\")))
            if selected_id:
                grouped = grouped.where(choices.c.id == selected_id)
            options = grouped.subquery()
            statement = select(options.c.id, options.c.name)
            return page(db, statement.order_by(options.c.name, options.c.id),
                        select(func.count(func.distinct(choices.c.id))),
                        limit, offset, lambda r: dict(id=str(r[0]), name=r[1]))
        model, name = MODELS[kind]
        statement = select(model).where(model.deleted_at.is_(None))
        if kind != "vendors":
            statement = statement.where(model.status == "active")
        total = select(func.count()).select_from(statement.subquery())
        if query.strip():
            statement = statement.where(name.ilike(pattern(query), escape="\\"))
        if selected_id:
            statement = statement.where(model.id == selected_id)
        def project(r):
            row = r[0]
            data = dict(id=str(row.id), name=getattr(row, name.key), version=row.version)
            if kind == "products":
                data.update(unitPrice=display_rate(row.selling_price) if row.selling_price is not None else None, gst=display_rate(row.gst))
            if kind == "locations":
                data.update(geography(row))
            if kind == "vendors":
                state = supplier_state(row.gstNo)
                data.update(gstin=row.gstNo, registrationStateCode=state["code"] if state else None,
                            registrationStateName=state["name"] if state else None)
            return data
        return page(db, statement.order_by(name, model.id), total, limit, offset, project)
    return transaction(db, actor, work)
