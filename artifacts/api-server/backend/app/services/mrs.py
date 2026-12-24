"""MR business directory. All mutations preserve User -> MRProfile lock order."""
import secrets
import hashlib
import hmac
import json
from types import SimpleNamespace
import time
import uuid
from contextlib import contextmanager
from datetime import timedelta

from sqlalchemy import delete, false, func, or_, select, text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from app.core.security import hash_password, utcnow
from app.bootstrap import SUPER_ADMIN_EMAIL
from app.db.models import User, MRProfile, AuditEvent
from app.services import account_crypto as account_encryption
from app.db.mr_models import MRDirectory, MRZoneAssignment, AccountIdentifierReservation
from app.db.headquarter_models import Headquarter
from app.db.zone_models import Zone
from app.db.designation_models import Designation
from app.db.staff_models import StaffProfile
from app.repositories.sessions import revoke_user_sessions
from app.schemas.mrs import MRFields
from app.services.auth import revalidate_identity
from app.services import directory_runtime as encrypted
from types import SimpleNamespace


class MRError(Exception):
    def __init__(self, message="MR persistence is unavailable. Preserve your draft and retry later.",
                 status=503, code="mr_unavailable"):
        self.message, self.status, self.code = message, status, code


def transaction(db, work):
    try:
        # No application transaction may run indefinitely waiting for another writer.
        db.execute(text("SET LOCAL lock_timeout = '5s'"))
        db.execute(text("SET LOCAL statement_timeout = '10s'"))
        return work()
    except IntegrityError:
        db.rollback()
        raise MRError("An account identifier, employee code or relationship conflicts with current records. Review before retrying.",
                      409, "mr_conflict") from None
    except SQLAlchemyError:
        db.rollback()
        raise MRError() from None
    except Exception:
        db.rollback()
        raise


def authorize(db, actor, provision=False, lock=True, action=None, protected=False, read_only=False):
    from app.services.master_policy import authorize_master
    current = authorize_master(db, actor, "mr", action or ("add" if provision else None),
                               protected=protected, lock=True, error=MRError)
    encrypted.ready(db)
    from app.services.mr_admin_references import ready as reporting_ready
    reporting_ready(db, allow_predecessor=read_only)
    return current


def audit(db, actor, row, operation):
    db.add(AuditEvent(actor_id=actor.user.id, session_id=actor.session_id,
                      action="mr_directory_" + operation, resource_type="mr", resource_id=row.id,
                      outcome="success", request_id=db.info.get("request_id"), created_at=row.updated_at))


def literal(value):
    return value.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def predicates(query="", status="all", zone_id=None, hq_id=None,
               designation_id=None, reporting_to=None, *, admin_ready=True):
    clauses = [MRDirectory.deleted_at.is_(None)]
    if query.strip():
        raise MRError("Encrypted search requires a bounded authorized scan.", 503)
    if status != "all":
        clauses.append(MRDirectory.status == status)
    if zone_id:
        ids = zone_id if isinstance(zone_id, (list, tuple)) else [zone_id]
        clauses.append(MRDirectory.id.in_(select(MRZoneAssignment.mr_id).where(MRZoneAssignment.zone_id.in_(ids))))
    if hq_id:
        clauses.append(MRDirectory.hq == hq_id)
    if designation_id:
        clauses.append(MRDirectory.designation_id == designation_id)
    if reporting_to:
        kind, parent_id = reporting_to
        if kind == "mr":
            clauses.append(MRDirectory.reportingManagerId == parent_id)
        elif kind == "staff":
            clauses.append(MRDirectory.reportingStaffId == parent_id)
        elif kind == "admin":
            clauses.append(MRDirectory.reportingAdminId == parent_id if admin_ready else false())
        else:
            raise MRError("Use a valid reporting parent filter.", 422, "mr_filter")
    return clauses


PROJECTION_BATCH_SIZE = 500


def zone_members(db, rows, *, with_catalog=False):
    """Optionally load lifecycle labels in the same bounded membership query."""
    result = {row.id: [] for row in rows}
    catalog = {}
    keys = list(result)
    for start in range(0, len(keys), PROJECTION_BATCH_SIZE):
        statement = select(MRZoneAssignment).where(
                MRZoneAssignment.mr_id.in_(keys[start:start + PROJECTION_BATCH_SIZE]))
        statement = statement.order_by(MRZoneAssignment.position)
        if with_catalog:
            for member, key, name, status, deleted_at in db.execute(statement.add_columns(
                    Zone.id, Zone.name, Zone.status, Zone.deleted_at
            ).join(Zone, Zone.id == MRZoneAssignment.zone_id)):
                result[member.mr_id].append(member)
                catalog[key] = SimpleNamespace(id=key, name=name, status=status, deleted_at=deleted_at)
        else:
            for member in db.scalars(statement):
                result[member.mr_id].append(member)
    return (result, catalog) if with_catalog else result


def selected_zones(db, body, existing=None):
    saved = zone_members(db, [existing])[existing.id] if existing is not None else []
    if body.zoneIds is None:
        # Old clients may edit scalar fields, but must never erase extra members.
        ids = [member.zone_id for member in saved]
        if body.zoneId not in ids:
            ids = [body.zoneId, *ids]
    else:
        ids = list(body.zoneIds)
    if not ids:
        ids = [body.zoneId]
    if len(ids) > 10000:
        raise MRError("At most 10,000 zones may be assigned. Existing assignments were not changed.", 422, "mr_assignment")
    primary = (body.zoneId if existing is None else existing.zoneId) if (
        (body.zoneId if existing is None else existing.zoneId) in ids) else ids[0]
    return ids, primary, saved


