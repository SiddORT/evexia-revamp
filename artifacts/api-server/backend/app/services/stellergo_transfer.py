"""Bounded, image-free, create-only library transfers. No storage/network access."""
import csv
import hashlib
import hmac
import io
import json
import re
import uuid
import zipfile

from openpyxl import Workbook
from pydantic import ValidationError
from sqlalchemy import select, text
from defusedxml import ElementTree

from app.core.security import utcnow
from app.db.language_models import Language
from app.db.stellergo_models import StellergoAllergen
from app.db.zone_models import Zone
from app.schemas.stellergo import StellergoAllergenSave
from app.services import stellergo_library as library
from app.services.export_presentation import style_header_row
from app.services.import_review import review_stamp
from app.services.stellergo import authorize, fail
from app.services.zone_transfer import workbook_rows, safe_text, UNSAFE
from app.services.zones import ZoneError

MAX_BYTES = 2 * 1024 * 1024
MAX_ROWS = 5000
EXPORT_LIMIT = 1000
HEADERS = ["Entry Reference", "Library Name", "Status", "Languages JSON", "Zones JSON"]
SIMPLE_HEADERS = ["Library Name", "Status", "Languages", "Zones"]
MEDIA = {"csv": "text/csv; charset=utf-8",
         "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}
LOCATION = re.compile(
    r"(?:\b[a-z][a-z0-9+.-]*://|\b(?:data|javascript|file|s3):|\bwww\."
    r"|(?:^|\s)(?:[a-z]:[\\/]|\\\\|\.{1,2}[\\/]|/[a-z0-9])"
    r"|(?:^|\s)\S*[\\/]\S+\.(?:jpe?g|png|webp|gif|pdf|csv|xlsx)\b)", re.IGNORECASE)


def has_location(values):
    """Do not transfer recognizable URLs/paths, even as otherwise inert text."""
    return any(LOCATION.search(value) for value in values)


def unescape(value):
    return value[1:] if value.startswith("'") and (value[1:].startswith("'") or UNSAFE.match(value[1:])) else value


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError()
        result[key] = value
    return result


def parse(data, filename):
    if not data or len(data) > MAX_BYTES:
        fail("Choose a non-empty CSV or XLSX file up to 2 MiB.", 413)
    try:
        if filename.lower().endswith(".csv"):
            rows = []
            for row in csv.reader(io.StringIO(data.decode("utf-8-sig")), strict=True):
                if len(rows) >= MAX_ROWS + 1 or len(row) not in (len(SIMPLE_HEADERS), len(HEADERS)) or any(len(c) > 10000 for c in row):
                    fail("Use four sample columns (or five legacy columns), at most 5,000 data rows and at most 10,000 characters per cell.")
                rows.append(row)
        elif filename.lower().endswith(".xlsx"):
            # The shared inert parser rejects formulas, external targets, macros
            # and embedded objects. Also refuse all image/drawing/archive payloads.
            rows = workbook_rows(data, max_columns=5)
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                for item in archive.infolist():
                    name = item.filename
                    allowed = (name in {"[Content_Types].xml", "_rels/.rels", "docProps/app.xml", "docProps/core.xml",
                                        "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/sharedStrings.xml"}
                               or re.fullmatch(r"xl/(?:worksheets/sheet[1-9][0-9]*\.xml|theme/theme[1-9][0-9]*\.xml)", name))
                    if not allowed:
                        fail("Image, drawing, link, attachment or unsupported workbook content is not accepted.")
                    if name.startswith("xl/worksheets/") and item.file_size <= 4 * 1024 * 1024:
                        root = ElementTree.fromstring(archive.read(item))
                        if any(node.tag.rsplit("}", 1)[-1] in {"hyperlink", "drawing", "legacyDrawing", "oleObject"}
                               for node in root.iter()):
                            fail("Links, drawings, images and embedded objects are not accepted.")
        else:
            fail("Only UTF-8 .csv and genuine single-sheet .xlsx files are supported.")
    except ZoneError:
        fail("Workbook is not inert or exceeds the documented row, cell or archive limits.")
    except (UnicodeError, csv.Error, ValueError, zipfile.BadZipFile, OSError):
        fail("Invalid file structure. Use the image-free CSV or XLSX sample.")
    if not rows or rows[0] not in (SIMPLE_HEADERS, HEADERS) or len(rows) < 2:
        fail("Use the exact sample headers, in order, and at least one entry.")
    return rows[1:], rows[0] == SIMPLE_HEADERS


def simple_languages(raw):
    values = json.loads(raw, object_pairs_hook=unique_object)
    result = {}
    if isinstance(values, dict):
        if not 1 <= len(values) <= 100:
            raise ValueError()
        for name, text_value in values.items():
            if not isinstance(name, str) or not 1 <= len(name.strip()) <= 200 or not isinstance(text_value, str):
                raise ValueError()
            key = name.strip()
            if key.casefold() in {k.casefold() for k in result}:
                raise ValueError()
            result[key] = text_value
        return result
    if isinstance(values, list) and 1 <= len(values) <= 100:
        for item in values:
            if not isinstance(item, dict) or set(item) != {"name", "text"}:
                raise ValueError()
            name, text_value = item["name"], item["text"]
            if not isinstance(name, str) or not 1 <= len(name.strip()) <= 200 or not isinstance(text_value, str):
                raise ValueError()
            key = name.strip()
            if key.casefold() in {k.casefold() for k in result}:
                raise ValueError()
            result[key] = text_value
        return result
    raise ValueError()


def simple_zones(raw):
    cleaned = raw.strip()
    if not cleaned:
        return []
    if cleaned.startswith("["):
        values = json.loads(cleaned)
        if not isinstance(values, list) or len(values) > 100:
            raise ValueError()
        names = []
        for item in values:
            if not isinstance(item, str) or not 1 <= len(item.strip()) <= 200:
                raise ValueError()
            names.append(item.strip())
    else:
        parts = [part.strip() for part in cleaned.split(";")]
        if len(parts) > 100 or any(not part or len(part) > 200 for part in parts):
            raise ValueError()
        names = parts
    if len({n.casefold() for n in names}) != len(names):
        raise ValueError()
    return names


def references(raw, translations=False):
    values = json.loads(raw, object_pairs_hook=unique_object)
    fields = {"id", "name", "text"} if translations else {"id", "name"}
    if not isinstance(values, list) or len(values) > 100 or (translations and not values):
        raise ValueError()
    result = {}
    for value in values:
        if not isinstance(value, dict) or set(value) != fields:
            raise ValueError()
        identity = str(uuid.UUID(value["id"]))
        if identity in result or not isinstance(value["name"], str) or not 1 <= len(value["name"]) <= 200:
            raise ValueError()
        if translations and not isinstance(value["text"], str):
            raise ValueError()
        result[identity] = value
    return result


def receipt(db, actor, request_id, file_hash, digest):
    rows = list(db.scalars(select(StellergoAllergen).where(
        StellergoAllergen.snapshot["_transfer_receipt"]["request_id"].astext == str(request_id)).limit(2)))
    if not rows:
        return None
    if len(rows) != 1:
        fail("Import receipt needs administrator review. Do not start another confirmation.", 409)
    value = rows[0].snapshot["_transfer_receipt"]
    if value["actor"] != str(actor.user.id) or value["file_hash"] != file_hash or value["digest"] != digest:
        fail("This import identity already belongs to a different confirmation.", 409)
    return value["result"]


def review_rows(db, cells, simple=False):
    # Same finite admission inventory as first-time setup. No silent truncation.
    saved = list(db.execute(select(StellergoAllergen.id, StellergoAllergen.name)
                           .order_by(StellergoAllergen.id).limit(10001)))
    if len(saved) > 10000:
        fail("Library exceeds the 10,000-entry transfer admission bound. Administrator review is required.", 409)
    by_id = {str(r.id) for r in saved}
    by_name = {r.name.strip().casefold() for r in saved}
    seen_refs, seen_names, rows, candidates, evidence = set(), set(), [], [], []
    # Lock catalogue references in one deterministic order per master, not per
    # entry. Fresh eligibility/labels participate in the confirmation binding.
    if simple:
        from sqlalchemy import func
        parsed = []
        lang_names, zone_names = set(), set()
        for number, row in enumerate(cells, 2):
            errors = []
            if len(row) != len(SIMPLE_HEADERS):
                row = (row + [""] * len(SIMPLE_HEADERS))[:len(SIMPLE_HEADERS)]
                errors.append("Row must contain exactly four cells.")
            name, status, languages_raw, zones_raw = map(unescape, row)
            status = status.strip().lower()
            texts_by_name, z_names = {}, []
            try:
                texts_by_name = simple_languages(languages_raw)
                z_names = simple_zones(zones_raw)
            except (ValueError, TypeError, KeyError, AttributeError, RecursionError):
                errors.append("Languages must be a JSON object mapping saved language names to text; Zones must be semicolon-separated zone names or blank.")
            lang_names.update(k.lower() for k in texts_by_name if "\0" not in k)
            zone_names.update(z.lower() for z in z_names if "\0" not in z)
            parsed.append((number, f"row-{number}", name, status, texts_by_name, z_names, errors))
        if len(lang_names) > 10000 or len(zone_names) > 10000:
            fail("Transfer exceeds 10,000 distinct language or zone references. Split the local file.", 413)
        langs_by_name = {}
        if lang_names:
            for r in db.scalars(select(Language).where(
                    func.lower(Language.name).in_(lang_names), Language.deleted_at.is_(None), Language.status == "active"
            ).order_by(Language.id).execution_options(populate_existing=True).with_for_update()):
                langs_by_name.setdefault(r.name.lower(), []).append(r)
        zones_by_name = {}
        if zone_names:
            for r in db.scalars(select(Zone).where(
                    func.lower(Zone.name).in_(zone_names), Zone.deleted_at.is_(None), Zone.status == "active"
            ).order_by(Zone.id).execution_options(populate_existing=True).with_for_update()):
                zones_by_name.setdefault(r.name.lower(), []).append(r)
        for number, ref, name, status, texts_by_name, z_names, errors in parsed:
            key = name.strip().casefold()
            if key in seen_names:
                errors.append("Duplicate library name in this file.")
            seen_names.add(key)
            if key in by_name:
                errors.append("Existing library name: skipped, never updated.")
            resolved_texts, lang_label_map = {}, {}
            for lname, text_val in texts_by_name.items():
                matches = langs_by_name.get(lname.lower(), [])
                if len(matches) != 1:
                    errors.append(f"Language '{lname}' is unavailable or ambiguous.")
                else:
                    lid = str(matches[0].id)
                    resolved_texts[lid] = text_val
                    lang_label_map[lid] = matches[0].name
            resolved_zones, zone_id_list = [], []
            for zname in z_names:
                matches = zones_by_name.get(zname.lower(), [])
                if len(matches) != 1:
                    errors.append(f"Zone '{zname}' is unavailable or ambiguous.")
                    resolved_zones.append(dict(id=zname, name=zname, eligible=False))
                else:
                    zid = str(matches[0].id)
                    zone_id_list.append(zid)
                    resolved_zones.append(dict(id=zid, name=matches[0].name, eligible=True))
            model = None
            try:
                model = StellergoAllergenSave(id=uuid.uuid4(), expected_revision=0, name=name,
                                              texts=resolved_texts, zone_ids=zone_id_list)
            except ValidationError:
                errors.append("Name and all authored translations must contain letters or numbers within the 160/240-character limits.")
            if status not in {"active", "inactive"}:
                errors.append("Status must be active or inactive.")
            if has_location([name, *texts_by_name.keys(), *texts_by_name.values(), *z_names]):
                errors.append("URLs, remote/data locations and file paths are not supported in transfer fields.")
            result = dict(row=number, reference=ref, name=model.name if model else name, status=status,
                          texts={str(k): v for k, v in model.texts.items()} if model else resolved_texts,
                          language_names=lang_label_map, zones=resolved_zones, errors=errors)
            rows.append(result)
            if not errors:
                candidates.append((model, status))
            evidence.append(result)
        return rows, candidates, evidence

    parsed = []
    for number, row in enumerate(cells, 2):
        errors = []
        if len(row) != len(HEADERS):
            row = (row + [""] * len(HEADERS))[:len(HEADERS)]
            errors.append("Row must contain exactly five cells.")
        ref, name, status, languages, zones = map(unescape, row)
        status = status.strip().lower()
        texts, assignments = {}, {}
        try:
            texts = references(languages, True)
            assignments = references(zones)
        except (ValueError, TypeError, KeyError, AttributeError, RecursionError):
            errors.append("Use JSON arrays with distinct saved UUIDs and exact documented fields; no photo or link fields.")
        parsed.append((number, ref, name, status, texts, assignments, errors))
    language_ids = {key for r in parsed for key in r[4]}
    zone_ids = {key for r in parsed for key in r[5]}
    if len(language_ids) > 10000 or len(zone_ids) > 10000:
        fail("Transfer exceeds 10,000 distinct language or zone references. Split the local file.", 413)
    languages = {str(r.id): r for r in db.scalars(select(Language).where(Language.id.in_(language_ids))
                 .order_by(Language.id).execution_options(populate_existing=True).with_for_update())} if language_ids else {}
    zones = {str(r.id): r for r in db.scalars(select(Zone).where(Zone.id.in_(zone_ids))
             .order_by(Zone.id).execution_options(populate_existing=True).with_for_update())} if zone_ids else {}
    for number, ref, name, status, texts, assignments, errors in parsed:
        key = name.strip().casefold()
        if not ref or len(ref) > 80 or not re.fullmatch(r"[A-Za-z0-9_-]+", ref):
            errors.append("Entry Reference must be a UUID or a local ASCII letter/number/hyphen/underscore key up to 80 characters.")
        if ref in seen_refs or key in seen_names:
            errors.append("Duplicate reference or equivalent library name in this file.")
        seen_refs.add(ref)
        seen_names.add(key)
        try:
            source_id = str(uuid.UUID(ref))
        except ValueError:
            source_id = ref
        existing = source_id in by_id or key in by_name
        if existing:
            errors.append("Existing reference or equivalent library name: skipped, never updated.")
        model = None
        try:
            model = StellergoAllergenSave(id=uuid.uuid4(), expected_revision=0, name=name,
                                         texts={key: v["text"] for key, v in texts.items()}, zone_ids=list(assignments))
        except ValidationError:
            errors.append("Name and all authored translations must contain letters or numbers within the 160/240-character limits.")
        if status not in {"active", "inactive"}:
            errors.append("Status must be active or inactive.")
        if has_location([name, *(v["name"] for v in texts.values()), *(v["text"] for v in texts.values()),
                         *(v["name"] for v in assignments.values())]):
            errors.append("URLs, remote/data locations and file paths are not supported in transfer fields.")
        for identity, value in texts.items():
            language = languages.get(identity)
            if not language or language.status != "active" or language.deleted_at is not None or language.name != value["name"]:
                errors.append(f"Language {identity} is unavailable or its label changed.")
        resolved = []
        for identity, value in assignments.items():
            zone = zones.get(identity)
            available = bool(zone and zone.status == "active" and zone.deleted_at is None)
            resolved.append(dict(id=identity, name=zone.name if zone else value["name"], eligible=available))
            if not available or zone.name != value["name"]:
                errors.append(f"Zone {identity} is unavailable or its label changed.")
        result = dict(row=number, reference=ref, name=model.name if model else name, status=status,
                      texts={str(key): value for key, value in model.texts.items()} if model else {
                          key: value["text"] for key, value in texts.items()},
                      language_names={key: value["name"] for key, value in texts.items()},
                      zones=resolved, errors=errors)
        rows.append(result)
        # Generated target UUIDs are intentionally excluded from the stable review.
        if not errors:
            candidates.append((model, status))
        evidence.append(result)
    return rows, candidates, evidence


def transfer(db, actor, data, filename, request_id, digest=None):
    authorize(db, actor, "import")
    # A retry must wait for the earlier transaction, not report a try-lock 409
    # as 'nothing imported' while that earlier confirmation may still commit.
    db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:scope, 0))"),
               {"scope": "stellergo-library-seed-admission"})
    file_hash = hashlib.sha256(data).hexdigest()
    if digest:
        previous = receipt(db, actor, request_id, file_hash, digest)
        if previous is not None:
            return previous
    cells, simple = parse(data, filename)
    rows, candidates, evidence = review_rows(db, cells, simple=simple)
    stamp = review_stamp(["stellergo-library-transfer-v1", str(actor.user.id), str(request_id), file_hash], evidence)
    if digest is None:
        return dict(request_id=request_id, digest=stamp, rows=rows, valid=len(candidates))
    if not hmac.compare_digest(stamp, digest):
        fail("File, entries or reference eligibility changed. Review again before confirming; nothing was imported.", 409)
    if not candidates:
        fail("No valid new complete text entries remain. Review another file.", 409)
    ids = []
    now = utcnow().isoformat()
    # Validation is complete for every indivisible entry before any writes.
    for model, status in candidates:
        identity = uuid.uuid4()  # Only server-generated target identities are persisted.
        snap = dict(id=str(identity), revision=1, name=model.name, status=status,
                    texts={str(key): value for key, value in model.texts.items()},
                    zone_ids=sorted({str(value) for value in model.zone_ids}), photo=None, photos=[],
                    created_at=now, updated_at=now)
        db.add(StellergoAllergen(id=identity, revision=1, name=model.name, snapshot=snap))
        ids.append(identity)
    result = dict(request_id=str(request_id), imported=len(ids), skipped=len(rows) - len(ids),
                  rows=rows, entry_ids=[str(value) for value in ids])
    first = next(r for r in db.new if isinstance(r, StellergoAllergen) and r.id == ids[0])
    first.snapshot = dict(first.snapshot, _transfer_receipt=dict(
        request_id=str(request_id), actor=str(actor.user.id), file_hash=file_hash, digest=digest, result=result))
    db.commit()
    return result


