from app.services.record_updates import export_update
"""Bounded create-only Doctor transfers, identity/file/reference bound review."""
import csv
from app.services.export_presentation import present_export, normalized_import_dates, style_header_row
import hashlib
import hmac
import io
import json
import posixpath
import re
import uuid
import zipfile
from decimal import Decimal, InvalidOperation
from defusedxml import ElementTree
from openpyxl import Workbook
from openpyxl.utils import get_column_letter
from pydantic import ValidationError
from sqlalchemy import func, or_, select
from app.core.config import get_settings
from app.db.doctor_models import DoctorDirectory as Doctor
from app.db.mr_models import MRDirectory
from app.db.models import MRProfile, User
from app.db.zone_models import Zone
from app.schemas.doctors import DoctorFields
from app.schemas.rates import display_rate
from app.services import doctors, mrs
from app.services.zone_transfer import workbook_rows, safe_text, UNSAFE
from app.services.zones import ZoneError

MAX_BYTES, MAX_ROWS, EXPORT_LIMIT = 2 * 1024 * 1024, 5000, 5000
COLUMNS = [
    ("name", "Doctor Name"), ("phone", "Phone"), ("dialCode", "Dial Code"), ("dialCountry", "Dial Country"),
    ("alternatePhone", "Alternate Phone"), ("email", "Email"), ("contactRequirement", "Contact Requirement"),
    ("dateOfJoining", "Date of Joining"), ("registrationNumber", "Registration Number"),
    ("qualification", "Qualification"), ("clinicName", "Clinic Name"), ("mrId", "Assigned MR"), ("zoneName", "Zone"),
    ("invoiceType", "Invoice Type"), ("gstNumber", "GST Number"), ("drugLicenceNumber", "Drug Licence Number"),
    ("orderDiscount", "Order Discount"), ("daysLimit", "Days Limit"), ("paymentLimit", "Payment Limit"),
    ("status", "Status"), ("verification", "Verification"), ("addressLine1", "Address Line 1"),
    ("addressLine2", "Address Line 2"), ("landmark", "Landmark"), ("pincode", "Pincode"),
    ("country", "Country"), ("state", "State"), ("city", "City"),
]
HEADERS = [title for _, title in COLUMNS]
OLD_CURRENT_HEADERS = HEADERS + ["MR Name"]
CURRENT_COLUMNS = COLUMNS + [("mrName", "MR Name"), ("doctorNumber", "Doctor Number")]
CURRENT_HEADERS = [title for _, title in CURRENT_COLUMNS]
PRE_TERRITORY_CURRENT_HEADERS = list(CURRENT_HEADERS)
PRE_TERRITORY_HEADERS = list(HEADERS)
PRE_TERRITORY_OLD_CURRENT_HEADERS = list(OLD_CURRENT_HEADERS)
PRE_TERRITORY_LEGACY = [title for title in HEADERS if title != "Contact Requirement"]
COLUMNS += [("zoneId", "Territory Zone ID"), ("hqId", "Territory HQ ID"), ("areaId", "Territory Area ID"),
            ("locationIntent", "Location Intent")]
