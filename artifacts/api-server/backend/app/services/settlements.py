"""Authenticated, append-only INR settlements over saved order facts."""
import uuid
from collections import defaultdict
from datetime import datetime
from decimal import Decimal, InvalidOperation
from zoneinfo import ZoneInfo
from sqlalchemy import func, or_, select, text
from sqlalchemy.exc import SQLAlchemyError
from app.core.security import utcnow
from app.db.models import AuditEvent
from app.db.settlement_models import SettlementBatch as Batch, SettlementEntry as Entry, SettlementRejection as Rejection
from app.services import mr_orders
from app.services.shipments import SOURCES
from app.services.immunotherapy import ImmError, encode
from app.services.directory_runtime import crypto_scope
from app.services.settlement_crypto import seal, unseal

# A separate financial lock serializes reads, reconciliation and posting; source
# row locks additionally coordinate with the existing order/lifecycle writers.
from app.services.order_eligibility import LOCK
SCAN_LIMIT = 20000
HISTORY_LIMIT = 50000
ZERO = Decimal("0.00")
PAYABLE_STAGES = ("In process", "Approved", "Shipped", "Delivered", "Returned")


class RejectedSettlement:
    def __init__(self, failure):
        self.error = ImmError(failure["message"], failure["status"], failure["code"])
        self.error.settlement_terminal = True


def fail(message, status=409, code="settlement_conflict"):
    raise ImmError(message, status, code)


def transaction(db, actor, work, *, posting=False, resource="settlement", action=None):
    try:
        current = mr_orders.authorize(db, actor, resource, action)
        if posting and current.role != "mr":
            fail("Only authenticated MRs may record settlements. Admin is read-only.", 403, "access_denied")
        db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": LOCK})
        with crypto_scope(db) as keys:
            result = work(current, keys)
        db.commit()
        return result
    except SQLAlchemyError:
        db.rollback()
        fail("Settlements could not be confirmed. Retry the exact same submission; do not enter it again.",
             503, "settlements_unavailable")
    except Exception:
        db.rollback()
        raise


def exact(value):
    """Authenticate saved monetary facts, never silently round corrupt history."""
    try:
        amount = Decimal(str(value))
        if not amount.is_finite() or amount < 0 or amount > Decimal("999999999999.99") or amount != amount.quantize(Decimal(".01")):
            raise ValueError()
        return amount
    except (InvalidOperation, ValueError, TypeError):
        fail("A saved financial value is unreadable. No estimated total or balance is available.",
             503, "settlement_saved_value")


def fmt(value):
    return format(value, ".2f")


def saved_total(kind, saved):
    from app.services.free_kits import is_free
    if kind == "Kit" and is_free(saved):
        return None  # No payable amount; never a fabricated zero-price invoice.
    if kind in {"SPT", "Lupin"} and saved.get("pricingState") == "Pending pricing" and saved.get("total") is not None:
        fail("Pending-pricing evidence conflicts with the saved total.", 503, "settlement_saved_value")
    if kind == "IT":
        from app.services.immunotherapy_financials import payable_decimal
        try:
            amount = payable_decimal(saved)
        except (ValueError, TypeError, ArithmeticError):
            fail("The saved Immunotherapy total is unreadable.", 503, "settlement_saved_value")
        return None if amount is None else exact(amount)
    price = (saved.get("pricing") or {}).get("total") if kind == "Kit" else saved.get("total")
    return None if price is None else exact(price)


def person(value, *, mask_contacts=False):
    if not isinstance(value, dict):
        return None
    # Saved facts only; MR Doctor/Patient contact masking is enforced here,
    # not merely in the browser. The MR's own saved contact remains readable.
    result = {field: str(value[field]) if value.get(field) is not None else None
              for field in ("id", "name", "code", "qualification")}
    result["code"] = result["code"] or value.get("doctorNumber") or value.get("employeeCode")
    result["phone"] = str(value["phone"]) if value.get("phone") and not mask_contacts else None
    result["email"] = str(value["email"]) if value.get("email") and not mask_contacts else None
    result["contactsMasked"] = mask_contacts
    return result


