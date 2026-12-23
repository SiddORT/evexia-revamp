"""Exact combination priority, then category-level rule, then a dated sum of the exact individual MRPs."""
import uuid
from datetime import date
from decimal import Decimal
from sqlalchemy import select, text
from app.db.pricing_rule_models import CombinationTariff, CombinationRuleStatus
from app.services.combination_pricing import project, fail
from app.schemas.combination_pricing import (
    CombinationRevision, IndividualSumQuote, exact_money, category_member_key, parse_category_member_key,
)
from app.services.pricing_rules import PricingRuleError
from app.services.purchase_received_crypto import PRError

# Retain the existing lifecycle policy: the tariff shape explicitly identifies
# a computed sum. Historical exact revisions remain unchanged and valid.
POLICY = "configured_combination_mrp_v1"


def ready(db):
    db.execute(text("SELECT key,actor_id,payload_ciphertext FROM it_combination_requests LIMIT 0"))
    for table in ("it_pricing_rules", "it_pricing_rule_categories", "it_pricing_rule_targets",
                  "it_pricing_rule_requests", "it_category_count_tariffs"):
        if db.scalar(text("SELECT to_regclass(:name)"), {"name": f"public.{table}"}) is not None:
            raise RuntimeError("Legacy pricing retirement is incomplete")


def selected_revision(db, crypto, category_id, dosage, member_key, effective_date, names):
    """Only a genuine absence returns None; failures must never select a fallback."""
    scope = dict(category_id=category_id, dosage=dosage, member_key=member_key)
    status = db.scalar(select(CombinationRuleStatus).filter_by(**scope).order_by(
        CombinationRuleStatus.version.desc()).limit(1))
    label = f"{names}, dosage {dosage}"
    if status is not None and status.status == "inactive":
        fail(f"The configured price for {label} is inactive. No replacement price was used.", "inactive")
    if status is not None and (status.status != "active" or type(status.version) is not int or status.version < 1):
        fail(f"Saved pricing status is unreadable for {label}. No replacement price was used.", "unreadable", 503)
    row = db.scalar(select(CombinationTariff).filter_by(**scope).where(
        CombinationTariff.effective_from <= effective_date).order_by(
        CombinationTariff.effective_from.desc(), CombinationTariff.version.desc()).limit(1))
    # Validate the configured status/revision binding even when all rates are
    # future-dated. Missing status on existing history is corruption, not absence.
    configured = row or db.scalar(select(CombinationTariff).filter_by(**scope).order_by(
        CombinationTariff.version.desc()).limit(1))
    if status is None and configured is None:
        return None
    if status is None or configured is None:
        fail(f"Saved pricing configuration is incomplete for {label}. No replacement price was used.", "unreadable", 503)
    source = db.get(CombinationTariff, status.revision_id)
    if (source is None or source.category_id != category_id or source.dosage != dosage
            or source.member_key != member_key):
        fail(f"Saved pricing status references invalid evidence for {label}.", "unreadable", 503)
    try:
        project(source, crypto)
        value = project(configured, crypto)
    except (PricingRuleError, PRError):
        fail(f"Saved price evidence is unreadable for {label}. No replacement price was used. Keep your entries and ask Admin to review this rate.", "unreadable", 503)
    if row is None:
        return None
    value["statusVersion"] = status.version
    try:
        expected_ids = [] if parse_category_member_key(member_key) is not None else member_key.split(",")
        validate_revision(value, str(category_id), dosage, expected_ids, effective_date, expected_member_key=member_key)
    except (ValueError, KeyError, TypeError):
        fail(f"Saved price evidence is unreadable for {label}. No replacement price was used.", "unreadable", 503)
    return value


def category_fallback(db, crypto, category_id, dosage, items, effective_date):
    size = len(items)
    label = " + ".join(i["allergen"]["name"] for i in items)
    if size == 1:
        is_mix = bool(items[0]["groupingBasis"]["mix"])
        specific = selected_revision(
            db, crypto, category_id, dosage,
            category_member_key(1, "mix" if is_mix else "no-mix"), effective_date, label)
        if specific is not None:
            return specific
        return selected_revision(
            db, crypto, category_id, dosage,
            category_member_key(1, "both"), effective_date, label)
    return selected_revision(
        db, crypto, category_id, dosage,
        category_member_key(size, "both"), effective_date, label)


