"""Bounded inert transfers with durable source/row identity, never name deduplication."""
import csv
import hashlib
from app.services.export_presentation import present_export, normalized_import_dates
import io
import uuid
from datetime import date
from decimal import Decimal, InvalidOperation
from pydantic import ValidationError
from sqlalchemy import func, select
from app.core.security import utcnow
from app.schemas.opening_stock import OpeningRow, OpeningInput
from app.db.allergen_models import AllergenProduct
from app.db.location_models import StorageLocation
from app.services import inventory as inv, opening_stock as service
from app.services.allergen_transfer import exact_workbook_rows, unsafed
from app.services.product_category_transfer import encode
from app.services.zone_transfer import workbook_rows, safe_text
from app.services.zones import ZoneError
from app.services.allergens import AllergenError, CONCENTRATION_VALUE
from app.services.purchase_received_crypto import PRError

MAX_BYTES = 2 * 1024 * 1024
MAX_ROWS = 5000
SAMPLE_ALLERGEN_LIMIT = 1000
EXPORT_LIMIT = 1000
LEGACY_HEADERS = ["Source ID", "Row ID", "Item type", "Item ID", "Item name", "Unit", "Quantity",
           "Unit rate", "Storage location ID", "Storage location name", "Recorded date", "Location guidance"]
HEADERS = LEGACY_HEADERS + ["Expiry date"]
LEGACY_SIMPLE_8_HEADERS = ["Item type", "Item name", "Unit", "Quantity", "Unit rate", "Storage location", "Recorded date", "Expiry date"]
LEGACY_SIMPLE_9_HEADERS = ["Item type", "Item name", "Unit", "Quantity", "Unit rate", "Storage location", "Batch number", "Recorded date", "Expiry date"]
SIMPLE_HEADERS = ["Item type", "Item name", "Concentration", "Unit", "Quantity", "Unit rate", "Storage location", "Batch number", "Recorded date", "Expiry date"]
DATE_COLUMNS = ("Recorded date", "Expiry date")


def format_export_concentration(value):
    if value is None:
        return ""
    raw = str(value)
    trimmed = raw.strip()
    if not trimmed:
        return ""
    if len(trimmed) > 32:
        return raw
    match = CONCENTRATION_VALUE.fullmatch(trimmed)
    if not match:
        return raw
    try:
        num = Decimal(match.group(1))
    except InvalidOperation:
        return raw
    if not num.is_finite() or num == 0:
        return raw
    key = format(num, "f")
    if "." in key:
        key = key.rstrip("0").rstrip(".")
    return f"{key} mg/mL"


def invalid(message):
    raise PRError(message, 422, "opening_invalid_file")


