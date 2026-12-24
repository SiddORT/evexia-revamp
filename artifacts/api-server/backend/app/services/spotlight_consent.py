"""Explicit same-Patient requests and transactional, email-link-only decisions.

Raw tokens live only in the explicit send's memory. They are never persisted or
recovered for retries. Interrupted or uncertain work is never automatically sent.
"""
import hashlib
import secrets
import uuid
from datetime import date, timedelta
from collections import defaultdict
from pydantic import EmailStr, TypeAdapter
from sqlalchemy import select
from app.core.security import utcnow
from app.db.models import User
from app.db.email_delivery_models import EmailAttempt
from app.db.spotlight_models import SpotlightImage
from app.db.spotlight_consent_models import (
    Disclosure, Presentation, ConsentBatch, ConsentGroup, ConsentItem, ConsentDecision, ConsentEvent,
)
from app.services import spotlight as service, directory_runtime as encrypted, spotlight_presentations as designs
from app.services import email_delivery, email_templates, template_test_mail, spotlight_consent_mail as mail
from app.services.spotlight_crypto import seal, unseal


CONSENT_OFF = ("The consent email is switched off in Settings, so no request can be sent. "
               "Ask the Super Admin to switch it on.")


def token_hash(token):
    return hashlib.sha256(b"evexia:spotlight-marketing-consent:v1:" + token.encode()).hexdigest()


def event(db, testimonial_id, kind, detail, group=None):
    db.add(ConsentEvent(testimonial_id=testimonial_id, group_id=group.id if group else None,
                        kind=kind, detail=detail, at=utcnow()))


def delivery_state(attempt):
    if attempt.status in ("pending", "sending") and attempt.updated_at < utcnow() - timedelta(minutes=2):
        return "unknown"
    return attempt.status


def eligibility(patient):
    # No verified guardian-consent system exists in this product.
    dob = patient.dateOfBirth
    if not isinstance(dob, date):
        return None, "A saved date of birth is required; guardian authority cannot be inferred."
    today = utcnow().astimezone(service.IST).date()
    age = today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))
    if age < 18:
        return None, "Requests for minors are blocked: no verified guardian-consent mechanism is available."
    value = (patient.email or "").strip()
    if not value:
        return None, "The Patient has no saved email address. No alternative contact will be used."
    try:
        if any(c.isspace() for c in value) or any(c in value for c in "<>,;\r\n"):
            raise ValueError()
        return str(TypeAdapter(EmailStr).validate_python(value)), ""
    except Exception:
        return None, "The Patient's saved email address is invalid. No alternative contact will be used."


def pending_group(db, testimonial_id, disclosure_id):
    return db.scalar(select(ConsentGroup).join(ConsentItem, ConsentItem.group_id == ConsentGroup.id)
        .where(ConsentItem.testimonial_id == testimonial_id, ConsentItem.disclosure_id == disclosure_id)
        .order_by(ConsentGroup.created_at.desc(), ConsentGroup.id.desc()).limit(1))


def selectable(db, current, testimonial_id, keys):
    found = service.scoped_row(db, current, record_id=testimonial_id)
    if not found:
        return None, "This testimonial is unavailable to the creating Doctor and current Patient assignment."
    row, patient = found
    from app.services.spotlight_revisions import current as current_revision
    row = current_revision(db, row)
    pointer = db.get(Presentation, row.id, with_for_update=True)
    if not pointer:
        return (row, patient, None, None), "Choose and save a Settings template first."
    disclosure = db.get(Disclosure, pointer.disclosure_id)
    designs.view(db, disclosure, keys)  # Validate supported immutable content identity.
    address, reason = eligibility(patient)
    if reason:
        return (row, patient, disclosure, None), reason
    latest = pending_group(db, row.id, disclosure.id)
    if latest and latest.expires_at > utcnow():
        attempt = db.get(EmailAttempt, latest.email_attempt_id)
        state = delivery_state(attempt)
        decision = db.scalar(select(ConsentDecision).join(ConsentItem, ConsentItem.id == ConsentDecision.item_id)
            .where(ConsentItem.group_id == latest.id, ConsentItem.testimonial_id == row.id))
        if not decision and state != "failed":
            return (row, patient, disclosure, address), (
                "An unexpired request already exists; refresh history. Uncertain handoffs are not automatically resent.")
    return (row, patient, disclosure, address), ""