def people(saved, *, mask_contacts=False):
    items = ([saved["patient"]] if isinstance(saved.get("patient"), dict) else [])
    items += saved.get("patients") if isinstance(saved.get("patients"), list) else []
    result, seen = [], set()
    for item in items:
        value = person(item, mask_contacts=mask_contacts)
        if value is not None:
            key = value["id"] or encode(value)
            if key not in seen:
                seen.add(key)
                result.append(value)
    return result


def history(db, keys, candidates, *, require_complete=False, expected_mr_id=None):
    """One financial row per source order, never multiplied by patient joins."""
    class FinancialHistory(defaultdict):
        pass
    from app.services import credit_notes
    output = FinancialHistory(list)
    output.credits = credit_notes.history(db, keys, candidates)
    count = 0
    for kind, identities in candidates.items():
        if not identities:
            continue
        conditions = [Entry.kind == kind, Entry.order_id.in_(identities)]
        expected = db.scalar(select(func.count()).select_from(Entry).where(*conditions))
        count += expected
        if count > HISTORY_LIMIT:
            fail("Payment history exceeds the safe search size. Narrow the order dates or order type.",
                 422, "settlement_history_limit")
        rows = db.execute(select(
            Entry.id, Entry.batch_id, Entry.order_id, Entry.verified_at, Entry.verified_by,
            Entry.payload_ciphertext, Batch.mr_id, Batch.date, Batch.created_at, Batch.actor_id,
            Batch.payload_ciphertext.label("batch_ciphertext"))
            .join(Batch, Batch.id == Entry.batch_id)
            .where(*conditions).order_by(Batch.date, Batch.created_at, Entry.id)
            .limit(HISTORY_LIMIT + 1))
        seen, allocations = set(), set()
        # One batch covers many entries; open it once, for this call only.
        batches = {}
        for entry in rows:
            receipt = unseal(keys, "entries", entry.id, entry.payload_ciphertext)
            data = batches.get(entry.batch_id)
            if data is None:
                data = batches[entry.batch_id] = unseal(
                    keys, "batches", entry.batch_id, entry.batch_ciphertext)
            amount = exact(receipt["amount"])
            if amount <= 0:
                fail("A saved transaction is unreadable.", 503, "settlement_saved_value")
            if require_complete:
                # Dashboard cash must not become zero/partial after a missing
                # join, repeated allocation or inconsistent verification pair.
                # Keep this stricter read local to reporting; posting, verifying
                # and the other settlement projections retain their contracts.
                allocation = (entry.batch_id, kind, entry.order_id)
                if (entry.id in seen or allocation in allocations
                        or len(seen) >= expected
                        or (expected_mr_id is not None and entry.mr_id != expected_mr_id)
                        or (entry.verified_at is None) != (entry.verified_by is None)):
                    fail("Payment history is incomplete or inconsistent.",
                         503, "settlement_history_incomplete")
                result = data["result"]
                matches = [item for item in result["entries"]
                           if item["kind"] == kind and item["id"] == str(entry.order_id)]
                if (result["id"] != str(entry.batch_id) or result["date"] != entry.date.isoformat()
                        or len(matches) != 1 or exact(matches[0]["amount"]) != amount):
                    fail("Committed payment evidence is inconsistent.",
                         503, "settlement_history_incomplete")
                seen.add(entry.id)
                allocations.add(allocation)
            output[(kind, entry.order_id)].append(dict(
                id=str(entry.id), batchId=str(entry.batch_id), date=entry.date.isoformat(),
                mode=data["result"]["mode"], amount=fmt(amount),
                verification="Verified" if entry.verified_at and entry.verified_by else "Not verified",
                createdAt=entry.created_at.isoformat(), actorId=str(entry.actor_id),
                reference=data["result"].get("reference"),
                verifiedAt=entry.verified_at.isoformat() if entry.verified_at else None,
                verifiedBy=str(entry.verified_by) if entry.verified_by else None))
        if require_complete and len(seen) != expected:
            fail("Payment history is incomplete. No partial cash total is available.",
                 503, "settlement_history_incomplete")
    return output


