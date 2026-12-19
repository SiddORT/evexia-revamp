"""Bounded exact-key transfers; no uploads persisted and no order consumers."""
import csv
import hashlib
import hmac
import io
import posixpath
import re
import uuid
import zipfile
from datetime import date
from decimal import Decimal, InvalidOperation
from defusedxml import ElementTree
from sqlalchemy import select, text
from app.core.config import get_settings
from app.core.security import utcnow
from app.db.models import AuditEvent
from app.db.product_category_models import ProductCategory, normalized_name
from app.db.allergen_models import AllergenProduct as Allergen
from app.db.pricing_rule_models import CombinationTariff as Tariff, CombinationRuleStatus as Status, CombinationRequest
from app.schemas.combination_pricing import CombinationScope
from app.services import combination_pricing as pricing, combination_rules as rules
from app.services.pricing_rules import transaction, PricingRuleError
from app.services.product_category_transfer import encode
from app.services.zone_transfer import workbook_rows, safe_text, UNSAFE
from app.services.zones import ZoneError

MAX_BYTES, MAX_ROWS, MAX_MEMBERS, EXPORT_LIMIT = 2 * 1024 * 1024, 1000, 500, 1000
HEADERS = ["Allergen Category ID", "Allergen Category Name", "Dosage",
           "Allergen 1 ID", "Allergen 1 Name", "Allergen 2 ID", "Allergen 2 Name",
           "Allergen 3 ID", "Allergen 3 Name", "Total MRP", "Effective From", "Status"]
EXPORT_HEADERS = HEADERS + ["Latest Recorded Revision", "Recorded At"]
LEGACY_HEADERS = ["Product Category ID", "Product Category Name", *HEADERS[2:]]
LEGACY_EXPORT_HEADERS = LEGACY_HEADERS + EXPORT_HEADERS[len(HEADERS):]
SIMPLE_HEADERS = ["Allergen Category", "Dosage", "Allergen 1", "Allergen 2", "Allergen 3",
                  "Total MRP", "Effective From", "Status"]


def invalid(message):
    pricing.fail(message, "transfer_file", 422)


def workbook(data):
    # Reject active content and oversized archives before reading raw money XML.
    rows = workbook_rows(data, max_columns=14)
    mrp_index = rows[0].index("Total MRP") if rows and "Total MRP" in rows[0] else 9
    mrp_letter = chr(65 + mrp_index)
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            book = ElementTree.fromstring(archive.read("xl/workbook.xml"))
            sheet = next(n for n in book.iter() if n.tag.rsplit("}", 1)[-1] == "sheet")
            relation = next(v for k, v in sheet.attrib.items() if k.rsplit("}", 1)[-1] == "id")
            rels = ElementTree.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
            target = next(n.attrib["Target"] for n in rels if n.attrib.get("Id") == relation)
            path = posixpath.normpath(target.lstrip("/") if target.startswith("/") else "xl/" + target)
            if not path.startswith("xl/worksheets/"):
                invalid("Unsupported worksheet location.")
            for cell in ElementTree.fromstring(archive.read(path)).iter():
                coordinate = cell.attrib.get("r", "")
                if (cell.tag.rsplit("}", 1)[-1] != "c" or cell.attrib.get("t", "n") != "n"
                        or not re.fullmatch(rf"{mrp_letter}(?:[2-9][0-9]*|1[0-9]+)", coordinate)):
                    continue
                index = int(coordinate[1:]) - 1
                value = next((n.text for n in cell if n.tag.rsplit("}", 1)[-1] == "v"), None)
                if value is None or index >= len(rows):
                    continue
                amount = Decimal(value)
                # Bound before fixed notation expansion. Never use parser floats.
                valid = (amount.is_finite() and amount >= 0 and amount.adjusted() <= 11
                         and amount.as_tuple().exponent >= -2)
                rows[index][mrp_index] = format(amount, "f") if valid else "invalid numeric MRP"
        return rows
    except (InvalidOperation, ValueError, KeyError, StopIteration, zipfile.BadZipFile):
        invalid("Malformed workbook monetary cell or worksheet.")


