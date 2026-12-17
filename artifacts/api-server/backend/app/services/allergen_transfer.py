from app.services.record_updates import export_update
"""Inert bounded transfers. No uploaded bytes, legacy IDs or audit values saved."""
import csv
from app.services.export_presentation import present_export, normalized_import_dates
import hashlib
import hmac
import io
import posixpath
import re
import zipfile
from decimal import Decimal, InvalidOperation
from defusedxml import ElementTree
from pydantic import ValidationError
from sqlalchemy import Text, and_, cast, func, or_, select
from sqlalchemy.dialects.postgresql import ARRAY
from app.core.config import get_settings
from app.core.security import utcnow
from app.db.allergen_models import AllergenProduct, normalized_name
from app.db.product_category_models import ProductCategory
from app.db.location_models import StorageLocation
from app.schemas.allergens import AllergenFields
from app.services import allergens
from app.services.product_category_transfer import encode as encode_master
from app.services.zone_transfer import workbook_rows, safe_text, UNSAFE
from app.services.zones import ZoneError

MAX_BYTES = 2 * 1024 * 1024
MAX_ROWS = 1000
EXPORT_LIMIT = 5000
REVIEW_SECONDS = 15 * 60
HEADERS = ["Product Name", "Category", "GST", "Storage Location",
           "Concentration", "Threshold limit", "Status", "Mix / No Mix", "HSN code",
           "Created By", "Created At", "Updated By", "Updated At"]
EXPORT_HEADERS = HEADERS
IMPORT_LAYOUTS = (HEADERS[:9], HEADERS)
ROW_FIELDS = ("name", "category_name", "gst", "storage_location_name",
              "concentration", "threshold_limit", "status", "mix", "hsn_code")


def encode(rows, format, optional_price=None):
    return encode_master(rows, format, sheet_title="Allergens", optional_price=optional_price, text_columns=("HSN code",))


def invalid(message):
    raise allergens.AllergenError(message, 422, "allergen_invalid_file")