def encode(rows, format):
    if format == "csv":
        stream = io.StringIO(newline="")
        csv.writer(stream, lineterminator="\r\n").writerows([[safe_text(c) for c in row] for row in rows])
        data = ("\ufeff" + stream.getvalue()).encode("utf-8")
    else:
        book = Workbook()
        try:
            sheet = book.active
            sheet.title = "Stellergo Library"
            for row in rows:
                sheet.append([safe_text(c) for c in row])
            style_header_row(sheet)
            stream = io.BytesIO()
            book.save(stream)
            data = stream.getvalue()
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                members = archive.infolist()
                if (len(members) > 100 or sum(member.file_size for member in members) > 8 * 1024 * 1024
                        or any(member.file_size > 4 * 1024 * 1024 for member in members)):
                    fail("Workbook would exceed re-import archive limits. Narrow the filters; no partial file was exported.", 413)
        finally:
            book.close()
    if len(data) > MAX_BYTES:
        fail("Transfer exceeds 2 MiB. Narrow the filters; no partial file was exported.", 413)
    return data


def export(db, actor, query, language_id, status, zone_id, format):
    authorize(db, actor, "export")
    # One statement selects the whole finite matching set; no count/page race.
    # Explicit image-free projection also excludes private photo custody and
    # internal import receipts from transfer preparation memory.
    entries = list(db.execute(select(
        StellergoAllergen.id, StellergoAllergen.name,
        StellergoAllergen.snapshot["texts"].label("texts"),
        StellergoAllergen.snapshot["status"].astext.label("status"),
        StellergoAllergen.snapshot["zone_ids"].label("zone_ids")).where(
        *library.filters(query, language_id, status, zone_id)).order_by(
            StellergoAllergen.name, StellergoAllergen.id).limit(EXPORT_LIMIT + 1)))
    if len(entries) > EXPORT_LIMIT:
        fail("More than 1,000 entries match. Narrow the filters; no partial file was exported.", 413)
    language_ids = {key for entry in entries for key in entry.texts}
    zone_ids = {key for entry in entries for key in (entry.zone_ids or [])}
    if len(language_ids) > 10000 or len(zone_ids) > 10000:
        fail("Matching set exceeds 10,000 distinct language or zone references. Narrow the filters.", 413)
    languages = {str(r.id): r.name for r in db.scalars(select(Language).where(Language.id.in_(language_ids)))} if language_ids else {}
    zones = {str(r.id): r.name for r in db.scalars(select(Zone).where(Zone.id.in_(zone_ids)))} if zone_ids else {}
    rows = [SIMPLE_HEADERS]
    for entry in entries:
        if any(key not in languages for key in entry.texts) or any(key not in zones for key in (entry.zone_ids or [])):
            fail("A saved language or zone label cannot be resolved. No partial file was exported.", 409)
        if has_location([entry.name, *entry.texts.values(), *(languages[key] for key in entry.texts),
                         *(zones[key] for key in (entry.zone_ids or []))]):
            fail("A matching entry contains a URL or file path. No partial file was exported.", 422)
        lang_map = {languages[key]: value for key, value in sorted(entry.texts.items(), key=lambda kv: languages[kv[0]])}
        zone_list = "; ".join(sorted(zones[key] for key in (entry.zone_ids or [])))
        row = [entry.name, entry.status or "active",
               json.dumps(lang_map, ensure_ascii=False, separators=(",", ":")),
               zone_list]
        if any(len(cell) > 10000 for cell in row):
            fail("A matching entry exceeds the 10,000-character transfer cell limit. No partial file was exported.", 413)
        rows.append(row)
    return encode(rows, format)


def sample(db, actor, format):
    authorize(db, actor, "import")
    language = db.scalar(select(Language).where(Language.status == "active", Language.deleted_at.is_(None))
                         .order_by(Language.name, Language.id).limit(1))
    if not language:
        fail("Create an active Language Master identity before downloading the sample.", 409)
    if has_location([language.name]):
        fail("The sample language label contains a URL or file path. Review Language Master separately.", 409)
    return encode([SIMPLE_HEADERS, ["Dust Mite", "active",
                   json.dumps({language.name: "Dust Mite"}, ensure_ascii=False),
                   ""]], format)
