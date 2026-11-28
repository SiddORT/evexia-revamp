"""Exact combination priority, then a dated sum of the exact individual MRPs."""
import uuid
from datetime import date
from decimal import Decimal
from sqlalchemy import select, text
from app.db.pricing_rule_models import CombinationTariff, CombinationRuleStatus
from app.services.combination_pricing import project, fail
from app.schemas.combination_pricing import CombinationRevision, IndividualSumQuote, exact_money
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
        validate_revision(value, str(category_id), dosage, member_key.split(","), effective_date)
    except (ValueError, KeyError, TypeError):
        fail(f"Saved price evidence is unreadable for {label}. No replacement price was used.", "unreadable", 503)
    return value


def applicable(db, crypto, category_id, dosage, items, effective_date):
    members = sorted(str(uuid.UUID(i["allergenId"])) for i in items)
    if len(set(members)) != len(items) or not 1 <= len(items) <= 3:
        fail("A priced combination requires one to three distinct allergens.", "members")
    names = {i["allergenId"]: i["allergen"]["name"] for i in items}
    exact = selected_revision(db, crypto, category_id, dosage, ",".join(members),
                              effective_date, " + ".join(names[m] for m in members))
    if exact is not None:
        return exact
    individuals = []
    for identity in members:
        value = selected_revision(db, crypto, category_id, dosage, identity, effective_date, names[identity]) \
            if len(members) > 1 else None
        if value is None:
            fail(f"No active individual MRP applies for {names[identity]}, dosage {dosage}, on {effective_date.isoformat()}. Save an applicable individual rate before retrying; your entries are retained.", "missing")
        individuals.append(dict(**value, status="active"))
    total_minor = sum(int(Decimal(value["totalMrp"]) * 100) for value in individuals)
    return dict(kind="individual_sum", categoryId=str(category_id), dosage=dosage,
                memberIds=members, individuals=individuals,
                totalMrp=f"{total_minor // 100}.{total_minor % 100:02d}")


def validate_revision(tariff, category_id, dosage, member_ids, effective_date):
    """Validate immutable evidence only; never query current configuration."""
    CombinationRevision.model_validate({k: v for k, v in tariff.items() if k not in ("statusVersion", "status")})
    if (tariff["categoryId"] != category_id or tariff["dosage"] != dosage
            or member_ids != sorted(set(member_ids)) or not 1 <= len(member_ids) <= 3
            or tariff["memberIds"] != member_ids
            or [m["id"] for m in tariff["members"]] != member_ids
            or type(tariff["version"]) is not int or tariff["version"] < 1
            or type(tariff.get("statusVersion")) is not int or tariff["statusVersion"] < 1
            or ("status" in tariff and tariff["status"] != "active")
            or date.fromisoformat(tariff["effectiveFrom"]) > effective_date):
        raise ValueError("Saved combination selection differs")
    exact_money(tariff["totalMrp"])


def validate_quote(tariff, category_id, dosage, member_ids, effective_date):
    if tariff.get("kind") != "individual_sum":
        validate_revision(tariff, category_id, dosage, member_ids, effective_date)
        return
    IndividualSumQuote.model_validate(tariff)
    if (tariff["categoryId"] != category_id or tariff["dosage"] != dosage
            or tariff["memberIds"] != member_ids or len(tariff["individuals"]) != len(member_ids)):
        raise ValueError("Saved individual sum membership differs")
    for identity, source in zip(member_ids, tariff["individuals"]):
        validate_revision(source, category_id, dosage, [identity], effective_date)
    total = sum(int(Decimal(source["totalMrp"]) * 100) for source in tariff["individuals"])
    if tariff["totalMrp"] != f"{total // 100}.{total % 100:02d}":
        raise ValueError("Saved individual sum differs")
