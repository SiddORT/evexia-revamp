"""Explicit, development-only, one-source-row transactions. No worker or DDL.

Saved source identities/revisions are the durable journal. A request never
replays a write: it must present the fingerprint of a fresh authoritative read.
"""
import csv
import hashlib
import io
import json
import uuid
from pathlib import Path

from sqlalchemy import select

from app.db.language_models import Language
from app.db.stellergo_models import StellergoAllergen
from app.schemas.stellergo import StellergoAllergenSave
from app.services import stellergo as service, stellergo_library as library

SOURCE = "a7251ada32ae6c5d9718fe5bf3993b93d03b18d97fe8f99d20cabd399e82471d"
NAMES_SHA = "6b8c445488ff93b3b3312ff09e9f08868445b917f1fd3d1926099c859bd8dd03"
PHOTOS_SHA = "b8c5ece25e1c9fc2a4e8d7d6035b209d1688afc7b320da52763bc4e244a00471"
LANGUAGES = {"english": "English", "marathi": "Marathi", "hindi": "Hindi"}


def sha(data):
    return hashlib.sha256(data).hexdigest()


UNAVAILABLE = ("Reviewed seed inputs are unavailable or changed. Restore the approved "
               "server-side seed package and configure STELLERGO_SEED_DIR for this "
               "development installation. Setup is disabled; reconcile status before "
               "resuming. No automatic retry was made.")


def require_development(settings):
    if settings.app_env != "development":
        service.fail("First-time library setup is unavailable outside development. "
                     "UAT/production seed execution is not permitted. "
                     "No seed assets were read and no setup write was made.", 403)


def seed_directory(settings):
    """Explicit private package, or a source checkout; never assume path depth."""
    configured = settings.stellergo_seed_dir
    if configured is not None:
        directory = Path(configured)
        if not directory.is_absolute():
            raise ValueError()
        return directory
    for parent in Path(__file__).resolve().parents:
        directory = parent / "seeds" / "stellergo"
        if (parent / "pyproject.toml").is_file() and directory.is_dir():
            return directory
    raise ValueError()


def read_photo(settings, number, checksum):
    try:
        data = (seed_directory(settings) / "photos" / f"{number:03}.jpg").read_bytes()
        if sha(data) != checksum:
            raise ValueError()
        return data
    except (OSError, ValueError, RuntimeError):
        service.fail(UNAVAILABLE, 503)


def manifest(settings):
    """Fail closed before any mutation if packaged reviewed inputs are absent."""
    try:
        directory = seed_directory(settings)
        names = (directory / "source-names.tsv").read_bytes()
        checksums = (directory / "photo-checksums.json").read_bytes()
        if sha(names) != NAMES_SHA or sha(checksums) != PHOTOS_SHA:
            raise ValueError()
        rows = list(csv.DictReader(io.StringIO(names.decode("utf-8")), delimiter="\t"))
        photos = json.loads(checksums)
        if [int(r["number"]) for r in rows] != list(range(1, 201)):
            raise ValueError()
        if set(photos) != {str(n) for n in range(1, 199)}:
            raise ValueError()
        for row in rows:
            n = int(row["number"])
            row["number"] = n
            row["id"] = uuid.uuid5(uuid.NAMESPACE_URL, f"stellergo-source:{SOURCE}:row:{n}")
            if n < 199 and sha((directory / "photos" / f"{n:03}.jpg").read_bytes()) != photos[str(n)]:
                raise ValueError()
        return rows, photos
    except (OSError, ValueError, KeyError, UnicodeError, TypeError, RuntimeError, csv.Error):
        service.fail(UNAVAILABLE, 503)