def payment_position(total, paid, credited=ZERO):
    """Recorded allocations count independently of verification and legacy flags."""
    if (total is None and (paid or credited)) or (total is not None and paid + credited > total):
        fail("Recorded payments and active credits conflict with the saved total. Ask an administrator to investigate.",
             503, "settlement_inconsistent_balance")
    return ("Unavailable" if total is None else "Paid" if paid + credited == total
            else "Part paid" if paid + credited > ZERO else "Unpaid")


def credited(receipts, kind, identity):
    from app.services.credit_notes import active_total
    return active_total(receipts.credits[(kind, identity)])


def position(kind, row, saved, receipts, credits):
    """Exact total, cash, credit and payment status of one saved order."""
    from app.services.credit_notes import active_total
    total = saved_total(kind, saved)
    paid = sum((exact(item["amount"]) for item in receipts), ZERO)
    credit = active_total(credits)
    payment_status = payment_position(total, paid, credit)
    from app.services.order_financial_review import pending_pricing
    if total is None and not paid and pending_pricing(kind, saved, row.status):
        payment_status = "Pending pricing"
    cancelled = row.status == "Cancelled"
    if cancelled:
        if not saved.get("cancellation", {}).get("financialClearance") or paid or credit:
            fail("Cancelled order has unresolved financial evidence. No zero exposure can be inferred.",
                 409, "settlement_cancellation_evidence")
        payment_status = "Cancelled"
    return total, paid, credit, payment_status


def payable(row, total, paid, credit):
    return row.status in PAYABLE_STAGES and total is not None and total > paid + credit


def projection(kind, row, saved, receipts, *, credits, mr_scope=False):
    from app.services.credit_notes import saved_invoice
    total, paid, credit, payment_status = position(kind, row, saved, receipts, credits)
    cancelled = row.status == "Cancelled"
    verification = ("No transactions" if not receipts else
                    "Verified" if all(t["verification"] == "Verified" for t in receipts) else "Not verified")
    return dict(key=f"{kind}:{row.id}", kind=kind, id=str(row.id), number=row.number,
                date=row.date.isoformat(), version=row.version,
                status="In process" if row.status == "Approved" else row.status,
                payable=payable(row, total, paid, credit),
                paymentStatus=payment_status,
                doctor=person(saved.get("doctor"), mask_contacts=mr_scope),
                mr=person(saved.get("mr")), patients=people(saved, mask_contacts=mr_scope),
                total=fmt(total) if total is not None else None, paid=fmt(paid),
                credited=fmt(credit), invoiceReference=saved_invoice(kind, row, saved),
                credits=[{**item, "doctor": person(item["doctor"], mask_contacts=mr_scope),
                          "canRevert": not cancelled and not mr_scope and item["status"] == "Active"
                          and total is not None and total > paid + credit} for item in credits],
                balance=fmt(ZERO) if cancelled else fmt(total - paid - credit) if total is not None else None,
                verification=verification, transactions=receipts)


