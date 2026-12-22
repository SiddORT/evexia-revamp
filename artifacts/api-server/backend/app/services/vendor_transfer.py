from app.services.record_updates import export_update
"""Inert bounded CSV/XLSX review, explicit atomic create-only commit."""
import csv
from app.services.export_presentation import present_export, normalized_import_dates, style_header_row
import hashlib
import hmac
import io

from openpyxl import Workbook
from pydantic import ValidationError
from sqlalchemy import Text, cast, func, select
from sqlalchemy.dialects.postgresql import ARRAY
from app.core.config import get_settings
from app.db.vendor_models import Vendor, normalized_name
from app.schemas.vendors import (
    ADDRESS_FIELDS, LEGACY_BUSINESS_FIELDS, VendorFields, VendorLegacyFields,
)
from app.services import vendors
from app.services.zone_transfer import workbook_rows, safe_text, UNSAFE
from app.services.zones import ZoneError

MAX_BYTES = 2 * 1024 * 1024
MAX_ROWS = 5000
EXPORT_LIMIT = 5000
BUSINESS_IMPORT_FIELDS = (
    "vendorName", "gstNo",
    "pincode", "country", "state", "city", "addressLine1", "addressLine2",
    "contactPersonName", "emailId", "phoneNo", "dialCountry", "status",
)
HEADERS = [
    "Vendor Name", "GST No.",
    "Pincode", "Country", "State", "City", "Address Line 1", "Address Line 2",
    "Contact Person Name", "Email ID", "Phone No.", "Dial Country", "Status",
    "Created By", "Created At", "Updated By", "Updated At",
]
LEGACY_HEADERS = [
    "Vendor Name", "GST No.", "Registered Address", "Contact Person Name",
    "Email ID", "Phone No.", "Dial Country", "Status",
    "Created By", "Created At", "Updated By", "Updated At",
]
LABELS = {
    **dict(zip(BUSINESS_IMPORT_FIELDS, HEADERS[:13])),
    "registeredAddress": "Registered Address",
}


def invalid(message):
    raise vendors.VendorError(message, 422, "vendor_invalid_file")


def _unescape(value):
    value = value.strip()
    if value.startswith("'") and (value[1:].startswith("'") or UNSAFE.match(value[1:])):
        return value[1:]
    return value


def parse(data, filename):
    if not data or len(data) > MAX_BYTES:
        raise vendors.VendorError("Use a non-empty file no larger than 2 MiB.", 413, "vendor_file_limit")
    if filename.lower().endswith(".csv"):
        try:
            rows = []
            for row in csv.reader(io.StringIO(data.decode("utf-8-sig")), strict=True):
                if len(rows) >= MAX_ROWS + 1 or len(row) > 17 or any(len(cell) > 10000 for cell in row):
                    invalid("CSV exceeds 5,000 data rows, 17 columns or 10,000 characters per cell.")
                rows.append(row)
        except (UnicodeError, csv.Error):
            invalid("Use valid UTF-8 CSV with well-formed quoted cells.")
    elif filename.lower().endswith(".xlsx"):
        try:
            rows = workbook_rows(data, max_columns=17)
        except ZoneError as exc:
            invalid(exc.message)
    else:
        invalid("Only UTF-8 .csv and genuine .xlsx are supported. No .xls or macro-enabled files.")
    rows = normalized_import_dates(rows, invalid)
    if not rows:
        invalid("Use the sample 13-column layout, 17-column export, or a prior 6-, 8-, or 12-column vendor backup.")
    header = rows[0]
    is_split = header in (HEADERS[:13], HEADERS)
    is_legacy = header in (LEGACY_HEADERS[:6], LEGACY_HEADERS[:8], LEGACY_HEADERS)
    if not is_split and not is_legacy:
        invalid("Use the sample 13-column layout, 17-column export, or a prior 6-, 8-, or 12-column vendor backup.")
    width = len(header)
    reviewed = []
    for number, cells in enumerate(rows[1:], 2):
        errors = [] if len(cells) == width else ["Row must match the header column count."]
        if is_split:
            values = dict(zip(BUSINESS_IMPORT_FIELDS, (cells + [""] * 13)[:13]))
            for field in BUSINESS_IMPORT_FIELDS[:11]:
                values[field] = _unescape(values[field])
            values["dialCountry"] = values["dialCountry"].strip().upper()
            values["status"] = values["status"].strip().lower()
            try:
                values = VendorFields(**values).model_dump(mode="json")
            except ValidationError as exc:
                for error in exc.errors(include_input=False):
                    field = error["loc"][0] if error["loc"] else None
                    if field in LABELS:
                        errors.append(f"{LABELS[field]}: {error['msg']}")
                    else:
                        errors.append("Required vendor fields must meet the documented formats and limits.")
        else:
            values = dict(zip(LEGACY_BUSINESS_FIELDS, (cells + [""] * 8)[:8]))
            # Every server export is escaped; legacy browser exports used the same
            # formula-prefix escape. Never execute spreadsheet expressions.
            for field in LEGACY_BUSINESS_FIELDS[:6]:
                values[field] = _unescape(values[field])
            if width == 6:
                values.update(dialCountry="IN", status="active")
            else:
                values["dialCountry"] = values["dialCountry"].strip().upper()
                values["status"] = values["status"].strip().lower()
            try:
                values = VendorLegacyFields(**values).model_dump(mode="json")
            except ValidationError as exc:
                for error in exc.errors(include_input=False):
                    field = error["loc"][0] if error["loc"] else None
                    if field in LABELS:
                        errors.append(f"{LABELS[field]}: {error['msg']}")
                    else:
                        errors.append("Required vendor fields must meet the documented formats and limits.")
            for field in ADDRESS_FIELDS:
                values.setdefault(field, "")
        reviewed.append(dict(row=number, values=values, errors=errors))
    if not reviewed:
        invalid("At least one record is required.")
    return reviewed