def parse(data, filename):
    if not data or len(data) > MAX_BYTES:
        raise PRError("Use a non-empty file no larger than 2 MiB.", 413, "opening_file_limit")
    if filename.lower().endswith(".csv"):
        rows = []
        try:
            for row in csv.reader(io.StringIO(data.decode("utf-8-sig")), strict=True):
                if len(rows) > MAX_ROWS or len(row) > len(HEADERS) or any(len(v) > 10000 for v in row):
                    invalid("CSV exceeds 5,000 data rows, 13 columns or 10,000 characters per cell.")
                rows.append(row)
        except (UnicodeError, csv.Error):
            invalid("Use well-formed UTF-8 CSV.")
    elif filename.lower().endswith(".xlsx"):
        try:
            raw_rows = workbook_rows(data, max_columns=len(HEADERS))
            header = normalized_import_dates([list(raw_rows[0])], invalid, entry_errors=True)[0] if raw_rows else []
            if header == SIMPLE_HEADERS:
                num_cols = {"C": 2, "E": 4, "F": 5}
            elif header in (LEGACY_SIMPLE_9_HEADERS, LEGACY_SIMPLE_8_HEADERS):
                num_cols = {"D": 3, "E": 4}
            else:
                num_cols = {"G": 6, "H": 7}
            date_cols = {index for index, name in enumerate(header) if name in DATE_COLUMNS}
            rows = exact_workbook_rows(data, max_columns=len(HEADERS), numeric_columns=num_cols, date_columns=date_cols)
        except (ZoneError, AllergenError) as exc:
            invalid(exc.message)
    else:
        invalid("Only UTF-8 CSV and genuine inert XLSX files are supported.")
    rows = normalized_import_dates(rows, invalid, entry_errors=True)
    if not rows or rows[0] not in (SIMPLE_HEADERS, LEGACY_SIMPLE_9_HEADERS, LEGACY_SIMPLE_8_HEADERS, HEADERS, LEGACY_HEADERS) or len(rows) < 2:
        invalid("Use the unchanged Opening Stock sample/export headers or exact previous 8/9/12/13-column headers.")
    if rows[0] == SIMPLE_HEADERS:
        return rows[1:], True, True
    if rows[0] == LEGACY_SIMPLE_9_HEADERS:
        # Normalize only exact previous 9-column simple rows; malformed lengths remain errors.
        return [row[:2] + [""] + row[2:] if len(row) == len(LEGACY_SIMPLE_9_HEADERS) else []
                for row in rows[1:]], True, False
    if rows[0] == LEGACY_SIMPLE_8_HEADERS:
        # Normalize only exact previous 8-column simple rows; malformed lengths remain errors.
        return [row[:2] + [""] + row[2:6] + [""] + row[6:] if len(row) == len(LEGACY_SIMPLE_8_HEADERS) else []
                for row in rows[1:]], True, False
    if rows[0] == LEGACY_HEADERS:
        # Normalize only exact legacy rows; malformed lengths remain errors.
        return [row + [""] if len(row) == len(LEGACY_HEADERS) else []
                for row in rows[1:]], False, False
    return rows[1:], False, False