def candidate_orders(db, *, kind="All", order_from=None, order_to=None, all_saved=False,
                      payable_only=False, order_status="All", cash_only=True,
                      narrow=None, ciphertext=True):
    """Authorized candidates as (kind, source, plain-column row).

    The scan limit counts the unnarrowed scope; `narrow(kind, model)` only
    reduces what is read, using saved plain columns.
    """
    candidates, scanned = [], 0
    for label, source in SOURCES.items():
        if cash_only and label == "Lupin":
            continue
        if kind != "All" and label != kind:
            continue
        model = source.Order
        # Approved is the legacy persisted spelling of the same approved stage.
        clauses = [model.status.notin_(("Draft", "Cancelled")), *mr_orders.scope(db, model)]
        if label == "Kit":
            from app.services.free_kits import chargeable_clause
            clauses.append(chargeable_clause(model))
        if payable_only:
            clauses.append(model.status.in_(PAYABLE_STAGES))
        elif not all_saved and order_status == "All":
            clauses.append(model.status.in_(["In process", "Approved"]))
        if order_status != "All":
            clauses.append(model.status.in_(["In process", "Approved"]) if order_status in ("In process", "Approved")
                           else model.status == order_status)
        if order_from:
            clauses.append(model.date >= order_from)
        if order_to:
            clauses.append(model.date <= order_to)
        scanned += db.scalar(select(func.count()).select_from(model).where(*clauses))
        if scanned > SCAN_LIMIT:
            fail("Settlement search exceeds 20,000 candidate orders. Narrow the order dates or type.",
                 422, "settlement_scan_limit")
        columns = [model.id, model.number, model.date, model.status, model.version,
                   model.doctor_id, model.mr_id]
        if hasattr(model, "patient_id"):
            columns.append(model.patient_id)
        if ciphertext:
            columns.append(model.snapshot_ciphertext)
        if narrow:
            clauses.extend(narrow(label, model))
        rows = list(db.execute(select(*columns).where(*clauses)
                              .order_by(model.date.desc(), model.id.desc()).limit(SCAN_LIMIT + 1)))
        if len(candidates) + len(rows) > SCAN_LIMIT:
            fail("Settlement search grew beyond 20,000 orders. Narrow the order dates or type.",
                 422, "settlement_scan_limit")
        candidates.extend((label, source, row) for row in rows)
    return candidates


def patient_members(label):
    """Membership table and patient columns for multi-patient order kinds."""
    if label == "SPT":
        from app.db.spt_models import SptMembership as Member
        return Member, (Member.master_patient_id, Member.spt_patient_id)
    from app.db.lupin_models import LupinPatient as Member
    return Member, (Member.patient_id,)


def narrowing(*, doctor_id, mr_id, patient_id, verification, payment_from, payment_to):
    """Listing filters that saved plain columns answer exactly, without decryption."""
    def clauses(label, model):
        output = []
        if doctor_id:
            output.append(model.doctor_id == doctor_id)
        if mr_id:
            output.append(model.mr_id == mr_id)
        if patient_id:
            if hasattr(model, "patient_id"):
                output.append(model.patient_id == patient_id)
            else:
                member, columns = patient_members(label)
                output.append(select(member.order_id).where(
                    member.order_id == model.id, or_(*(c == patient_id for c in columns))).exists())
        linked = (Entry.kind == label, Entry.order_id == model.id)
        receipt = select(Entry.id).where(*linked)
        unverified = receipt.where(or_(Entry.verified_at.is_(None), Entry.verified_by.is_(None))).exists()
        if verification == "No transactions":
            output.append(~receipt.exists())
        elif verification == "Verified":
            output.extend((receipt.exists(), ~unverified))
        elif verification == "Not verified":
            output.append(unverified)
        if payment_from or payment_to:
            # One receipt must satisfy both bounds; its date is the batch date.
            dated = receipt.join(Batch, Batch.id == Entry.batch_id)
            if payment_from:
                dated = dated.where(Batch.date >= payment_from)
            if payment_to:
                dated = dated.where(Batch.date <= payment_to)
            output.append(dated.exists())
        return output
    return clauses


def matches_search(label, row, saved, query):
    """Search only authorized, projected facts; never hidden contacts,
    encrypted operational identifiers or internal UUIDs."""
    searchable = [row.number, row.date.isoformat(),
                  "In process" if row.status == "Approved" else row.status, label]
    for value in [person(saved.get("doctor")), person(saved.get("mr")), *people(saved)]:
        if value:
            searchable.extend(str(value.get(field) or "") for field in
                              ("name", "code", "qualification"))
    return query in " ".join(searchable).casefold()