def review(db, actor, ids, settings):
    current = service.actor_scope(db, actor)
    from app.services.spotlight_capability import require
    require(db)
    configuration = ""
    try:
        mail.trusted_url(settings)
        template_test_mail.validate_configuration(db, settings)
        email_templates.resolve_event(db, mail.EVENT)
        if not email_templates.is_enabled(db, mail.EVENT):
            configuration = CONSENT_OFF
    except template_test_mail.SavedSMTPUnavailable as exc:
        configuration = str(exc)
    except Exception:
        configuration = ("Consent email is not configured. Ask the operator to review TESTIMONIAL_CONSENT_URL, "
                         "the dedicated consent template and the saved secure default SMTP server.")
    results = []
    with encrypted.crypto_scope(db) as keys:
        for identity in ids:
            found, reason = selectable(db, current, identity, keys)
            if not found:
                results.append(dict(testimonialId=str(identity), version=None, patientId=None, patientName="Unavailable",
                    recipientHint="", eligible=False, reason=reason, disclosureHash=None,
                    testimonialDate=None, textPreview=""))
                continue
            row, patient, disclosure, address = found
            # Display only a masked saved destination, never an alternate address.
            # Eligibility still blocks minors/missing DOB and invalid contacts.
            destination, _ = eligibility(patient)
            hint = "Saved Patient email unavailable"
            if destination:
                local, domain = destination.rsplit("@", 1)
                hint = local[:1] + "***@" + domain
            if disclosure:
                excerpt = designs.view(db, disclosure, keys)["text"][:240]
            else:
                from app.services.spotlight_revisions import payload
                excerpt = payload(keys, row)["request"]["text"][:240]
            results.append(dict(testimonialId=str(identity), version=row.version, patientId=str(patient.id), patientName=patient.name,
                recipientHint=hint,
                eligible=not (reason or configuration), reason=reason or configuration,
                disclosureHash=disclosure.digest if disclosure else None,
                testimonialDate=row.date.isoformat(), textPreview=excerpt))
    db.commit()
    return dict(items=results)


def batch_result(db, batch, current, keys):
    data = unseal(keys, batch.id, batch.payload_ciphertext, purpose="consent-batch")
    results = []
    for item in data["items"]:
        identity = uuid.UUID(item["testimonialId"])
        # Retry never exposes stale Patient context after reassignment.
        if not service.scoped_row(db, current, record_id=identity):
            results.append(dict(testimonialId=str(identity), status="blocked", message="Record no longer available."))
            continue
        if item.get("groupId"):
            group = db.get(ConsentGroup, uuid.UUID(item["groupId"]))
            attempt = db.get(EmailAttempt, group.email_attempt_id)
            status = delivery_state(attempt)
            messages = {
                "pending": "Request persisted; send outcome not yet confirmed. Retry this same request to refresh, not resend.",
                "sending": "Email handoff started; outcome is not yet confirmed.",
                "smtp_accepted": "SMTP accepted the request email. Inbox delivery is not confirmed.",
                "failed": "Email request failed. Review SMTP/trusted-link configuration and history before a new explicit request.",
                "unknown": "Email handoff is uncertain. This request will not be resent; review history before any new request.",
            }
            message = messages[status]
            if attempt.failure_category in template_test_mail.CONFIGURATION_GUIDANCE:
                message = template_test_mail.CONFIGURATION_GUIDANCE[attempt.failure_category]
            results.append(dict(testimonialId=str(identity), status=status, message=message))
        else:
            results.append(dict(testimonialId=str(identity), status="blocked", message=item["reason"]))
    return dict(items=results)