HSN_DIGITS = re.compile(r"[0-9]{1,16}")
WORKBOOK_NUMBER = re.compile(r"(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?")
ALLOWED_CONCENTRATIONS = ("0.2", "0.5", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10")
ALLOWED_CONCENTRATION_DECIMALS = {Decimal(value): value for value in ALLOWED_CONCENTRATIONS}
CONCENTRATION_NUMBER = re.compile(r"(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)")
CONCENTRATION_ERROR = (
    "Concentration must be one of: "
    + ", ".join(ALLOWED_CONCENTRATIONS)
    + " (without units)."
)


def normalize_concentration(value):
    if value and len(value) <= 32 and CONCENTRATION_NUMBER.fullmatch(value):
        try:
            canonical = ALLOWED_CONCENTRATION_DECIMALS.get(Decimal(value))
            if canonical is not None:
                return canonical, None
        except InvalidOperation:
            pass
    return value, CONCENTRATION_ERROR


def numeric_hsn(value):
    """Convert only exact, bounded worksheet numbers; never use reader floats."""
    malformed = "HSN code: Use a nonnegative whole-number Excel code or 1–16 ASCII digits as text; fractions are not rounded."
    if not value or len(value) > 64 or not WORKBOOK_NUMBER.fullmatch(value):
        return value, malformed
    try:
        amount = Decimal(value)
        # Excel preserves only 15 decimal identifier digits. Even an exactly
        # representable 16-digit integer cannot establish the producer's intent.
        if not amount.is_finite() or amount.adjusted() > 14:
            return value, "HSN code: Precision-risk numeric identifier. Supply the original code as text (1–16 ASCII digits)."
        if amount != amount.to_integral_value():
            return value, malformed
        # Bound above before expanding exponent notation; zero needs no expansion.
        return ("0" if amount.is_zero() else format(amount, "f").split(".")[0]), None
    except InvalidOperation:
        return value, malformed


def exact_workbook_rows(data, *, max_columns=14, numeric_columns=None, hsn_errors=None):
    rows = workbook_rows(data, max_columns=max_columns)
    if hsn_errors is None:
        hsn_errors = {}
    # Retain original numeric XML lexemes for all decimal columns. Excel numeric
    # cells can already be rounded by their producer; text cells are recommended.
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            book = ElementTree.fromstring(archive.read("xl/workbook.xml"))
            sheet = next(node for node in book.iter() if node.tag.rsplit("}", 1)[-1] == "sheet")
            relation_id = next(value for key, value in sheet.attrib.items() if key.rsplit("}", 1)[-1] == "id")
            rels = ElementTree.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
            target = next(node.attrib["Target"] for node in rels if node.attrib.get("Id") == relation_id)
            path = posixpath.normpath(target.lstrip("/") if target.startswith("/") else "xl/" + target)
            if not path.startswith("xl/worksheets/"):
                invalid("Unsupported worksheet location.")
            root = ElementTree.fromstring(archive.read(path))
            # Resolve optional-column shifts by header, not fixed letters.
            # Export audit headers may carry recognized date/time context.
            # Normalize a header copy here too, before identifying HSN layouts.
            headers = normalized_import_dates([list(rows[0])], invalid)[0] if rows else []
            columns = numeric_columns if numeric_columns is not None else {
                chr(65 + index): index for index, header in enumerate(headers)
                if header in ("GST", "Threshold limit")
            }
            hsn_index = headers.index("HSN code") if "HSN code" in headers else None
            for cell in root.iter():
                if cell.tag.rsplit("}", 1)[-1] != "c":
                    continue
                coordinate = cell.attrib.get("r", "")
                cell_type = cell.attrib.get("t", "n")
                if (numeric_columns is None and hsn_index is not None
                        and coordinate[:1] == chr(65 + hsn_index) and coordinate[1:].isdigit()
                        and int(coordinate[1:]) > 1 and headers in IMPORT_LAYOUTS):
                    index = int(coordinate[1:]) - 1
                    if index < len(rows) and len(rows[index]) > hsn_index:
                        if cell_type == "n":
                            value = next((node.text for node in cell if node.tag.rsplit("}", 1)[-1] == "v"), None)
                            # A styled date/time is ambiguous as an identifier.
                            # Do not turn the reader's date into an Excel serial.
                            rendered = rows[index][hsn_index]
                            if value is not None and (":" in rendered or re.match(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}", rendered)):
                                text, error = value, "HSN code: Date/time cells are not identifiers. Supply the original digit code as text."
                            elif value is None and not rows[index][hsn_index]:
                                continue  # Truly blank: retain the required-field error.
                            else:
                                text, error = numeric_hsn(value)
                            rows[index][hsn_index] = text or ""
                            if error:
                                hsn_errors[index + 1] = error
                        elif cell_type not in ("s", "inlineStr"):
                            hsn_errors[index + 1] = "HSN code: Use a whole-number numeric cell or 1–16 ASCII digits as text; boolean, error and other cell types are not identifiers."
                    continue
                if cell_type != "n":
                    continue
                if coordinate[:1] not in columns or not coordinate[1:].isdigit():
                    continue
                index = int(coordinate[1:]) - 1
                value = next((node.text for node in cell if node.tag.rsplit("}", 1)[-1] == "v"), None)
                if value is None or index < 1 or index >= len(rows):
                    continue
                amount = Decimal(value)
                text = "invalid numeric amount" if (
                    not amount.is_finite() or amount < 0 or amount.adjusted() > 11 or amount.as_tuple().exponent < -6
                ) else format(amount, "f")
                column = columns[coordinate[0]]
                if column < len(rows[index]):
                    rows[index][column] = text
        return rows
    except (InvalidOperation, ValueError, KeyError, StopIteration, zipfile.BadZipFile):
        invalid("Malformed workbook amount or worksheet.")


def unsafed(value):
    # Inverse of the shared reversible spreadsheet escaping, never execution.
    return value[1:] if value.startswith("'") and (value[1:].startswith("'") or UNSAFE.match(value[1:])) else value


def parse(data, filename):
    if not data or len(data) > MAX_BYTES:
        raise allergens.AllergenError("Use a non-empty file no larger than 2 MiB.", 413, "allergen_file_limit")
    csv_file = filename.lower().endswith(".csv")
    hsn_errors = {}
    if csv_file:
        try:
            rows = []
            for row in csv.reader(io.StringIO(data.decode("utf-8-sig")), strict=True):
                if len(rows) >= MAX_ROWS + 1 or len(row) > 14 or any(len(cell) > 10000 for cell in row):
                    invalid("CSV exceeds 1,000 records, fourteen columns or 10,000 characters per cell.")
                rows.append(row)
        except (UnicodeError, csv.Error):
            invalid("Use valid UTF-8 CSV with well-formed quoted cells.")
    elif filename.lower().endswith(".xlsx"):
        try:
            rows = exact_workbook_rows(data, hsn_errors=hsn_errors)
        except ZoneError as exc:
            invalid(exc.message)
    else:
        invalid("Only UTF-8 .csv and genuine .xlsx are supported.")
    rows = normalized_import_dates(rows, invalid)
    if not rows or rows[0] not in IMPORT_LAYOUTS:
        if rows and "Selling Price" in rows[0]:
            invalid("Selling Price is no longer supported in Allergen imports. Use the 9-column sample headers or 13-column export headers.")
        invalid("Use the exact 9-column sample headers or 13-column export headers.")
    width = len(rows[0])
    reviewed = []
    for number, cells in enumerate(rows[1:], 2):
        errors = [] if len(cells) == width else ["Row must match the header column count."]
        values = [(cells[index].strip() if index < len(cells) else "") for index in range(width)]
        by_header = dict(zip(rows[0], values))
        values = [by_header.get(header, "") for header in HEADERS[:9]]
        for index in (0, 1, 3, 4):
            values[index] = unsafed(values[index])
        row = dict(zip(ROW_FIELDS, values))
        row["threshold_limit"] = row["threshold_limit"] or None
        row["hsn_code"] = row["hsn_code"] or None
        row["concentration"], concentration_error = normalize_concentration(row["concentration"])
        if concentration_error:
            errors.append(concentration_error)
        hsn_error = hsn_errors.get(number)
        if hsn_error:
            errors.append(hsn_error)
        if row["hsn_code"] is None and not hsn_error:
            errors.append("HSN code is required for every imported new product; no mapping is inferred from GST.")
        # Keep the supplied invalid value in the review, with evidence separate
        # from it. resolve() consumes this internal flag before serialization.
        row["_hsn_invalid"] = bool(hsn_error or (
            row["hsn_code"] is not None and not HSN_DIGITS.fullmatch(row["hsn_code"])))
        if row["threshold_limit"] is None:
            errors.append("Threshold limit (ml) is required for every imported new product; zero is valid.")
        row["status"] = row["status"].lower()
        raw_mix = row["mix"]
        if raw_mix not in ("Mix", "No Mix"):
            errors.append("Mix / No Mix must be Mix or No Mix.")
        row["mix"] = "Mix" if raw_mix == "Mix" else "No Mix"
        # Reference resolution is authoritative SQL, never browser-local IDs.
        try:
            body = AllergenFields(**business(row, "00000000-0000-0000-0000-000000000000", "00000000-0000-0000-0000-000000000000"))
            for field in ("name", "gst", "hsn_code", "concentration", "threshold_limit", "status"):
                row[field] = getattr(body, field)
        except ValidationError as exc:
            labels = {"name": "Product Name", "gst": "GST",
                      "hsn_code": "HSN code", "concentration": "Concentration", "threshold_limit": "Threshold limit", "status": "Status"}
            for issue in exc.errors():
                field = issue["loc"][0]
                if field == "hsn_code":
                    if not hsn_error:
                        errors.append("HSN code: Use 1–16 ASCII digits only; preserve leading zeros as text.")
                    continue
                if field == "concentration":
                    if not concentration_error:
                        errors.append(CONCENTRATION_ERROR)
                    continue
                errors.append(f"{labels.get(field, 'Product')}: {issue['msg']}.")
        reviewed.append(dict(row=number, **row, errors=errors))
    if not reviewed:
        invalid("At least one record is required.")
    return reviewed


def business(row, category_id, storage_location_id):
    return dict(name=row["name"], category_id=category_id, storage_location_id=storage_location_id,
                selling_price=None, gst=row["gst"], concentration=row["concentration"],
                hsn_code=row["hsn_code"], threshold_limit=row["threshold_limit"], status=row["status"], mix=row["mix"] == "Mix")


def normalized_keys(db, names):
    return list(db.scalars(select(normalized_name(func.unnest(cast(
        [name.replace("\0", "\ufffd") for name in names], ARRAY(Text)))))))


def resolve(db, rows):
    snapshots = []
    resolved = {}
    # Table and row lock order is stable, held through an all-or-nothing commit.
    for model, name_field, title in ((ProductCategory, "category_name", "Category"),
                                     (StorageLocation, "storage_location_name", "Storage Location")):
        for row in rows:
            if "\0" in row[name_field]:
                row["errors"].append(f"{title} contains invalid control text.")
        keys = normalized_keys(db, [row[name_field] for row in rows])
        matches = list(db.scalars(select(model).where(
            normalized_name(model.name).in_(set(keys)), model.deleted_at.is_(None), model.status == "active")
            .order_by(model.id).execution_options(populate_existing=True).with_for_update(read=True)))
        names = normalized_keys(db, [record.name for record in matches]) if matches else []
        by_name = {}
        for key, record in zip(names, matches):
            by_name.setdefault(key, []).append(record)
        resolved[name_field] = []
        for row, key in zip(rows, keys):
            choices = by_name.get(key, [])
            record = choices[0] if len(choices) == 1 else None
            resolved[name_field].append(record.id if record else None)
            snapshots.append(f"{name_field}:{row['row']}:{record.id}:{record.version}" if record else f"{name_field}:{row['row']}:unavailable")
            if record is None:
                row["errors"].append(f"{title} must match one active {title.lower()}.")
    from app.db.hsn_models import HsnMapping
    # Only syntactically valid, losslessly represented candidates reach SQL.
    # Never resolve a diagnostic string or a precision-risk numeric identifier.
    candidates = {}
    for row in rows:
        invalid_hsn = row.pop("_hsn_invalid", False)
        if not invalid_hsn and row["hsn_code"] and HSN_DIGITS.fullmatch(row["hsn_code"]):
            candidates[row["row"]] = row["hsn_code"]
    if candidates:
        exact_codes = set(candidates.values())
        stripped_codes = {code.lstrip("0") for code in exact_codes}
        mappings = list(db.scalars(select(HsnMapping).where(
            or_(
                HsnMapping.code.in_(exact_codes),
                and_(
                    HsnMapping.status == "active",
                    func.ltrim(HsnMapping.code, "0").in_(stripped_codes),
                ),
            ))
            .order_by(HsnMapping.id).execution_options(populate_existing=True).with_for_update(read=True)))
    else:
        mappings = []
    by_code = {mapping.code: mapping for mapping in mappings}
    active_by_stripped = {}
    for mapping in mappings:
        if mapping.status == "active":
            active_by_stripped.setdefault(mapping.code.lstrip("0"), []).append(mapping)
    for row in rows:
        if row["row"] not in candidates:
            snapshots.append(f"hsn:{row['row']}:invalid-or-missing")
            continue
        candidate = row["hsn_code"]
        mapping = by_code.get(candidate)
        if mapping is None:
            padded = sorted(
                (item for item in active_by_stripped.get(candidate.lstrip("0"), ())
                 if len(item.code) > len(candidate)),
                key=lambda item: (len(item.code), item.code),
            )
            if len(padded) == 1:
                mapping = padded[0]
                row["hsn_code"] = mapping.code
            elif len(padded) > 1:
                snapshots.append(
                    f"hsn:{row['row']}:ambiguous:"
                    + ",".join(f"{item.id}:{item.version}:{item.code}" for item in padded)
                )
                codes = ", ".join(item.code for item in padded)
                row["errors"].append(
                    f"HSN code matches multiple active HSN mappings ({codes}). Enter the full HSN code as text."
                )
                continue
        snapshots.append(f"hsn:{row['row']}:{mapping.id}:{mapping.version}:{mapping.code}:{mapping.gst}:{mapping.status}"
                         if mapping else f"hsn:{row['row']}:unavailable")
        if mapping is None or mapping.status != "active":
            row["errors"].append("HSN code must match an active shared HSN mapping; obsolete file values are not trusted.")
        else:
            try:
                if mapping.gst != Decimal(row["gst"]):
                    row["errors"].append("HSN code and GST do not match the saved HSN mapping.")
            except InvalidOperation:
                row["errors"].append("GST must be a valid percentage matching the HSN mapping.")
    return resolved, snapshots


def review_digest(actor, data, filename, snapshots):
    # An intentionally short, stateless review lease: no file bytes saved.
    # References, actor and refresh session are bound, not merely file bytes.
    bucket = int(utcnow().timestamp()) // REVIEW_SECONDS
    message = "\0".join(("allergen:lossless-hsn-v3", str(actor.user.id), actor.session_id, str(bucket), filename,
                         hashlib.sha256(data).hexdigest(), *snapshots)).encode()
    return hmac.new(get_settings().signing_key.encode(), message, hashlib.sha256).hexdigest()


def transfer(db, actor, data, filename, confirm=False, digest=None):
    from app.services.import_review import eligible, outcome, review_stamp
    def work():
        current = allergens.authorize_catalogue(db, actor, "import")
        rows = parse(data, filename)
        resolved, snapshots = resolve(db, rows)
        fingerprint = review_digest(current, data, filename, snapshots)
        keys = normalized_keys(db, [row["name"] for row in rows])
        existing = set(db.scalars(select(normalized_name(AllergenProduct.name)).where(
            AllergenProduct.deleted_at.is_(None), normalized_name(AllergenProduct.name).in_(set(keys)))))
        seen = set()
        for row, key in zip(rows, keys):
            if key in seen:
                row["errors"].append("Duplicate product name within this file.")
            if key in existing:
                row["errors"].append("This allergen name already exists.")
            seen.add(key)
        fingerprint = review_stamp(fingerprint, rows)
        accepted = eligible(rows)
        valid = bool(accepted)
        if confirm:
            if not valid or not hmac.compare_digest(digest or "", fingerprint):
                raise allergens.AllergenError("No eligible entries or file, session, references or review lease changed. Nothing was imported. Review again.", 409, "allergen_import_conflict")
            for index, row in enumerate(rows):
                if not row["errors"]:
                    allergens.insert(db, current, AllergenFields(**business(row, resolved["category_name"][index], resolved["storage_location_name"][index])))
            db.commit()
            return outcome(rows, len(accepted))
        db.commit()
        return dict(rows=rows, valid=valid, digest=fingerprint)
    return allergens.transaction(db, work)


def sample(format):
    return encode([HEADERS[:9], ["Dust Mite Extract", "Pollens", "12.00",
                                 "Main Store", "10", "5.00", "active", "Mix",
                                 "30029090"]], format)


@present_export
def export(db, actor, query="", status="all", format="csv", **filters):
    def work():
        allergens.authorize_catalogue(db, actor, "export")
        records = list(db.scalars(select(AllergenProduct).where(*allergens.predicates(query, status, **filters))
                                  .order_by(AllergenProduct.created_at.desc(), AllergenProduct.id.desc()).limit(EXPORT_LIMIT + 1)))
        if len(records) > EXPORT_LIMIT:
            raise allergens.AllergenError("Export exceeds 5,000 matching records. Narrow your search and filters.", 422, "allergen_export_limit")
        rows = [EXPORT_HEADERS]
        for row in records:
            record = allergens.projection(db, row)
            rows.append([safe_text(row.name), safe_text(record["category_name"]),
                         record["gst"], safe_text(record["storage_location_name"]), safe_text(row.concentration),
                         record["threshold_limit"] or "", row.status, "Mix" if row.mix else "No Mix", row.hsn_code or "",
                         safe_text(record["createdBy"]), row.created_at.isoformat(),
                         *export_update(record)])
        db.commit()
        return rows
    return encode(allergens.transaction(db, work), format)