def listing(db, actor, *, kind="All", order_from=None, order_to=None,
            payment_from=None, payment_to=None, doctor_id=None, mr_id=None, patient_id=None,
            verification="All", search="", order_status="All", payment_status="All",
            payable_only=False, offset=0, limit=25, credit_candidates=False):
    for label, start, end in (("Order", order_from, order_to), ("Payment", payment_from, payment_to)):
        if start and end and start > end:
            fail(f"{label}-date From must be on or before To.", 422, "settlement_dates")
    # Create Credit alone never lists orders that cannot take a credit.
    payable_only = payable_only or credit_candidates

    def work(current, keys):
        if credit_candidates:
            from app.services.credit_notes import protect
            protect(current, "create")
            if kind == "All":
                fail("Choose one order type to find orders for a noncash credit.", 422, "invalid_request")
        if current.role == "mr" and mr_id and mr_id != current.mr.id:
            fail("The MR filter is fixed to your signed-in identity.", 403, "access_denied")
        from app.services.free_kits import is_free
        query = search.strip().casefold()
        # Only these filters need facts inside the encrypted order.
        needs_position = payable_only or payment_status != "All"

        def read(narrowed_by_content):
            return candidate_orders(
                db, kind=kind, order_from=order_from, order_to=order_to, all_saved=True,
                payable_only=payable_only, order_status=order_status,
                cash_only=not credit_candidates, ciphertext=narrowed_by_content,
                narrow=narrowing(doctor_id=doctor_id, mr_id=mr_id, patient_id=patient_id,
                                 verification=verification, payment_from=payment_from,
                                 payment_to=payment_to))

        def receipts_for(chosen):
            scoped = defaultdict(list)
            for label, _, row, *_ in chosen:
                scoped[label].append(row.id)
            return history(db, keys, scoped)

        def newest(item):
            label, _, row, *_ = item
            return row.date, label, str(row.id)

        def opened(label, source, row):
            return source.unseal(keys, "orders", row.id, row.snapshot_ciphertext)

        def records(page, receipts):
            return [projection(label, row, saved, receipts[(label, row.id)],
                               credits=receipts.credits[(label, row.id)], mr_scope=current.role == "mr")
                    for label, _, row, saved in page]

        if not query and not needs_position:
            # Plain columns settle filtering, count and order: open one page only.
            candidates = sorted(read(False), key=newest, reverse=True)
            chosen = candidates[offset:offset + limit]
            ciphertexts = {}
            for kind_label, source in SOURCES.items():
                identities = [row.id for label, _, row in chosen if label == kind_label]
                if identities:
                    model = source.Order
                    ciphertexts.update(db.execute(select(model.id, model.snapshot_ciphertext)
                                                  .where(model.id.in_(identities))).all())
            page = [(label, source, row, source.unseal(keys, "orders", row.id, ciphertexts[row.id]))
                    for label, source, row in chosen]
            # A Free kit missing its quota row would distort the count; scan instead.
            if not any(label == "Kit" and is_free(saved) for label, _, _, saved in page):
                return dict(items=records(page, receipts_for(page)), total=len(candidates),
                            offset=offset, limit=limit)
        candidates = read(True)
        receipts = receipts_for(candidates) if needs_position else None
        matched = []
        for label, source, row in candidates:
            saved = opened(label, source, row)
            if label == "Kit" and is_free(saved):
                continue
            if needs_position:
                total, paid, credit, state = position(
                    label, row, saved, receipts[(label, row.id)], receipts.credits[(label, row.id)])
                if payable_only and not payable(row, total, paid, credit):
                    continue
                if payment_status != "All" and state != payment_status:
                    continue
            if query and not matches_search(label, row, saved, query):
                continue
            matched.append((label, source, row, saved))
        matched.sort(key=newest, reverse=True)
        page = matched[offset:offset + limit]
        return dict(items=records(page, receipts_for(page) if receipts is None else receipts), total=len(matched),
                    offset=offset, limit=limit)
    return transaction(db, actor, work, resource="credit_note" if credit_candidates else "settlement",
                       action="create" if credit_candidates else None)


