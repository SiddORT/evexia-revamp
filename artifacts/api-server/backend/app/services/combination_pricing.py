"""Bounded protected configuration and exact saved combination quotation."""
import hashlib
import json
import math
import uuid
from itertools import combinations
from sqlalchemy import select, func, text, literal_column, or_, tuple_
from app.core.security import utcnow
from app.db.allergen_models import AllergenProduct as Allergen, ImmunotherapyDilutionMaterial
from app.db.product_category_models import ProductCategory
from app.db.pricing_rule_models import CombinationTariff as Tariff, CombinationRequest, CombinationRuleStatus
from app.db.models import AuditEvent
from app.schemas.combination_pricing import (
    MAX_MEMBERS, MAX_ROWS, CombinationRevision, category_member_key, parse_category_member_key,
)
from app.services.pricing_rules import transaction, PricingRuleError
from app.services.allergen_choices import category_choice, is_dilution_category


def fail(message, code="eligibility", status=409):
    raise PricingRuleError(message, status, f"combination_{code}")


def ready(db):
    db.execute(text("SELECT id,category_id,dosage,member_key,effective_from,version,payload_ciphertext,actor_id,recorded_at FROM it_combination_tariffs LIMIT 0"))
    for name, kind in (("it_combination_immutable", 27), ("it_combination_no_truncate", 34)):
        if not db.scalar(text("""
            SELECT EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
            WHERE t.tgrelid='it_combination_tariffs'::regclass AND t.tgname=:name
            AND t.tgenabled='O' AND t.tgtype=:kind AND p.proname='inventory_immutable'
            AND NOT t.tgisinternal)
        """), dict(name=name, kind=kind)):
            raise RuntimeError("Immutable combination history guards required")
    for name, columns in (
        ("uq_it_combination_version", ["category_id", "dosage", "member_key", "version"]),
    ):
        actual = db.execute(text("""
            SELECT a.attname::text FROM pg_constraint c
            CROSS JOIN LATERAL unnest(c.conkey) WITH ORDINALITY k(attnum,position)
            JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.attnum
            WHERE c.conrelid='it_combination_tariffs'::regclass AND c.conname=:name AND c.contype='u'
            ORDER BY k.position
        """), dict(name=name)).scalars().all()
        if actual != columns:
            raise RuntimeError("Unambiguous combination timelines required")


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def member(row):
    return dict(id=str(row.id), name=row.name, mix=row.mix, version=row.version)


def eligible(db, category_id):
    return select(Allergen).where(
        Allergen.category_id == category_id, Allergen.deleted_at.is_(None), Allergen.status == "active",
        ~Allergen.id.in_(select(ImmunotherapyDilutionMaterial.product_id)))


def categories(db, actor, query, offset, limit):
    def work(_, crypto):
        stmt = select(ProductCategory).where(or_(ProductCategory.deleted_at.is_(None),
            ProductCategory.id.in_(select(Tariff.category_id))), category_choice())
        if query.strip():
            stmt = stmt.where(ProductCategory.name.icontains(query.strip(), autoescape=True))
        rows = list(db.scalars(stmt.order_by(ProductCategory.name, ProductCategory.id).offset(offset).limit(limit + 1)))
        return dict(items=[dict(id=str(r.id), name=r.name, status="deleted" if r.deleted_at else r.status)
                           for r in rows[:limit]], nextOffset=offset + limit if len(rows) > limit else None)
    return transaction(db, actor, work)


def allergens(db, actor, category_id, query, offset, limit, size=1, allergen_type="both"):
    def work(_, crypto):
        stmt = eligible(db, category_id)
        if size > 1 or allergen_type == "mix":
            stmt = stmt.where(Allergen.mix.is_(True))
        elif allergen_type == "no-mix":
            stmt = stmt.where(Allergen.mix.is_(False))
        if query.strip():
            stmt = stmt.where(Allergen.name.icontains(query.strip(), autoescape=True))
        total = db.scalar(select(func.count()).select_from(stmt.subquery()))
        rows = db.scalars(stmt.order_by(Allergen.name, Allergen.id).offset(offset).limit(limit))
        return dict(items=[member(row) for row in rows], total=total, offset=offset, limit=limit)
    return transaction(db, actor, work)