def write_zones(db, row, ids, saved=()):
    names = {member.zone_id: member.zone_name for member in saved}
    db.execute(delete(MRZoneAssignment).where(MRZoneAssignment.mr_id == row.id))
    db.flush()
    for position, key in enumerate(ids):
        db.add(MRZoneAssignment(mr_id=row.id, zone_id=key, position=position,
                               zone_name=names[key] if key in names else db.get(Zone, key).name))
    db.flush()


def _bulk(db, ids, statement):
    """Load only referenced keys, with a bounded number of bind parameters."""
    keys = list(set(ids) - {None})
    result = {}
    for start in range(0, len(keys), PROJECTION_BATCH_SIZE):
        result.update((row.id, row) for row in db.execute(
            statement(keys[start:start + PROJECTION_BATCH_SIZE])))
    return result


def account_labels(db, ids):
    accounts = _bulk(db, ids, lambda keys: select(
        MRProfile.id, User.id.label("account_id"), User.username_ciphertext, User.username_index
    ).join(User, User.id == MRProfile.user_id).where(MRProfile.id.in_(keys)))
    return {key: account_encryption.read(value.account_id, "username",
                                        value.username_ciphertext, value.username_index)
            for key, value in accounts.items()}


def identity_matcher(db, query, rows):
    labels = account_labels(db, [row.id for row in rows])
    return lambda row: encrypted.match(query, row.name, row.employeeCode, labels.get(row.id, ""))


def projection_context(db, rows, manager_accounts=False):
    """Request-local projections, never cached across authorization boundaries.

    Read scalar public columns only: account hashes, email and staff ciphertext
    are not needed for directory labels. Include tombstoned/inactive references
    so saved assignments retain their exact names and lifecycle warnings.
    """
    account_ids = {row.id for row in rows}
    if manager_accounts:
        account_ids.update(row.reportingManagerId for row in rows if row.reportingManagerId)
    accounts = _bulk(db, account_ids, lambda ids: select(
        MRProfile.id, User.id.label("account_id"), User.username_ciphertext, User.username_index
    ).join(User, User.id == MRProfile.user_id).where(MRProfile.id.in_(ids)))
    accounts = {key: SimpleNamespace(username=account_encryption.read(
        value.account_id, "username", value.username_ciphertext, value.username_index))
        for key, value in accounts.items()}
    headquarters = _bulk(db, (row.hq for row in rows), lambda ids: select(
        Headquarter.id, Headquarter.name, Headquarter.status, Headquarter.deleted_at).where(Headquarter.id.in_(ids)))
    assignments, zones = zone_members(db, rows, with_catalog=True)
    designations = _bulk(db, (row.designation_id for row in rows), lambda ids: select(
        Designation.id, Designation.name, Designation.status, Designation.deleted_at).where(Designation.id.in_(ids)))
    managers = _bulk(db, (row.reportingManagerId for row in rows), lambda ids: select(
        MRDirectory.id, MRDirectory.name_ciphertext, MRDirectory.status, MRDirectory.deleted_at).where(MRDirectory.id.in_(ids)))
    managers = {key: SimpleNamespace(**dict(value._mapping)) for key, value in managers.items()}
    staff_managers = _bulk(db, (row.reportingStaffId for row in rows), lambda ids: select(
        StaffProfile.id, StaffProfile.status, StaffProfile.deleted_at).where(StaffProfile.id.in_(ids)))
    authors = _bulk(db, (key for row in rows for key in (row.created_by, row.updated_by)),
                    lambda ids: select(User.id, User.is_protected_system_admin).where(User.id.in_(ids)))
    from app.services.mr_admin_references import ready as reporting_ready
    admin_parents = (_bulk(db, (row.id for row in rows), lambda ids: select(
        MRDirectory.id, MRDirectory.reportingAdminId).where(MRDirectory.id.in_(ids)))
        if reporting_ready(db, allow_predecessor=True) else
        {row.id: SimpleNamespace(reportingAdminId=None) for row in rows})
    return dict(accounts=accounts, headquarters=headquarters, zones=zones, assignments=assignments, managers=managers, staff_managers=staff_managers, designations=designations,
                admin_parents=admin_parents,
                labels={key: "Super Admin" if user.is_protected_system_admin else "Backend user"
                        for key, user in authors.items()})