def references(db, actor, kind, *, search="", offset=0, limit=25):
    def work(current, keys):
        # No independent directory traversal: selectors are saved associations
        # of non-draft orders in precisely the caller's authorized scope.
        found = {}
        # Shared with the protected credit-note MR filter. Saved reference
        # labels do not make Lupin a cash candidate or authorize a posting.
        candidates = candidate_orders(db, all_saved=True, cash_only=False)
        # Saved identities also held in plain columns: an order can add an
        # option only while one of them is still unlisted.
        members = defaultdict(set)
        if kind == "patients":
            for label in ("Lupin", "SPT"):
                identities = [row.id for item, _, row in candidates if item == label]
                if identities:
                    member, columns = patient_members(label)
                    for order_id, *values in db.execute(select(member.order_id, *columns)
                                                        .where(member.order_id.in_(identities))):
                        members[order_id].update(str(v) for v in values if v)
        for label, source, row in candidates:
            if kind == "patients":
                patient = getattr(row, "patient_id", None)
                plain = members[row.id] | ({str(patient)} if patient else set())
            else:
                identity = row.doctor_id if kind == "doctors" else row.mr_id
                plain = {str(identity)} if identity else set()
            if plain <= found.keys():
                continue
            saved = source.unseal(keys, "orders", row.id, row.snapshot_ciphertext)
            values = people(saved) if kind == "patients" else [person(saved.get("doctor" if kind == "doctors" else "mr"))]
            for value in values:
                if not value or not value["id"]:
                    continue
                if kind == "mrs" and current.role == "mr" and value["id"] != str(current.mr.id):
                    continue
                name = value["name"] or "Saved name unavailable"
                if search.casefold().strip() not in f"{name} {value.get('code') or ''}".casefold():
                    continue
                found.setdefault(value["id"], dict(id=value["id"], name=name))
        values = sorted(found.values(), key=lambda p: (p["name"].casefold(), p["id"]))
        return dict(items=values[offset:offset + limit], total=len(values), offset=offset, limit=limit)
    return transaction(db, actor, work, resource=("settlement", "credit_note"))


def owned_order(db, kind, identity, *, lock=False):
    source = SOURCES[kind]
    query = select(source.Order).where(source.Order.id == identity, *mr_orders.scope(db, source.Order))
    row = db.scalar(query.with_for_update() if lock else query)
    if row is None:
        fail("This saved order is unavailable in your current authorized scope.", 404, "settlement_not_found")
    return source, row


def replay(db, current, keys, batch):
    if current.role != "mr" or batch.actor_id != current.user.id or batch.mr_id != current.mr.id:
        fail("This submission is unavailable for your current identity.", 403, "access_denied")
    data = unseal(keys, "batches", batch.id, batch.payload_ciphertext)
    # An actor ID or old MR assignment alone cannot unlock a historical reply.
    for entry in data["result"]["entries"]:
        owned_order(db, entry["kind"], uuid.UUID(entry["id"]))
    return data


def reconcile(db, actor, key):
    def work(current, keys):
        batch = db.get(Batch, key)
        data = replay(db, current, keys, batch) if batch else None
        rejected = db.get(Rejection, key) if not batch else None
        if rejected:
            failure = rejected_data(current, keys, rejected)["failure"]
            return dict(status="rejected", batch=None,
                        rejection=dict(message=failure["message"], code=failure["code"]))
        # Absence is not cancellation. Clients must keep the original key and
        # frozen body because an earlier request may still be waiting to run.
        return dict(status="committed" if data else "absent", batch=data["result"] if data else None, rejection=None)
    return transaction(db, actor, work, posting=True)


