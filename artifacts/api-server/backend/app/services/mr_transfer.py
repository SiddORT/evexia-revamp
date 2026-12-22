from app.services.record_updates import export_update
"""Account-producing transfer; create-only, reviewed exact bytes, bounded work."""
import csv
from app.services.export_presentation import present_export, normalized_import_dates, style_header_row
import hashlib
import hmac
import io
import posixpath
import re
import zipfile
from decimal import Decimal, InvalidOperation
from defusedxml import ElementTree
from openpyxl.utils import get_column_letter
import json
import time
import uuid
from datetime import date

from openpyxl import Workbook
from pydantic import ValidationError
from sqlalchemy import func, or_, select
from app.core.config import get_settings
from app.db.models import User, MRProfile
from app.db.mr_models import MRDirectory
from app.db.zone_models import Zone
from app.db.headquarter_models import Headquarter
from app.db.designation_models import Designation, normalized_name
from app.schemas.mrs import MRFields
from app.services import mrs
from app.services.zone_transfer import workbook_rows, safe_text, UNSAFE
from app.services.zones import ZoneError

MAX_BYTES, MAX_ROWS, EXPORT_LIMIT = 2 * 1024 * 1024, 5000, 5000
COLUMNS = [
    ("employeeCode", "Employee Code"), ("name", "MR Name"), ("phone", "Phone No."),
    ("userId", "User ID"), ("email", "Email ID"), ("contactRequirement", "Contact Requirement"),
    ("hq", "HQ"), ("zoneId", "Assigned Zone"), ("dateOfJoining", "Date of Joining"),
    ("designation_id", "Designation"), ("reportingManagerId", "Reporting Manager"),
    ("paymentLimit", "Payment Limit"), ("doctorDaysLimit", "Doctor Days Limit"),
    ("status", "Status"), ("addressLine1", "Address Line 1"), ("addressLine2", "Address Line 2"),
    ("landmark", "Landmark"), ("pincode", "Pincode"), ("city", "City"), ("state", "State"),
    ("country", "Country"),
]
OLD_HEADERS = [title for _, title in COLUMNS]
COLUMNS = COLUMNS + [("dialCountry", "Dial Country")]
SINGLE_HEADERS = [title for _, title in COLUMNS]
COLUMNS = COLUMNS + [("zoneIds", "Assigned Zones JSON")]
HEADERS = [title for _, title in COLUMNS]
MULTI_HEADERS = list(HEADERS)
MULTI_EXPORT_HEADERS = HEADERS + ["Reporting Manager Name"]
COLUMNS = COLUMNS + [("reportingStaffId", "Reporting Staff ID")]
HEADERS = [title for _, title in COLUMNS]
EXPORT_HEADERS = HEADERS + ["Reporting Manager Name", "Reporting Staff Name"]
PRE_TERRITORY_HEADERS = list(HEADERS)
PRE_TERRITORY_EXPORT_HEADERS = list(EXPORT_HEADERS)
COLUMNS += [("coverageScope", "Coverage Scope"), ("hqIds", "Headquarter IDs JSON"), ("areaIds", "Area IDs JSON")]
HEADERS = [title for _, title in COLUMNS]
EXPORT_HEADERS = HEADERS + ["Reporting Manager Name", "Reporting Staff Name"]
PRE_ADMIN_HEADERS = list(HEADERS)
PRE_ADMIN_EXPORT_HEADERS = list(EXPORT_HEADERS)
COLUMNS += [("reportingAdminId", "Reporting Admin Account ID")]
HEADERS = [title for _, title in COLUMNS]
EXPORT_HEADERS = HEADERS + ["Reporting Manager Name", "Reporting Staff Name", "Reporting Admin Name"]
AUDIT = ["Created By", "Created At", "Updated By", "Updated At"]
LEGACY = [title for title in OLD_HEADERS if title != "Contact Requirement"]
# Exact entry contract, deliberately independent of evolving backup columns.
ENTRY_COLUMNS = [
    ("employeeCode", "Employee Code"), ("name", "MR Name"), ("phone", "Phone No."),
    ("userId", "User ID"), ("email", "Email ID"), ("contactRequirement", "Contact Requirement"),
    ("hq", "HQ"), ("zoneId", "Zone"), ("entryAreas", "Areas"), ("dateOfJoining", "Date of Joining"),
    ("designation_id", "Designation"), ("reportingManagerId", "Reporting Manager"),
    ("paymentLimit", "Payment Limit"), ("doctorDaysLimit", "Doctor Days Limit"),
    ("status", "Status"), ("addressLine1", "Address Line 1"), ("addressLine2", "Address Line 2"),
    ("landmark", "Landmark"), ("pincode", "Pincode"), ("city", "City"), ("state", "State"),
    ("country", "Country"), ("dialCountry", "Dial Country"),
]
OLD_ENTRY_HEADERS = [title for _, title in ENTRY_COLUMNS]
ENTRY_COLUMNS += [("reportingAdminId", "Reporting Admin Account ID")]
ENTRY_HEADERS = [title for _, title in ENTRY_COLUMNS]
LEGACY_SIMPLE_COLUMNS = [
    ("employeeCode", "Employee Code"), ("name", "MR Name"), ("phone", "Phone No."),
    ("userId", "User ID"), ("email", "Email ID"),
    ("hq", "HQ"), ("zoneId", "Zone"), ("entryAreas", "Areas"), ("dateOfJoining", "Date of Joining"),
    ("designation_id", "Designation"), ("reportingManagerId", "Reporting Manager"),
    ("paymentLimit", "Payment Limit"), ("doctorDaysLimit", "Doctor Days Limit"),
    ("status", "Status"), ("addressLine1", "Address Line 1"), ("addressLine2", "Address Line 2"),
    ("landmark", "Landmark"), ("pincode", "Pincode"), ("city", "City"), ("state", "State"),
    ("country", "Country"), ("dialCountry", "Dial Country"),
]
LEGACY_SIMPLE_HEADERS = [title for _, title in LEGACY_SIMPLE_COLUMNS]
LEGACY_SIMPLE_EXPORT_COLUMNS = LEGACY_SIMPLE_COLUMNS + [
    ("reportingManagerName", "Reporting Manager Name"),
    ("reportingStaffName", "Reporting Staff"),
    ("reportingAdminName", "Reporting Admin"),
]
LEGACY_SIMPLE_EXPORT_HEADERS = [title for _, title in LEGACY_SIMPLE_EXPORT_COLUMNS]
SIMPLE_COLUMNS = [item for item in LEGACY_SIMPLE_COLUMNS if item[0] != "landmark"]
SIMPLE_HEADERS = [title for _, title in SIMPLE_COLUMNS]
LEGACY_SAMPLE_COLUMNS = [
    ("employeeCode", "Employee Code"), ("name", "MR Name"), ("phone", "Phone No."),
    ("email", "Email ID"), ("zoneId", "Zone"), ("dateOfJoining", "Date of Joining"),
    ("designation_id", "Designation"), ("status", "Status"), ("addressLine1", "Address Line 1"),
    ("landmark", "Landmark"), ("pincode", "Pincode"), ("city", "City"),
    ("state", "State"), ("country", "Country"),
]
LEGACY_SAMPLE_HEADERS = [title for _, title in LEGACY_SAMPLE_COLUMNS]
SAMPLE_COLUMNS = [
    ("name", "MR Name"), ("phone", "Phone No."),
    ("dialCountry", "Dial Country"), ("email", "Email ID"),
    ("zoneId", "Zone"), ("hq", "HQ"), ("entryAreas", "Areas"),
    ("dateOfJoining", "Date of Joining"), ("designation_id", "Designation"),
    ("paymentLimit", "Payment Limit"), ("doctorDaysLimit", "Doctor Days Limit"),
    ("status", "Status"), ("addressLine1", "Address Line 1"), ("addressLine2", "Address Line 2"),
    ("pincode", "Pincode"), ("city", "City"), ("state", "State"), ("country", "Country"),
]
SAMPLE_HEADERS = [title for _, title in SAMPLE_COLUMNS]
SIMPLE_EXPORT_COLUMNS = SIMPLE_COLUMNS + [
    ("reportingManagerName", "Reporting Manager Name"),
    ("reportingStaffName", "Reporting Staff"),
    ("reportingAdminName", "Reporting Admin"),
]
SIMPLE_EXPORT_HEADERS = [title for _, title in SIMPLE_EXPORT_COLUMNS]