def parse(data, filename):
    if not data or len(data) > MAX_BYTES:
        pricing.fail("Use a non-empty file no larger than 2 MiB.", "transfer_limit", 413)
    if filename.lower().endswith(".csv"):
        try:
            rows = []
            for cells in csv.reader(io.StringIO(data.decode("utf-8-sig"), newline=""), strict=True):
                if len(rows) >= MAX_ROWS + 1 or len(cells) > 14 or any(len(c) > 10000 for c in cells):
                    invalid("Limit: 1,000 data rows, 14 columns and 10,000 characters per cell. Split the file.")
                rows.append(cells)
        except (UnicodeError, csv.Error):
            invalid("Use UTF-8 CSV with well-formed quoted cells.")
    elif filename.lower().endswith(".xlsx"):
        try:
            rows = workbook(data)
        except ZoneError as exc:
            invalid(exc.message)
    else:
        invalid("Only UTF-8 .csv and genuine single-sheet .xlsx templates are supported.")
    if not rows or rows[0] not in (SIMPLE_HEADERS, HEADERS, EXPORT_HEADERS, LEGACY_HEADERS, LEGACY_EXPORT_HEADERS):
        invalid("Use the exact sample or latest-recorded export headers and column order.")
    width = len(rows[0])
    simple = rows[0] == SIMPLE_HEADERS
    result = []
    for number, cells in enumerate(rows[1:], 2):
        errors = [] if len(cells) == width else ["Row must match the header column count."]
        if simple:
            raw = [(cells[i] if i < len(cells) else "").strip() for i in range(8)]
            for i in (0, 2, 3, 4):
                v = raw[i]
                if v.startswith("'") and (v[1:].startswith("'") or UNSAFE.match(v[1:])):
                    raw[i] = v[1:]
            values = ["", raw[0], raw[1], "", raw[2], "", raw[3], "", raw[4], raw[5], raw[6], raw[7]]
        else:
            values = [(cells[i] if i < len(cells) else "").strip() for i in range(12)]
            # Decode only the documented formula-safe text escape, never evaluate it.
            for i in (1, 4, 6, 8):
                v = values[i]
                if v.startswith("'") and (v[1:].startswith("'") or UNSAFE.match(v[1:])):
                    values[i] = v[1:]
        result.append(dict(row=number, values=values, errors=errors))
    if not result:
        invalid("At least one data row is required.")
    return result


def resolve(db, model, identity, name, label, category_id=None):
    if "\0" in identity or "\0" in name:
        raise ValueError(f"{label} reference contains invalid control text.")
    if "\x00" in name:
        raise ValueError(f"{label} name contains an unsupported NUL character.")
    if len(name) > 200:
        raise ValueError(f"{label} name exceeds 200 characters.")
    if identity:
        try:
            key = uuid.UUID(identity)
        except ValueError:
            raise ValueError(f"{label} ID must be a canonical saved UUID.") from None
        if str(key) != identity:
            raise ValueError(f"{label} ID must use the canonical saved UUID.")
        row = db.get(model, key)
        if not row or row.deleted_at:
            raise ValueError(f"{label} ID was not found.")
        if name and normalized(name) != normalized(row.name):
            raise ValueError(f"{label} ID and name do not match the current catalogue.")
    else:
        if not name:
            raise ValueError(f"Supply {label} ID or an unambiguous catalogue name.")
        stmt = select(model).where(model.deleted_at.is_(None), normalized_name(model.name) == normalized(name))
        if category_id is not None:
            stmt = stmt.where(model.category_id == category_id)
        matches = list(db.scalars(stmt.limit(2)))
        if len(matches) != 1:
            raise ValueError(f"{label} name is missing or ambiguous; supply its saved ID.")
        row = matches[0]
    return row


def normalized(value):
    return re.sub(r"\s+", " ", value.strip()).lower()