def order_history(db, actor, kind, identity):
    """Retains authorized history access after shipment/lifecycle changes."""
    def work(current, keys):
        from app.services.capability_policy import readable
        credit_only = current.role != "mr" and not readable(current, "settlement")
        if credit_only:
            from app.services.credit_notes import protect
            protect(current, "create")
        source, row = owned_order(db, kind, identity)
        saved = source.unseal(keys, "orders", row.id, row.snapshot_ciphertext)
        from app.services.free_kits import protect_financial
        protect_financial(kind, saved)
        receipts = history(db, keys, {kind: [row.id]})
        record = projection(kind, row, saved, receipts[(kind, row.id)],
                            credits=receipts.credits[(kind, row.id)], mr_scope=current.role == "mr")
        if credit_only and not record["payable"]:
            fail("This order cannot take a credit. Settlements view access is required to see its history.",
                 403, "access_denied")
        return record
    return transaction(db, actor, work, resource=("settlement", "credit_note"))


def rejected_data(current, keys, rejected):
    if rejected.actor_id != current.user.id or rejected.mr_id != current.mr.id:
        fail("This submission is unavailable for your current identity.", 403, "access_denied")
    return unseal(keys, "rejections", rejected.id, rejected.payload_ciphertext)


def normalized_request(request):
    """Old frozen requests omitted the optional reference; keep those replays valid."""
    return {**request, "reference": request.get("reference") or None,
            "entries": [{**e, "expected_credited": e.get("expected_credited", "0.00")}
                        for e in request["entries"]]}


def verify(db, actor, identity):
    """One-way entry verification, never a second financial posting."""
    def work(current, keys):
        from app.services.capability_policy import allowed
        if not allowed(current, "settlement", "verify"):
            fail("Settlement verification permission is required.", 403, "access_denied")
        # Financial lock is already held; source rows precede receipt row locks,
        # matching posting's ordering. Revalidation happened before either lock.
        entry = db.get(Entry, identity)
        if entry is None:
            fail("This recorded transaction is unavailable.", 404, "settlement_not_found")
        source, row = owned_order(db, entry.kind, entry.order_id, lock=True)
        entry = db.scalar(select(Entry).where(Entry.id == identity).with_for_update())
        if entry.verified_at is None and entry.verified_by is None:
            now = utcnow()
            entry.verified_at, entry.verified_by = now, current.user.id
            db.add(AuditEvent(actor_id=current.user.id, session_id=current.session_id,
                             action="settlement_verified", resource_type="settlement_entry",
                             resource_id=entry.id, outcome="success",
                             request_id=db.info.get("request_id"), created_at=now))
            db.flush()
            from app.services.order_notifications import emit
            amount = unseal(keys, "entries", entry.id, entry.payload_ciphertext)["amount"]
            emit(db, keys, {"IT": "immunotherapy", "Kit": "kits", "SPT": "spt", "Lupin": "lupin"}[entry.kind],
                 row, "payment_verified", f"verified:{entry.id}", amount=fmt(exact(amount)))
        saved = source.unseal(keys, "orders", row.id, row.snapshot_ciphertext)
        receipts = history(db, keys, {entry.kind: [row.id]})
        return projection(entry.kind, row, saved, receipts[(entry.kind, row.id)],
                          credits=receipts.credits[(entry.kind, row.id)])
    return transaction(db, actor, work, action="verify")