def invalid(message):
    raise mrs.MRError(message, 422, "mr_invalid_file")


def exact_workbook_rows(data):
    """Preserve monetary XML precision after the shared inert-workbook checks."""
    # Excel may attach mailto/web relationships to literal cells. Permit only
    # inert worksheet hyperlink metadata here, never for other master imports.
    rows = workbook_rows(data, max_columns=len(EXPORT_HEADERS + AUDIT), allow_worksheet_hyperlinks=True)
    if not rows or "Payment Limit" not in rows[0]:
        return rows
    column = rows[0].index("Payment Limit")
    letter = get_column_letter(column + 1)
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            book = ElementTree.fromstring(archive.read("xl/workbook.xml"))
            sheet = next(node for node in book.iter() if node.tag.rsplit("}", 1)[-1] == "sheet")
            relation = next(value for key, value in sheet.attrib.items() if key.rsplit("}", 1)[-1] == "id")
            links = ElementTree.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
            target = next(node.attrib["Target"] for node in links if node.attrib.get("Id") == relation)
            path = posixpath.normpath(target.lstrip("/") if target.startswith("/") else "xl/" + target)
            if not path.startswith("xl/worksheets/"):
                invalid("Unsupported worksheet location.")
            root = ElementTree.fromstring(archive.read(path))
            for cell in root.iter():
                if cell.tag.rsplit("}", 1)[-1] != "c" or cell.attrib.get("t", "n") != "n":
                    continue
                coordinate = re.fullmatch(r"([A-Z]{1,2})([1-9][0-9]{0,3})", cell.attrib.get("r", ""))
                if not coordinate or coordinate[1] != letter:
                    continue
                index = int(coordinate[2]) - 1
                value = next((child.text for child in cell if child.tag.rsplit("}", 1)[-1] == "v"), None)
                if not value or index < 1 or index >= len(rows) or column >= len(rows[index]):
                    continue
                amount = Decimal(value)
                rows[index][column] = ("invalid numeric payment" if not amount.is_finite() or amount < 0
                    or amount.adjusted() > 8 or amount.as_tuple().exponent < -2 else format(amount, "f"))
        return rows
    except (InvalidOperation, ValueError, KeyError, StopIteration, zipfile.BadZipFile):
        invalid("Malformed workbook payment or worksheet.")