def reviewed(db, parsed):
    # Same lock order and phantom protection as normal pricing scope generation.
    db.execute(text("LOCK TABLE allergen_products, product_categories, immunotherapy_dilution_material IN SHARE MODE"))
    seen, members, evidence, targets = set(), set(), [], []
    for row in parsed:
        v, errors = row["values"], row["errors"]
        try:
            category = resolve(db, ProductCategory, v[0], v[1], "Allergen Category")
            if normalized(category.name) == "dilution":
                raise ValueError("Dilution categories are not eligible for new Pricing Rules.")
            selected = []
            for i in (3, 5, 7):
                if v[i] or v[i + 1]:
                    selected.append(resolve(db, Allergen, v[i], v[i + 1], f"Allergen {(i - 1) // 2}", category.id))
            ids = sorted(r.id for r in selected)
            if not 1 <= len(ids) <= 3 or len(set(ids)) != len(ids):
                raise ValueError("Supply one to three distinct explicit allergens.")
            if v[2] not in rules.CLINICAL_DOSAGES:
                raise ValueError("Dosage must be PD, DD or B1–B8.")
            if not re.fullmatch(r"(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?", v[9]):
                raise ValueError("Total MRP is required: 0–999999999999.99, at most two decimals, no rounding.")
            amount = format(Decimal(v[9]), ".2f")
            if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", v[10]):
                raise ValueError("Effective From must be an explicit YYYY-MM-DD date.")
            effective = date.fromisoformat(v[10])
            if v[11] not in ("active", "inactive"):
                raise ValueError("Status must be explicitly active or inactive.")
            body = CombinationScope(categoryId=category.id, dosage=v[2], size=len(ids), allergenIds=ids)
            cats, groups, stamp, _ = pricing.scope(db, body)
            key = ",".join(map(str, ids))
            if key not in groups:
                raise ValueError("Pairs and triples require only Mix allergens in this exact active category.")
            identity = (category.id, v[2], key)
            if identity in seen:
                errors.append("Duplicate exact category/dosage/allergen combination within this file.")
            seen.add(identity)
            members.update(ids)
            if len(members) > MAX_MEMBERS:
                invalid("Import exceeds 500 distinct allergens. Split the file; nothing was truncated.")
            if db.scalar(select(Tariff.id).where(Tariff.category_id == category.id,
                    Tariff.dosage == v[2], Tariff.member_key == key).limit(1)):
                errors.append("This pricing rule already exists.")
            evidence.append([row["row"], stamp, category.name, category.version])
            if not errors:
                targets.append((category, groups[key], v[2], key, amount, effective, v[11]))
            v[0], v[1], v[9] = str(category.id), category.name, amount
            v[3:9] = [""] * 6
            for i, member in enumerate(groups[key]):
                v[3 + i * 2], v[4 + i * 2] = str(member.id), member.name
        except ValueError as exc:
            errors.append(str(exc))
        except PricingRuleError as exc:
            if exc.status >= 500 or exc.code == "combination_transfer_file":
                raise
            errors.append(exc.message)
    return targets, evidence


def fingerprint(actor, data, filename, evidence):
    value = pricing.digest(["pricing-transfer-v1", str(actor.user.id), str(actor.session_id),
                            filename, hashlib.sha256(data).hexdigest(), evidence])
    return hmac.new(get_settings().signing_key.encode(), value.encode(), hashlib.sha256).hexdigest()


def transfer(db, actor, data, filename, digest=None, request_id=None):
    from app.services.import_review import outcome, review_stamp
    def work(current, crypto):
        request = dict(operation="pricing-transfer-v1", filename=filename,
                       fileHash=hashlib.sha256(data).hexdigest(), digest=digest)
        if request_id:
            prior = db.get(CombinationRequest, request_id)
            if prior:
                return prior_outcome(prior, current, crypto, request)
        parsed = parse(data, filename)
        targets, evidence = reviewed(db, parsed)
        stamp = review_stamp(fingerprint(current, data, filename, evidence), parsed)
        valid = bool(targets)
        if not request_id:
            return dict(rows=parsed, valid=valid, digest=stamp)
        if not valid or not hmac.compare_digest(digest, stamp):
            result = dict(requestId=str(request_id), outcome="rejected", imported=0,
                          message="Invalid rows, existing rules or stale catalogue/session review. Nothing was imported. Review again.")
        else:
            now = utcnow()
            for category, selected, dosage, key, amount, effective, status in targets:
                row = Tariff(id=uuid.uuid4(), category_id=category.id, dosage=dosage, member_key=key,
                    effective_from=effective, version=1, actor_id=current.user.id, recorded_at=now)
                row.payload_ciphertext = crypto.seal(row.id, "it-combination-tariff",
                    dict(totalMrp=amount, categoryName=category.name, members=[pricing.member(r) for r in selected]))
                db.add(row)
                db.flush()
                db.add(Status(id=uuid.uuid4(), category_id=category.id, dosage=dosage, member_key=key,
                    version=1, status=status, revision_id=row.id, actor_id=current.user.id, recorded_at=now))
            db.add(AuditEvent(actor_id=current.user.id, session_id=current.session_id,
                request_id=db.info.get("request_id"), action="it_combination_prices_imported",
                resource_type="product_category", outcome="success"))
            result = outcome(parsed, len(targets), requestId=str(request_id), outcome="imported",
                          message="Exact rules imported. Saved orders and order pricing are unchanged.")
        store_outcome(db, current, crypto, request_id, request, result)
        return result
    return transaction(db, actor, work, action="import")


