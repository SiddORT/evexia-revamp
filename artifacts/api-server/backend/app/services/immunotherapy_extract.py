"""Shared Super Admin configuration, applied only to new governed placement."""
from copy import deepcopy
import hashlib
import json
from decimal import Decimal
from uuid import UUID
from sqlalchemy import select, text
from sqlalchemy.exc import SQLAlchemyError
from app.db.immunotherapy_extract_models import ImmunotherapyExtractSettings as Settings
from app.db.product_category_models import ProductCategory
from app.db.models import AuditEvent
from app.core.security import utcnow
from pydantic import TypeAdapter
from app.schemas.immunotherapy_extract import (
    DOSAGES, POLICY, POSITIONS, ImmExtractPair, ImmExtractPayload, ImmExtractView,
)
from app.services.immunotherapy import ImmError, seal, unseal
from app.services.directory_runtime import crypto_scope
from app.services.directory_inventory import DirectoryCryptoError
from app.services.allergen_choices import category_choice, is_dilution_category

# Writers and final placements share this lock. A placement sees one coherent
# committed configuration across all categories, including absent rows.
POLICY_LOCK = 5310047


def require_schema(db):
    if not db.scalar(text("SELECT to_regclass('public.immunotherapy_extract_settings') IS NOT NULL")):
        raise ImmError("Extract & Dilution settings schema is unavailable. Your changes have not been confirmed.",
                       503, "imm_extract_schema")


def category(db, category_id, *, selectable=False):
    row = db.get(ProductCategory, category_id)
    if row is None or row.deleted_at is not None or (selectable and is_dilution_category(row.name)):
        raise ImmError("Saved category is unavailable. Choose a current saved category.", 409, "imm_extract_category")
    return row


def configuration(db, keys, category_id):
    category_id = UUID(str(category_id))
    row = db.get(Settings, category_id)
    if row is None:
        return dict(schemaVersion=2, dosages={dose: None for dose in DOSAGES},
                    legacyRows=None, legacyVersion=None)
    try:
        from app.services.quantity_precision import ciphertext
        payload = unseal(keys, "extract-settings", category_id, ciphertext(
            db, "extract-settings", category_id, row.payload_ciphertext,
            lambda token: unseal(keys, "extract-settings", category_id, token)))
        if isinstance(payload, list):
            legacy = TypeAdapter(list[ImmExtractPair]).validate_python(payload)
            if len(legacy) != 3:
                raise ValueError()
            payload = dict(schemaVersion=2, dosages={dose: None for dose in DOSAGES},
                           legacyRows=[p.model_dump() for p in legacy], legacyVersion=row.version)
        return ImmExtractPayload.model_validate(payload).model_dump(mode="json")
    except (ValueError, TypeError, DirectoryCryptoError):
        raise ImmError("Saved Extract & Dilution configuration is unreadable. No defaults have been assumed.",
                       503, "imm_extract_configuration") from None


def view(db, keys, category_id, dosage):
    payload = configuration(db, keys, category_id)
    block = payload["dosages"][dosage]
    return ImmExtractView.model_validate(dict(
        categoryId=category_id, policy=POLICY, dosage=dosage,
        version=block["version"] if block else 0,
        rows=block["rows"] if block else [
            dict(compositionSize=size, rank=rank, extract=None, dilution=None) for size, rank in POSITIONS],
        legacyRows=payload["legacyRows"], legacyVersion=payload["legacyVersion"],
    )).model_dump(mode="json")


def transaction(db, actor, work, *, action=None):
    try:
        from app.services.zone_policy import lock_policy
        from app.services.immunotherapy_material_pricing import configuration_locks
        lock_policy(db)
        configuration_locks(db)
        # Same protected operational-settings boundary as shared batch settings.
        from app.services.capability_policy import authorize
        current = authorize(db, actor, "setting_extract", action, error=ImmError)
        require_schema(db)
        with crypto_scope(db) as keys:
            result = work(current, keys)
        db.commit()
        return result
    except SQLAlchemyError:
        db.rollback()
        raise ImmError("Extract & Dilution settings storage is unavailable. Your changes have not been confirmed.",
                       503, "imm_extract_storage") from None
    except Exception:
        db.rollback()
        raise


def categories(db, actor, query, offset, limit):
    def work(current, keys):
        # Fingerprint the complete finite selectable directory, including inactive
        # categories. A search never narrows Select all's membership.
        rows = list(db.scalars(select(ProductCategory).where(ProductCategory.deleted_at.is_(None), category_choice())
                               .order_by(ProductCategory.name, ProductCategory.id)))
        directory = [dict(id=str(row.id), name=row.name, status=row.status) for row in rows]
        version = hashlib.sha256(json.dumps(directory, sort_keys=True).encode()).hexdigest()
        matches = [row for row in directory if query.strip().casefold() in row["name"].casefold()]
        return dict(items=matches[offset:offset + limit], total=len(matches), catalogueVersion=version,
                    nextOffset=offset + limit if offset + limit < len(matches) else None)
    return transaction(db, actor, work)