HEADERS = [title for _, title in COLUMNS]
CURRENT_COLUMNS = COLUMNS + [("mrName", "MR Name"), ("doctorNumber", "Doctor Number")]
CURRENT_HEADERS = [title for _, title in CURRENT_COLUMNS]
AUDIT = ["Created By", "Created At", "Updated By", "Updated At"]
LEGACY = [title for title in HEADERS if title != "Contact Requirement"]
# Keep every previously exported complete header set, with an explicit blank
# website on import. Never require historical backups to acquire a new column.
PRE_WEBSITE_HEADERS = (list(HEADERS), list(CURRENT_HEADERS), list(LEGACY))
COLUMNS += [("website", "Website")]
HEADERS = [title for _, title in COLUMNS]
CURRENT_COLUMNS = COLUMNS + [("mrName", "MR Name"), ("doctorNumber", "Doctor Number")]
CURRENT_HEADERS = [title for _, title in CURRENT_COLUMNS]
SIMPLE_COLUMNS = [
    ("name", "Doctor Name"), ("phone", "Phone"), ("dialCode", "Dial Code"), ("dialCountry", "Dial Country"),
    ("alternatePhone", "Alternate Phone"), ("email", "Email"),
    ("dateOfJoining", "Date of Joining"), ("registrationNumber", "Registration Number"),
    ("qualification", "Qualification"), ("clinicName", "Clinic Name"), ("mrId", "Assigned MR"),
    ("zoneName", "Zone"), ("hqName", "HQ"), ("areaName", "Area"),
    ("invoiceType", "Invoice Type"), ("gstNumber", "GST Number"), ("drugLicenceNumber", "Drug Licence Number"),
    ("orderDiscount", "Order Discount"), ("daysLimit", "Days Limit"), ("paymentLimit", "Payment Limit"),
    ("status", "Status"), ("verification", "Verification"), ("addressLine1", "Address Line 1"),
    ("addressLine2", "Address Line 2"), ("landmark", "Landmark"), ("pincode", "Pincode"),
    ("country", "Country"), ("state", "State"), ("city", "City"), ("website", "Website"),
]
SIMPLE_HEADERS = [title for _, title in SIMPLE_COLUMNS]
SIMPLE_EXPORT_COLUMNS = SIMPLE_COLUMNS + [("mrName", "MR Name"), ("doctorNumber", "Doctor Number")]
SIMPLE_EXPORT_HEADERS = [title for _, title in SIMPLE_EXPORT_COLUMNS]
from app.schemas.phone import DIAL


def invalid(message):
    raise doctors.DoctorError(message, 422, "doctor_invalid_file")


def exact_workbook_rows(data):
    # OOXML allows a row's r attribute to be omitted; Doctor imports still
    # validate every explicit cell coordinate and the inferred row bound.
    rows = workbook_rows(data, max_columns=len(CURRENT_HEADERS) + len(AUDIT),
                         allow_implicit_row_coordinates=True)
    if not rows:
        return rows
    monetary = {get_column_letter(i + 1): key for i, key in enumerate(rows[0]) if key in ("Payment Limit", "Order Discount")}
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            book = ElementTree.fromstring(archive.read("xl/workbook.xml"))
            sheet = next(n for n in book.iter() if n.tag.rsplit("}", 1)[-1] == "sheet")
            rel = next(v for k, v in sheet.attrib.items() if k.rsplit("}", 1)[-1] == "id")
            links = ElementTree.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
            target = next(n.attrib["Target"] for n in links if n.attrib.get("Id") == rel)
            path = posixpath.normpath(target.lstrip("/") if target.startswith("/") else "xl/" + target)
            if not path.startswith("xl/worksheets/"):
                invalid("Unsupported worksheet location.")
            root = ElementTree.fromstring(archive.read(path))
            for cell in root.iter():
                coordinate = re.fullmatch(r"([A-Z]{1,2})([1-9][0-9]{0,3})", cell.attrib.get("r", ""))
                if cell.tag.rsplit("}", 1)[-1] != "c" or cell.attrib.get("t", "n") != "n" or not coordinate or coordinate[1] not in monetary:
                    continue
                index = int(coordinate[2]) - 1
                column = rows[0].index(monetary[coordinate[1]])
                value = next((n.text for n in cell if n.tag.rsplit("}", 1)[-1] == "v"), None)
                if not value or index < 1 or index >= len(rows) or column >= len(rows[index]):
                    continue
                amount = Decimal(value)
                rows[index][column] = ("invalid decimal" if not amount.is_finite() or amount < 0 or amount.adjusted() > 12
                                       or amount.as_tuple().exponent < (-6 if monetary[coordinate[1]] == "Order Discount" else -2) else format(amount, "f"))
        return rows
    except (ValueError, InvalidOperation, KeyError, StopIteration, zipfile.BadZipFile):
        invalid("Malformed workbook decimal or worksheet.")


