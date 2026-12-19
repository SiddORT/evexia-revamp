"""Saved-key configuration directory. Never imported by order consumers."""
import uuid
from sqlalchemy import select, text, func, and_, case, any_, literal
from sqlalchemy.orm import aliased
from app.core.security import utcnow
from app.db.models import AuditEvent
from app.db.product_category_models import ProductCategory
from app.db.pricing_rule_models import CombinationTariff as Tariff, CombinationRuleStatus as Status, CombinationRequest
from app.schemas.combination_pricing import CombinationScope, parse_category_member_key
from app.services.pricing_rules import transaction, PricingRuleError
from app.services.combination_pricing import fail, project, scope
from app.services.allergen_choices import category_choice, is_dilution_category


def ready(db):
    db.execute(text("SELECT id,category_id,dosage,member_key,version,status,revision_id,actor_id,recorded_at FROM it_combination_rule_status LIMIT 0"))
    for name, kind in (("it_combination_status_immutable", 27), ("it_combination_status_no_truncate", 34)):
        if not db.scalar(text("""
            SELECT EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
            WHERE t.tgrelid='it_combination_rule_status'::regclass AND t.tgname=:name
            AND t.tgenabled='O' AND t.tgtype=:kind AND p.proname='inventory_immutable'
            AND NOT t.tgisinternal)
        """), dict(name=name, kind=kind)):
            raise RuntimeError("Immutable configuration status guards required")
    if list(db.scalars(text("""
        SELECT a.attname::text FROM pg_constraint c
        CROSS JOIN LATERAL unnest(c.conkey) WITH ORDINALITY k(attnum,position)
        JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.attnum
        WHERE c.conrelid='it_combination_rule_status'::regclass
        AND c.conname='uq_it_combination_status_version' AND c.contype='u' ORDER BY k.position
    """))) != ["category_id", "dosage", "member_key", "version"]:
        raise RuntimeError("Unambiguous configuration status versions required")


def same(model, row):
    return (model.category_id == row.category_id, model.dosage == row.dosage, model.member_key == row.member_key)


def latest(db, record_id):
    anchor = db.get(Tariff, record_id)
    if not anchor:
        fail("Saved combination rule not found.", "not_found", 404)
    return db.scalar(select(Tariff).where(*same(Tariff, anchor)).order_by(Tariff.version.desc()).limit(1))


def status_row(db, row):
    return db.scalar(select(Status).where(*same(Status, row)).order_by(Status.version.desc()).limit(1))


def saved(db, row, crypto):
    event = status_row(db, row)
    if not event:
        fail("Saved configuration status is missing. Reconcile the prepared schema; no status was assumed.", "status_missing", 503)
    return dict(latest=project(row, crypto), status=event.status, statusVersion=event.version)


def event_view(row):
    return dict(id=str(row.id), status=row.status, version=row.version, actorId=str(row.actor_id),
                recordedAt=row.recorded_at.isoformat(), revisionId=str(row.revision_id))


CLINICAL_DOSAGES = ("PD", "DD", "B1", "B2", "B3", "B4", "B5", "B6", "B7", "B8")


def directory(db):
    """One latest recorded revision/status per exact key, never today's price."""
    rates = select(Tariff).distinct(Tariff.category_id, Tariff.dosage, Tariff.member_key).order_by(
        Tariff.category_id, Tariff.dosage, Tariff.member_key, Tariff.version.desc()).subquery()
    states = select(Status).distinct(Status.category_id, Status.dosage, Status.member_key).order_by(
        Status.category_id, Status.dosage, Status.member_key, Status.version.desc()).subquery()
    rate, state = aliased(Tariff, rates), aliased(Status, states)
    stmt = select(rate, state.status, state.version).outerjoin(state, and_(
        rate.category_id == state.category_id, rate.dosage == state.dosage, rate.member_key == state.member_key))
    if db.scalar(select(func.count()).select_from(stmt.where(state.id.is_(None)).subquery())):
        fail("Saved configuration status is missing. Reconcile the prepared schema; no partial directory is shown.", "status_missing", 503)
    return rate, state, stmt


def matches_saved(revision, term):
    parts = [revision["categoryName"], revision["dosage"], *[m["name"] for m in revision["members"]]]
    if not revision["members"]:
        parts.append("category rule")
    return term in " ".join(parts).casefold()


def require_safe_search(db, stmt):
    if db.scalar(select(func.count()).select_from(stmt.subquery())) > 20000:
        fail("Saved-name search exceeds the safe 20,000-rule scan limit. Clear search to review paged records; no partial search results are shown.", "search_bound", 422)