def review(db, actor, data, filename):
    cells, simple, has_concentration = parse(data, filename)
    def work(_, crypto):
        locations = inv.bounded(db, select(StorageLocation).where(
            StorageLocation.deleted_at.is_(None), StorageLocation.status == "active").order_by(StorageLocation.id))
        catalogue_by_key = None
        file_source = None
        if simple:
            catalogue_by_key = {}
            catalogue_by_base = {}
            for item in service.catalogue(db, crypto):
                catalogue_by_key.setdefault((item["itemKind"].lower(), item["name"].casefold()), []).append(item)
                if item["itemKind"] == "allergen" and " · " in item["name"]:
                    base = item["name"].split(" · ", 1)[0].casefold()
                    catalogue_by_base.setdefault(("allergen", base), []).append(item)
            file_source = str(uuid.uuid5(uuid.NAMESPACE_URL, "evexia-opening-stock:" + hashlib.sha256(data).hexdigest()))
        output, commands, reviewed, seen, new_dates = [], [], [], set(), set()
        expected_width = len(SIMPLE_HEADERS) if simple else len(HEADERS)
        for number, raw in enumerate(cells, 2):
            errors, row, state, values = [], None, "ready", None
            if len(raw) != expected_width:
                output.append(dict(row=number, values=None, errors=[f"Row must match the file's exact header cell count ({expected_width})."], state="ready"))
                continue
            if simple:
                kind, name, conc, unit, qty, rate, lname, batch_no, recorded, expiry = [unsafed(v.strip()) for v in raw]
                source, rid, iid, lid = file_source, "", "", ""
            else:
                source, rid, kind, iid, name, unit, qty, rate, lid, lname, recorded, _, expiry = [unsafed(v.strip()) for v in raw]
                conc, batch_no = "", ""
            # Untouched catalogue rows and genuinely empty rows are not inputs.
            if not any((qty, rate, lid, lname, batch_no, recorded, expiry)):
                output.append(dict(row=number, values=None, errors=[], state="skipped"))
                continue
            try:
                if simple:
                    matches = catalogue_by_key.get((kind.lower(), name.casefold()), [])
                    if not matches:
                        matches = catalogue_by_base.get((kind.lower(), name.casefold()), [])
                    if len(matches) != 1:
                        raise ValueError("Item type and Item name must uniquely match one active catalogue item.")
                    kind = matches[0]["itemKind"]
                    iid = matches[0]["id"]
                    name = matches[0]["name"]
                    rid = str(uuid.uuid5(uuid.NAMESPACE_URL, f"{file_source}:{number}:{kind}:{iid}"))
                if not qty:
                    raise ValueError("Quantity is required on a partially filled row.")
                amount = Decimal(qty)
                if not rate and amount != 0:
                    raise ValueError("Unit rate is required on positive quantities; zero is an explicit rate.")
                if lname:
                    loc_matches = [r for r in locations if r.name.casefold() == lname.casefold()]
                    if not lid:
                        if len(loc_matches) != 1:
                            raise ValueError("Storage location must resolve to exactly one active location.")
                        lid = str(loc_matches[0].id)
                if has_concentration:
                    concentration = (conc or "1") if kind == "allergen" else (conc or None)
                else:
                    concentration = None
                row = OpeningRow(sourceId=source, rowId=rid, itemKind=kind, itemId=iid,
                    concentration=concentration, quantity=qty, unitRate=rate or "0", locationId=lid or None,
                    batchNo=batch_no or None, expiryDate=expiry or None)
                key = (row.sourceId, row.rowId)
                if key in seen:
                    raise ValueError("Repeated source/row identity within this file.")
                seen.add(key)
                when = date.fromisoformat(recorded) if recorded else utcnow().date()
                candidate = service.review_row(db, crypto, row, when)
                if lname and lname.casefold() != candidate["location"]["name"].casefold():
                    raise ValueError("Location ID/name do not match the reviewed location snapshot.")
                # Readable names/units are guidance, but mismatched catalogue
                # labels must not lead the operator to confirm the wrong UUID.
                if name and name.casefold() != candidate["productName"].casefold():
                    raise ValueError("Item name changed or does not match its stable ID. Download a current sample.")
                allowed_units = {inv.ALLERGEN_UNIT, inv.LEGACY_ALLERGEN_UNIT} if kind == "allergen" else {candidate["unit"].casefold()}
                if unit and unit.casefold() not in allowed_units:
                    raise ValueError("Item unit does not match the established item contract.")
                state = candidate["state"]
                if state == "ready":
                    new_dates.add(when)
                reviewed.append((number, candidate))
                commands.append((number, row))
                values = row.model_dump(mode="json")
            except ValidationError as exc:
                labels = {"quantity": "Quantity: use 0–1000000 with up to six source decimals; saves round half-up to two places. Products still require whole quantities.",
                           "unitRate": "Unit rate: nonnegative decimal string, up to 6 source decimals, rounded half-up to 2, maximum 999999999999.99.",
                           "concentration": "Concentration: use one of 0.2, 0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10 (bare or with mg/mL), or leave blank for allergens (defaults to 1) / finished products.",
                           "batchNo": "Batch number: plain text up to 120 characters, or leave blank.",
                           "expiryDate": "Expiry date: use a real calendar date in YYYY-MM-DD format, or leave blank for unknown."}
                for err in exc.errors():
                    field = str(err["loc"][0]) if err["loc"] else "row"
                    if not err["loc"]:
                        msg = err.get("msg", "")
                        if msg.startswith("Value error, "):
                            msg = msg[len("Value error, "):]
                        errors.append(msg or "Quantity: finished products require whole quantities.")
                    else:
                        errors.append(labels.get(field, f"{field}: invalid or missing value."))
            except (ValueError, ArithmeticError) as exc:
                errors.append(str(exc) if isinstance(exc, ValueError) else "Quantity must be a plain exact decimal.")
            except PRError as exc:
                if exc.status >= 500:
                    raise
                errors.append(exc.message)
            output.append(dict(row=number, values=values, errors=errors, state=state))
        if len(new_dates) > 1:
            for row in output:
                if row["state"] == "ready" and not row["errors"]:
                    row["errors"].append("Use one recorded date per new reviewed import operation, or leave dates blank for today.")
        invalid_count = sum(bool(r["errors"]) for r in output)
        accepted = {r["row"] for r in output if not r["errors"] and r["state"] != "skipped"}
        ready = sum(r["state"] == "ready" and not r["errors"] for r in output)
        commands = [row for number, row in commands if number in accepted]
        reviewed = [row for number, row in reviewed if number in accepted]
        command, token = None, None
        if ready and commands:
            body = OpeningInput(rows=commands, recordedDate=next(iter(new_dates), utcnow().date()), mode="import")
            review_result = service.review_data(db, crypto, body)
            command, token = body.model_dump(mode="json"), review_result["reviewToken"]
        return dict(rows=output, valid=bool(ready), invalidCount=invalid_count,
            validCount=ready,
            skippedCount=sum(r["state"] == "skipped" for r in output),
            alreadyImportedCount=sum(r["state"] == "already_imported" and not r["errors"] for r in output),
            reviewToken=token, command=command,
            summary=service.summary([{**r, "mode": "import"} for r in reviewed if r["state"] == "ready"]))
    return inv.transaction(db, actor, work, capability=("opening_stock", "import"))