def inspect(db, actor, settings):
    service.authorize(db, actor)
    require_development(settings)
    rows, photos = manifest(settings)
    blockers = []
    choices = list(db.scalars(select(Language).order_by(Language.id).limit(10001)
                              .execution_options(populate_existing=True)))
    if len(choices) > 10000:
        service.fail("Language Master exceeds the reviewed 10,000-choice setup bound. Administrator review is required.", 409)
    ids = {}
    for column, label in LANGUAGES.items():
        matches = [l for l in choices if l.name.strip().casefold() == label.casefold()]
        if (len(matches) != 1 or matches[0].name != label
                or matches[0].status != "active" or matches[0].deleted_at is not None):
            blockers.append(f"Exactly one active, non-deleted {label} Language Master choice is required. "
                            "Open Language Master separately; review unavailable/duplicate choices, never silently reactivate them.")
        else:
            ids[column] = str(matches[0].id)
    # Read all saved identities, not filtered totals. Hard bound fails explicitly.
    saved = list(db.scalars(select(StellergoAllergen).order_by(StellergoAllergen.id).limit(10001)
                            .execution_options(populate_existing=True)))
    if len(saved) > 10000:
        service.fail("Library exceeds the reviewed 10,000-entry setup bound. Administrator review is required.", 409)
    by_id = {r.id: r for r in saved}
    source_ids = {r["id"] for r in rows}
    by_name = {}
    for entry in saved:
        by_name.setdefault(entry.name.strip().casefold(), []).append(entry)
    outcomes, pending, represented = [], [], set()
    stable_count = 0
    for row in rows:
        n = row["number"]
        desired = {ids[col]: row[col] for col in ids if row[col]}
        entry = by_id.get(row["id"])
        outcome, reason = "pending", ""
        if entry:
            stable_count += 1
            represented.add(entry.id)
            snap = entry.snapshot
            photo = snap.get("photo")
            same = len(ids) == 3 and entry.name == row["english"] and snap["texts"] == desired
            if len(ids) != 3:
                outcome, reason = "conflicting", "Language admission needs review; saved source identity is preserved."
            elif not same or snap.get("status", "active") != "active":
                outcome, reason = "conflicting", "Saved names or inactive status are preserved, not overwritten."
            elif photo:
                if (n >= 199 or photo.get("state") != "verified"
                        or photo.get("checksum") != photos.get(str(n))):
                    outcome, reason = "conflicting", "Existing photograph is preserved, not replaced."
                else:
                    outcome = "imported"
            elif n >= 199:
                outcome = "imported"
            elif entry.revision == 1 and not snap.get("photos"):
                pending.append(n)
            else:
                outcome, reason = "conflicting", "Edited entry has no source photo; no attachment is permitted."
        else:
            candidates = by_name.get(row["english"].strip().casefold(), [])
            if candidates:
                match = candidates[0]
                if (len(ids) == 3 and len(candidates) == 1 and match.id not in source_ids
                        and match.name == row["english"] and match.snapshot["texts"] == desired):
                    outcome = "skipped"
                    represented.add(match.id)
                    entry = match
                else:
                    outcome, reason = "conflicting", "Same-name or ambiguous equivalent entries require manual review."
            else:
                pending.append(n)
        # Completeness describes current saved source/equivalent data when it
        # exists, not a claim that a subsequently clarified name is still blank.
        # Pending/ambiguous identities retain the reviewed source's known gaps.
        if entry:
            photo = entry.snapshot.get("photo")
            incomplete = (len(ids) != 3 or any(not entry.snapshot["texts"].get(v, "").strip() for v in ids.values())
                          or not photo or photo.get("state") != "verified")
        else:
            incomplete = any(not row[c] for c in LANGUAGES) or n >= 199
        outcomes.append(dict(number=n, outcome=outcome, reason=reason, incomplete=bool(incomplete)))
    if saved and not stable_count and (len(represented) != len(saved)):
        blockers.append("This populated library is not an established source library. First-time setup cannot initialize an unrelated populated library.")
    if pending and settings.scanner_backend != "clamd":
        blockers.append("The configured photograph scanner is unavailable. Configure the existing clean-image scanner before setup.")
    counts = {key: sum(o["outcome"] == key for o in outcomes)
              for key in ("imported", "skipped", "conflicting", "pending")}
    counts["incomplete"] = sum(o["incomplete"] for o in outcomes)
    # Stable IDs remain evidence even after edits. A fully represented source
    # library is terminal, including intentionally blank/edited/inactive entries.
    complete = len(represented) == 200 and not pending
    state = ("already_seeded" if complete else "blocked" if blockers else
             "conflicting" if not pending else
             "partial" if stable_count or represented else "not_started")
    fingerprint = service.digest(dict(
        source=SOURCE, rows=[dict(id=str(r.id), revision=r.revision, snapshot=r.snapshot) for r in saved],
        languages=[dict(id=str(l.id), name=l.name, status=l.status, deleted=str(l.deleted_at)) for l in choices],
        environment=settings.app_env, scanner=settings.scanner_backend))
    return dict(state=state, fingerprint=fingerprint, counts=counts, blockers=blockers,
                can_seed=not blockers and bool(pending), next_row=pending[0] if pending else None,
                rows=outcomes, source_rows=200, source_photos=198), rows, photos, ids