def saved_categories(db, actor, query, offset, limit):
    """Saved identities, independent of visible groups and current master status.

    Names come only from the latest immutable saved category snapshot. Choices
    exclude reserved current/snapshot names, without changing saved rule reads.
    """
    def work(_, crypto):
        ranked = select(Tariff.id.label("id"), Tariff.category_id.label("category_id"),
            func.row_number().over(partition_by=Tariff.category_id,
                order_by=(Tariff.recorded_at.desc(), Tariff.id.desc())).label("position")).subquery()
        representatives = select(ranked).where(ranked.c.position == 1).subquery()
        stmt = select(Tariff).join(representatives, Tariff.id == representatives.c.id).where(
            ~Tariff.category_id.in_(select(ProductCategory.id).where(~category_choice()))
        ).order_by(Tariff.category_id)
        term = query.strip().casefold()
        count = db.scalar(select(func.count()).select_from(stmt.subquery()))
        if count > 20000:
            fail("Saved-category choices exceed the safe 20,000-category scan limit. No partial results are shown.",
                 "search_bound", 422)
        # Snapshot names are encrypted: apply eligibility in the bounded stream
        # before offset/count, including the initial unsearched page.
        items, total = [], 0
        for row in db.scalars(stmt.execution_options(yield_per=100)):
            name = project(row, crypto)["categoryName"]
            if not is_dilution_category(name) and term in name.casefold():
                if offset <= total < offset + limit:
                    items.append(dict(id=str(row.category_id), name=name))
                total += 1
        return dict(items=items, total=total, query=query.strip(), offset=offset, limit=limit,
                    nextOffset=offset + limit if offset + limit < total else None)
    return transaction(db, actor, work)


def member_contains(column, allergen_id):
    return literal(str(allergen_id)) == any_(func.string_to_array(column, ","))


def saved_allergens(db, actor, query, offset, limit, category_id=None):
    """Saved allergen identities from latest recorded revisions, optionally scoped by category."""
    def work(_, crypto):
        rate, _state, base = directory(db)
        stmt = base.where(~rate.member_key.like("category-rule-%"))
        if category_id is not None:
            stmt = stmt.where(rate.category_id == category_id)
        require_safe_search(db, stmt)
        seen = {}
        for row, _active, _version in db.execute(stmt.execution_options(yield_per=100)):
            revision = project(row, crypto)
            snap = (row.recorded_at, str(row.id))
            for member in revision["members"]:
                aid = member["id"]
                existing = seen.get(aid)
                if existing is None or snap > existing[0]:
                    seen[aid] = (snap, member["name"])
        term = query.strip().casefold()
        matched = sorted(
            ((aid, name) for aid, (_snap, name) in seen.items() if not term or term in name.casefold()),
            key=lambda item: (item[1].casefold(), item[0]),
        )
        total = len(matched)
        items = [dict(id=aid, name=name) for aid, name in matched[offset:offset + limit]]
        return dict(items=items, total=total, query=query.strip(),
                    categoryId=str(category_id) if category_id else None,
                    offset=offset, limit=limit,
                    nextOffset=offset + limit if offset + limit < total else None)
    return transaction(db, actor, work)


