"""Read-only Super Admin Monthly Allergen Demand Report (Immunotherapy orders).

A figure is the number of approved orders containing the row's allergen,
category or territory group; an order counts once per row. Allergen links are
the saved order items; the category is the one saved with the order, otherwise
the current Allergen Category. Territory is the order MR's current saved
assignments. Only aggregates leave this module: no Patient or clinical detail.
"""
import uuid
from datetime import date, timedelta
from time import monotonic

from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError

from app.db.allergen_models import AllergenProduct
from app.db.doctor_models import DoctorDirectory
from app.db.headquarter_models import Headquarter, HeadquarterArea
from app.db.immunotherapy_models import ImmunotherapyItem, ImmunotherapyOrder
from app.db.mr_models import MRDirectory, MRZoneAssignment
from app.db.patient_models import PatientDirectory
from app.db.product_category_models import ProductCategory
from app.db.zone_models import Zone
from app.services import mr_orders
from app.services.capability_policy import is_super_admin
from app.services.directory_inventory import DirectoryCryptoError
from app.services.directory_runtime import crypto_scope
from app.services.expiry_policy import today
from app.services.immunotherapy import ImmError, unseal
from app.services.order_lifecycle import effective_status

APPROVED = frozenset({"In process", "Shipped", "Delivered"})
# "Approved" is the legacy spelling of In process; a "Confirmed" order counts
# only when its saved approval makes it effectively In process.
CANDIDATES = ("Confirmed", "Approved", "In process", "Shipped", "Delivered")
VIEWS = {"allergen": "Allergen", "category": "Category", "territory": "Territory"}
LEVELS = (("zone", "Zone", Zone), ("hq", "HQ", Headquarter), ("area", "Area", HeadquarterArea))
GROUPS = {
    "zone": {"multiple": "Multiple Zones", "unassigned": "Unassigned"},
    "hq": {"multiple": "Multiple HQs", "zone-wide": "Zone-wide", "unassigned": "Unassigned"},
    "area": {"multiple": "Multiple Areas", "zone-wide": "Zone-wide", "hq-wide": "HQ-wide",
             "unassigned": "Unassigned"},
}
SCAN_LIMIT = 20000
LINK_LIMIT = 200000
MONTH_LIMIT = 60
CHUNK = 1000
BUDGET_SECONDS = 45


def fail(message, status=422, code="allergen_demand"):
    raise ImmError(message, status, code)


def read(db, actor, work):
    """Authorize (which also serializes against order writers), read, release."""
    try:
        current = mr_orders.authorize(db, actor, "settlement")
        if not is_super_admin(current):
            fail("Access denied", 403, "access_denied")
        with crypto_scope(db) as keys:
            result = work(keys)
        db.commit()
        return result
    except (SQLAlchemyError, DirectoryCryptoError):
        db.rollback()
        fail("The report could not be read. Retry.", 503, "allergen_demand_unavailable")
    except (ValueError, KeyError, TypeError, AttributeError):
        db.rollback()
        fail("A saved record is unreadable. No partial report was returned.", 409,
             "allergen_demand_unreadable")
    except Exception:
        db.rollback()
        raise


# --- months ------------------------------------------------------------------

def _month_index(value):
    year, month = value.split("-")
    return int(year) * 12 + int(month) - 1


def _month_value(index):
    return f"{index // 12:04d}-{index % 12 + 1:02d}"