def projection(db, row, context=None):
    from app.services.record_updates import record_update
    context = projection_context(db, [row]) if context is None else context
    username = context["accounts"][row.id].username
    hq = context["headquarters"].get(row.hq)
    designation = context["designations"][row.designation_id]
    manager = context["managers"].get(row.reportingManagerId)
    staff_manager = context["staff_managers"].get(row.reportingStaffId)
    admin_parent = context["admin_parents"][row.id].reportingAdminId
    created_by = context["labels"].get(row.created_by, "Backend user")
    updated_by = context["labels"].get(row.updated_by, "Backend user")
    warnings = []
    from app.services import territories
    from app.db.headquarter_models import HeadquarterArea
    if row.coverageScope is None:
        warnings.append("Legacy territory: responsibility has not been reviewed. Missing HQ/Area collections do not authorize broad coverage.")
    members = context["assignments"][row.id]
    assigned = [dict(id=member.zone_id, name=member.zone_name,
                     status=context["zones"][member.zone_id].status,
                     deleted=bool(context["zones"][member.zone_id].deleted_at)) for member in members]
    for title, assignment in (("Headquarter", hq), ("Designation", designation), ("Reporting MR", manager),
                              ("Staff reporting manager", staff_manager),
                              *((f"Zone {member.zone_name}", context["zones"][member.zone_id]) for member in members)):
        if assignment is None:
            continue
        if assignment.deleted_at:
            warnings.append(f"{title} was deleted. The saved reporting link may be retained or explicitly replaced."
                            if title in ("Reporting MR", "Staff reporting manager")
                            else f"{title} was deleted. Explicitly replace it before saving.")
        elif assignment.status == "inactive":
            warnings.append(f"{title} is inactive. You may retain the saved assignment.")
    values = {key: getattr(row, key) for key in MRFields.model_fields if key not in ("userId", "zoneIds", "reportingAdminId")}
    values["reportingAdminId"] = admin_parent
    if row.reportingManagerId and manager is None:
        warnings.append("Reporting MR is unavailable. The saved reference is retained.")
    values["zoneIds"] = [member.zone_id for member in members]
    return dict(**values, userId=username, id=row.id, version=row.version,
                assignedZones=assigned,
                assignedHeadquarters=territories.labels(db, Headquarter, row.hqIds),
                assignedAreas=territories.labels(db, HeadquarterArea, row.areaIds),
                hqName=row.hq_name, zoneName=row.zone_name, designationName=designation.name,
                reportingManagerName=(row.reporting_manager_name or "") if row.reportingManagerId else "", assignmentWarnings=warnings,
                reportingStaffName=row.reporting_staff_name or "",
                reportingAdminName=(row.reporting_manager_name or "") if admin_parent else "",
                createdBy=created_by, updatedBy=updated_by,
                createdAt=row.created_at, updatedAt=row.updated_at, **record_update(db, row, "mr"))


def search_matcher(db, query, rows, context=None):
    context = projection_context(db, rows) if context is None else context
    return lambda row: encrypted.match(query, row.name, row.employeeCode, row.email, row.phone,
                                      row.city, context["designations"][row.designation_id].name,
                                      context["accounts"][row.id].username,
                                      row.hq_name, *(member.zone_name for member in context["assignments"][row.id]),
                                      row.reporting_manager_name, row.reporting_staff_name)


def listing(db, actor, query="", status="all", zone_id=None, hq_id=None, limit=10, offset=0, cursor=None,
            designation_id=None, reporting_to=None):
    def work():
        authorize(db, actor, lock=False, read_only=True)
        from app.services.mr_admin_references import ready as reporting_ready
        admin_ready = reporting_ready(db, allow_predecessor=True)
        total = db.scalar(select(func.count()).select_from(MRDirectory).where(MRDirectory.deleted_at.is_(None)))
        clauses = predicates("", status, zone_id, hq_id, designation_id, reporting_to, admin_ready=admin_ready)
        meta = {}
        if query.strip():
            from app.core.config import get_settings
            selected = zone_id if isinstance(zone_id, (tuple, list)) else ([zone_id] if zone_id else [])
            reporting_key = f"{reporting_to[0]}:{reporting_to[1]}" if reporting_to else ""
            scope = json.dumps([str(actor.user.id), query.strip(), status, sorted(str(key) for key in selected),
                                str(hq_id or ""), str(designation_id or ""), reporting_key, limit],
                               separators=(",", ":"))
            def signature(position):
                return hmac.new(get_settings().signing_key.encode(), (scope + ":" + position).encode(),
                                hashlib.sha256).hexdigest()
            position = None
            if cursor:
                try:
                    position, supplied = cursor.split(".")
                    position = str(uuid.UUID(position))
                    if not hmac.compare_digest(signature(position), supplied):
                        raise ValueError()
                except (ValueError, AttributeError):
                    raise MRError("Search filters changed or continuation is invalid. Restart search.", 409, "mr_search_scope") from None
            rows, meta = encrypted.scan(db, MRDirectory, clauses, None, limit=limit, cursor=position,
                                        prepare=lambda rows: search_matcher(db, query, rows))
            if meta.get("nextCursor"):
                position = meta["nextCursor"]
                meta["nextCursor"] = position + "." + signature(position)
            filtered = None
        else:
            filtered = db.scalar(select(func.count()).select_from(MRDirectory).where(*clauses))
            rows = list(db.scalars(select(MRDirectory).where(*clauses).order_by(
                MRDirectory.created_at.desc(), MRDirectory.id.desc()).limit(limit).offset(offset)))
        context = projection_context(db, rows)
        result = dict(items=[projection(db, row, context) for row in rows], total=total, filtered=filtered, limit=limit, offset=offset, **meta)
        db.commit()
        return result
    return transaction(db, work)


def find(db, record_id, lock=False):
    query = select(MRDirectory).where(MRDirectory.id == record_id, MRDirectory.deleted_at.is_(None)).execution_options(populate_existing=True)
    row = db.scalar(query.with_for_update() if lock else query)
    if not row:
        raise MRError("MR not found or deleted. Review the current directory.", 404, "not_found")
    return row


def detail(db, actor, record_id):
    def work():
        authorize(db, actor, lock=False, read_only=True)
        result = projection(db, find(db, record_id))
        db.commit()
        return result
    return transaction(db, work)