def grouped_listing(db, actor, query, status, offset, limit, dosage=None, category_id=None, allergen_id=None):
    def work(_, crypto):
        rate, state, base = directory(db)
        total = db.scalar(select(func.count()).select_from(
            base.with_only_columns(rate.category_id, rate.dosage).distinct().subquery()))
        stmt = base if status == "all" else base.where(state.status == status)
        if dosage is not None:
            stmt = stmt.where(rate.dosage == dosage)
        if category_id is not None:
            stmt = stmt.where(rate.category_id == category_id)
        if allergen_id is not None:
            stmt = stmt.where(member_contains(rate.member_key, allergen_id))
        term = query.strip().casefold()
        if term:
            require_safe_search(db, base)
            groups = {}
            for row, active, version in db.execute(stmt.execution_options(yield_per=100)):
                revision = project(row, crypto)
                if not matches_saved(revision, term):
                    continue
                key = (row.dosage, str(row.category_id))
                group = groups.setdefault(key, dict(categoryId=str(row.category_id), dosage=row.dosage,
                    categoryName=revision["categoryName"], combinationCount=0,
                    snapshot=(row.recorded_at, str(row.id))))
                group["combinationCount"] += 1
                if (row.recorded_at, str(row.id)) > group["snapshot"]:
                    group.update(categoryName=revision["categoryName"], snapshot=(row.recorded_at, str(row.id)))
            ordered = sorted(groups.values(), key=lambda g: (CLINICAL_DOSAGES.index(g["dosage"]), g["categoryId"]))
            items = [{k: v for k, v in g.items() if k != "snapshot"} for g in ordered[offset:offset + limit]]
            filtered = len(ordered)
        else:
            # Aggregate and select one honest saved name before pagination.
            # Unfiltered reads decrypt only the bounded summary page.
            ranked = stmt.with_only_columns(rate.id.label("id"), rate.category_id.label("category_id"),
                rate.dosage.label("dosage"),
                func.count().over(partition_by=(rate.category_id, rate.dosage)).label("combination_count"),
                func.row_number().over(partition_by=(rate.category_id, rate.dosage),
                    order_by=(rate.recorded_at.desc(), rate.id.desc())).label("position")).subquery()
            groups = select(ranked).where(ranked.c.position == 1).subquery()
            filtered = db.scalar(select(func.count()).select_from(groups))
            order = case({dose: i for i, dose in enumerate(CLINICAL_DOSAGES)}, value=groups.c.dosage)
            rows = db.execute(select(Tariff, groups.c.combination_count).join(groups, Tariff.id == groups.c.id)
                              .order_by(order, groups.c.category_id).offset(offset).limit(limit))
            items = [dict(categoryId=str(row.category_id), dosage=row.dosage,
                          categoryName=project(row, crypto)["categoryName"], combinationCount=count)
                     for row, count in rows]
        return dict(items=items, total=total, filtered=filtered, offset=offset, limit=limit,
                    query=query.strip(), status=status, dosage=dosage,
                    categoryId=str(category_id) if category_id else None,
                    allergenId=str(allergen_id) if allergen_id else None)
    return transaction(db, actor, work)


def group_details(db, actor, category_id, dosage, query, status, offset, limit, allergen_id=None):
    def work(_, crypto):
        rate, state, base = directory(db)
        scoped = base.where(rate.category_id == category_id, rate.dosage == dosage)
        total = db.scalar(select(func.count()).select_from(scoped.subquery()))
        stmt = scoped if status == "all" else scoped.where(state.status == status)
        if allergen_id is not None:
            stmt = stmt.where(member_contains(rate.member_key, allergen_id))
        stmt = stmt.order_by(rate.member_key)
        term = query.strip().casefold()
        if term:
            # Same complete-directory refusal as the summary, even for a small group.
            require_safe_search(db, base)
            items, filtered = [], 0
            for row, active, version in db.execute(stmt.execution_options(yield_per=100)):
                revision = project(row, crypto)
                if matches_saved(revision, term):
                    if offset <= filtered < offset + limit:
                        items.append(dict(latest=revision, status=active, statusVersion=version))
                    filtered += 1
        else:
            filtered = db.scalar(select(func.count()).select_from(stmt.subquery()))
            items = [dict(latest=project(row, crypto), status=active, statusVersion=version)
                     for row, active, version in db.execute(stmt.offset(offset).limit(limit))]
        return dict(items=items, total=total, filtered=filtered, offset=offset, limit=limit,
                    categoryId=str(category_id), dosage=dosage, query=query.strip(), status=status,
                    allergenId=str(allergen_id) if allergen_id else None)
    return transaction(db, actor, work)


def listing(db, actor, query, status, offset, limit):
    def work(_, crypto):
        # Search encrypted immutable saved names, not today's catalogue, and
        # never create unconfigured combinations. No plaintext name index is
        # introduced. An unfiltered page decrypts only that page; encrypted
        # searches stream bounded batches and fail rather than truncate.
        rates = select(Tariff).distinct(Tariff.category_id, Tariff.dosage, Tariff.member_key).order_by(
            Tariff.category_id, Tariff.dosage, Tariff.member_key, Tariff.version.desc()).subquery()
        states = select(Status).distinct(Status.category_id, Status.dosage, Status.member_key).order_by(
            Status.category_id, Status.dosage, Status.member_key, Status.version.desc()).subquery()
        rate, state = aliased(Tariff, rates), aliased(Status, states)
        actual_status = state.status
        stmt = select(rate, actual_status, state.version).outerjoin(state, and_(
            rate.category_id == state.category_id, rate.dosage == state.dosage, rate.member_key == state.member_key))
        total = db.scalar(select(func.count()).select_from(rates))
        if db.scalar(select(func.count()).select_from(stmt.where(state.id.is_(None)).subquery())):
            fail("Saved configuration status is missing. Reconcile the prepared schema; no partial directory is shown.", "status_missing", 503)
        if status != "all":
            stmt = stmt.where(actual_status == status)
        stmt = stmt.order_by(rate.category_id, rate.dosage, rate.member_key)
        term = query.strip().casefold()
        if not term:
            filtered = db.scalar(select(func.count()).select_from(stmt.subquery()))
            items = [dict(latest=project(row, crypto), status=active, statusVersion=version)
                     for row, active, version in db.execute(stmt.offset(offset).limit(limit))]
            return dict(items=items, total=total, filtered=filtered, offset=offset, limit=limit)
        # This is a refusal, never a partial-result count. Keep the shared
        # pricing lock and decryption workload bounded as history grows.
        if total > 20000:
            fail("Saved-name search exceeds the safe 20,000-rule scan limit. Clear search to review paged records; no partial search results are shown.", "search_bound", 422)
        items, filtered = [], 0
        for row, active, version in db.execute(stmt.execution_options(yield_per=100)):
            value = dict(latest=project(row, crypto), status=active, statusVersion=version)
            revision = value["latest"]
            if matches_saved(revision, term):
                if offset <= filtered < offset + limit:
                    items.append(value)
                filtered += 1
        return dict(items=items, total=total, filtered=filtered, offset=offset, limit=limit)
    return transaction(db, actor, work)