def month_range(filters):
    """(months, first day, last day); the last 12 months when not chosen."""
    current = today()
    end = _month_index(filters["month_to"]) if filters.get("month_to") else current.year * 12 + current.month - 1
    start = _month_index(filters["month_from"]) if filters.get("month_from") else end - 11
    if start > end:
        fail("From month must be on or before To month.", 422, "allergen_demand_months")
    if end - start >= MONTH_LIMIT:
        fail(f"Choose at most {MONTH_LIMIT} months.", 422, "allergen_demand_months")
    after = end + 1
    return ([_month_value(i) for i in range(start, after)], date(start // 12, start % 12 + 1, 1),
            date(after // 12, after % 12 + 1, 1) - timedelta(days=1))


# --- reading -----------------------------------------------------------------

def _chunks(values):
    values = list(values)
    for start in range(0, len(values), CHUNK):
        yield values[start:start + CHUNK]


def _names(db, model, identities):
    result = {}
    for part in _chunks({i for i in identities if i}):
        for identity, name in db.execute(select(model.id, model.name).where(model.id.in_(part))):
            result[identity] = name
    return result


def _group(level, values, names, empty):
    """(key, label) of one territory level. Several saved values are never split."""
    if len(values) > 1:
        return "multiple", GROUPS[level]["multiple"]
    if values:
        value = next(iter(values))
        return str(value), names.get(value, "Unavailable")
    return empty, GROUPS[level][empty]


def _territories(db, mr_ids):
    """{MR ID: ((zone key, label), (HQ key, label), (area key, label))}."""
    rows, zones = [], {}
    for part in _chunks(mr_ids):
        rows += db.execute(select(MRDirectory.id, MRDirectory.zoneId, MRDirectory.hq,
                                  MRDirectory.hqIds, MRDirectory.areaIds)
                           .where(MRDirectory.id.in_(part))).all()
        for mr_id, zone_id in db.execute(select(MRZoneAssignment.mr_id, MRZoneAssignment.zone_id)
                                         .where(MRZoneAssignment.mr_id.in_(part))):
            zones.setdefault(mr_id, set()).add(zone_id)
    saved = {}
    for row in rows:
        saved[row.id] = (zones.get(row.id) or ({row.zoneId} if row.zoneId else set()),
                         set(row.hqIds or []) or ({row.hq} if row.hq else set()),
                         set(row.areaIds or []))
    names = [_names(db, model, {i for value in saved.values() for i in value[position]})
             for position, (_, _, model) in enumerate(LEVELS)]
    result = {}
    for mr_id, (zone, hq, area) in saved.items():
        if not zone:
            continue  # No Zone: Unassigned at every level.
        result[mr_id] = (_group("zone", zone, names[0], "unassigned"),
                         _group("hq", hq, names[1], "zone-wide"),
                         _group("area", area, names[2], "hq-wide" if hq else "zone-wide"))
    return result


UNASSIGNED = tuple(("unassigned", GROUPS[level]["unassigned"]) for level, _, _ in LEVELS)


def collect(db, keys, first, last):
    """Every approved order in the period with its links. Never truncates."""
    deadline = monotonic() + BUDGET_SECONDS
    model = ImmunotherapyOrder
    clauses = [model.status.in_(CANDIDATES), model.date >= first, model.date <= last]
    for directory, column in ((MRDirectory, model.mr_id), (DoctorDirectory, model.doctor_id),
                              (PatientDirectory, model.patient_id)):
        clauses.append(~select(directory.id).where(
            directory.id == column, directory.deleted_at.is_not(None)).exists())
    if db.scalar(select(func.count()).select_from(model).where(*clauses)) > SCAN_LIMIT:
        fail(f"This period exceeds the safe limit of {SCAN_LIMIT:,} orders. Narrow the months.",
             422, "allergen_demand_limit")
    orders = {}
    for row in db.execute(select(model.id, model.date, model.mr_id, model.status,
                                 model.snapshot_ciphertext).where(*clauses).limit(SCAN_LIMIT)):
        if monotonic() > deadline:
            fail("The report exceeded its read time. Narrow the months and retry.",
                 503, "allergen_demand_budget")
        saved = unseal(keys, "orders", row.id, row.snapshot_ciphertext)
        if effective_status(row.status, saved) not in APPROVED:
            continue
        categories = {}
        for bottle, group in enumerate(saved.get("groups") or []):
            for item in group["items"]:
                category = (item.get("groupingBasis") or {}).get("categoryId")
                if category:
                    categories[(bottle, uuid.UUID(item["allergenId"]))] = uuid.UUID(category)
        orders[row.id] = dict(month=f"{row.date.year:04d}-{row.date.month:02d}", mr_id=row.mr_id,
                              saved=categories, links=[])
    links = []
    for part in _chunks(orders):
        links += db.execute(select(ImmunotherapyItem.order_id, ImmunotherapyItem.bottle,
                                   ImmunotherapyItem.allergen_id)
                            .where(ImmunotherapyItem.order_id.in_(part))).all()
        if len(links) > LINK_LIMIT:
            fail("This period holds too many order allergen lines. Narrow the months.",
                 422, "allergen_demand_limit")
    products = {}
    for part in _chunks({link.allergen_id for link in links}):
        for row in db.execute(select(AllergenProduct.id, AllergenProduct.name, AllergenProduct.category_id)
                              .where(AllergenProduct.id.in_(part))):
            products[row.id] = row
    for link in links:
        order = orders[link.order_id]
        product = products[link.allergen_id]
        category = order["saved"].get((link.bottle, link.allergen_id)) or product.category_id
        order["links"].append((link.allergen_id, product.name, category))
    categories = _names(db, ProductCategory, {link[2] for o in orders.values() for link in o["links"]})
    territories = _territories(db, {o["mr_id"] for o in orders.values() if o["mr_id"]})
    return [dict(month=o["month"], territory=territories.get(o["mr_id"], UNASSIGNED),
                 links=[(a, name, c, categories.get(c, "Unavailable")) for a, name, c in o["links"]])
            for o in orders.values()]


# --- aggregation -------------------------------------------------------------

def _facets(orders):
    """Filter choices: what approved orders of the period actually contain."""
    allergens, categories, territories = {}, {}, {}
    for order in orders:
        for allergen_id, name, category_id, category in order["links"]:
            allergens[str(allergen_id)] = name
            categories[str(category_id)] = category
        territory = order["territory"]
        territories[tuple(key for key, _ in territory)] = {
            level: dict(value=key, label=label) for (level, _, _), (key, label) in zip(LEVELS, territory)}
    ordered = lambda values: [dict(value=k, label=v) for k, v in
                              sorted(values.items(), key=lambda p: (p[1].casefold(), p[0]))]
    return dict(allergens=ordered(allergens), categories=ordered(categories),
                territories=list(territories.values()))


def aggregate(orders, months, filters, view):
    term = (filters.get("search") or "").strip().casefold()
    category = str(filters.get("category_id") or "")
    allergen = str(filters.get("allergen_id") or "")
    position = {month: index for index, month in enumerate(months)}
    rows, found_allergens, found_categories, matched = {}, set(), set(), 0
    for order in orders:
        if any(filters.get(level) and filters[level] != order["territory"][index][0]
               for index, (level, _, _) in enumerate(LEVELS)):
            continue
        links = [link for link in order["links"]
                 if (not category or str(link[2]) == category)
                 and (not allergen or str(link[0]) == allergen)
                 and (not term or term in link[1].casefold() or term in link[3].casefold())]
        if not links:
            continue
        matched += 1
        found_allergens.update(link[0] for link in links)
        found_categories.update(link[2] for link in links)
        if view == "allergen":
            entries = {str(link[0]): dict(name=link[1]) for link in links}
        elif view == "category":
            entries = {str(link[2]): dict(name=link[3]) for link in links}
        else:
            territory = order["territory"]
            entries = {"/".join(key for key, _ in territory):
                       {level: label for (level, _, _), (_, label) in zip(LEVELS, territory)}}
        for key, facts in entries.items():
            row = rows.setdefault(key, dict(key=key, **facts, counts=[0] * len(months), total=0,
                                            categories=set()))
            row["counts"][position[order["month"]]] += 1
            row["total"] += 1
            if view == "allergen":
                row["categories"].update(link[3] for link in links if str(link[0]) == key)
    for row in rows.values():
        names = row.pop("categories")
        if view == "allergen":
            row["category"] = "; ".join(sorted(names, key=str.casefold))
    labels = ("zone", "hq", "area") if view == "territory" else ("name",)
    items = sorted(rows.values(), key=lambda r: ([r[k].casefold() for k in labels], r["key"]))
    return items, dict(orders=matched, allergens=len(found_allergens), categories=len(found_categories))


def _filter_labels(db, filters):
    """Readable applied filters, including choices with no order in the period."""
    def name(model, value):
        return _names(db, model, {uuid.UUID(str(value))}).get(uuid.UUID(str(value)), "Unavailable")

    result = [("Category", name(ProductCategory, filters["category_id"]) if filters.get("category_id") else "All"),
              ("Allergen", name(AllergenProduct, filters["allergen_id"]) if filters.get("allergen_id") else "All")]
    for level, title, model in LEVELS:
        value = filters.get(level)
        result.append((title, "All" if not value else GROUPS[level].get(value) or name(model, value)))
    result.append(("Search", (filters.get("search") or "").strip() or "—"))
    return result


# --- operations --------------------------------------------------------------

def listing(db, actor, filters, *, view, offset, limit):
    def work(keys):
        months, first, last = month_range(filters)
        orders = collect(db, keys, first, last)
        items, summary = aggregate(orders, months, filters, view)
        return dict(view=view, months=months, items=items[offset:offset + limit], total=len(items),
                    offset=offset, limit=limit, summary=summary, options=_facets(orders))
    return read(db, actor, work)


def export(db, actor, filters, *, view, limit):
    """The whole filtered result, or a clear failure."""
    def work(keys):
        months, first, last = month_range(filters)
        items, summary = aggregate(collect(db, keys, first, last), months, filters, view)
        if not items:
            fail("No rows to export.", 422, "allergen_demand_empty")
        if len(items) > limit:
            fail(f"An export holds at most {limit:,} rows. Narrow the filters.", 422,
                 "allergen_demand_export_limit")
        return dict(view=view, months=months, items=items, summary=summary,
                    filters=_filter_labels(db, filters))
    return read(db, actor, work)