def resolve_account(db, actor, username=None, employee_code=None):
    """Exact authoritative reconciliation after uncertain account-producing writes."""
    def work():
        current = authorize(db, actor, action="add", lock=False)
        identifier = (func.lower(MRDirectory.employeeCode) == employee_code.strip().lower()
                      if employee_code is not None else
                      User.username_index == account_encryption.index(db, username.strip().lower()))
        row = db.scalar(select(MRDirectory).join(MRProfile, MRProfile.id == MRDirectory.id)
                        .join(User, User.id == MRProfile.user_id).where(
                            identifier, MRDirectory.deleted_at.is_(None)))
        if row is None:
            raise MRError("No live MR directory account has this username.", 404, "not_found")
        if (current.staff is not None or employee_code is not None) and not db.scalar(select(AuditEvent.id).where(
                AuditEvent.actor_id == current.user.id, AuditEvent.session_id == current.session_id,
                AuditEvent.resource_id == row.id, AuditEvent.action == "mr_directory_create",
                AuditEvent.outcome == "success").limit(1)):
            raise MRError("No fresh MR created in this session has this username.", 404, "not_found")
        result = projection(db, row)
        db.commit()
        return result
    return transaction(db, work)


def associated_doctors(db, actor, record_id, limit, offset):
    """MR-consuming viewer: bounded labels only, no Doctor directory authority."""
    from app.db.doctor_models import DoctorDirectory
    def work():
        authorize(db, actor, lock=False)
        row = find(db, record_id)
        clauses = [DoctorDirectory.mrId == row.id, DoctorDirectory.deleted_at.is_(None)]
        count = db.scalar(select(func.count()).select_from(DoctorDirectory).where(*clauses))
        rows = db.scalars(select(DoctorDirectory).where(*clauses)
                          .order_by(DoctorDirectory.id).limit(limit).offset(offset))
        from app.db.headquarter_models import HeadquarterArea
        def location_label(model, key):
            target = db.get(model, key) if key else None
            return target.name if target else ""
        result = dict(items=[dict(id=item.id, name=item.name, doctorNumber=item.doctorNumber, registrationNumber=item.registrationNumber,
                                  status=item.status, zoneName=location_label(Zone, item.zoneId),
                                  hqName=location_label(Headquarter, item.hqId), areaName=location_label(HeadquarterArea, item.areaId))
                             for item in rows], total=count, filtered=count, limit=limit, offset=offset)
        db.commit()
        return result
    return transaction(db, work)


def references(db, actor, kind, query, limit, offset, include_saved=None, cursor=None, active_only=False):
    def work():
        current = authorize(db, actor, lock=False)
        if kind == "staff":
            from app.services.master_policy import master_allowed
            if not any(master_allowed(current, "mr", action) for action in ("add", "edit", "import")):
                raise MRError("Access denied", 403, "access_denied")
            from app.services.mr_staff_references import choices
            result = choices(db, query, limit, cursor, include_saved)
            db.commit()
            return result
        model = {"zones": Zone, "headquarters": Headquarter, "managers": MRDirectory, "designations": Designation}[kind]
        if kind == "zones" and active_only:
            # One statement snapshot binds the page, count and catalogue revision.
            snapshot = db.execute(text("""
                WITH eligible AS MATERIALIZED (
                  SELECT id, name, status, version FROM zones
                  WHERE deleted_at IS NULL AND status='active'
                ), page AS (
                  SELECT id, name, status, false AS deleted FROM eligible
                  ORDER BY lower(name), id LIMIT :limit OFFSET :offset
                )
                SELECT (SELECT count(*) FROM eligible) AS total,
                       (SELECT md5(coalesce(string_agg(id::text || ':' || version::text, ',' ORDER BY id), ''))
                        FROM eligible) AS revision,
                       (SELECT coalesce(json_agg(page), '[]'::json) FROM page) AS items
            """), {"limit": limit, "offset": offset}).one()
            result = dict(items=snapshot._mapping["items"], total=snapshot.total, limit=limit, offset=offset,
                          catalogueVersion=snapshot.revision)
            db.commit()
            return result
        # All nondeleted entries paginate explicitly; inactive entries are visible,
        # but the assignment validator permits only new active relationships.
        clauses = [model.deleted_at.is_(None)]
        if active_only:
            clauses.append(model.status == "active")
        meta = {}
        if kind == "managers":
            choices, meta = encrypted.scan(db, model, clauses, None,
                                            limit=limit, cursor=cursor,
                                            prepare=lambda rows: identity_matcher(db, query, rows))
            total = None
        else:
            if query.strip():
                clauses.append(model.name.ilike("%" + literal(query) + "%", escape="\\"))
            total = db.scalar(select(func.count()).select_from(model).where(*clauses))
            choices = list(db.scalars(select(model).where(*clauses).order_by(func.lower(model.name), model.id).limit(limit).offset(offset)))
        saved = db.get(model, include_saved) if include_saved else None
        if saved and all(row.id != saved.id for row in choices):
            choices.append(saved)
        labels = account_labels(db, [row.id for row in choices]) if kind == "managers" else {}
        result = dict(items=[dict(id=row.id, name=row.name, userId=labels.get(row.id), status=row.status, deleted=bool(row.deleted_at))
                             for row in choices], total=total, limit=limit, offset=offset, **meta)
        db.commit()
        return result
    return transaction(db, work)