def parse(data, filename):
    if not data or len(data) > MAX_BYTES:
        raise mrs.MRError("Use a non-empty CSV/XLSX no larger than 2 MiB.", 413, "mr_file_limit")
    if filename.lower().endswith(".csv"):
        try:
            rows = []
            for cells in csv.reader(io.StringIO(data.decode("utf-8-sig")), strict=True):
                if len(rows) >= MAX_ROWS + 1 or len(cells) > len(EXPORT_HEADERS + AUDIT) or any(len(cell) > 10000 for cell in cells):
                    invalid(f"CSV exceeds 5,000 data rows, {len(EXPORT_HEADERS + AUDIT)} columns or 10,000 characters per cell.")
                rows.append(cells)
        except (UnicodeError, csv.Error):
            invalid("Use well-formed UTF-8 CSV.")
    elif filename.lower().endswith(".xlsx"):
        try:
            rows = exact_workbook_rows(data)
        except ZoneError as exc:
            invalid(exc.message)
    else:
        invalid("Only CSV and genuine XLSX are supported; no XLS/macros.")
    rows = normalized_import_dates(rows, invalid, entry_errors=True)
    simple_layouts = (
        SAMPLE_HEADERS, LEGACY_SAMPLE_HEADERS,
        SIMPLE_HEADERS, SIMPLE_HEADERS + AUDIT,
        LEGACY_SIMPLE_HEADERS, LEGACY_SIMPLE_HEADERS + AUDIT,
        SIMPLE_EXPORT_HEADERS, SIMPLE_EXPORT_HEADERS + AUDIT,
        LEGACY_SIMPLE_EXPORT_HEADERS, LEGACY_SIMPLE_EXPORT_HEADERS + AUDIT,
    )
    if not rows or rows[0] not in (*simple_layouts, ENTRY_HEADERS, OLD_ENTRY_HEADERS, HEADERS, LEGACY, HEADERS + AUDIT, OLD_HEADERS, OLD_HEADERS + AUDIT,
                                  SINGLE_HEADERS, SINGLE_HEADERS + AUDIT,
                                  SINGLE_HEADERS + ["Reporting Manager Name"], SINGLE_HEADERS + ["Reporting Manager Name"] + AUDIT,
                                  MULTI_HEADERS, MULTI_HEADERS + AUDIT,
                                  MULTI_EXPORT_HEADERS, MULTI_EXPORT_HEADERS + AUDIT,
                                  PRE_TERRITORY_HEADERS, PRE_TERRITORY_HEADERS + AUDIT,
                                  PRE_TERRITORY_EXPORT_HEADERS, PRE_TERRITORY_EXPORT_HEADERS + AUDIT,
                                  PRE_ADMIN_HEADERS, PRE_ADMIN_HEADERS + AUDIT,
                                  PRE_ADMIN_EXPORT_HEADERS, PRE_ADMIN_EXPORT_HEADERS + AUDIT,
                                  EXPORT_HEADERS, EXPORT_HEADERS + AUDIT):
        invalid("Use the current MR schema or a previously exported MR backup. Password, identity-link, version, deletion and unknown columns are forbidden. The reduced six-column mock template is not a backup.")
    header = rows[0]
    simple = header in simple_layouts
    entry = simple or header in (ENTRY_HEADERS, OLD_ENTRY_HEADERS)
    if len(rows) < 2:
        invalid("At least one MR is required.")
    parsed = []
    base_simple = LEGACY_SIMPLE_COLUMNS if "Landmark" in header else SIMPLE_COLUMNS
    source_columns = (SAMPLE_COLUMNS if header == SAMPLE_HEADERS else LEGACY_SAMPLE_COLUMNS if header == LEGACY_SAMPLE_HEADERS
                      else base_simple + [("reportingAdminName", "Reporting Admin")] if simple and "Reporting Admin" in header
                      else base_simple if simple else ENTRY_COLUMNS if entry else COLUMNS)
    for number, cells in enumerate(rows[1:], 2):
        errors = [] if len(cells) == len(header) else ["Row width must match headers."]
        values = {}
        for key, title in source_columns:
            value = cells[header.index(title)].strip() if title in header and header.index(title) < len(cells) else ""
            if value.startswith("'") and (value[1:].startswith("'") or UNSAFE.match(value[1:])):
                value = value[1:]
            values[key] = value
        values.setdefault("employeeCode", "")
        values.setdefault("userId", "")
        values.setdefault("reportingManagerId", "")
        if "Assigned Zones JSON" in header and not values["zoneIds"]:
            errors.append("Assigned Zones JSON is required in the multi-zone schema; use a nonempty JSON array.")
        values["contactRequirement"] = (values.get("contactRequirement") or "required").lower()
        values["coverageScope"] = values.get("coverageScope") or None
        for key in ("hqIds", "areaIds"):
            try:
                values[key] = json.loads(values.get(key) or "[]")
                if not isinstance(values[key], list):
                    raise ValueError()
            except (ValueError, TypeError):
                errors.append(f"{key} must be a JSON array of saved UUIDs.")
                values[key] = []
        values["dialCountry"] = (values["dialCountry"] or "IN").upper()
        values["status"] = values["status"].lower()
        if values["doctorDaysLimit"]:
            if values["doctorDaysLimit"].isdigit() and len(values["doctorDaysLimit"]) <= 4:
                values["doctorDaysLimit"] = int(values["doctorDaysLimit"])
            else:
                errors.append("Doctor Days Limit must be a whole number 0–3650.")
                values["doctorDaysLimit"] = 0
        parsed.append(dict(row=number, values=values, errors=errors, entry=entry))
    return parsed


