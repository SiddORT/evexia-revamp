"""Catalogue recipes only. No file bytes, stock or incoming activity are stored."""
import csv
import hashlib
import hmac
import io
import posixpath
import re
import uuid
import zipfile
from decimal import Decimal, InvalidOperation

from defusedxml import ElementTree
from pydantic import ValidationError
from sqlalchemy import select

from app.core.config import get_settings
from app.schemas.master_validation import name_text
from app.schemas.products import ProductFields, ProductCreate
from app.services import inventory as inv, products
from app.services.product_category_transfer import encode
from app.services.purchase_received_crypto import PRError
from app.services.zone_transfer import workbook_rows, safe_text, UNSAFE
from app.services.zones import ZoneError

MAX_BYTES = 2 * 1024 * 1024
MAX_ROWS = 1000
MAX_PRODUCTS = 500
HEADERS = ["Product Name", "MRP", "Selling Price", "Status", "Allergen ID", "Allergen Name", "Quantity"]
EXPORT_HEADERS = HEADERS + ["Recipe Format"]
SIMPLE_HEADERS = ["Product Name", "MRP", "Selling Price", "Status", "Allergen Name", "Quantity"]
FORMAT = "EVEXIA recipe v1"


def invalid(message):
    raise PRError(message, 422, "product_invalid_file")


def exact_rows(data):
    """Validate the entire workbook first, then recover original numeric XML."""
    try:
        rows = workbook_rows(data, max_columns=8)
        numeric_cols = ({chr(65 + idx): idx for idx, h in enumerate(rows[0]) if h in ("MRP", "Selling Price", "Quantity")}
                        if rows else {"B": 1, "C": 2, "G": 6})
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            book = ElementTree.fromstring(archive.read("xl/workbook.xml"))
            sheet = next(n for n in book.iter() if n.tag.rsplit("}", 1)[-1] == "sheet")
            rid = next(v for k, v in sheet.attrib.items() if k.rsplit("}", 1)[-1] == "id")
            rels = ElementTree.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
            target = next(n.attrib["Target"] for n in rels if n.attrib.get("Id") == rid)
            path = posixpath.normpath(target.lstrip("/") if target.startswith("/") else "xl/" + target)
            if not path.startswith("xl/worksheets/"):
                invalid("Unsupported worksheet location.")
            root = ElementTree.fromstring(archive.read(path))
            for cell in root.iter():
                if cell.tag.rsplit("}", 1)[-1] != "c" or cell.attrib.get("t", "n") != "n":
                    continue
                match = re.fullmatch(r"([A-Z])([1-9][0-9]*)", cell.attrib.get("r", ""))
                if not match or int(match[2]) == 1 or match[1] not in numeric_cols:
                    continue
                index, column = int(match[2]) - 1, numeric_cols[match[1]]
                value = next((n.text for n in cell if n.tag.rsplit("}", 1)[-1] == "v"), None)
                if value is None:
                    continue
                amount = Decimal(value)
                # Avoid enormous exponents and never round a binary float.
                valid = amount.is_finite() and amount >= 0 and amount.adjusted() <= 11 and amount.as_tuple().exponent >= -6
                rows[index] += [""] * max(0, column + 1 - len(rows[index]))
                rows[index][column] = format(amount, "f") if valid else "invalid numeric decimal"
        return rows
    except ZoneError as exc:
        invalid(exc.message)
    except (InvalidOperation, ValueError, KeyError, IndexError, StopIteration, zipfile.BadZipFile):
        invalid("Malformed workbook decimal or worksheet.")