def reporting_filter_choices(db, actor, query="", limit=100, offset=0, include_saved=None):
    """Saved reporting parents that currently have at least one non-deleted MR."""
    def work():
        authorize(db, actor, lock=False, read_only=True)
        from app.services.mr_admin_references import ready as reporting_ready, saved_label
        admin_ready = reporting_ready(db, allow_predecessor=True)
        entries = []
        with encrypted.crypto_scope(db):
            mr_ids = list(db.scalars(select(MRDirectory.reportingManagerId).distinct().where(
                MRDirectory.deleted_at.is_(None), MRDirectory.reportingManagerId.is_not(None))))
            if mr_ids:
                accounts = account_labels(db, mr_ids)
                for start in range(0, len(mr_ids), PROJECTION_BATCH_SIZE):
                    batch = list(db.scalars(select(MRDirectory).where(
                        MRDirectory.id.in_(mr_ids[start:start + PROJECTION_BATCH_SIZE]))))
                    for row in batch:
                        uid = accounts.get(row.id)
                        item = dict(value=f"mr:{row.id}", kind="mr", id=row.id, name=row.name,
                                    userId=uid, status=row.status, deleted=bool(row.deleted_at))
                        entries.append((item, (row.name, row.employeeCode, uid or "", "mr")))

            if admin_ready:
                admin_ids = list(db.scalars(select(MRDirectory.reportingAdminId).distinct().where(
                    MRDirectory.deleted_at.is_(None), MRDirectory.reportingAdminId.is_not(None))))
                if admin_ids:
                    users = _bulk(db, admin_ids, lambda ids: select(User.id, User.is_active).where(User.id.in_(ids)))
                    for account_id in admin_ids:
                        user = users.get(account_id)
                        label = saved_label(account_id)
                        item = dict(value=f"admin:{account_id}", kind="admin", id=account_id, name=label,
                                    userId=None, status="active" if (user and user.is_active) else "inactive",
                                    deleted=user is None)
                        entries.append((item, (label, "admin", "super admin")))

            staff_ids = list(db.scalars(select(MRDirectory.reportingStaffId).distinct().where(
                MRDirectory.deleted_at.is_(None), MRDirectory.reportingStaffId.is_not(None))))
            if staff_ids:
                from app.services.mr_staff_references import name_crypto
                crypto = name_crypto()
                staff_rows = _bulk(db, staff_ids, lambda ids: select(
                    StaffProfile.id, StaffProfile.name_ciphertext, StaffProfile.status, StaffProfile.deleted_at
                ).where(StaffProfile.id.in_(ids)))
                for staff_id in staff_ids:
                    row = staff_rows.get(staff_id)
                    if not row:
                        continue
                    name = crypto.decrypt(row.id, "name", row.name_ciphertext)
                    item = dict(value=f"staff:{row.id}", kind="staff", id=row.id, name=name,
                                userId=None, status=row.status, deleted=bool(row.deleted_at))
                    entries.append((item, (name, "staff", "saved staff")))

        entries.sort(key=lambda pair: (pair[0]["name"].casefold(), pair[0]["kind"], str(pair[0]["id"])))
        needle = query.strip().casefold()
        if needle:
            matched = [item for item, terms in entries if any(needle in term.casefold() for term in terms if term)]
        else:
            matched = [item for item, _ in entries]
        total = len(matched)
        page = matched[offset:offset + limit]
        if include_saved and all(item["value"] != include_saved for item in page):
            saved = next((item for item, _ in entries if item["value"] == include_saved), None)
            if saved:
                page = [*page, saved]
        db.commit()
        return dict(items=page, total=total, limit=limit, offset=offset, nextCursor=None, partial=False)
    return transaction(db, work)


def username(db, actor):
    def work():
        authorize(db, actor, provision=True, lock=False)
        db.commit()
        # Compatibility endpoint only. A number is assigned on successful
        # creation; opening a form must not allocate or promise a final ID.
        return {"userId": ""}
    return transaction(db, work)


def available_username(db):
    """Final allocations only; never call from preflight or form opening."""
    from app.services.master_numbers import allocate
    for _ in range(8):
        candidate = allocate(db, "mr")
        digest = account_encryption.index(db, candidate)
        if (not db.get(AccountIdentifierReservation, digest) and not db.scalar(
                select(User.id).where(or_(User.username_index == digest, User.email_index == digest)))):
            return candidate
    raise MRError("No available login identifier could be generated. Retry later.", 503, "mr_unavailable")


def generated_add_password():
    groups = ("ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz", "0123456789", "!@#$%^&*_-+?")
    characters = [secrets.choice(group) for group in groups]
    alphabet = "".join(groups)
    characters.extend(secrets.choice(alphabet) for _ in range(15 - len(characters)))
    secrets.SystemRandom().shuffle(characters)
    return "".join(characters)


def graph_lock(db):
    db.execute(text("SELECT pg_advisory_xact_lock(73182452)"))


