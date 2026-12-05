"""Human-readable MR entry layout; backup serialization stays in mr_transfer."""
from sqlalchemy import func, select
from app.db.zone_models import Zone
from app.db.headquarter_models import Headquarter, HeadquarterArea
from app.services.mrs import MRError


def fail(message):
    raise MRError(message, 422, "mr_assignment")


def named(db, model, value, title, *parents):
    if not value or len(value) > 200 or any(ord(c) < 32 for c in value):
        fail(f"{title}: enter one saved name, up to 200 characters.")
    choices = list(db.scalars(select(model).where(
        func.lower(model.name) == value.lower(), model.deleted_at.is_(None),
        *parents).limit(2).execution_options(populate_existing=True).with_for_update(read=True)))
    if len(choices) != 1:
        fail(f"{title}: name is missing or ambiguous within the selected parent. Use one unique saved name.")
    if choices[0].status != "active":
        fail(f"{title}: select an active saved name.")
    return choices[0]


def resolve(db, values):
    zone = named(db, Zone, values["zoneId"], "Zone")
    hq = named(db, Headquarter, values["hq"], "HQ", Headquarter.zone_id == zone.id) if values["hq"] else None
    text = values.pop("entryAreas")
    if text and not hq:
        fail("Areas: select HQ first; Areas must belong to that HQ.")
    areas = []
    if text:
        terms = [part.strip().lower() for part in text.split(";")]
        if len(terms) > 200 or any(not term or len(term) > 200 or any(ord(c) < 32 for c in term) for term in terms):
            fail("Areas: use up to 200 names or business codes separated by semicolons, with no empty choices.")
        # A HQ supports at most 200 live Areas. Never load another HQ's labels.
        choices = list(db.scalars(select(HeadquarterArea).where(
            HeadquarterArea.headquarter_id == hq.id, HeadquarterArea.deleted_at.is_(None)
        ).limit(201).execution_options(populate_existing=True).with_for_update(read=True)))
        if len(choices) > 200:
            fail("Areas: the saved HQ exceeds the supported Area limit; review its catalogue.")
        # Never reinterpret a separator-bearing name as several other Areas.
        for choice in choices:
            for label in (choice.name, choice.code):
                segments = [part.strip().lower() for part in label.split(";")]
                if len(segments) > 1 and any(
                    terms[start:start + len(segments)] == segments
                    for start in range(len(terms) - len(segments) + 1)
                ):
                    fail("Areas: a matching saved label contains a semicolon. Use its unambiguous business code instead.")
        for term in terms:
            matches = {choice.id for choice in choices if term in (choice.name.lower(), choice.code.lower())}
            if len(matches) != 1:
                fail("Areas: each name or business code must match one saved Area in HQ; a choice is missing or ambiguous.")
            key = next(iter(matches))
            if key in areas:
                fail("Areas: duplicate choices are not allowed, including a name and code for the same Area.")
            areas.append(key)
    values.update(zoneId=zone.id, zoneIds=[zone.id], hq=hq.id if hq else None,
                  hqIds=[hq.id] if hq else [], areaIds=areas,
                  coverageScope="area" if areas else "hq" if hq else "zone")
