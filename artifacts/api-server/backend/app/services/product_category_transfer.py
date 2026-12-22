from app.services.record_updates import export_update
"""Bounded, inert, create-only transfer; reviewed bytes are never persisted."""
import csv
from app.services.export_presentation import present_export, normalized_import_dates, style_header_row
import hashlib
import hmac
import io
from openpyxl import Workbook
from openpyxl.utils import get_column_letter
from pydantic import ValidationError
from sqlalchemy import Text, cast, func, select
from sqlalchemy.dialects.postgresql import ARRAY
from app.core.config import get_settings
from app.db.product_category_models import ProductCategory, normalized_name
from app.schemas.product_categories import ProductCategoryFields
from app.services import product_categories
from app.services.import_review import eligible, outcome, review_stamp
from app.services.zone_transfer import workbook_rows, safe_text, UNSAFE
from app.services.zones import ZoneError

MAX_BYTES = 2 * 1024 * 1024
MAX_ROWS = 5000
EXPORT_LIMIT = 5000
HEADERS = ["Allergen Category Name", "Description", "Tags", "Status", "Created By", "Created At", "Updated By", "Updated At"]
EXPORT_HEADERS = HEADERS
# Exact historical price-free layouts remain importable; never accept arbitrary aliases.
PRIOR_EXPORT_HEADERS = [header for header in HEADERS if header != "Tags"]
LEGACY_EXPORT_HEADERS = ["Product Category Name", *PRIOR_EXPORT_HEADERS[1:]]
IMPORT_LAYOUTS = (HEADERS[:4], HEADERS, PRIOR_EXPORT_HEADERS[:3], PRIOR_EXPORT_HEADERS,
                  LEGACY_EXPORT_HEADERS[:3], LEGACY_EXPORT_HEADERS)


def invalid(message):
    raise product_categories.ProductCategoryError(message, 422, "product_category_invalid_file")


def parse_tags(raw):
    return [part.strip() for part in raw.split(",") if part.strip()]


def parse(data, filename):
    if not data or len(data) > MAX_BYTES:
        raise product_categories.ProductCategoryError("Use a non-empty file no larger than 2 MiB.", 413, "product_category_file_limit")
    if filename.lower().endswith(".csv"):
        try:
            rows = []
            for row in csv.reader(io.StringIO(data.decode("utf-8-sig")), strict=True):
                if len(rows) >= MAX_ROWS + 1 or len(row) > 8 or any(len(cell) > 10000 for cell in row):
                    invalid("CSV exceeds 5,000 data rows, eight columns or 10,000 characters per cell.")
                rows.append(row)
        except (UnicodeError, csv.Error):
            invalid("Use valid UTF-8 CSV with well-formed quoted cells.")
    elif filename.lower().endswith(".xlsx"):
        try:
            rows = workbook_rows(data, max_columns=8)
        except ZoneError as exc:
            invalid(exc.message)
    else:
        invalid("Only UTF-8 .csv and genuine .xlsx are supported.")
    rows = normalized_import_dates(rows, invalid)
    if not rows or rows[0] not in IMPORT_LAYOUTS:
        if rows and "Unit Price" in rows[0]:
            invalid("Unit Price is no longer supported in Allergen Category imports. Use exact sample or export headers: Allergen Category Name, Description, Tags, Status (audit columns may be appended in their original order).")
        invalid("Use exact sample or export headers: Allergen Category Name, Description, Tags, Status (Tags is optional for prior backups; audit columns may be appended in their original order).")
    # Normalize only after matching a complete supported layout. The rest of
    # the parser, including export escape handling, sees the canonical labels.
    headers = [HEADERS[0], *rows[0][1:]]
    width = len(rows[0])
    reviewed = []
    for number, cells in enumerate(rows[1:], 2):
        errors = [] if len(cells) == width else ["Row must match the header column count."]
        by_header = {header: cells[index].strip() if index < len(cells) else "" for index, header in enumerate(headers)}
        values = [by_header.get(header, "") for header in HEADERS[:4]]
        if headers in (HEADERS, PRIOR_EXPORT_HEADERS):
            for index in (0, 1, 2):
                value = values[index]
                if value.startswith("'") and (value[1:].startswith("'") or UNSAFE.match(value[1:])):
                    values[index] = value[1:]
        name, description, raw_tags, status = values
        tags = parse_tags(raw_tags)
        status = status.lower()
        try:
            fields = ProductCategoryFields(name=name, description=description, tags=tags, status=status)
            name, description, tags = fields.name, fields.description, fields.tags
        except ValidationError as exc:
            errors.extend(f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in exc.errors(include_input=False))
        reviewed.append(dict(row=number, name=name, description=description, tags=tags, status=status, errors=errors))
    if not reviewed:
        invalid("At least one record is required.")
    return reviewed