def detail(db, actor, record_id):
    return transaction(db, actor, lambda _, crypto: saved(db, latest(db, record_id), crypto))


def history(db, actor, record_id, offset, limit):
    def work(_, crypto):
        row = latest(db, record_id)
        events = list(db.scalars(select(Status).where(*same(Status, row))
                                .order_by(Status.version.desc()).offset(offset).limit(limit + 1)))
        return dict(items=[event_view(e) for e in events[:limit]],
                    nextOffset=offset + limit if len(events) > limit else None)
    return transaction(db, actor, work, action="history")


def change_status(db, actor, record_id, body):
    def work(current, crypto):
        request = dict(operation="combination-rule-status", revisionId=str(record_id),
                       body=body.model_dump(mode="json", exclude={"idempotencyKey"}))
        prior = db.get(CombinationRequest, body.idempotencyKey)
        if prior:
            if prior.actor_id != current.user.id:
                fail("Request key belongs to another owner.", "request_conflict")
            previous = crypto.open(prior.key, "it-pricing-request", prior.payload_ciphertext)
            if previous["request"] != request:
                fail("Retry the original unchanged status submission.", "request_conflict")
            return previous

        def outcome(**value):
            db.add(CombinationRequest(key=body.idempotencyKey, actor_id=current.user.id,
                payload_ciphertext=crypto.seal(body.idempotencyKey, "it-pricing-request", dict(request=request, **value))))
            db.flush()
            return value

        try:
            row = latest(db, record_id)
            old = status_row(db, row)
            if not old:
                fail("Saved configuration status is missing. Reconcile the prepared schema.", "status_missing", 503)
            if row.id != record_id or old.version != body.expectedVersion:
                fail("This rule changed. Refresh records and review before a new status action.", "stale")
            if body.status == old.status:
                fail("The rule already has this status. Refresh records.", "stale")
            if body.status == "active":
                # Reactivation never restores deleted/ineligible catalogue data.
                parsed = parse_category_member_key(row.member_key)
                if parsed is not None:
                    rule_size, rule_type = parsed
                    _, groups, _, _ = scope(db, CombinationScope(
                        categoryId=row.category_id, dosage=row.dosage,
                        size=rule_size, allergenType=rule_type, categoryRule=True))
                else:
                    _, groups, _, _ = scope(db, CombinationScope(categoryId=row.category_id, dosage=row.dosage,
                          size=len(row.member_key.split(",")),
                          allergenIds=[uuid.UUID(id) for id in row.member_key.split(",")]))
                if row.member_key not in groups:
                    fail("These saved members are no longer eligible for this combination. Catalogue records were not reactivated.", "eligibility")
        except PricingRuleError as error:
            if error.status >= 500:
                raise
            return outcome(error=dict(message=error.message, status=error.status, code=error.code))
        event = Status(id=uuid.uuid4(), category_id=row.category_id, dosage=row.dosage,
            member_key=row.member_key, version=body.expectedVersion + 1, status=body.status,
            revision_id=row.id, actor_id=current.user.id, recorded_at=utcnow())
        db.add(event)
        db.add(AuditEvent(actor_id=current.user.id, session_id=current.session_id,
            request_id=db.info.get("request_id"), action="it_combination_rule_status_changed",
            resource_type="product_category", resource_id=row.category_id, outcome="success"))
        db.flush()
        return outcome(response=dict(requestId=str(body.idempotencyKey), rule=saved(db, row, crypto), event=event_view(event)))
    result = transaction(db, actor, work, action="status")
    if "error" in result:
        error = PricingRuleError(**result["error"])
        error.tariff_terminal = True
        raise error
    return result["response"]