def encoded(rows, format):
    # ALL cells are text in XLSX. CSV escaping is reversible and prevents formula
    # execution; quantities/rates are plain exact nonnegative decimal strings.
    data = encode(
        [[safe_text(v) for v in row] for row in rows],
        format,
        sheet_title="Opening Stock",
        text_columns=DATE_COLUMNS,
    )
    if len(data) > MAX_BYTES:
        raise PRError("Transfer exceeds the 2 MiB portable limit; narrow the export. No partial file returned.", 422, "opening_export_limit")
    return data


def sample(db, actor, format):
    def work(_, crypto):
        allergens = list(db.scalars(
            select(AllergenProduct)
            .where(AllergenProduct.deleted_at.is_(None), AllergenProduct.status == "active")
            .order_by(
                func.lower(AllergenProduct.name),
                AllergenProduct.name,
                func.lower(AllergenProduct.concentration),
                AllergenProduct.concentration,
                AllergenProduct.id,
            )
            .limit(SAMPLE_ALLERGEN_LIMIT + 1)
        ))
        if len(allergens) > SAMPLE_ALLERGEN_LIMIT:
            raise PRError(
                f"More than {SAMPLE_ALLERGEN_LIMIT} active allergens; cannot generate a partial opening stock sample.",
                422,
                "opening_sample_limit",
            )
        rows = [SIMPLE_HEADERS]
        if allergens:
            for item in allergens:
                rows.append([
                    "allergen",
                    f"{item.name} · {item.concentration}",
                    "1",
                    "ml",
                    "",
                    "",
                    "",
                    "",
                    "",
                    "",
                ])
        else:
            rows.append([
                "allergen",
                "Dust Mite Extract",
                "1",
                "ml",
                "10.00",
                "25.00",
                "Main Store",
                "B-2026-01",
                "2026-04-01",
                "2027-04-01",
            ])
        return encoded(rows, format)
    return inv.transaction(db, actor, work, capability=("opening_stock", "import"))


@present_export
def export(db, actor, query, format, category_id=None, allergen_ids=None):
    def work(_, crypto):
        rows, _ = service.matching(db, crypto, query, category_id, allergen_ids)
        if len(rows) > EXPORT_LIMIT:
            raise PRError("More than 1000 matching openings; narrow the search. No partial export returned.", 422, "opening_export_limit")
        return encoded([SIMPLE_HEADERS] + [[r["itemKind"], r["productName"],
            format_export_concentration(r.get("concentration")),
            r["unit"], r["quantity"], r["unitRate"],
            r["location"]["name"] if r["locationId"] else "", r.get("batchNo") or "",
            r["recordedDate"], r.get("expiryDate") or ""] for r in rows], format)
    return inv.transaction(db, actor, work, capability=("opening_stock", "export"))