def resolve_catalog(db, model, value, title):
    # Imported strings are labels/UUIDs belonging to this server catalogue only.
    if "\0" in value:
        raise mrs.MRError(f"{title} contains invalid control text.", 422, "mr_assignment")
    candidates = []
    try:
        candidate = db.get(model, uuid.UUID(value))
        if candidate:
            candidates.append(candidate)
    except ValueError:
        pass
    candidates.extend(db.scalars(select(model).where(func.lower(model.name) == value.lower(), model.deleted_at.is_(None))))
    unique = {candidate.id: candidate for candidate in candidates}
    if len(unique) != 1:
        raise mrs.MRError(f"{title} '{title.lower()}' must resolve to one server record. Correct the label or supply its server UUID; local IDs cannot be imported.", 409, "mr_assignment")
    return next(iter(unique.values())).id


def resolve_designation(db, value, entry=False):
    if "\0" in value:
        raise mrs.MRError("Designation contains invalid control text.", 422, "mr_assignment")
    try:
        key = uuid.UUID(value)
    except ValueError:
        key = None
    query = select(Designation).where(Designation.deleted_at.is_(None), Designation.status == "active")
    query = query.where(Designation.id == key) if key else query.where(
        normalized_name(Designation.name) == normalized_name(value))
    choices = list(db.scalars(query.execution_options(populate_existing=True).with_for_update(read=True)))
    if len(choices) != 1:
        reason = "missing or inactive/deleted" if not choices else "ambiguous"
        hint = "Use one active catalogue name." if entry else "Use one active catalogue name or its existing UUID."
        raise mrs.MRError(f"Designation is {reason}. {hint}",
                          409, "mr_assignment")
    return choices[0].id