def validate_assignments(db, body, existing=None, batch=None):
    from app.services.territories import mr_scope
    scope, _, _ = mr_scope(db, body, existing)
    if sum(bool(value) for value in (body.reportingStaffId, body.reportingManagerId, body.reportingAdminId)) > 1:
        raise MRError("Choose one parent type, or leave all parents empty.",
                      422, "mr_assignment")
    ids, _, saved = selected_zones(db, body, existing)
    retained = {member.zone_id for member in saved}
    # Lock all selected zones deterministically through commit, including imports.
    zones = list(db.scalars(select(Zone).where(Zone.id.in_(ids)).order_by(Zone.id)
                           .execution_options(populate_existing=True).with_for_update(read=True)))
    if len(zones) != len(ids) or any(zone.deleted_at for zone in zones):
        raise MRError("An assigned zone is missing or deleted. Explicitly remove or replace it.", 409, "mr_assignment")
    if any(zone.status != "active" and zone.id not in retained for zone in zones):
        raise MRError("New zone assignments must be active.", 409, "mr_assignment")
    target = db.scalar(select(Designation).where(Designation.id == body.designation_id)
                       .execution_options(populate_existing=True).with_for_update(read=True))
    if not target or target.deleted_at:
        raise MRError("Designation is missing or deleted. Explicitly select an active catalogue designation.",
                      409, "mr_assignment")
    if target.status != "active" and (existing is None or existing.designation_id != target.id):
        raise MRError("New designation assignments must be active.", 409, "mr_assignment")
    for field, model, title in (() if scope else (("hq", Headquarter, "Headquarter"),)):
        target = db.get(model, getattr(body, field))
        if not target or target.deleted_at:
            raise MRError(f"{title} is missing or deleted. Set up an active {title.lower()} and explicitly select it.", 409, "mr_assignment")
        if target.status != "active" and (existing is None or getattr(existing, field) != target.id):
            raise MRError(f"New {title.lower()} assignments must be active.", 409, "mr_assignment")
    if body.reportingStaffId:
        retained_staff = existing is not None and getattr(existing, "reportingStaffId", None) == body.reportingStaffId
        if not retained_staff:
            raise MRError("New reporting relationships must select an MR or the protected Admin. An unchanged saved Staff link may be retained.",
                          409, "mr_assignment")
    if body.reportingAdminId:
        from app.services.mr_admin_references import target
        if target(db, body.reportingAdminId, lock=True) is None:
            raise MRError("Select the active protected Admin account, not a Staff or other account.",
                          409, "mr_assignment")
    if body.reportingManagerId:
        retained_manager = existing is not None and existing.reportingManagerId == body.reportingManagerId
        if retained_manager:
            return  # Do not revalidate or rewrite historical reporting facts.
        manager = (batch or {}).get(body.reportingManagerId) or db.get(MRDirectory, body.reportingManagerId)
        if not manager or getattr(manager, "deleted_at", None):
            raise MRError("Reporting manager is missing or deleted. Reassign to a saved server MR.", 409, "mr_assignment")
        if manager.status != "active":
            raise MRError("New reporting managers must be active.", 409, "mr_assignment")
        from app.services.mr_manager_references import validate_new
        validate_new(db, body, manager, same_batch=body.reportingManagerId in (batch or {}))
        seen = {existing.id} if existing is not None else set()
        cursor = body.reportingManagerId
        while cursor:
            if cursor in seen:
                raise MRError("Reporting manager assignments cannot contain cycles.", 409, "mr_manager_cycle")
            seen.add(cursor)
            entry = (batch or {}).get(cursor) or db.get(MRDirectory, cursor)
            if entry is None or getattr(entry, "deleted_at", None):
                raise MRError("Reporting manager chain is unavailable.", 409, "mr_assignment")
            cursor = entry.reportingManagerId


MR_EMAIL_CONFLICT = "This email is already used by an MR or Doctor. Enter a different email."
EMAIL_SCAN_LIMIT = 10000


def email_conflicts(db, candidate):
    """Complete, email-only comparison; never use filtered directory pages.

    Retained/inactive rows and MR account reservations are deliberately included.
    No plaintext contact index or matched identity is added or returned.
    """
    from app.db.doctor_models import DoctorDirectory
    from app.schemas.mrs import normalize_mr_email
    candidate = normalize_mr_email(candidate)
    if not candidate:
        return False
    digest = account_encryption.index(db, candidate)
    if db.scalar(select(User.id).join(MRProfile, MRProfile.user_id == User.id).where(
            or_(User.email_index == digest, User.username_index == digest)).limit(1)):
        return True
    if db.scalar(select(AccountIdentifierReservation.identifier_index).join(
            MRProfile, MRProfile.user_id == AccountIdentifierReservation.user_id).where(
                AccountIdentifierReservation.identifier_index == digest).limit(1)):
        return True
    current = encrypted.ready(db)
    started = time.monotonic()
    for model in (MRDirectory, DoctorDirectory):
        # Bound each read and the total work. Exceeding the bound is an explicit
        # unavailable result, never a partial "available" answer.
        cursor, scanned = None, 0
        while True:
            query = select(model.id, model.email_ciphertext).order_by(model.id).limit(PROJECTION_BATCH_SIZE)
            if cursor is not None:
                query = query.where(model.id > cursor)
            rows = db.execute(query).all()
            for row in rows:
                scanned += 1
                if scanned > EMAIL_SCAN_LIMIT or time.monotonic() - started > 5:
                    raise MRError("Email availability could not be checked completely. Preserve your draft and retry later.",
                                  503, "mr_email_unavailable")
                saved = current.decrypt(model.__tablename__, row.id, "email", row.email_ciphertext)
                if saved.strip().lower() == candidate:
                    return True
            if len(rows) < PROJECTION_BATCH_SIZE:
                break
            cursor = rows[-1].id
    return False


def email_availability(db, actor, candidate):
    def work():
        authorize(db, actor, action="add", lock=False)
        result = {"available": not email_conflicts(db, candidate)}
        db.commit()
        return result
    return transaction(db, work)


def identifiers_available(db, body, exclude_user=None, exclude_record=None):
    # Creation/import only. Editing retains its existing identifier policy and
    # cannot reject an MR's own email or historical Doctor/MR overlap.
    if exclude_record is None and email_conflicts(db, body.email):
        raise MRError(MR_EMAIL_CONFLICT, 409, "mr_email_duplicate")
    values = [value for value in (body.userId, body.email) if value]
    if SUPER_ADMIN_EMAIL in values or body.userId in ("admin", "superadmin", "super-admin", "administrator", "root"):
        raise MRError("This identifier is reserved.", 409, "mr_identifier_reserved")
    digests = [account_encryption.index(db, value) for value in values]
    clauses = [or_(User.username_index.in_(digests), User.email_index.in_(digests))]
    if exclude_user:
        clauses.append(User.id != exclude_user)
    if db.scalar(select(User.id).where(*clauses)):
        raise MRError("Username or email is reserved by another account, including deleted identities.", 409, "mr_identifier_reserved")
    reserved = db.execute(text(
        "SELECT 1 FROM account_identifier_reservations WHERE identifier_index = ANY(:identifiers) "
        "AND (CAST(:owner AS uuid) IS NULL OR user_id <> CAST(:owner AS uuid)) LIMIT 1"
    ), {"identifiers": digests, "owner": str(exclude_user) if exclude_user else None}).first()
    if reserved:
        raise MRError("This identifier belongs to protected account history. Choose another identifier.",
                      409, "mr_identifier_reserved")
    if body.employeeCode:
        query = select(MRDirectory.id).where(func.lower(MRDirectory.employeeCode) == body.employeeCode.lower())
        if exclude_record:
            query = query.where(MRDirectory.id != exclude_record)
        if db.scalar(query):
            raise MRError("Employee code is already reserved. Choose a different code.", 409, "mr_employee_duplicate")