def request(db, actor, body, settings):
    """All reservations persist atomically before the first external handoff."""
    current = service.actor_scope(db, actor)
    from app.services.spotlight_capability import require
    require(db)
    service.request_lock(db, current, body.requestId)
    signature = designs.digest([i.model_dump(mode="json") for i in body.items])
    batch = db.scalar(select(ConsentBatch).where(
        ConsentBatch.creator_id == current.user.id, ConsentBatch.request_id == body.requestId))
    with encrypted.crypto_scope(db) as keys:
        if batch:
            if batch.input_digest != signature:
                service.fail("Request identity belongs to a different selection.", 409, "spotlight_consent_conflict")
            result = batch_result(db, batch, current, keys)
            db.commit()
            return result
        # This preflight decrypts saved configuration only; never network I/O.
        config_reason = ""
        template_id = template_version = None
        try:
            origin = mail.trusted_url(settings)
            template_test_mail.validate_configuration(db, settings)
            _, template_id, template_version = email_templates.resolve_event(db, mail.EVENT)
            if not email_templates.is_enabled(db, mail.EVENT):
                config_reason = CONSENT_OFF
        except template_test_mail.SavedSMTPUnavailable as exc:
            config_reason = str(exc)
        except Exception:
            config_reason = ("Configure TESTIMONIAL_CONSENT_URL, the dedicated consent email template, "
                             "and a secure saved default SMTP server before requesting consent.")
        grouped, entries = defaultdict(list), []
        for selected in body.items:
            found, reason = selectable(db, current, selected.testimonialId, keys)
            if found:
                row, patient, disclosure, address = found
                if row.version != selected.version or (disclosure and disclosure.digest != selected.disclosureHash):
                    reason = "Presentation changed after review. Review the selected records again."
                reason = reason or config_reason
                if not reason:
                    grouped[patient.id].append((row, patient, disclosure, address))
                else:
                    event(db, row.id, "request_blocked", reason)
            entries.append(dict(testimonialId=str(selected.testimonialId), reason=reason))
        batch_id = uuid.uuid4()
        # Insert parent before groups; encrypted final result is set before flush.
        batch = ConsentBatch(id=batch_id, creator_id=current.user.id, request_id=body.requestId,
                             input_digest=signature, payload_ciphertext="")
        sends = []
        groups = []
        for patient_id, items in grouped.items():
            group_id, attempt_id, token = uuid.uuid4(), uuid.uuid4(), secrets.token_urlsafe(32)
            recipient = items[0][3]
            crypto = email_delivery.MailCrypto(settings)
            attempt = EmailAttempt(id=attempt_id, actor_id=current.user.id, purpose=mail.EVENT, portal="doctor",
                status="pending", template_id=template_id, template_version=template_version,
                recipient_ciphertext=crypto.encrypt(attempt_id, "email", recipient),
                recipient_index=crypto.lookup_index(recipient))
            group = ConsentGroup(id=group_id, batch_id=batch_id, creator_id=current.user.id,
                doctor_id=current.doctor.id, patient_id=patient_id, token_hash=token_hash(token),
                recipient_index=attempt.recipient_index, email_attempt_id=attempt_id,
                created_at=utcnow(), expires_at=utcnow() + timedelta(hours=24))
            groups.append((group, attempt, items))
            sends.append((group_id, attempt_id, recipient, origin + "#token=" + token))
            for row, _, _, _ in items:
                next(e for e in entries if e["testimonialId"] == str(row.id))["groupId"] = str(group_id)
        batch.payload_ciphertext = seal(keys, batch_id, dict(items=entries), purpose="consent-batch")
        db.add(batch)
        db.flush()
        for group, attempt, items in groups:
            db.add(attempt)
            db.flush()
            db.add(group)
            db.flush()
            for row, _, disclosure, _ in items:
                db.add(ConsentItem(group_id=group.id, testimonial_id=row.id, disclosure_id=disclosure.id))
                db.get(Presentation, row.id).status = "Pending"
                event(db, row.id, "request_created", "Consent requested through the saved Patient email; not proof of delivery.", group)
        db.commit()
    # Persisted work is never replayed, even when this process is interrupted.
    # Reauthorize each group immediately before dispatch. No recipient fallback.
    for group_id, attempt_id, recipient, url in sends:
        try:
            current = service.actor_scope(db, actor)
            group = db.get(ConsentGroup, group_id)
            patient = service.patient_scope(db, current, group.patient_id)
            with encrypted.crypto_scope(db):
                now_recipient, reason = eligibility(patient)
                if reason or email_delivery.MailCrypto(settings).lookup_index(now_recipient) != group.recipient_index:
                    raise ValueError()
            for item in db.scalars(select(ConsentItem).where(ConsentItem.group_id == group_id)):
                pointer = db.get(Presentation, item.testimonial_id)
                if not service.scoped_row(db, current, record_id=item.testimonial_id) or pointer.disclosure_id != item.disclosure_id:
                    raise ValueError()
            db.commit()
            email_delivery.dispatch(db, settings, attempt_id, recipient,
                                    lambda template, link=url: mail.render(template, link), event=mail.EVENT)
        except Exception:
            email_delivery.preparation_interrupted(db, attempt_id)
        # Append terminal/interrupted evidence; never reinterpret unknown as failed.
        attempt = db.get(EmailAttempt, attempt_id, populate_existing=True)
        group = db.get(ConsentGroup, group_id)
        for item in db.scalars(select(ConsentItem).where(ConsentItem.group_id == group_id)):
            event(db, item.testimonial_id, "email_outcome",
                  "Email handoff: " + delivery_state(attempt) + ". Inbox delivery is not verified.", group)
        db.commit()
    current = service.actor_scope(db, actor)
    with encrypted.crypto_scope(db) as keys:
        result = batch_result(db, batch, current, keys)
    db.commit()
    return result