def scope_categories(db, actor, query, offset, limit):
    def work(_, crypto):
        db.execute(text("LOCK TABLE product_categories IN SHARE MODE"))
        # Entry choices only: retain Dilution in saved rules and other directories.
        stmt = select(ProductCategory).where(
            ProductCategory.deleted_at.is_(None), ProductCategory.status == "active",
            category_choice())
        # A catalogue change detector, not authorization/eligibility evidence.
        # Hash the same selectable directory before search, without materializing it.
        stamp = db.execute(select(func.count(), literal_column("""
            md5(coalesce(string_agg(
                id::text || ':' || version::text || ':' || name, ',' ORDER BY id), ''))
        """)).select_from(stmt.subquery())).one()
        if query.strip():
            stmt = stmt.where(ProductCategory.name.icontains(query.strip(), autoescape=True))
        total = db.scalar(select(func.count()).select_from(stmt.subquery()))
        rows = list(db.scalars(stmt.order_by(ProductCategory.id).offset(offset).limit(limit)))
        return dict(items=[dict(id=str(r.id), name=r.name, status="active")
                           for r in rows], total=total, catalogueVersion=digest(list(stamp)),
                    nextOffset=offset + limit if offset + limit < total else None)
    return transaction(db, actor, work)


def target_pool(rows, body):
    if body.size > 1 or body.allergenType == "mix":
        return [r for r in rows if r.mix]
    if body.allergenType == "no-mix":
        return [r for r in rows if not r.mix]
    return rows


def scope(db, body):
    cats, groups, token, summaries = resolved_scope(db, body)
    # Preserve historical Both evidence byte-for-byte. New target types are
    # bound independently, even for empty or coincidentally identical pools.
    if body.allergenType != "both":
        token = digest([token, "allergen-type", body.allergenType])
    return cats, groups, token, summaries


def resolved_scope(db, body):
    # Stop catalogue inserts/moves/deletions during the authoritative scope
    # snapshot as well as locking the chosen rows. Row locks alone miss phantoms.
    # These reads follow the shared policy/configuration/actor lock order.
    db.execute(text("LOCK TABLE allergen_products, product_categories, immunotherapy_dilution_material IN SHARE MODE"))
    if body.categoryScope == "selected":
        return selected_scope(db, body)
    if body.categoryScope == "all":
        return all_category_scope(db, body)
    category = db.scalar(select(ProductCategory).where(ProductCategory.id == body.categoryId).with_for_update())
    if not category or category.deleted_at or category.status != "active" or is_dilution_category(category.name):
        fail("Choose an active saved Allergen Category.")
    if body.categoryRule:
        cat_key = category_member_key(body.size, body.allergenType)
        token = digest(["category-rule", str(category.id), category.version, body.size, body.allergenType])
        return {category.id: category}, {cat_key: []}, token, [dict(
            categoryId=str(category.id), categoryName=category.name,
            eligibleMembers=0, ruleCount=1, skipped=False, categoryMapped=True)]
    stmt = eligible(db, category.id)
    if body.allergenIds is not None:
        stmt = stmt.where(Allergen.id.in_(body.allergenIds))
    rows = list(db.scalars(stmt.order_by(Allergen.id).limit(MAX_MEMBERS + 1).with_for_update()))
    if len(rows) > MAX_MEMBERS:
        fail(f"This category exceeds {MAX_MEMBERS} eligible allergens. Clear the initial All selection and select a smaller subset using the paged allergen list. Nothing was truncated.", "bound", 422)
    if body.allergenIds is not None and [r.id for r in rows] != body.allergenIds:
        fail("Selected allergens changed category/status or include the bound Dilution material. Review current masters and regenerate.")
    pool = target_pool(rows, body)
    if body.size == 1 and body.allergenIds is not None and len(pool) != len(rows):
        fail("Selected allergens no longer match the chosen Mix type. Clear the subset and regenerate.")
    count = math.comb(len(pool), body.size) if len(pool) >= body.size else 0
    if count > MAX_ROWS:
        fail(f"This scope generates {count} rows; the atomic limit is {MAX_ROWS}. Select a smaller allergen subset. No combinations were generated or saved partially.", "bound", 422)
    category_mapped = count == 0 and body.allergenIds is None
    if category_mapped:
        cat_key = category_member_key(body.size, body.allergenType)
        groups = {cat_key: []}
        count = 1
    else:
        groups = {",".join(str(r.id) for r in group): list(group) for group in combinations(pool, body.size)}
    binding = db.scalar(select(ImmunotherapyDilutionMaterial.product_id))
    token = digest([str(category.id), category.version, str(binding), [member(r) for r in rows]])
    return {category.id: category}, groups, token, [dict(categoryId=str(category.id),
        categoryName=category.name, eligibleMembers=len(pool), ruleCount=count,
        skipped=not count, categoryMapped=category_mapped)]