@contextmanager
def hash_slot(db, actor, action="add", protected=False):
    """Two global hashing slots; no User/profile/relationship locks during Argon2."""
    def reserve():
        current = authorize(db, actor, action=action, protected=protected)
        count = db.scalar(select(func.count()).select_from(AuditEvent).where(
            AuditEvent.actor_id == current.user.id, AuditEvent.action == "mr_hash_budget",
            AuditEvent.created_at > utcnow() - timedelta(hours=1)))
        if count >= 10:
            raise MRError("MR credential budget reached. Retry after an hour.", 429, "mr_hash_rate")
        db.add(AuditEvent(actor_id=current.user.id, session_id=current.session_id, action="mr_hash_budget",
                          resource_type="mr", outcome="success", request_id=db.info.get("request_id")))
        db.commit()
    transaction(db, reserve)
    # Dedicated connection holds only a session advisory lease, not a row transaction.
    connection = db.get_bind().engine.connect()
    slot = None
    try:
        for key in (73182453, 73182454):
            if connection.scalar(text("SELECT pg_try_advisory_lock(:key)"), {"key": key}):
                slot = key
                break
        connection.commit()
        if slot is None:
            raise MRError("Credential processing is busy. Retry later.", 429, "mr_hash_busy")
        yield
    finally:
        if slot is not None:
            connection.execute(text("SELECT pg_advisory_unlock(:key)"), {"key": slot})
            connection.commit()
        connection.close()


def prepare_passwords(db, actor, passwords, action="add", protected=False):
    result, start = [], time.monotonic()
    with hash_slot(db, actor, action, protected):
        for supplied in passwords:
            if time.monotonic() - start > 120:
                raise MRError("Credential processing exceeded 120 seconds. Split the file into smaller batches; nothing was imported.",
                              408, "mr_hash_timeout")
            secret = supplied if supplied is not None else (
                generated_add_password() if action == "add" and not protected else secrets.token_urlsafe(32))
            result.append((secret, hash_password(secret)))
    return result


def insert(db, actor, body, prepared, profile_id=None):
    from app.services.master_numbers import reserve_authored
    reserve_authored(db, "mr", body.userId)
    active = body.status == "active"
    user = User(email=body.email or None, username=body.userId, password_hash=prepared[1],
                system_role="mr", is_active=active, identity_version=1, token_version=0,
                password_setup_required=getattr(body, "initialPassword", None) is None)
    db.add(user)
    db.flush()
    profile = MRProfile(id=profile_id or uuid.uuid4(), user_id=user.id, is_active=active)
    db.add(profile)
    db.flush()
    ids, primary, _ = selected_zones(db, body)
    from app.services.territories import mr_scope
    scope, hqs, areas = mr_scope(db, body)
    values = body.model_dump(exclude={"userId", "initialPassword", "expected_version", "zoneIds"})
    values.update(coverageScope=scope, hqIds=hqs, areaIds=areas)
    if scope:
        values["hq"] = hqs[0] if hqs else None
    values["zoneId"] = primary
    now = utcnow()
    row = MRDirectory(id=profile.id, **values, created_by=actor.user.id, updated_by=actor.user.id,
                      created_at=now, updated_at=now, version=1)
    db.add(row)
    db.flush()
    write_zones(db, row, ids)
    audit(db, actor, row, "create")
    return row


def create(db, actor, body):
    if body.coverageScope is None:
        raise MRError("Review one Zone and explicitly choose the MR responsibility scope.", 422, "mr_assignment")
    # Fail fast before expensive hashing, then revalidate all conflicts afterwards.
    def preflight():
        authorize(db, actor, provision=True)
        validate_assignments(db, body)
        # Profile/contact validation only. No final number before insertion.
        identifiers_available(db, body.model_copy(update={"userId": ""}))
        db.commit()
    transaction(db, preflight)
    prepared = prepare_passwords(db, actor, [body.initialPassword])[0]
    def work():
        current = authorize(db, actor, provision=True)
        graph_lock(db)
        validate_assignments(db, body)
        for _ in range(8):
            candidate = body.model_copy(update={"userId": available_username(db)})
            identifiers_available(db, candidate)
            try:
                with db.begin_nested():
                    row = insert(db, current, candidate, prepared)
                break
            except IntegrityError as exc:
                # The database reservation trigger arbitrates concurrent writers.
                # Only identifier collisions may generate a fresh candidate.
                constraint = getattr(getattr(exc.orig, "diag", None), "constraint_name", "")
                if constraint not in ("uq_users_login_namespace", "account_identifier_reservations_pkey", "uq_users_username_index",
                                      "ix_users_username_index"):
                    raise
        else:
            raise MRError("No available login identifier could be reserved. Nothing was created.", 409, "mr_identifier_reserved")
        result = dict(record=projection(db, row), credentials=dict(userId=candidate.userId, password=prepared[0]))
        db.commit()
        return result
    return transaction(db, work)