def link_scope(db, settings, token):
    """Token grants included disclosures only, not a Doctor or Patient session."""
    from app.services.spotlight_capability import require
    require(db)
    group = db.scalar(select(ConsentGroup).where(ConsentGroup.token_hash == token_hash(token)))
    if not group or group.expires_at <= utcnow():
        service.fail("This consent link is invalid or expired. Ask the Doctor for a new request.", 410, "spotlight_link")
    # User -> graph -> Patient -> group, consistent with authenticated mutations.
    from app.services import auth, mrs
    user = db.get(User, group.creator_id, populate_existing=True, with_for_update=True)
    if not user:
        service.fail(status=410, code="spotlight_link")
    try:
        current = auth._load_identity(db, user, lock=True)
        if current.role != "doctor" or current.doctor.id != group.doctor_id:
            raise ValueError()
    except (auth.AuthError, ValueError):
        service.fail("This consent request is no longer available.", 410, "spotlight_link")
    mrs.graph_lock(db)
    patient = service.patient_scope(db, current, group.patient_id)
    group = db.get(ConsentGroup, group.id, populate_existing=True, with_for_update=True)
    if group.expires_at <= utcnow():
        service.fail("This consent link has expired.", 410, "spotlight_link")
    with encrypted.crypto_scope(db):
        address, reason = eligibility(patient)
        if reason or email_delivery.MailCrypto(settings).lookup_index(address) != group.recipient_index:
            service.fail("Patient contact or eligibility changed. Ask the Doctor to review this request.", 410, "spotlight_link")
    items = list(db.scalars(select(ConsentItem).where(ConsentItem.group_id == group.id)
                           .order_by(ConsentItem.testimonial_id)))
    if not items or len(items) > 25:
        service.fail(status=410, code="spotlight_link")
    for item in items:
        pointer = db.get(Presentation, item.testimonial_id)
        row = service.scoped_row(db, current, record_id=item.testimonial_id)
        latest = pending_group(db, item.testimonial_id, item.disclosure_id)
        if (not row or not pointer or pointer.disclosure_id != item.disclosure_id
                or not latest or latest.id != group.id):
            service.fail("This consent request was superseded. Ask the Doctor for the current request.",
                         410, "spotlight_link")
    return group, items


def link_review(db, settings, token):
    group, items = link_scope(db, settings, token)
    with encrypted.crypto_scope(db) as keys:
        records = []
        for item in items:
            decision = db.scalar(select(ConsentDecision).where(ConsentDecision.item_id == item.id))
            data = designs.view(db, db.get(Disclosure, item.disclosure_id), keys, approved=bool(
                decision and decision.decision == "Approved"))
            records.append(dict(**data, decision=decision.decision if decision else None))
    result = dict(requestId=str(group.id), expiresAt=group.expires_at, items=records)
    db.commit()  # Reads never record consent, consume tokens, or send mail.
    return result


def decide(db, settings, body):
    group, items = link_scope(db, settings, body.token)
    by_id = {item.testimonial_id: item for item in items}
    choices = sorted((str(c.testimonialId), c.decision) for c in body.choices)
    signature = designs.digest(choices)
    previous = list(db.scalars(select(ConsentDecision).join(ConsentItem, ConsentItem.id == ConsentDecision.item_id)
        .where(ConsentItem.group_id == group.id, ConsentDecision.request_id == body.requestId)))
    if previous:
        if any(d.choice_digest != signature for d in previous) or len(previous) != len(choices):
            service.fail("This decision identity already belongs to different choices.", 409, "spotlight_consent_conflict")
        result = dict(items=[dict(testimonialId=str(next(i.testimonial_id for i in items if i.id == d.item_id)),
                                 decision=d.decision, at=d.decided_at) for d in previous])
        db.commit()
        return result
    # Validate the entire explicitly selected subset before any writes.
    for choice in body.choices:
        item = by_id.get(choice.testimonialId)
        if not item:
            service.fail("A selected testimonial is not included in this request.", 409, "spotlight_link")
        if db.scalar(select(ConsentDecision.id).where(ConsentDecision.item_id == item.id)):
            service.fail("A decision is already recorded. Refresh this page; it cannot be overwritten.",
                         409, "spotlight_consent_consumed")
    at = utcnow()
    for choice in body.choices:
        item = by_id[choice.testimonialId]
        db.add(ConsentDecision(item_id=item.id, request_id=body.requestId, choice_digest=signature,
                              decision=choice.decision, decided_at=at, provenance="emailed_link_response"))
        db.get(Presentation, item.testimonial_id).status = choice.decision
        event(db, item.testimonial_id, "patient_decision",
              choice.decision + " through the emailed link; respondent legal identity is not verified.", group)
    # Evidence and its current-status projection commit together.
    db.flush()
    db.commit()
    return dict(items=[dict(testimonialId=str(c.testimonialId), decision=c.decision, at=at) for c in body.choices])