def review_digest(actor, data, filename):
    message = "\0".join(("product_category:tags-v1", str(actor.user.id), actor.session_id, filename,
                         hashlib.sha256(data).hexdigest())).encode()
    return hmac.new(get_settings().signing_key.encode(), message, hashlib.sha256).hexdigest()


def transfer(db, actor, data, filename, confirm=False, digest=None):
    def work():
        current = product_categories.authorize(db, actor, "import")
        rows = parse(data, filename)
        fingerprint = review_digest(current, data, filename)
        names = []
        for row in rows:
            try:
                names.append(ProductCategoryFields(name=row["name"], description=row["description"], tags=row["tags"], status=row["status"]).name)
            except ValidationError:
                names.append("")
        keys = list(db.scalars(select(normalized_name(func.unnest(cast(names, ARRAY(Text)))))))
        existing = set(db.scalars(select(normalized_name(ProductCategory.name)).where(
            ProductCategory.deleted_at.is_(None), normalized_name(ProductCategory.name).in_(keys))))
        seen = set()
        for row, key in zip(rows, keys):
            if key in seen:
                row["errors"].append("Duplicate name within this file.")
            if key in existing:
                row["errors"].append("This allergen category name already exists.")
            seen.add(key)
        fingerprint = review_stamp(fingerprint, rows)
        accepted = eligible(rows)
        valid = bool(accepted)
        if confirm:
            if not valid or not hmac.compare_digest(digest or "", fingerprint):
                raise product_categories.ProductCategoryError("No eligible entries or changed review. Nothing was imported. Review again.", 409, "product_category_import_conflict")
            for row in accepted:
                product_categories.insert(db, current, ProductCategoryFields(name=row["name"], description=row["description"], tags=row["tags"], status=row["status"]))
            db.commit()
            return outcome(rows, len(accepted))
        db.commit()
        return dict(rows=rows, valid=valid, digest=fingerprint)
    return product_categories.transaction(db, work)


def encode(rows, format, sheet_title="Allergen Categories", optional_price=None, text_columns=()):
    if format == "csv":
        output = io.StringIO()
        csv.writer(output).writerows(rows)
        return output.getvalue().encode("utf-8-sig")
    output = io.BytesIO()
    book = Workbook()
    try:
        sheet = book.active
        sheet.title = sheet_title
        for row in rows:
            sheet.append(row)
            for cell in sheet[sheet.max_row]:
                cell.data_type = "s"
        style_header_row(sheet)
        if rows and text_columns:
            for index, header in enumerate(rows[0], 1):
                if header in text_columns:
                    sheet.column_dimensions[get_column_letter(index)].number_format = "@"
                    for row_index in range(1, sheet.max_row + 1):
                        sheet.cell(row=row_index, column=index).number_format = "@"
        book.save(output)
        return output.getvalue()
    finally:
        book.close()


def sample(format):
    return encode([HEADERS[:4], ["Diagnostic reagents", "", "Seasonal, Respiratory", "active"]], format)


@present_export
def export(db, actor, query, status, format, min_price=None, max_price=None, tags=None):
    def work():
        product_categories.authorize(db, actor, "export")
        records = list(db.scalars(select(ProductCategory).where(*product_categories.predicates(query, status, min_price, max_price, tags))
                                  .order_by(ProductCategory.created_at.desc(), ProductCategory.id.desc()).limit(EXPORT_LIMIT + 1)))
        if len(records) > EXPORT_LIMIT:
            raise product_categories.ProductCategoryError("Export exceeds 5,000 matching records. Narrow name/description/status/tag filters.", 422, "product_category_export_limit")
        rows = [EXPORT_HEADERS]
        for row in records:
            record = product_categories.projection(db, row)
            rows.append([safe_text(row.name), safe_text(row.description),
                         safe_text(", ".join(record["tags"])), row.status,
                         safe_text(record["createdBy"]), row.created_at.isoformat(),
                         *export_update(record)])
        db.commit()
        return rows
    return encode(product_categories.transaction(db, work), format)