def parse(data, filename):
    if not data or len(data) > MAX_BYTES:
        raise doctors.DoctorError("Use a non-empty CSV/XLSX no larger than 2 MiB.", 413, "doctor_file_limit")
    if filename.lower().endswith(".csv"):
        try:
            rows = []
            for cells in csv.reader(io.StringIO(data.decode("utf-8-sig")), strict=True):
                if len(rows) >= MAX_ROWS + 1 or len(cells) > len(CURRENT_HEADERS) + len(AUDIT) or any(len(v) > 10000 for v in cells):
                    invalid("File exceeds 5,000 data rows, the supported column count or 10,000 characters per cell.")
                rows.append(cells)
        except (UnicodeError, csv.Error):
            invalid("Use well-formed UTF-8 CSV.")
    elif filename.lower().endswith(".xlsx"):
        try:
            rows = exact_workbook_rows(data)
        except ZoneError as exc:
            invalid(exc.message)
    else:
        invalid("Only UTF-8 CSV and genuine XLSX are supported.")
    rows = normalized_import_dates(rows, invalid, entry_errors=True)
    simple_layouts = (SIMPLE_HEADERS, SIMPLE_EXPORT_HEADERS)
    supported = (*simple_layouts, HEADERS, CURRENT_HEADERS, *PRE_WEBSITE_HEADERS, PRE_TERRITORY_CURRENT_HEADERS, PRE_TERRITORY_HEADERS,
                 PRE_TERRITORY_OLD_CURRENT_HEADERS, PRE_TERRITORY_LEGACY)
    if not rows or rows[0] not in tuple(h + suffix for h in supported for suffix in ([], AUDIT)):
        invalid("Use the full Doctor sample/export columns in their original order. Older full CSVs without Contact Requirement default to optional. Reduced mock templates, credentials, local IDs and unknown columns are not supported.")
    if len(rows) < 2:
        invalid("At least one doctor is required.")
    simple = rows[0] in tuple(h + suffix for h in simple_layouts for suffix in ([], AUDIT))
    source_columns = SIMPLE_COLUMNS if simple else COLUMNS
    parsed = []
    for number, cells in enumerate(rows[1:], 2):
        errors = [] if len(cells) == len(rows[0]) else ["Row width must match headers."]
        values = {}
        for key, title in source_columns:
            index = rows[0].index(title) if title in rows[0] else -1
            value = cells[index].strip() if 0 <= index < len(cells) else ""
            if value.startswith("'") and (value[1:].startswith("'") or UNSAFE.match(value[1:])):
                value = value[1:]
            elif key in ("phone", "alternatePhone", "registrationNumber", "pincode", "gstNumber", "drugLicenceNumber") and re.fullmatch(r"'\d+", value):
                value = value[1:]
            values[key] = value
        values["contactRequirement"] = (values.get("contactRequirement") or "optional").lower()
        if simple:
            for key in ("zoneId", "hqId", "areaId"):
                values[key] = None
            intent = "reviewed" if (values.get("zoneName") or values.get("hqName") or values.get("areaName")) else "legacy"
        else:
            historical = "Location Intent" not in rows[0]
            intent = values.pop("locationIntent")
            if historical:
                intent = "legacy"
            if intent not in ("legacy", "reviewed"):
                errors.append("Location Intent must be reviewed or legacy.")
            for key in ("zoneId", "hqId", "areaId"):
                values[key] = values[key] or None
            if intent == "legacy" and any(values[key] for key in ("zoneId", "hqId", "areaId")):
                errors.append("Legacy location cannot contain partially adopted location fields; use reviewed with a valid location.")
        values["verification"] = (values["verification"] or "verified").lower()
        for key in ("status", "invoiceType"):
            values[key] = values[key].lower()
        values["dialCountry"] = values["dialCountry"].upper() or "IN"
        for key in ("orderDiscount", "paymentLimit"):
            values[key] = values[key] or "0"
        days = values["daysLimit"] or "0"
        if not days.isdigit() or len(days) > 10:
            errors.append("Days Limit must be a bounded nonnegative whole number.")
            days = "0"
        values["daysLimit"] = int(days)
        parsed.append(dict(row=number, values=values, errors=errors, legacy_location=intent == "legacy", simple_location=simple))
    return parsed