def history(db, actor, testimonial_id):
    current = service.actor_scope(db, actor)
    from app.services.spotlight_capability import require
    require(db)
    if not service.scoped_row(db, current, record_id=testimonial_id):
        service.fail()
    rows = list(db.scalars(select(ConsentEvent).where(ConsentEvent.testimonial_id == testimonial_id)
                           .order_by(ConsentEvent.at.desc(), ConsentEvent.id.desc())))
    results = [dict(kind=r.kind, at=r.at, detail=r.detail,
                    requestId=str(r.group_id) if r.group_id else None, deliveryStatus=None) for r in rows]
    pointer = db.get(Presentation, testimonial_id)
    # Historical decisions are not rewritten as authorization for today's edit.
    disclosures = dict(db.execute(select(ConsentItem.group_id, Disclosure.id).join(
        Disclosure, Disclosure.id == ConsentItem.disclosure_id).where(
            ConsentItem.testimonial_id == testimonial_id)).all())
    for result, event_row in zip(results, rows):
        identity = disclosures.get(event_row.group_id)
        if identity:
            result["detail"] += (f" Applies to disclosure {str(identity)[:8]} "
                + ("(current)." if pointer and pointer.disclosure_id == identity else "(historical; not current marketing permission)."))
    for group in db.scalars(select(ConsentGroup).join(ConsentItem, ConsentItem.group_id == ConsentGroup.id)
                           .where(ConsentItem.testimonial_id == testimonial_id)):
        attempt = db.get(EmailAttempt, group.email_attempt_id)
        results.append(dict(kind="delivery_status", at=attempt.updated_at, requestId=str(group.id),
                            deliveryStatus=delivery_state(attempt),
                            detail="Email handoff status, not confirmed inbox delivery."))
        if group.expires_at <= utcnow():
            results.append(dict(kind="request_expired", at=group.expires_at, requestId=str(group.id),
                                deliveryStatus=None, detail="Request link expired; historical decisions are retained."))
    results.sort(key=lambda r: r["at"], reverse=True)
    db.commit()
    return dict(items=results)


def media(db, settings, body):
    group, items = link_scope(db, settings, body.token)
    item = next((i for i in items if i.testimonial_id == body.testimonialId), None)
    if not item:
        service.fail(status=404, code="spotlight_link")
    with encrypted.crypto_scope(db) as keys:
        data = designs.view(db, db.get(Disclosure, item.disclosure_id), keys)
    photo = next((p for p in data["photos"] if p["id"] == str(body.imageId)), None)
    image = db.get(SpotlightImage, body.imageId)
    from app.db.spotlight_revision_models import TestimonialRevision
    revision_media = db.scalar(select(TestimonialRevision.id).where(
        TestimonialRevision.testimonial_id == item.testimonial_id,
        (TestimonialRevision.before_image_id == body.imageId) | (TestimonialRevision.after_image_id == body.imageId)).limit(1))
    if (not photo or not image or (image.testimonial_id != item.testimonial_id and not revision_media)
            or image.patient_id != group.patient_id or image.doctor_id != group.doctor_id
            or image.creator_id != group.creator_id or image.state != "verified"
            or image.scanner_status != "clean" or image.checksum != photo["checksum"]):
        service.fail(status=404, code="spotlight_link")
    key, size, checksum, content_type = image.object_key, image.size, image.checksum, image.content_type
    db.commit()
    from app.services.storage import get_storage
    try:
        with get_storage(settings).get(key) as stream:
            raw = stream.read(5 * 1024 * 1024 + 1)
        if len(raw) != size or hashlib.sha256(raw).hexdigest() != checksum:
            raise ValueError()
    except Exception:
        service.fail("Private image unavailable. No decision was recorded.", 503, "spotlight_media")
    link_scope(db, settings, body.token)  # Revalidate after slow I/O.
    db.commit()
    return raw, content_type