def all_category_scope(db, body):
    # Keep the existing limits for the WHOLE request, including skipped categories.
    # A bounded catalogue read is rejected, never treated as a complete prefix.
    instruction = "Use single-category entry and a smaller allergen subset. Nothing was truncated or saved partially."
    cats = list(db.scalars(select(ProductCategory).where(
        ProductCategory.deleted_at.is_(None), ProductCategory.status == "active", category_choice())
        .order_by(ProductCategory.id).limit(MAX_MEMBERS + 1).with_for_update()))
    if len(cats) > MAX_MEMBERS:
        fail(f"All Categories exceeds {MAX_MEMBERS} active categories. {instruction}", "bound", 422)
    rows = list(db.scalars(select(Allergen).where(
        Allergen.category_id.in_([c.id for c in cats]), Allergen.deleted_at.is_(None),
        Allergen.status == "active",
        ~Allergen.id.in_(select(ImmunotherapyDilutionMaterial.product_id)))
        .order_by(Allergen.category_id, Allergen.id).limit(MAX_MEMBERS + 1).with_for_update()))
    if len(rows) > MAX_MEMBERS:
        fail(f"All Categories exceeds {MAX_MEMBERS} eligible catalogue members. {instruction}", "bound", 422)
    members = {c.id: [] for c in cats}
    for row in rows:
        members[row.category_id].append(row)
    groups, summaries, evidence = {}, [], []
    cat_key = category_member_key(body.size, body.allergenType)
    for category in cats:
        category_rows = members[category.id]
        # Singletons include Mix and No Mix; combinations remain category-local
        # and Mix-only. Every size retains its own exact saved member-key.
        pool = target_pool(category_rows, body)
        count = math.comb(len(pool), body.size) if len(pool) >= body.size else 0
        category_mapped = count == 0
        if category_mapped:
            count = 1
        if len(groups) + count > MAX_ROWS:
            fail(f"All Categories exceeds the {MAX_ROWS}-rule atomic request limit. {instruction}", "bound", 422)
        if category_mapped:
            groups[f"{category.id}:{cat_key}"] = []
        else:
            for group in combinations(pool, body.size):
                groups[f'{category.id}:' + ",".join(str(r.id) for r in group)] = list(group)
        summaries.append(dict(categoryId=str(category.id), categoryName=category.name,
            eligibleMembers=len(pool), ruleCount=count, skipped=False, categoryMapped=category_mapped))
        evidence.append([str(category.id), category.version, category.name, category.status,
                         [member(r) for r in category_rows]])
    binding = db.scalar(select(ImmunotherapyDilutionMaterial.product_id))
    return {c.id: c for c in cats}, groups, digest(["all", body.dosage, body.size, str(binding), evidence]), summaries