def resolve_assigned_mr(db, value):
    """Resolve a Doctor's Assigned MR without applying MR manager semantics."""
    if not value:
        return None
    if "\0" in value:
        raise doctors.DoctorError("Assigned MR contains invalid control text.", 422, "doctor_assignment")
    value = value.lower()
    explicit = value.startswith(("user:", "employee:"))
    prefix, term = value.split(":", 1) if explicit else ("", value)
    query = select(MRDirectory.id).join(
        MRProfile, MRProfile.id == MRDirectory.id
    ).join(User, User.id == MRProfile.user_id).where(MRDirectory.deleted_at.is_(None))
    if prefix == "user":
        from app.services.account_crypto import index
        query = query.where(User.username_index == index(db, term))
    elif prefix == "employee":
        query = query.where(func.lower(MRDirectory.employeeCode) == term)
    else:
        from app.services.account_crypto import index
        query = query.where(or_(
            User.username_index == index(db, term),
            func.lower(MRDirectory.employeeCode) == term,
            MRDirectory.name_index == mrs.encrypted.crypto().mr_name_index(
                db.scalar(select(func.lower(term)))),
        ))
    choices = set(db.scalars(query))
    if not explicit:
        try:
            existing = db.get(MRDirectory, uuid.UUID(term))
            if existing and not existing.deleted_at:
                choices.add(existing.id)
        except ValueError:
            pass
    if len(choices) != 1:
        raise doctors.DoctorError(
            "Assigned MR is missing or ambiguous. Use username, employee code or unique name for one existing MR.",
            409, "doctor_assignment",
        )
    return next(iter(choices))