def resolve_manager(db, value, batch):
    if not value:
        return None
    if "\0" in value:
        raise mrs.MRError("Reporting Manager contains invalid control text.", 422, "mr_assignment")
    value = value.lower()
    explicit = value.startswith(("user:", "employee:"))
    prefix, term = value.split(":", 1) if explicit else ("", value)
    choices = set()
    for record_id, fields in batch.items():
        if (prefix == "user" and fields["userId"].lower() == term or
            prefix == "employee" and fields["employeeCode"].lower() == term or
            not explicit and term in (str(record_id), fields["userId"].lower(), fields["employeeCode"].lower(), fields["name"].lower())):
            choices.add(record_id)
    query = select(MRDirectory.id).join(MRProfile, MRProfile.id == MRDirectory.id).join(User, User.id == MRProfile.user_id).where(MRDirectory.deleted_at.is_(None))
    if prefix == "user":
        from app.services.account_crypto import index
        query = query.where(User.username_index == index(db, term))
    elif prefix == "employee":
        query = query.where(func.lower(MRDirectory.employeeCode) == term)
    else:
        from app.services.account_crypto import index
        query = query.where(or_(User.username_index == index(db, term), func.lower(MRDirectory.employeeCode) == term,
                               MRDirectory.name_index == mrs.encrypted.crypto().mr_name_index(
                                   db.scalar(select(func.lower(term))))))
        try:
            existing = db.get(MRDirectory, uuid.UUID(term))
            if existing and not existing.deleted_at:
                choices.add(existing.id)
        except ValueError:
            pass
    choices.update(db.scalars(query))
    if len(choices) != 1:
        raise mrs.MRError("Reporting Manager is missing or ambiguous. Use username, employee code or unique name for one existing or same-batch MR.", 409, "mr_assignment")
    return next(iter(choices))