def mutate(db, actor, record_id, body, operation):
    if operation == "reset":
        def preflight():
            authorize(db, actor, protected=True)
            row = find(db, record_id)
            if row.version != body.expected_version:
                raise MRError("MR changed. Review before resetting.", 409, "mr_stale")
            db.commit()
        transaction(db, preflight)
    prepared = prepare_passwords(db, actor, [None], protected=True)[0] if operation == "reset" else None
    def work():
        current = authorize(db, actor, action="delete" if operation == "delete" else "edit",
                            protected=operation == "reset")
        graph_lock(db)
        snapshot = find(db, record_id)
        profile = db.get(MRProfile, snapshot.id)
        user = db.scalar(select(User).where(User.id == profile.user_id).execution_options(populate_existing=True).with_for_update())
        profile = db.scalar(select(MRProfile).where(MRProfile.id == snapshot.id).execution_options(populate_existing=True).with_for_update())
        row = find(db, record_id, lock=True)
        if row.version != body.expected_version:
            raise MRError("MR changed. Your draft was not saved. Review the latest version before retrying.", 409, "mr_stale")
        revoke = False
        was_active = bool(user.is_active)
        now = utcnow()
        if operation == "edit":
            # Older full-edit clients do not know the additive Staff field.
            # Unknown additive fields mean retain, never silently clear. A
            # conflicting old-client replacement is rejected by validation.
            edit_body = body.model_copy(update={
                field: getattr(row, field) for field in ("reportingStaffId", "reportingAdminId")
                if field not in body.model_fields_set})
            import re
            if re.fullmatch(r"MR-[0-9]{3,}", user.username or "", re.IGNORECASE):
                if edit_body.userId.lower() != user.username.lower():
                    raise MRError("Generated MR User IDs cannot be changed.", 409, "mr_number_immutable")
                # Retain exact historical casing as well as the reservation.
                edit_body = edit_body.model_copy(update={"userId": user.username})
            previous = {field: getattr(row, field) for field in ("hq", "zoneId", "reportingManagerId", "reportingStaffId", "reportingAdminId")}
            from app.services.territories import mr_scope
            scope, hqs, areas = mr_scope(db, edit_body, row)
            if row.coverageScope is None and scope is None:
                old_ids = [member.zone_id for member in zone_members(db, [row])[row.id]]
                if edit_body.zoneId != row.zoneId or (edit_body.zoneIds is not None and edit_body.zoneIds != old_ids) or edit_body.hq != row.hq:
                    raise MRError("Explicitly review and adopt territory responsibility before changing legacy Zone/HQ assignments.", 409, "mr_assignment")
            validate_assignments(db, edit_body, row)
            ids, primary, saved = selected_zones(db, edit_body, row)
            identifiers_available(db, edit_body, user.id, row.id)
            revoke = user.username != edit_body.userId or (user.email or "") != edit_body.email or row.status != edit_body.status
            for key, value in edit_body.model_dump(exclude={"expected_version", "userId", "zoneIds", "zoneId", "coverageScope", "hqIds", "areaIds"}).items():
                setattr(row, key, value)
            row.coverageScope, row.hqIds, row.areaIds = scope, hqs, areas
            if scope:
                row.hq = hqs[0] if hqs else None
            row.zoneId = primary
            from app.services.reference_snapshots import capture_mr
            capture_mr(db, row, previous)
            if primary in {member.zone_id for member in saved}:
                row.zone_name = next(member.zone_name for member in saved if member.zone_id == primary)
            from app.services.master_numbers import reserve_authored
            reserve_authored(db, "mr", edit_body.userId)
            user.username, user.email = edit_body.userId, edit_body.email or None
            write_zones(db, row, ids, saved)
        elif operation == "status":
            revoke = row.status != body.status
            row.status = body.status
        elif operation == "contact":
            raise MRError("Contact rules are fixed. Enter either a phone number or an email address in Edit MR.",
                          422, "mr_contact_fixed")
        elif operation == "delete":
            if db.scalar(select(MRDirectory.id).where(MRDirectory.reportingManagerId == row.id, MRDirectory.deleted_at.is_(None))):
                raise MRError("Another live MR uses this reporting manager. Reassign those MRs before deletion.", 409, "mr_manager_in_use")
            row.deleted_at, row.deleted_by = now, current.user.id
            row.status = "inactive"
            revoke = True
        elif operation == "reset":
            user.password_hash = prepared[1]
            user.password_setup_required = False
            revoke = True
        else:
            raise MRError("Unsupported operation", 422, "invalid_request")
        user.is_active = profile.is_active = row.status == "active" and row.deleted_at is None
        if revoke:
            user.token_version += 1
            user.identity_version += 1
            revoke_user_sessions(db, user.id, "password_change" if operation == "reset" else "identity_change",
                                 db.info.get("request_id"))
        row.version += 1
        row.updated_at, row.updated_by = now, current.user.id
        audit(db, current, row, operation)
        db.flush()
        from app.services import notification_events
        if operation == "reset":
            notification_events.account(db, user.id, "password_changed", f"password:{user.token_version}")
        if was_active and not user.is_active:
            notification_events.account(db, user.id, "account_disabled", f"disabled:{row.version}")
        result = projection(db, row)
        if prepared:
            result = dict(record=result, credentials=dict(userId=user.username, password=prepared[0]))
        db.commit()
        return result
    return transaction(db, work)