def status(db, actor, settings):
    return inspect(db, actor, settings)[0]


def step(db, actor, settings, body):
    service.authorize(db, actor)
    require_development(settings)
    library.seed_admission_lock(db)
    current, rows, photos, ids = inspect(db, actor, settings)
    if current["fingerprint"] != body.fingerprint:
        service.fail("Library or languages changed. Reconcile setup status before explicitly continuing.", 409)
    if not current["can_seed"]:
        service.fail("Setup is complete or blocked. Reconcile status and review its blockers.", 409)
    if body.number != current["next_row"]:
        service.fail("This step is no longer next. Reconcile setup status; no write was repeated.", 409)
    row = rows[body.number - 1]
    entry = db.scalar(select(StellergoAllergen).where(
        StellergoAllergen.id == row["id"]).execution_options(populate_existing=True).with_for_update())
    # Recheck locked language admission in the ordinary save path, even for a
    # legacy revision-one photo-only resume. Never bypass retired languages.
    locked = list(db.scalars(select(Language).where(
        Language.id.in_([uuid.UUID(v) for v in ids.values()])).order_by(Language.id)
        .execution_options(populate_existing=True).with_for_update()))
    if len(locked) != 3 or any(l.status != "active" or l.deleted_at is not None
                             or l.name != LANGUAGES[next(c for c in ids if ids[c] == str(l.id))]
                             for l in locked):
        service.fail("Source languages changed. Reconcile and resolve Language Master before continuing.", 409)
    if entry is None:
        library.save(db, actor, StellergoAllergenSave(
            id=row["id"], expected_revision=0, name=row["english"],
            texts={uuid.UUID(ids[col]): row[col] for col in LANGUAGES if row[col]}), commit=False)
    elif (entry.revision != 1 or entry.snapshot.get("photos") or entry.snapshot.get("photo")
          or entry.snapshot.get("status", "active") != "active"
          or entry.name != row["english"]
          or entry.snapshot["texts"] != {ids[c]: row[c] for c in ids if row[c]}):
        service.fail("The entry changed. No names, status or photograph was overwritten. Reconcile setup.", 409)
    if body.number < 199:
        data = read_photo(settings, body.number, photos[str(body.number)])
        saved = service.upload(db, actor, row["id"], 1, data,
                               f"source-row-{body.number:03}.jpg", "image/jpeg", settings, commit=False)
        stored, media = service.photo(db, actor, row["id"], uuid.UUID(saved["photo"]["id"]), settings, library=True)
        if sha(stored) != photos[str(body.number)] or media != "image/jpeg":
            service.fail("Protected photograph read-back failed. No setup row was committed.", 503)
    # One names+photo unit commits atomically. If the response disappears, a
    # fresh status read sees the committed stable ID; the old fingerprint fails.
    db.commit()
    return status(db, actor, settings)