def parse(data, filename):
    if not data or len(data) > MAX_BYTES:
        raise PRError("Use a non-empty file no larger than 2 MiB.", 413, "product_file_limit")
    if filename.lower().endswith(".csv"):
        try:
            rows = []
            for row in csv.reader(io.StringIO(data.decode("utf-8-sig")), strict=True):
                if len(rows) >= MAX_ROWS + 1 or len(row) > 8 or any(len(c) > 10000 for c in row):
                    invalid("Use at most 1,000 member rows, eight columns and 10,000 characters per cell.")
                rows.append(row)
        except (UnicodeError, csv.Error):
            invalid("Use valid UTF-8 CSV with well-formed quoted cells.")
    elif filename.lower().endswith(".xlsx"):
        rows = exact_rows(data)
    else:
        invalid("Only UTF-8 .csv and genuine single-sheet .xlsx files are supported.")
    if not rows or rows[0] not in (SIMPLE_HEADERS, HEADERS, EXPORT_HEADERS) or len(rows) < 2:
        invalid("Keep the exact sample or recipe export headers and include member rows.")
    width = len(rows[0])
    simple = rows[0] == SIMPLE_HEADERS
    reviewed, groups = [], {}
    for number, cells in enumerate(rows[1:], 2):
        errors = [] if len(cells) == width else ["Row must match the header column count."]
        if simple:
            values = [(cells[i] if i < len(cells) else "").strip() for i in range(6)]
            for i in (0, 4):
                if values[i].startswith("'") and (values[i][1:].startswith("'") or UNSAFE.match(values[i][1:])):
                    values[i] = values[i][1:]
            row = dict(name=values[0], mrp=values[1], sellingPrice=values[2], status=values[3],
                       allergenId="", allergenName=values[4], quantity=values[5])
        else:
            values = [(cells[i] if i < len(cells) else "").strip() for i in range(7)]
            if width == 8:
                if len(cells) != 8 or cells[7] != FORMAT:
                    errors.append("Recipe Format must be EVEXIA recipe v1.")
                for i in (0, 5):
                    if values[i].startswith("'") and (values[i][1:].startswith("'") or UNSAFE.match(values[i][1:])):
                        values[i] = values[i][1:]
            row = dict(zip(("name", "mrp", "sellingPrice", "status", "allergenId", "allergenName", "quantity"), values))
        row.update(row=number, errors=errors, simple=simple)
        reviewed.append(row)
        groups.setdefault(products.normalized(name_text(row["name"])), []).append(row)
    if len(groups) > MAX_PRODUCTS:
        invalid("Import is limited to 500 products and 1,000 total member rows.")
    return reviewed, groups


def fingerprint(actor, data, filename):
    message = "\0".join(("product-recipes:v1", str(actor.user.id), actor.session_id, filename,
                         hashlib.sha256(data).hexdigest())).encode()
    return hmac.new(get_settings().signing_key.encode(), message, hashlib.sha256).hexdigest()