def review_state(db, parsed):
    # Stable synthetic planning IDs derive only from row positions + account names.
    batch = {uuid.uuid5(uuid.NAMESPACE_URL, "evexia-mr-import:" + str(row["row"]) + ":" + row["values"]["userId"].lower()): row["values"]
             for row in parsed}
    bodies, reviewed, identifiers, codes = {}, [], set(), set()
    for (record_id, source), row in zip(batch.items(), parsed):
        errors = list(row["errors"])
        values = dict(source)
        try:
            if row["entry"]:
                from app.services.mr_entry import resolve
                resolve(db, values)
            else:
                values["hq"] = resolve_catalog(db, Headquarter, values["hq"], "HQ") if values["hq"] else None
                values["zoneId"] = resolve_catalog(db, Zone, values["zoneId"], "Assigned Zone")
            encoded_zones = values.get("zoneIds", "") if not row["entry"] else ""
            if encoded_zones:
                try:
                    refs = json.loads(encoded_zones)
                    if not isinstance(refs, list) or not refs or len(refs) > 10000 or any(
                            not isinstance(ref, str) or not ref.strip() for ref in refs):
                        raise ValueError()
                    values["zoneIds"] = [resolve_catalog(db, Zone, ref, "Assigned Zones JSON") for ref in refs]
                    if values["zoneId"] not in values["zoneIds"]:
                        raise ValueError()
                    if len(set(values["zoneIds"])) != len(refs):
                        raise ValueError()
                except (ValueError, TypeError):
                    raise mrs.MRError("Assigned Zones JSON must be a nonempty JSON array of distinct zone names/UUIDs including Assigned Zone.",
                                      422, "mr_assignment") from None
            else:
                values["zoneIds"] = [values["zoneId"]]
            values["designation_id"] = resolve_designation(db, values["designation_id"], entry=row["entry"])
            values["reportingManagerId"] = resolve_manager(db, values["reportingManagerId"], batch)
            values["reportingStaffId"] = values.get("reportingStaffId") or None
            # Older accepted entry/backup shapes have no Admin relationship.
            # Account UUIDs are never resolved as Staff/MR IDs or display names.
            values["reportingAdminId"] = values.get("reportingAdminId") or None
            reporting_admin_label = values.pop("reportingAdminName", "")
            if reporting_admin_label and not values["reportingAdminId"]:
                if reporting_admin_label.strip().lower() == "super admin":
                    admins = list(db.scalars(select(User.id).where(
                        User.is_protected_system_admin.is_(True), User.system_role == "super_admin",
                        User.is_active.is_(True)).limit(2)))
                    if len(admins) != 1:
                        raise mrs.MRError("Reporting Admin is unavailable or ambiguous.", 409, "mr_assignment")
                    values["reportingAdminId"] = str(admins[0])
                else:
                    raise mrs.MRError("Reporting Admin must be 'Super Admin' or blank.", 422, "mr_assignment")
            # Blank User ID means allocation on commit, never during review.
            generated = not values["userId"]
            generated_employee_code = not values["employeeCode"]
            body = MRFields(**{
                **values,
                "userId": values["userId"] or "pending.mr",
                "employeeCode": values["employeeCode"] or "pending.employee.code",
            })
            if generated:
                body = body.model_copy(update={"userId": ""})
            if generated_employee_code:
                body = body.model_copy(update={"employeeCode": ""})
            mrs.identifiers_available(db, body)
            bodies[record_id] = body
            keys = {value.lower() for value in (body.userId, body.email) if value}
            if identifiers & keys:
                errors.append("Duplicate account identifier within this file.")
            if body.employeeCode and body.employeeCode.lower() in codes:
                errors.append("Duplicate employee code within this file.")
            identifiers.update(keys)
            if body.employeeCode:
                codes.add(body.employeeCode.lower())
        except ValidationError as exc:
            if any(str(e.get("ctx", {}).get("error", "")) == "Enter either a phone number or an email address."
                   for e in exc.errors()):
                errors.append("Enter either a phone number or an email address.")
            else:
                titles = dict(ENTRY_COLUMNS) if row["entry"] else {}
                names = sorted({titles.get(str(e["loc"][0]), str(e["loc"][0])) if e["loc"] else "contact or assignment rule" for e in exc.errors()})
                errors.append("Invalid business fields: " + ", ".join(names) + ". Use the documented bounds.")
        except mrs.MRError as exc:
            if exc.status >= 500:
                raise
            errors.append(exc.message)
        reviewed.append(dict(row=row["row"], name=source["name"], userId=source["userId"], errors=errors))
    for record_id, body in bodies.items():
        position = list(batch).index(record_id)
        try:
            standin = type("Existing", (), {"id": record_id, "hq": None, "zoneId": None, "designation_id": None, "reportingManagerId": None})()
            mrs.validate_assignments(db, body, standin, bodies)
        except mrs.MRError as exc:
            if exc.status >= 500:
                raise
            message = exc.message.replace("Reporting MR", "Reporting Manager") if parsed[position]["entry"] else exc.message
            reviewed[position]["errors"].append(message)
    # An invalid same-file manager cannot leave an otherwise valid child with a
    # dangling account link. Propagate transitively before selecting any bodies.
    positions = {key: index for index, key in enumerate(batch)}
    while True:
        rejected = {key for key, position in positions.items() if reviewed[position]["errors"]}
        dependants = [key for key, body in bodies.items()
                      if key not in rejected and body.reportingManagerId in rejected]
        if not dependants:
            break
        for key in dependants:
            reviewed[positions[key]]["errors"].append("Reporting Manager is an invalid entry in this file; this MR is skipped too.")
    bodies = {key: body for key, body in bodies.items() if not reviewed[positions[key]]["errors"]}
    for record_id, body in bodies.items():
        from app.db.headquarter_models import HeadquarterArea
        labels = ["Zone: " + db.get(Zone, key).name for key in body.zoneIds]
        hqs = body.hqIds or ([body.hq] if body.hq else [])
        labels += ["HQ: " + db.get(Headquarter, key).name for key in hqs]
        labels += ["Area: " + db.get(HeadquarterArea, key).name + " (" +
                   db.get(HeadquarterArea, key).code + ")" for key in body.areaIds or []]
        labels.append("Coverage: " + {"zone": "entire Zone", "hq": "entire HQ",
                                     "area": "selected Areas"}.get(body.coverageScope, "saved legacy assignments; no inferred coverage"))
        if body.reportingManagerId:
            manager = batch.get(body.reportingManagerId)
            if manager is not None:
                reference = ("employee:" + manager["employeeCode"] if manager["employeeCode"]
                             else "user:" + manager["userId"] if manager["userId"] else "")
                label = manager["name"] + ((" · " + reference) if reference else "") + " (same file)"
            else:
                manager = db.get(MRDirectory, body.reportingManagerId)
                label = manager.name + " · employee:" + manager.employeeCode
            labels.append("Reporting Manager: " + label)
        elif body.reportingAdminId:
            from app.services.mr_admin_references import saved_label
            labels.append("Reporting Admin: " + saved_label(body.reportingAdminId))
        else:
            labels.append("Reporting Manager: none")
        reviewed[positions[record_id]]["assignmentSummary"] = labels
    snapshot = []
    for record_id, body in bodies.items():
        # Assignment versions bind review to the actual resolved server catalogue.
        refs = []
        for model, target in ((Headquarter, body.hq), *((Zone, key) for key in (body.zoneIds or [body.zoneId])),
                              *((Headquarter, key) for key in (body.hqIds or [])),
                              (Designation, body.designation_id), (MRDirectory, body.reportingManagerId),
                              (mrs.StaffProfile, body.reportingStaffId)):
            if target and (model is not MRDirectory or target not in bodies):
                entry = db.get(model, target)
                refs.append((str(target), entry.version if entry else None,
                             entry.status if entry else None, bool(entry.deleted_at) if entry else None))
        from app.db.headquarter_models import HeadquarterArea
        if body.reportingAdminId:
            admin = db.get(User, body.reportingAdminId)
            refs.append(("admin", str(admin.id), admin.is_active,
                         admin.is_protected_system_admin, admin.system_role, str(admin.updated_at)))
        for key in body.areaIds or []:
            entry = db.get(HeadquarterArea, key)
            refs.append((str(key), str(entry.headquarter_id), entry.name, entry.code,
                         str(entry.updated_at), bool(entry.deleted_at)) if entry else (str(key), None))
        snapshot.append((str(record_id), body.model_dump(mode="json"), refs))
    return reviewed, bodies, snapshot