def prior_outcome(prior, actor, crypto, request=None):
    if prior.actor_id != actor.user.id:
        pricing.fail("Import request belongs to another actor.", "request_conflict")
    previous = crypto.open(prior.key, "it-pricing-request", prior.payload_ciphertext)
    if previous["request"].get("operation") != "pricing-transfer-v1":
        pricing.fail("Request key belongs to a different operation.", "request_conflict")
    if request is not None and previous["request"] != request and previous["response"]["outcome"] != "cancelled":
        pricing.fail("Recover the original unchanged import request.", "request_conflict")
    return previous["response"]


def store_outcome(db, actor, crypto, key, request, response):
    db.add(CombinationRequest(key=key, actor_id=actor.user.id,
        payload_ciphertext=crypto.seal(key, "it-pricing-request", dict(request=request, response=response))))
    db.flush()


def recover(db, actor, key):
    def work(current, crypto):
        prior = db.get(CombinationRequest, key)
        if prior:
            return prior_outcome(prior, current, crypto)
        # Shared authoritative pricing lock orders cancellation against a delayed
        # original commit. Absence alone must never unlock a fresh import.
        result = dict(requestId=str(key), outcome="cancelled", imported=0,
                      message="No committed import. This request is durably closed; review again before a new import.")
        store_outcome(db, current, crypto, key, dict(operation="pricing-transfer-v1"), result)
        return result
    return transaction(db, actor, work, action="import")


def sample(db, actor, format):
    return transaction(db, actor, lambda _, crypto: encode([SIMPLE_HEADERS,
        ["Pollens", "B1", "Grass Pollen", "", "", "100.00", "2027-01-01", "active"]], format, "PricingRules"), action="import")


def export(db, actor, query, status, dosage, category_id, allergen_id=None):
    def work(_, crypto):
        rate, state, stmt = rules.directory(db)
        if status != "all":
            stmt = stmt.where(state.status == status)
        if dosage:
            stmt = stmt.where(rate.dosage == dosage)
        if category_id:
            stmt = stmt.where(rate.category_id == category_id)
        if allergen_id:
            stmt = stmt.where(rules.member_contains(rate.member_key, allergen_id))
        if query.strip():
            rules.require_safe_search(db, stmt)
        rows = [SIMPLE_HEADERS]
        for record, active, _version in db.execute(stmt.order_by(
                rate.category_id, rate.dosage, rate.member_key).execution_options(yield_per=100)):
            revision = pricing.project(record, crypto)
            if query.strip() and not rules.matches_saved(revision, query.strip().casefold()):
                continue
            if len(rows) > EXPORT_LIMIT:
                pricing.fail("Export exceeds 1,000 exact rules. Narrow search, dosage, category, allergen or status; no partial file was produced.", "transfer_limit", 422)
            if revision["members"]:
                members = [safe_text(m["name"]) for m in revision["members"]]
            else:
                size = revision.get("ruleSize") or 1
                atype = revision.get("allergenType") or "both"
                suffix = f" · {'Mix' if atype == 'mix' else 'No Mix'}" if size == 1 and atype != "both" else ""
                members = [safe_text(f"Category rule ({size} allergen{'' if size == 1 else 's'}{suffix})")]
            members += [""] * (3 - len(members))
            rows.append([safe_text(revision["categoryName"]), revision["dosage"],
                *members, revision["totalMrp"], revision["effectiveFrom"], active])
        return encode(rows, "csv", "PricingRules")
    return transaction(db, actor, work, action="export")