def review_state(db, parsed, actor):
    reviewed, bodies, snapshot, seen = [], [], [], set()
    # Each lookup runs many schema probes, and files repeat the same few MRs.
    assignments = {}
    for row in parsed:
        values = dict(row["values"])
        errors = list(row["errors"])
        commercial = {key: str(values[key]) for key in ("orderDiscount", "paymentLimit")}
        try:
            # Exact UUID, user:username, employee:code or unique server name.
            # No browser-local ID conversion or fuzzy name mapping.
            if actor.role == "mr":
                mr_id = actor.mr.id
            else:
                reference = values["mrId"]
                if reference not in assignments:
                    try:
                        assignments[reference] = resolve_assigned_mr(db, reference)
                    except doctors.DoctorError as exc:
                        assignments[reference] = exc
                mr_id = assignments[reference]
                if isinstance(mr_id, doctors.DoctorError):
                    raise mr_id.with_traceback(None)
            if not mr_id:
                raise doctors.DoctorError("Assigned MR is required.", 409, "doctor_assignment")
            values["mrId"] = mr_id
            supplied_zone = values.pop("zoneName")
            supplied_hq = values.pop("hqName", "")
            supplied_area = values.pop("areaName", "")
            supplied_dial = values.pop("dialCode")
            verification = values.pop("verification")
            if row.get("simple_location") and (supplied_zone or supplied_hq or supplied_area):
                if (supplied_area and not supplied_hq) or (supplied_hq and not supplied_zone):
                    raise doctors.DoctorError("Supply location levels in hierarchy order: Zone, optional HQ, optional Area.", 422, "doctor_assignment")
                from app.db.headquarter_models import Headquarter, HeadquarterArea
                from app.services.mr_entry import named as named_territory
                zone_rec = named_territory(db, Zone, supplied_zone, "Zone")
                hq_rec = named_territory(db, Headquarter, supplied_hq, "HQ", Headquarter.zone_id == zone_rec.id) if supplied_hq else None
                area_rec = None
                if supplied_area:
                    if len(supplied_area) > 200 or any(ord(c) < 32 for c in supplied_area):
                        raise doctors.DoctorError("Area: enter one saved name or business code, up to 200 characters.", 422, "doctor_assignment")
                    area_term = supplied_area.lower()
                    area_choices = list(db.scalars(select(HeadquarterArea).where(
                        HeadquarterArea.headquarter_id == hq_rec.id, HeadquarterArea.deleted_at.is_(None)
                    ).limit(201).execution_options(populate_existing=True).with_for_update(read=True)))
                    area_matches = [a for a in area_choices if area_term in (a.name.lower(), a.code.lower())]
                    if len(area_matches) != 1:
                        raise doctors.DoctorError("Area: name or business code is missing or ambiguous within the selected HQ.", 409, "doctor_assignment")
                    area_rec = area_matches[0]
                values["zoneId"] = zone_rec.id
                values["hqId"] = hq_rec.id if hq_rec else None
                values["areaId"] = area_rec.id if area_rec else None
            if actor.role == "mr":
                # MR imports have no manual verification control; ignore the file's
                # verification choice while using the new creation default.
                verification = "verified"
            if verification not in ("verified", "unverified"):
                errors.append("Verification must be verified or unverified.")
            if supplied_dial and supplied_dial != DIAL.get(values["dialCountry"]):
                errors.append("Dial Code disagrees with Dial Country.")
            body = DoctorFields(**values)
            commercial = {key: format(getattr(body, key), ".2f") for key in commercial}
            mr, zone = doctors.assignment(db, body.mrId)
            from app.services.territories import derived_location, validate_doctor
            if row["legacy_location"] and not any((supplied_zone, supplied_hq, supplied_area, body.zoneId, body.hqId, body.areaId)):
                derived = derived_location(db, mr, lock=True)
                if derived:
                    body = body.model_copy(update=dict(zoneId=derived[0], hqId=derived[1], areaId=derived[2]))
            validate_doctor(db, body, legacy_import=row["legacy_location"])
            if actor.role != "mr" and row["legacy_location"] and supplied_zone and supplied_zone.lower() != zone.name.lower():
                errors.append("Zone does not match the assigned server MR. Zone is derived, not writable.")
            doctors.unique(db, body.registrationNumber)
            key = body.registrationNumber.lower()
            if key in seen:
                errors.append("Duplicate registration number within this file.")
            seen.add(key)
            if not errors:
                bodies.append((body, verification))
                snapshot.append((body.model_dump(mode="json"), verification, str(mr.id), mr.version, str(zone.id), zone.version))
        except ValidationError as exc:
            errors.extend(["Invalid " + ".".join(map(str, e["loc"])) + ": " + e["msg"] for e in exc.errors()[:10]])
        except mrs.MRError as exc:
            if exc.status >= 500:
                raise
            errors.append(exc.message)
        reviewed.append(dict(row=row["row"], name=row["values"]["name"],
                             registrationNumber=row["values"]["registrationNumber"], **commercial, errors=errors))
    return reviewed, bodies, snapshot


def digest_for(actor, data, filename, snapshot):
    message = json.dumps(["doctor:half-up-cents", str(actor.user.id), actor.session_id, actor.user.identity_version,
                          filename, hashlib.sha256(data).hexdigest(), snapshot], sort_keys=True).encode()
    return hmac.new(get_settings().signing_key.encode(), message, hashlib.sha256).hexdigest()


def transfer(db, actor, data, filename, confirm=False, digest=None):
    from app.services.import_review import outcome, review_stamp
    parsed = parse(data, filename)
    def work():
        current = doctors.authorize(db, actor, "import")
        mrs.graph_lock(db)
        rows, bodies, snapshot = review_state(db, parsed, current)
        fingerprint = review_stamp(digest_for(current, data, filename, snapshot), rows)
        valid = bool(bodies)
        if confirm and (not valid or not hmac.compare_digest(digest or "", fingerprint)):
            raise doctors.DoctorError("File, session, assignments or conflicts changed. Nothing imported. Review again.", 409, "doctor_review_changed")
        if confirm:
            for body, verification in bodies:
                doctors.insert(db, current, body, verification)
            result = outcome(rows, len(bodies))
        else:
            result = dict(rows=rows, valid=valid, digest=fingerprint)
        db.commit()
        return result
    return doctors.transaction(db, work)