def selected_scope(db, body):
    cats = list(db.scalars(select(ProductCategory).where(ProductCategory.id.in_(body.categoryIds))
                          .order_by(ProductCategory.id).with_for_update()))
    if ([c.id for c in cats] != body.categoryIds
            or any(c.deleted_at or c.status != "active" or is_dilution_category(c.name) for c in cats)):
        fail("A selected category is no longer eligible. Review the complete selection and reload.")
    if body.categoryRule:
        cat_key = category_member_key(body.size, body.allergenType)
        total_rules = len(cats) * len(body.dosages)
        if total_rules > MAX_ROWS:
            fail(f"The selected category/dosage pairs exceed {MAX_ROWS} rules. Narrow the scope; no partial batch is allowed.", "bound", 422)
        groups, summaries, evidence = {}, [], []
        for category in cats:
            for dosage in body.dosages:
                groups[f"{category.id}:{dosage}:{cat_key}"] = []
            summaries.append(dict(categoryId=str(category.id), categoryName=category.name,
                                  eligibleMembers=0, ruleCount=len(body.dosages), skipped=False,
                                  categoryMapped=True))
            evidence.append([str(category.id), category.version, category.name, category.status])
        return {c.id: c for c in cats}, groups, digest(
            ["selected-category-rule", body.dosages, body.size, body.allergenType, evidence]), summaries
    rows = list(db.scalars(select(Allergen).where(
        Allergen.category_id.in_(body.categoryIds), Allergen.deleted_at.is_(None), Allergen.status == "active",
        ~Allergen.id.in_(select(ImmunotherapyDilutionMaterial.product_id)))
        .order_by(Allergen.category_id, Allergen.id).limit(MAX_MEMBERS + 1).with_for_update()))
    if len(rows) > MAX_MEMBERS:
        fail(f"Selected categories exceed {MAX_MEMBERS} eligible allergens. Narrow the scope; nothing was truncated.", "bound", 422)
    members = {c.id: [] for c in cats}
    for row in rows:
        members[row.category_id].append(row)
    groups, summaries, evidence = {}, [], []
    cat_key = category_member_key(body.size, body.allergenType)
    for category in cats:
        category_rows = members[category.id]
        pool = target_pool(category_rows, body)
        count = math.comb(len(pool), body.size) if len(pool) >= body.size else 0
        category_mapped = count == 0
        total = len(body.dosages) if category_mapped else count * len(body.dosages)
        if len(groups) + total > MAX_ROWS:
            fail(f"The selected category/dosage pairs exceed {MAX_ROWS} rules. Narrow the scope; no partial batch is allowed.", "bound", 422)
        if category_mapped:
            for dosage in body.dosages:
                groups[f"{category.id}:{dosage}:{cat_key}"] = []
        else:
            for dosage in body.dosages:
                for group in combinations(pool, body.size):
                    groups[f"{category.id}:{dosage}:" + ",".join(str(r.id) for r in group)] = list(group)
        summaries.append(dict(categoryId=str(category.id), categoryName=category.name,
                              eligibleMembers=len(pool), ruleCount=total, skipped=False,
                              categoryMapped=category_mapped))
        evidence.append([str(category.id), category.version, category.name, category.status,
                         [member(r) for r in category_rows]])
    binding = db.scalar(select(ImmunotherapyDilutionMaterial.product_id))
    return {c.id: c for c in cats}, groups, digest(
        ["selected", body.dosages, body.size, str(binding), evidence]), summaries


def group_category_id(body, key, group):
    if group:
        return group[0].category_id
    if body.categoryScope in ("all", "selected"):
        return uuid.UUID(key.split(":")[0])
    return body.categoryId


def target_dosage(body, key):
    return key.split(":")[1] if body.categoryScope == "selected" else body.dosage


def selected_metadata(body):
    return dict(categoryIds=[str(id) for id in body.categoryIds], dosages=body.dosages) \
        if body.categoryScope == "selected" else {}


def target_key(body, category_id, member_key, dosage=None):
    if body.categoryScope == "selected":
        return f"{category_id}:{dosage}:{member_key}"
    return f"{category_id}:{member_key}" if body.categoryScope == "all" else member_key


def latest_rows(db, body, groups):
    if not groups:
        return {}
    identities = [(group_category_id(body, key, group), target_dosage(body, key), key.split(":")[-1]) for key, group in groups.items()]
    return {target_key(body, r.category_id, r.member_key, r.dosage): r for r in db.scalars(select(Tariff).where(
        tuple_(Tariff.category_id, Tariff.dosage, Tariff.member_key).in_(identities))
        .distinct(Tariff.category_id, Tariff.dosage, Tariff.member_key).order_by(
            Tariff.category_id, Tariff.dosage, Tariff.member_key, Tariff.version.desc()))}


def version(rows):
    return digest(sorted((key, str(row.id), row.version) for key, row in rows.items()))