def transfer(db, actor, data, filename, confirm=False, digest=None, key=None):
    from app.services.import_review import outcome, review_stamp
    def work(current, crypto):
        token = fingerprint(current, data, filename)
        command = ["recipe-import:v1", filename, hashlib.sha256(data).hexdigest(), digest]
        if confirm:
            found, result, hashes = products.retry_result(db, current, crypto, key, command)
            if found:
                return result
        rows, groups = parse(data, filename)
        saved = inv.bounded(db, select(products.Product).where(products.Product.deleted_at.is_(None)).order_by(products.Product.id))
        names = {products.normalized(products.projection(db, crypto, p, False)["name"]): p.id for p in saved}
        allergens_by_name = None
        if any(r.get("simple") for r in rows):
            from app.db.allergen_models import AllergenProduct
            active_allergens = inv.bounded(db, select(AllergenProduct).where(
                AllergenProduct.deleted_at.is_(None), AllergenProduct.status == "active").order_by(AllergenProduct.id))
            allergens_by_name = {}
            for a in active_allergens:
                allergens_by_name.setdefault(products.normalized(a.name), []).append(a)
        fields = []
        for name, members in groups.items():
            first = members[0]
            problems = []
            if name in names:
                problems.append("A non-deleted product already uses this name (including inactive products). Import is create-only.")
            if any(tuple(m[k] for k in ("mrp", "sellingPrice", "status")) !=
                   tuple(first[k] for k in ("mrp", "sellingPrice", "status")) for m in members):
                problems.append("Repeated MRP, Selling Price and Status must agree for every member of this product.")
            if allergens_by_name is not None:
                for m in members:
                    if m.get("simple") and not m["allergenId"]:
                        matches = allergens_by_name.get(products.normalized(m["allergenName"]), [])
                        if len(matches) != 1:
                            m["errors"].append("Allergen Name must uniquely match one active saved Allergen.")
                        else:
                            m["allergenId"] = str(matches[0].id)
                            m["allergenName"] = matches[0].name
            try:
                if not any(m["errors"] for m in members):
                    body = ProductFields(name=first["name"], mrp=first["mrp"], sellingPrice=first["sellingPrice"],
                        status=first["status"], members=[dict(allergenId=m["allergenId"], quantity=m["quantity"]) for m in members])
                    products.recipe(db, body.members)
                    for row in members:
                        row.update(name=body.name, mrp=body.mrp, sellingPrice=body.sellingPrice)
                else:
                    body = None
            except ValidationError as exc:
                body = None
                problems.extend(f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in exc.errors(include_input=False))
            except PRError as exc:
                body = None
                if exc.status >= 500:
                    raise
                problems.append(exc.message)
            for row in members:
                row["errors"].extend(problems)
            # A recipe is indivisible, including parser errors on any member.
            if any(row["errors"] for row in members) or body is None:
                for row in members:
                    if not row["errors"]:
                        row["errors"].append("Another member row of this product is invalid. The whole recipe is skipped.")
            else:
                fields.append(body)
        for row in rows:
            row.pop("simple", None)
        token = review_stamp(token, rows)
        valid = bool(fields)
        accepted_members = sum(not row["errors"] for row in rows)
        if not confirm:
            return dict(rows=rows, products=len(groups), memberRows=len(rows), valid=valid, digest=token,
                        eligibleProducts=len(fields), eligibleMemberRows=accepted_members)
        if not valid or not hmac.compare_digest(digest or "", token):
            raise PRError("No eligible recipes or changed review. Nothing was imported. Review again.", 409, "product_import_conflict")
        if len(saved) + len(fields) > inv.LIMIT:
            raise PRError("Import would exceed the 2,000-product catalogue scope. Nothing was imported.", 422, "product_scope")
        # Reuse the real encrypted CRUD writer inside this ONE outer transaction.
        for index, body in enumerate(fields):
            products.mutate(db, current, ProductCreate(**body.model_dump(), idempotencyKey=uuid.uuid5(key, f"member:{index}")),
                            transaction_context=(current, crypto), name_catalogue=names)
        result = outcome(rows, len(fields), skipped_count=len(groups) - len(fields),
                         id=str(key), kind="product_import", memberRows=accepted_members)
        products.save_retry(db, current, crypto, key, hashes, result)
        return result
    return inv.transaction(db, actor, work, capability=("product", "import"))


def sample(format):
    return encode([SIMPLE_HEADERS,
        ["Dust Mite Combo", "150.00", "125.50", "active", "Dust Mite Extract", "1.00"]], format, "ProductRecipes")


def export(db, actor, query, status, format, category_id=None, allergen_ids=None):
    def work(_, crypto):
        matches, _ = products.matching_products(db, crypto, query, status, category_id, allergen_ids)
        if len(matches) > MAX_PRODUCTS or sum(len(p["members"]) for p in matches) > MAX_ROWS:
            raise PRError("Export exceeds 500 products or 1,000 member rows. Narrow the search or filters; no partial file is returned.", 422, "product_export_limit")
        rows = [SIMPLE_HEADERS]
        for product in matches:
            for member in product["members"]:
                rows.append([safe_text(product["name"]), product["mrp"], product["sellingPrice"], product["status"],
                             safe_text(member["name"]), member["quantity"]])
        return rows
    return encode(inv.transaction(db, actor, work, capability=("product", "export")), format, "ProductRecipes")