def digest_for(actor, data, filename, snapshot):
    message = json.dumps(["mr-entry-v2", str(actor.user.id), actor.session_id, actor.user.identity_version,
                          filename, hashlib.sha256(data).hexdigest(), snapshot], sort_keys=True).encode()
    return hmac.new(get_settings().signing_key.encode(), message, hashlib.sha256).hexdigest()


def transfer(db, actor, data, filename, confirm=False, digest=None):
    from app.services.import_review import outcome, review_stamp
    parsed = parse(data, filename)
    def review():
        current = mrs.authorize(db, actor, action="import")
        mrs.graph_lock(db)
        rows, bodies, snapshot = review_state(db, parsed)
        fingerprint = review_stamp(digest_for(current, data, filename, snapshot), rows)
        if confirm and not hmac.compare_digest(digest or "", fingerprint):
            raise mrs.MRError("File, identity, session or resolved assignments changed. Review again.", 409, "mr_review_changed")
        valid = bool(bodies)
        if confirm and not valid:
            raise mrs.MRError("Invalid rows or new conflicts. Nothing imported. Review again.", 409, "mr_import_conflict")
        db.commit()
        return dict(rows=rows, valid=valid, digest=fingerprint), bodies
    response, planned = mrs.transaction(db, review)
    if not confirm:
        return response
    # Password work is outside row transactions; failures publish no accounts.
    prepared = mrs.prepare_passwords(db, actor, [None] * len(planned), action="import")
    def commit():
        started = time.monotonic()
        current = mrs.authorize(db, actor, action="import")
        mrs.graph_lock(db)
        rows, bodies, snapshot = review_state(db, parsed)
        if not bodies or not hmac.compare_digest(digest or "", review_stamp(digest_for(current, data, filename, snapshot), rows)):
            raise mrs.MRError("Conflicts changed during credential preparation. Nothing imported. Review again.", 409, "mr_import_conflict")
        # Insert users/profiles/rows with manager links temporarily empty, then
        # wire the reviewed graph atomically (same-batch parents may come later).
        from app.services.master_numbers import allocate, reserve_authored
        for body in bodies.values():
            reserve_authored(db, "mr", body.userId)
            if (re.fullmatch(r"MR-[0-9]+", body.employeeCode, re.IGNORECASE)
                    and int(body.employeeCode[3:]) <= 9223372036854775807):
                reserve_authored(db, "mr", body.employeeCode)
        # Allocate all missing codes before inserting any account. Sequence
        # values are deliberately non-transactional, so failed imports leave
        # gaps rather than making an issued number available for reuse.
        used_codes = {body.employeeCode.lower() for body in bodies.values() if body.employeeCode}
        for record_id, body in list(bodies.items()):
            if body.employeeCode:
                continue
            for _ in range(64):
                candidate = allocate(db, "mr")
                key = candidate.lower()
                saved = db.scalar(select(MRDirectory.id).where(func.lower(MRDirectory.employeeCode) == key))
                if not saved and key not in used_codes:
                    used_codes.add(key)
                    body = body.model_copy(update={"employeeCode": candidate})
                    mrs.identifiers_available(db, body)
                    bodies[record_id] = body
                    break
            else:
                raise mrs.MRError(
                    "No available employee code could be generated. Nothing was imported; review and retry later.",
                    503, "mr_unavailable")
        links, credentials = [], []
        for (record_id, body), password in zip(bodies.items(), prepared):
            if time.monotonic() - started > 20:
                raise mrs.MRError("Import transaction exceeded 20 seconds. Nothing was imported. Split the file and review again.",
                                  408, "mr_transaction_timeout")
            parent = body.reportingManagerId
            if not body.userId:
                body = body.model_copy(update={"userId": mrs.available_username(db)})
                mrs.identifiers_available(db, body)
            row = mrs.insert(db, current, body.model_copy(update={"reportingManagerId": None}), password, record_id)
            links.append((row, parent))
            credentials.append(dict(userId=body.userId, password=password[0]))
        for row, parent in links:
            row.reportingManagerId = parent
            from app.services.reference_snapshots import capture_mr
            capture_mr(db, row, {"hq": row.hq, "zoneId": row.zoneId, "reportingManagerId": None})
        db.flush()
        db.commit()
        return outcome(rows, len(credentials), credentials=credentials)
    return mrs.transaction(db, commit)