def project(row, crypto):
    # Stored money and membership are checked, not repaired or inferred.
    from app.schemas.combination_pricing import exact_money
    try:
        payload = crypto.open(row.id, "it-combination-tariff", row.payload_ciphertext)
        if set(payload) != {"totalMrp", "categoryName", "members"}:
            raise ValueError()
        parsed_category = parse_category_member_key(row.member_key)
        if parsed_category is not None:
            rule_size, rule_type = parsed_category
            value = dict(id=str(row.id), categoryId=str(row.category_id), dosage=row.dosage,
                memberKey=row.member_key, memberIds=[], ruleSize=rule_size, allergenType=rule_type,
                effectiveFrom=row.effective_from.isoformat(), version=row.version,
                actorId=str(row.actor_id), recordedAt=row.recorded_at.isoformat(), **payload)
            exact_money(value["totalMrp"])
            CombinationRevision.model_validate(value)
            if value["members"]:
                raise ValueError()
        else:
            value = dict(id=str(row.id), categoryId=str(row.category_id), dosage=row.dosage,
                memberKey=row.member_key, memberIds=row.member_key.split(","),
                effectiveFrom=row.effective_from.isoformat(), version=row.version,
                actorId=str(row.actor_id), recordedAt=row.recorded_at.isoformat(), **payload)
            exact_money(value["totalMrp"])
            CombinationRevision.model_validate(value)
            if ([m["id"] for m in value["members"]] != value["memberIds"]
                    or value["memberIds"] != sorted(set(value["memberIds"]))
                    or not 1 <= len(value["memberIds"]) <= 3):
                raise ValueError()
    except (ValueError, KeyError, TypeError):
        fail("Saved combination price evidence is unreadable. No replacement price was assumed.", "unreadable", 503)
    return value


def generate(db, actor, body):
    def work(_, crypto):
        cats, groups, token, summaries = scope(db, body)
        saved = latest_rows(db, body, groups)
        query = body.query.strip().casefold()
        matches = []
        for key, group in groups.items():
            cat_id = group_category_id(body, key, group)
            if (not query or query in cats[cat_id].name.casefold()
                    or (not group and query in "category rule")
                    or any(query in r.name.casefold() for r in group)):
                matches.append((key, group, cat_id))
        return dict(categoryId=str(body.categoryId) if body.categoryId else None,
            **selected_metadata(body),
            categoryScope=body.categoryScope, categories=summaries, dosage=body.dosage, size=body.size,
            allergenType=body.allergenType,
            eligibilityVersion=token, scopeVersion=version(saved), scopeTotal=len(groups), scopeKeys=list(groups),
            rowVersions={key: saved[key].version if key in saved else 0 for key in groups},
            total=len(matches), offset=body.offset, limit=body.limit,
            items=[dict(key=key, categoryId=str(cat_id),
                        **(dict(dosage=target_dosage(body, key)) if body.categoryScope == "selected" else {}),
                        categoryName=cats[cat_id].name, members=[member(r) for r in group],
                        latest=project(saved[key], crypto) if key in saved else None)
                   for key, group, cat_id in matches[body.offset:body.offset + body.limit]])
    return transaction(db, actor, work)


def history(db, actor, category_id, dosage, member_key, offset, limit):
    def work(_, crypto):
        stmt = select(Tariff).where(Tariff.category_id == category_id, Tariff.dosage == dosage)
        if member_key:
            stmt = stmt.where(Tariff.member_key == member_key)
        rows = list(db.scalars(stmt.order_by(Tariff.effective_from, Tariff.member_key, Tariff.version)
                              .offset(offset).limit(limit + 1)))
        return dict(items=[project(r, crypto) for r in rows[:limit]],
                    nextOffset=offset + limit if len(rows) > limit else None)
    return transaction(db, actor, work, action="history")