def read(db, actor, category_id, dosage):
    def work(current, keys):
        category(db, category_id)
        return view(db, keys, category_id, dosage)
    return transaction(db, actor, work)


def write(db, actor, category_id, body):
    def work(current, keys):
        db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": POLICY_LOCK})
        category(db, category_id, selectable=True)
        saved = view(db, keys, category_id, body.dosage)
        if saved["version"] != body.expected_version:
            raise ImmError("Settings changed. Load the saved version and compare it with your kept edits before saving.",
                           409, "imm_extract_stale")
        payload = configuration(db, keys, category_id)
        row = db.get(Settings, category_id)
        if row is None:
            row = Settings(category_id=category_id, version=0)
            db.add(row)
        payload["dosages"][body.dosage] = dict(
            version=saved["version"] + 1, rows=[pair.model_dump() for pair in body.rows])
        row.version += 1
        row.payload_ciphertext = seal(keys, "extract-settings", category_id, payload)
        db.add(AuditEvent(actor_id=current.user.id, session_id=current.session_id,
            action="immunotherapy_extract_settings_updated", resource_type="product_category",
            resource_id=category_id, outcome="success", request_id=db.info.get("request_id"), created_at=utcnow()))
        db.flush()
        return view(db, keys, category_id, body.dosage)
    return transaction(db, actor, work, action="edit")


def bulk_snapshot(db, actor, body):
    def work(current, keys):
        # transaction() holds the same configuration lock as single writes and
        # placements, including absent settings. No partial snapshot is returned.
        items = []
        for category_id in body.categoryIds:
            category(db, category_id)
            for dosage in body.dosages:
                items.append(view(db, keys, category_id, dosage))
        return dict(items=items)
    return transaction(db, actor, work)


def bulk_write(db, actor, body):
    def work(current, keys):
        payloads = {}
        for category_id in body.categoryIds:
            category(db, category_id, selectable=True)
            payloads[category_id] = configuration(db, keys, category_id)
        # Validate every version and decrypt every category before touching any
        # row. Any later flush/encryption/acknowledgement error also rolls back.
        for target in body.targets:
            block = payloads[target.categoryId]["dosages"][target.dosage]
            version = block["version"] if block else 0
            if version != target.expected_version:
                raise ImmError("Settings changed. Reload all selected values and compare your kept edits.",
                               409, "imm_extract_stale")
        normalized = [pair.model_dump() for pair in body.rows]
        for target in body.targets:
            payloads[target.categoryId]["dosages"][target.dosage] = dict(
                version=target.expected_version + 1, rows=deepcopy(normalized))
        for category_id, payload in payloads.items():
            row = db.get(Settings, category_id)
            if row is None:
                row = Settings(category_id=category_id, version=0)
                db.add(row)
            row.version += 1
            row.payload_ciphertext = seal(keys, "extract-settings", category_id, payload)
            db.add(AuditEvent(actor_id=current.user.id, session_id=current.session_id,
                action="immunotherapy_extract_settings_updated", resource_type="product_category",
                resource_id=category_id, outcome="success", request_id=db.info.get("request_id"), created_at=utcnow()))
        db.flush()
        return dict(items=[view(db, keys, t.categoryId, t.dosage) for t in body.targets])
    return transaction(db, actor, work, action="edit")


def assign(db, keys, groups, dosage, *, replace=False):
    """Resolve explicit quantities without allocating identities or writing rows."""
    require_schema(db)
    db.execute(text("SELECT pg_advisory_xact_lock_shared(:key)"), {"key": POLICY_LOCK})
    configurations = {}
    for group in groups:
        category_id = group["items"][0]["groupingBasis"]["categoryId"]
        if category_id not in configurations:
            configurations[category_id] = view(db, keys, category_id, dosage)
        config = configurations[category_id]
        # Python sort is stable; Decimal avoids floating point and lexical order.
        group["items"].sort(key=lambda item: Decimal(item["result"]), reverse=True)
        for rank, item in enumerate(group["items"], 1):
            entry = next(r for r in config["rows"] if r["compositionSize"] == len(group["items"]) and r["rank"] == rank)
            pair = {field: entry[field] for field in ("extract", "dilution")}
            for field in ("extract", "dilution"):
                if replace or item.get(field) is None:
                    item[field] = pair[field]
            assignment = dict(
                policy=POLICY, categoryId=category_id, dosage=dosage, compositionSize=len(group["items"]),
                configurationVersion=config["version"], rank=rank,
                extract=pair["extract"], dilution=pair["dilution"])
            # Original configured evidence is not rewritten by ordinary edits.
            if replace or not item.get("clinicalAssignment"):
                item["clinicalAssignment"] = assignment