def post(db, actor, body):
    def attempt(current, keys):
        request = body.model_dump(mode="json")
        prior = db.get(Batch, body.idempotency_key)
        if prior:
            data = replay(db, current, keys, prior)
            if encode(normalized_request(data["request"])) != encode(normalized_request(request)):
                fail("Retry the exact unchanged transaction with its original key.", 409, "settlement_retry")
            return data["result"]
        today = datetime.now(ZoneInfo("Asia/Kolkata")).date()
        if body.date > today:
            fail("Transaction date cannot be in the future.", 422, "settlement_dates")
        chosen = []
        for item in sorted(body.entries, key=lambda v: (v.kind, str(v.id))):
            if item.kind == "Lupin":
                fail("Lupin orders do not accept cash settlements.", 422, "settlement_non_cash")
            source, row = owned_order(db, item.kind, item.id, lock=True)
            if row.status not in PAYABLE_STAGES:
                fail("Only approved orders and their fulfillment stages may receive payments.",
                     409, "settlement_status")
            if row.version != item.expected_version:
                fail("An order changed. Refresh the listing before preparing a new transaction.", 409, "settlement_stale")
            saved = source.unseal(keys, "orders", row.id, row.snapshot_ciphertext)
            from app.services.free_kits import protect_financial
            protect_financial(item.kind, saved)
            total = saved_total(item.kind, saved)
            if total is None:
                fail("This order has no authoritative saved total and cannot receive payment.", 409, "settlement_unpriced")
            chosen.append((item, row, total))
        scoped = defaultdict(list)
        for item, row, _ in chosen:
            scoped[item.kind].append(row.id)
        receipts = history(db, keys, scoped)
        for item, row, total in chosen:
            paid = sum((exact(t["amount"]) for t in receipts[(item.kind, row.id)]), ZERO)
            credit = credited(receipts, item.kind, row.id)
            payment_position(total, paid, credit)
            if paid != Decimal(item.expected_paid) or credit != Decimal(item.expected_credited):
                fail("Payments or credits changed. Refresh before preparing a new transaction.", 409, "settlement_stale")
            if Decimal(item.amount) > total - paid - credit:
                fail("An entered amount exceeds that order's remaining balance. Nothing was posted.",
                     422, "settlement_overpayment")
        now = utcnow()
        result = dict(id=str(body.idempotency_key), date=body.date.isoformat(), mode=body.mode,
                      reference=body.reference,
                      entries=[dict(kind=i.kind, id=str(i.id), amount=i.amount) for i in body.entries],
                      total=fmt(sum((Decimal(i.amount) for i in body.entries), ZERO)))
        db.add(Batch(id=body.idempotency_key, actor_id=current.user.id, mr_id=current.mr.id,
                     date=body.date, created_at=now,
                     payload_ciphertext=seal(keys, "batches", body.idempotency_key, dict(request=request, result=result))))
        db.flush()
        for item in body.entries:
            identity = uuid.uuid4()
            db.add(Entry(id=identity, batch_id=body.idempotency_key, kind=item.kind, order_id=item.id,
                         payload_ciphertext=seal(keys, "entries", identity, dict(amount=item.amount)),
                         verified_at=None, verified_by=None))
        from app.services.order_notifications import emit
        for item, row, _total in chosen:
            emit(db, keys, {"IT": "immunotherapy", "Kit": "kits", "SPT": "spt", "Lupin": "lupin"}[item.kind],
                 row, "order_transaction", f"transaction:{body.idempotency_key}", amount=fmt(Decimal(item.amount)))
        db.add(AuditEvent(actor_id=current.user.id, session_id=current.session_id,
                         action="settlement_recorded", resource_type="settlement_batch",
                         resource_id=body.idempotency_key, outcome="success",
                         request_id=db.info.get("request_id"), created_at=now))
        db.flush()
        return result

    def work(current, keys):
        request = body.model_dump(mode="json")
        rejected = db.get(Rejection, body.idempotency_key)
        if rejected:
            data = rejected_data(current, keys, rejected)
            if encode(normalized_request(data["request"])) != encode(normalized_request(request)):
                fail("Retry the exact unchanged transaction with its original key.", 409, "settlement_retry")
            return RejectedSettlement(data["failure"])
        try:
            return attempt(current, keys)
        except ImmError as error:
            # Never declare a committed batch rejected merely because access
            # to its reply was lost after reassignment or account changes.
            if error.status >= 500 or db.get(Batch, body.idempotency_key):
                raise
            failure = dict(message=error.message, status=error.status, code=error.code)
            db.add(Rejection(id=body.idempotency_key, actor_id=current.user.id, mr_id=current.mr.id,
                             created_at=utcnow(),
                             payload_ciphertext=seal(keys, "rejections", body.idempotency_key,
                                                     dict(request=request, failure=failure))))
            db.flush()
            return RejectedSettlement(failure)
    result = transaction(db, actor, work, posting=True)
    if isinstance(result, RejectedSettlement):
        raise result.error
    return result