def save(db, actor, body):
    def work(current, crypto):
        # Preserve the canonical body of pre-existing single-category requests.
        # Adding an opt-in scope must not invalidate an unresolved older retry.
        request_body = body.model_dump(mode="json", exclude={"idempotencyKey"})
        # Explicit Both and omission have identical semantics, including retries
        # originally recorded before this parameter existed.
        if body.allergenType == "both":
            request_body.pop("allergenType")
        if body.categoryScope == "single":
            request_body.pop("categoryScope")
        if not getattr(body, "categoryRule", False):
            request_body.pop("categoryRule", None)
        # Keep pre-extension retry bodies byte-compatible for exact-member edits.
        for edit in request_body["edits"]:
            if edit.get("memberKey") is None:
                edit.pop("memberKey", None)
        request = dict(operation="append-combination-prices",
                       body=request_body)
        prior = db.get(CombinationRequest, body.idempotencyKey)
        if prior:
            if prior.actor_id != current.user.id:
                fail("Request key belongs to another owner.", "request_conflict")
            previous = crypto.open(prior.key, "it-pricing-request", prior.payload_ciphertext)
            if previous["request"] != request:
                fail("Retry the original unchanged submission with its original key.", "request_conflict")
            return previous

        def outcome(**result):
            db.add(CombinationRequest(key=body.idempotencyKey, actor_id=current.user.id,
                payload_ciphertext=crypto.seal(body.idempotencyKey, "it-pricing-request",
                                              dict(request=request, **result))))
            db.flush()
            return result

        try:
            cats, groups, token, _ = scope(db, body)
            saved = latest_rows(db, body, groups)
            if token != body.eligibilityVersion or version(saved) != body.scopeVersion:
                fail("Masters or saved rates changed. Reload and compare your retained draft before saving.", "stale")
            edits = {
                (edit.memberKey if edit.memberKey and not edit.memberIds else ",".join(str(id) for id in edit.memberIds)): edit.totalMrp
                for edit in body.edits
            }
            if len(edits) != len(body.edits) or any(key not in groups for key in edits):
                fail("Draft includes duplicate or ineligible combinations.", "members")
            amounts = {key: body.copyRate for key in groups} if body.copyRate is not None else {}
            amounts.update(edits)
            if not amounts:
                fail("Enter at least one explicit rate. Blank is not zero.", "empty")
        except PricingRuleError as error:
            if error.status >= 500:
                raise
            return outcome(error=dict(message=error.message, status=error.status, code=error.code))
        result = []
        new_keys = []
        now = utcnow()
        for key, amount in amounts.items():
            category = cats[group_category_id(body, key, groups[key])]
            row = Tariff(id=uuid.uuid4(), category_id=category.id, dosage=target_dosage(body, key),
                member_key=key.split(":")[-1], effective_from=body.effectiveFrom,
                version=saved[key].version + 1 if key in saved else 1,
                actor_id=current.user.id, recorded_at=now)
            row.payload_ciphertext = crypto.seal(row.id, "it-combination-tariff",
                dict(totalMrp=amount, categoryName=category.name, members=[member(r) for r in groups[key]]))
            db.add(row)
            if key not in saved:
                new_keys.append(row)
            result.append(project(row, crypto))
        for category_id in sorted({group_category_id(body, key, groups[key]) for key in amounts}):
            db.add(AuditEvent(actor_id=current.user.id, session_id=current.session_id,
                request_id=db.info.get("request_id"), action="it_combination_prices_added",
                resource_type="product_category", resource_id=category_id, outcome="success"))
        db.flush()
        # Initialize only genuinely new keys. A rate revision for an existing
        # inactive key must never touch or reset its independent status.
        for row in new_keys:
            db.add(CombinationRuleStatus(id=uuid.uuid4(), category_id=row.category_id,
                dosage=row.dosage, member_key=row.member_key, version=1, status="active",
                revision_id=row.id, actor_id=current.user.id, recorded_at=now))
        db.flush()
        return outcome(response=dict(requestId=str(body.idempotencyKey),
            allergenType=body.allergenType,
            **selected_metadata(body),
            categoryId=str(body.categoryId) if body.categoryId else None, categoryScope=body.categoryScope,
            dosage=body.dosage, effectiveFrom=body.effectiveFrom.isoformat(), saved=result,
            eligibilityVersion=body.eligibilityVersion, scopeVersion=body.scopeVersion))
    result = transaction(db, actor, work, action="edit")
    if "error" in result:
        error = PricingRuleError(**result["error"])
        error.tariff_terminal = True
        raise error
    return result["response"]