def review_digest(actor, data, filename):
    message = "\0".join(("vendor", str(actor.user.id), actor.session_id, filename,
                          hashlib.sha256(data).hexdigest())).encode()
    return hmac.new(get_settings().signing_key.encode(), message, hashlib.sha256).hexdigest()


def transfer(db, actor, data, filename, confirm=False, digest=None):
    from app.services.import_review import eligible, outcome, review_stamp
    rows = parse(data, filename)
    def work():
        current = vendors.authorize(db, actor, "import")
        fingerprint = review_digest(current, data, filename)
        names = [row["values"]["vendorName"] if not row["errors"] else "" for row in rows]
        normalized = list(db.scalars(select(normalized_name(func.unnest(cast(names, ARRAY(Text)))))))
        existing_names = set(db.scalars(select(normalized_name(Vendor.vendorName)).where(
            Vendor.deleted_at.is_(None), normalized_name(Vendor.vendorName).in_(normalized))))
        gst_numbers = [row["values"]["gstNo"].upper() if not row["errors"] else "" for row in rows]
        existing_gst = set(db.scalars(select(Vendor.gstNo).where(
            Vendor.deleted_at.is_(None), Vendor.gstNo.in_(gst_numbers))))
        seen_names, seen_gst = set(), set()
        for row, key, gst in zip(rows, normalized, gst_numbers):
            if key in seen_names:
                row["errors"].append("Duplicate Vendor Name within this file.")
            if key in existing_names:
                row["errors"].append("This vendor name already exists.")
            if gst in seen_gst:
                row["errors"].append("Duplicate GST No. within this file.")
            if gst in existing_gst:
                row["errors"].append("GST No. already exists.")
            seen_names.add(key)
            seen_gst.add(gst)
        invalid_count = sum(bool(row["errors"]) for row in rows)
        accepted = eligible(rows)
        fingerprint = review_stamp(fingerprint, rows)
        if confirm:
            if not accepted or not hmac.compare_digest(digest or "", fingerprint):
                raise vendors.VendorError("No eligible entries or changed review. Nothing was imported. Review again.",
                                          409, "vendor_import_conflict")
            for row in accepted:
                vals = row["values"]
                if all(not vals.get(f) for f in ADDRESS_FIELDS):
                    payload = VendorLegacyFields(**{f: vals[f] for f in LEGACY_BUSINESS_FIELDS})
                else:
                    payload = VendorFields(**vals)
                vendors.insert(db, current, payload)
            db.commit()
            return outcome(rows, len(accepted))
        db.commit()
        return dict(rows=rows, valid=bool(accepted), digest=fingerprint,
                    validCount=len(rows) - invalid_count, invalidCount=invalid_count)
    return vendors.transaction(db, work)


def encode(rows, format):
    if format == "csv":
        output = io.StringIO()
        csv.writer(output).writerows(rows)
        return output.getvalue().encode("utf-8-sig")
    output = io.BytesIO()
    book = Workbook()
    try:
        book.active.title = "Vendors"
        for row in rows:
            book.active.append(row)
            for cell in book.active[book.active.max_row]:
                cell.data_type = "s"
        style_header_row(book.active)
        book.save(output)
        return output.getvalue()
    finally:
        book.close()


def sample(format):
    return encode([HEADERS[:13], [
        "Example vendor", "27AAAAA0000A1Z5",
        "400001", "India", "Maharashtra", "Mumbai", "12 Business Park, Fort", "Floor 2",
        "Example contact", "contact@example.test", "9876543210", "IN", "active",
    ]], format)


@present_export
def export(db, actor, query, status, format, state="", city=""):
    def work():
        vendors.authorize(db, actor, "export")
        records = (vendors.search_records(db, query, status, state=state, city=city)
                   if vendors.has_encrypted_filters(query, state, city) else
                   list(db.scalars(select(Vendor).where(*vendors.predicates("", status))
                        .order_by(Vendor.created_at.desc(), Vendor.id.desc()).limit(EXPORT_LIMIT + 1))))
        if len(records) > EXPORT_LIMIT:
            raise vendors.VendorError("Export exceeds 5,000 matching vendors. Narrow search/status filters.",
                                      422, "vendor_export_limit")
        rows = [HEADERS]
        for row in records:
            record = vendors.projection(db, row)
            legacy = all(getattr(row, field) is None for field in ADDRESS_FIELDS)
            values = []
            for field in BUSINESS_IMPORT_FIELDS:
                if legacy and field == "addressLine1":
                    values.append(safe_text(row.registeredAddress))
                elif legacy and field in ADDRESS_FIELDS:
                    values.append("")
                else:
                    values.append(safe_text(record[field]))
            rows.append(values + [safe_text(record["createdBy"]), row.created_at.isoformat(),
                                  *export_update(record)])
        db.commit()
        return rows
    return encode(vendors.transaction(db, work), format)