def applicable(db, crypto, category_id, dosage, items, effective_date):
    members = sorted(str(uuid.UUID(i["allergenId"])) for i in items)
    if len(set(members)) != len(items) or not 1 <= len(items) <= 3:
        fail("A priced combination requires one to three distinct allergens.", "members")
    names = {i["allergenId"]: i["allergen"]["name"] for i in items}
    exact = selected_revision(db, crypto, category_id, dosage, ",".join(members),
                              effective_date, " + ".join(names[m] for m in members))
    if exact is not None:
        return exact
    fallback = category_fallback(db, crypto, category_id, dosage, items, effective_date)
    if fallback is not None:
        return fallback
    missing_identity = None
    if len(members) > 1:
        individuals = []
        for identity in members:
            value = selected_revision(db, crypto, category_id, dosage, identity, effective_date, names[identity])
            if value is None:
                if missing_identity is None:
                    missing_identity = identity
                continue
            individuals.append(dict(**value, status="active"))
        if missing_identity is None:
            total_minor = sum(int(Decimal(value["totalMrp"]) * 100) for value in individuals)
            return dict(kind="individual_sum", categoryId=str(category_id), dosage=dosage,
                        memberIds=members, individuals=individuals,
                        totalMrp=f"{total_minor // 100}.{total_minor % 100:02d}")
    else:
        missing_identity = members[0]
    fail(f"No active individual MRP applies for {names[missing_identity]}, dosage {dosage}, on {effective_date.isoformat()}. Save an applicable individual rate before retrying; your entries are retained.", "missing")


def validate_revision(tariff, category_id, dosage, member_ids, effective_date, expected_member_key=None):
    """Validate immutable evidence only; never query current configuration."""
    CombinationRevision.model_validate({k: v for k, v in tariff.items() if k not in ("statusVersion", "status")})
    if (tariff["categoryId"] != category_id or tariff["dosage"] != dosage
            or type(tariff["version"]) is not int or tariff["version"] < 1
            or type(tariff.get("statusVersion")) is not int or tariff["statusVersion"] < 1
            or ("status" in tariff and tariff["status"] != "active")
            or date.fromisoformat(tariff["effectiveFrom"]) > effective_date):
        raise ValueError("Saved combination selection differs")
    parsed_category = parse_category_member_key(tariff["memberKey"]) if tariff.get("memberKey") else None
    if parsed_category is not None:
        rule_size, rule_type = parsed_category
        if (expected_member_key is not None and tariff["memberKey"] != expected_member_key
                or tariff["memberIds"] != [] or tariff["members"] != []
                or tariff.get("ruleSize") != rule_size or tariff.get("allergenType") != rule_type):
            raise ValueError("Saved category rule selection differs")
        if member_ids and (member_ids != sorted(set(member_ids)) or len(member_ids) != rule_size):
            raise ValueError("Saved category rule size differs")
    else:
        if (member_ids != sorted(set(member_ids)) or not 1 <= len(member_ids) <= 3
                or tariff["memberIds"] != member_ids
                or [m["id"] for m in tariff["members"]] != member_ids
                or (tariff.get("memberKey") is not None and tariff["memberKey"] != ",".join(member_ids))):
            raise ValueError("Saved combination selection differs")
    exact_money(tariff["totalMrp"])


def validate_quote(tariff, category_id, dosage, member_ids, effective_date, items=None):
    if tariff.get("kind") != "individual_sum":
        validate_revision(tariff, category_id, dosage, member_ids, effective_date)
        parsed_category = parse_category_member_key(tariff["memberKey"]) if tariff.get("memberKey") else None
        if parsed_category is not None and items is not None:
            rule_size, rule_type = parsed_category
            if rule_size == 1 and rule_type != "both" and bool(items[0]["groupingBasis"]["mix"]) != (rule_type == "mix"):
                raise ValueError("Saved category rule allergen type differs")
        return
    IndividualSumQuote.model_validate(tariff)
    if (tariff["categoryId"] != category_id or tariff["dosage"] != dosage
            or tariff["memberIds"] != member_ids or len(tariff["individuals"]) != len(member_ids)):
        raise ValueError("Saved individual sum membership differs")
    for identity, source in zip(member_ids, tariff["individuals"]):
        if source["memberIds"] != [identity]:
            raise ValueError("Individual sums require exact individual revisions")
        validate_revision(source, category_id, dosage, [identity], effective_date)
    total = sum(int(Decimal(source["totalMrp"]) * 100) for source in tariff["individuals"])
    if tariff["totalMrp"] != f"{total // 100}.{total % 100:02d}":
        raise ValueError("Saved individual sum differs")