def encode(rows, format, audit=False, simple=False):
    cols = SIMPLE_COLUMNS if simple else COLUMNS
    headers = ((SIMPLE_EXPORT_HEADERS if simple else CURRENT_HEADERS) if audit
               else (SIMPLE_HEADERS if simple else HEADERS)) + (AUDIT if audit else [])
    if format == "csv":
        stream = io.StringIO()
        writer = csv.writer(stream, lineterminator="\r\n")
        writer.writerow(headers)
        text_keys = {"phone", "alternatePhone", "registrationNumber", "pincode", "gstNumber", "drugLicenceNumber"}
        writer.writerows([[
            "'" + str(value) if index < len(cols) and cols[index][0] in text_keys and re.fullmatch(r"\d+", str(value))
            else safe_text(value) for index, value in enumerate(row)
        ] for row in rows])
        return ("\ufeff" + stream.getvalue()).encode()
    book = Workbook()
    sheet = book.active
    sheet.title = "Doctor Master"
    sheet.append(headers)
    for values in rows:
        sheet.append([safe_text(value) for value in values])
    style_header_row(sheet)
    output = io.BytesIO()
    book.save(output)
    book.close()
    return output.getvalue()


def sample(format):
    values = {key: "" for key, _ in SIMPLE_COLUMNS}
    values.update(name="Dr. Ananya Shah", phone="9876543210", dialCountry="IN", dialCode="+91",
                  email="ananya.shah@example.com", dateOfJoining="2026-01-15",
                  registrationNumber="MCI-2026-001", qualification="MBBS", clinicName="City Allergy Clinic",
                  mrId="MR-0001", zoneName="West Zone", hqName="North Mumbai", areaName="Central",
                  invoiceType="normal", orderDiscount="0.00", daysLimit="0", paymentLimit="0.00",
                  status="active", verification="verified", addressLine1="12 Clinic Road",
                  landmark="Near City Park", pincode="110001", country="India", state="Delhi", city="Delhi")
    return encode([[values[key] for key, _ in SIMPLE_COLUMNS]], format, simple=True)


@present_export
def export(db, actor, query="", status="all", zone_id="", mr_id="", state="", format="csv"):
    def work():
        current = doctors.authorize(db, actor, "export", lock=False)
        clauses = doctors.predicates("", status, zone_id, mr_id, state, exact_location=True) + doctors.owned_clauses(current)
        count = db.scalar(select(func.count()).select_from(Doctor).where(*clauses))
        if not query.strip() and count > EXPORT_LIMIT:
            raise doctors.DoctorError("More than 5,000 doctors match. Narrow the filters.", 409, "doctor_export_limit")
        rows = doctors.encrypted.complete(db, Doctor, clauses, None,
                                         prepare=lambda rows: doctors.search_matcher(db, query, rows))
        if len(rows) > EXPORT_LIMIT:
            raise doctors.DoctorError("More than 5,000 doctors match. Narrow the filters.", 409, "doctor_export_limit")
        result = []
        from app.services.patients import doctor_context
        context = doctor_context(db, [row.id for row in rows])
        for row in rows:
            values = doctors.projection(db, row, context)
            if current.role == "mr":
                from app.services.person_contacts import person
                values = person(values)
                # New Doctor-self/presentation contacts do not expand MR exports.
                values["website"] = ""
            mr = db.get(MRDirectory, row.mrId)
            profile = db.get(MRProfile, row.mrId)
            account = db.get(User, profile.user_id) if mr and not mr.deleted_at and profile else None
            values["mrId"] = account.username if account and account.username else (mr.employeeCode if mr and not mr.deleted_at else "")
            values["dialCode"] = DIAL[row.dialCountry]
            for key in ("orderDiscount", "paymentLimit"):
                values[key] = display_rate(values[key])
            result.append([str(values[key]) if values[key] is not None else "" for key, _ in SIMPLE_EXPORT_COLUMNS] +
                          [str(values[key]) for key in ("createdBy", "createdAt")] + export_update(values))
        db.commit()
        return encode(result, format, True, simple=True)
    return doctors.transaction(db, work)