def encode(rows, format, audit=False, snapshots=False, entry=False, simple=False, minimal=False):
    if any(len(str(value)) > 10000 for row in rows for value in row):
        raise mrs.MRError("An MR transfer cell exceeds the 10,000-character safe import/export bound. No assignments were omitted and nothing was downloaded.",
                          409, "mr_export_limit")
    if minimal:
        header = list(SAMPLE_HEADERS)
    elif simple:
        header = (SIMPLE_EXPORT_HEADERS if snapshots else SIMPLE_HEADERS) + (AUDIT if audit else [])
    else:
        header = (ENTRY_HEADERS if entry else EXPORT_HEADERS if snapshots else HEADERS) + (AUDIT if audit else [])
    if format == "csv":
        stream = io.StringIO()
        writer = csv.writer(stream, lineterminator="\r\n")
        writer.writerow(header)
        writer.writerows([[safe_text(value) for value in row] for row in rows])
        return ("\ufeff" + stream.getvalue()).encode("utf-8")
    book = Workbook()
    sheet = book.active
    sheet.title = "MR Master"
    sheet.append(header)
    for values in rows:
        sheet.append([safe_text(value) for value in values])
    style_header_row(sheet)
    buffer = io.BytesIO()
    book.save(buffer)
    book.close()
    return buffer.getvalue()


def sample(format):
    values = dict(name="Priya Sharma", phone="9876543210",
                  dialCountry="IN", email="priya.sharma@example.com",
                  zoneId="West Zone", hq="West HQ", entryAreas="Central Area",
                  dateOfJoining=date.today().isoformat(),
                  designation_id="Medical Representative",
                  paymentLimit="0.00", doctorDaysLimit="0", status="active",
                  addressLine1="12 MG Road", addressLine2="Floor 2",
                  pincode="110001", city="Delhi", state="Delhi", country="India")
    return encode([[values[key] for key, _ in SAMPLE_COLUMNS]], format, minimal=True)


@present_export
def export(db, actor, query, status, zone_id, hq_id, format, designation_id=None, reporting_to=None):
    def work():
        mrs.authorize(db, actor, action="export", lock=False)
        with mrs.encrypted.crypto_scope(db):
            return build_export()

    def build_export():
        from app.services.mr_admin_references import ready as reporting_ready
        admin_ready = reporting_ready(db, allow_predecessor=True)
        clauses = mrs.predicates("", status, zone_id, hq_id, designation_id, reporting_to, admin_ready=admin_ready)
        count = db.scalar(select(func.count()).select_from(MRDirectory).where(*clauses))
        if not query.strip() and count > EXPORT_LIMIT:
            raise mrs.MRError("More than 5,000 MRs match. Narrow the filters; nothing downloaded.", 409, "mr_export_limit")
        context = None
        def prepare(rows):
            nonlocal context
            # One transient bulk projection serves matching and serialization.
            # It is never persisted, shared across requests or exposed as a DTO.
            context = mrs.projection_context(db, rows, manager_accounts=True)
            return mrs.search_matcher(db, query, rows, context)
        records = mrs.encrypted.complete(db, MRDirectory, clauses, lambda row: True,
                                        prepare=prepare if query.strip() else None)
        if len(records) > EXPORT_LIMIT:
            raise mrs.MRError("More than 5,000 MRs match. Narrow the filters.", 409, "mr_export_limit")
        rows = []
        if context is None:
            context = mrs.projection_context(db, records, manager_accounts=True)
        for record in records:
            values = mrs.projection(db, record, context)
            values["hq"] = values["hqName"] or (values["assignedHeadquarters"][0]["name"] if values["assignedHeadquarters"] else "")
            values["zoneId"] = values["zoneName"]
            values["entryAreas"] = "; ".join(a["name"] for a in values["assignedAreas"])
            values["designation_id"] = values["designationName"]
            values["reportingManagerId"] = context["accounts"][record.reportingManagerId].username if record.reportingManagerId else ""
            values["reportingAdminName"] = "Super Admin" if values["reportingAdminId"] else ""
            rows.append([str(values[key]) if values[key] is not None else "" for key, _ in SIMPLE_EXPORT_COLUMNS] +
                        [str(values[key]) for key in ("createdBy", "createdAt")] + export_update(values))
        db.commit()
        return encode(rows, format, audit=True, snapshots=True, simple=True)
    return mrs.transaction(db, work)
