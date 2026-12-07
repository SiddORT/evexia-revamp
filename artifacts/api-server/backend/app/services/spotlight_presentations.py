"""Immutable, encrypted disclosures shared by patient review and private PDF output."""
import hashlib
import json
import uuid
from sqlalchemy import select
from app.db.spotlight_models import SpotlightImage
from app.db.spotlight_consent_models import Disclosure, Presentation, ConsentEvent, ConsentGroup, ConsentItem
from app.services import spotlight as service, directory_runtime as encrypted
from app.services.spotlight_crypto import seal, unseal
from app.core.security import utcnow

TEMPLATES = frozenset(("clinical", "editorial", "feature", "letter", "quote", "minimal"))
WORDING_VERSION = "testimonial-marketing-v1"
LEGACY_LAYOUT_VERSION = "spotlight-layout-v1"
LAYOUT_VERSION = "spotlight-layout-v2"


def digest(payload):
    return hashlib.sha256(json.dumps(payload, ensure_ascii=False, sort_keys=True,
                                    separators=(",", ":")).encode()).hexdigest()


def wording(doctor_name, photos):
    inclusion = "the patient name and any photos shown here" if photos else "the patient name"
    return (f"I voluntarily allow Dr {doctor_name} to use this testimonial, including {inclusion}, "
            "for marketing and promotional purposes. My choice does not affect my care.")


def snapshot(db, row, patient, doctor, template_id, keys):
    from app.services import spotlight_revisions as revisions
    if template_id not in TEMPLATES:
        service.fail("Choose a Settings testimonial template.", 422, "spotlight_template")
    payload = revisions.payload(keys, row)
    before, after = revisions.image_ids(db, row)
    # Text-only layouts intentionally exclude saved photos, rather than obtaining
    # permission for media that is absent from the patient's review/PDF.
    images = list(db.scalars(select(SpotlightImage).where(
        SpotlightImage.id.in_([i for i in (before, after) if i]), SpotlightImage.creator_id == row.creator_id,
        SpotlightImage.doctor_id == row.doctor_id, SpotlightImage.patient_id == row.patient_id,
        SpotlightImage.state == "verified", SpotlightImage.scanner_status == "clean"
    ))) if template_id in ("clinical", "editorial", "feature") else []
    photos = [dict(id=str(i.id), slot="before" if i.id == before else "after", checksum=i.checksum)
              for i in sorted(images, key=lambda i: "before" if i.id == before else "after")]
    # These are explicit saved presentation snapshots, not editable testimonial
    # facts. Later directory-name changes do not silently change a disclosure.
    return dict(testimonialId=str(row.id), templateId=template_id, doctorName=doctor.name,
                doctorEmail=doctor.email, doctorPhone=doctor.phone, doctorWebsite=doctor.website,
                patientName=patient.name, text=payload["request"]["text"], photos=photos,
                wording=wording(doctor.name, photos), wordingVersion=WORDING_VERSION,
                layoutVersion=LAYOUT_VERSION)


def choose(db, row, patient, doctor, template_id, keys, *, preserve_names=False):
    from app.services.spotlight_capability import require
    require(db)
    data = snapshot(db, row, patient, doctor, template_id, keys)
    fingerprint = digest(data)
    pointer = db.get(Presentation, row.id, with_for_update=True)
    if pointer:
        old = db.get(Disclosure, pointer.disclosure_id)
        if preserve_names:
            saved = unseal(keys, old.id, old.payload_ciphertext, purpose="disclosure")
            # Content edits do not implicitly adopt current directory contacts or
            # upgrade an old disclosure. Only explicit Design saves do that.
            data.update(doctorName=saved["doctorName"], patientName=saved["patientName"],
                        wording=wording(saved["doctorName"], data["photos"]),
                        layoutVersion=saved["layoutVersion"])
            for field in ("doctorEmail", "doctorPhone", "doctorWebsite"):
                if field in saved:
                    data[field] = saved[field]
                else:
                    data.pop(field, None)
            fingerprint = digest(data)
        if old.digest == fingerprint:
            return pointer
    disclosure_id = uuid.uuid4()
    db.add(Disclosure(id=disclosure_id, testimonial_id=row.id, digest=fingerprint,
                     template_id=template_id,
                     payload_ciphertext=seal(keys, disclosure_id, data, purpose="disclosure")))
    db.flush()
    if pointer:
        pointer.disclosure_id, pointer.status = disclosure_id, "Not requested"
    else:
        pointer = Presentation(testimonial_id=row.id, disclosure_id=disclosure_id, status="Not requested")
        db.add(pointer)
    db.add(ConsentEvent(testimonial_id=row.id, kind="presentation_selected",
                        detail="Presentation saved. This disclosure has no marketing permission.", at=utcnow()))
    db.flush()
    return pointer


def projection(db, row):
    pointer = db.get(Presentation, row.id)
    if not pointer:
        return dict(templateId=None, consentStatus="Not requested", consentInfo="No request has been made.")
    disclosure = db.get(Disclosure, pointer.disclosure_id)
    if disclosure is None or disclosure.testimonial_id != row.id:
        from app.services.spotlight_capability import broken
        broken()
    info = "Marketing consent is independent of clinical outcome and email delivery."
    if pointer.status == "Pending":
        group = db.scalar(select(ConsentGroup).join(ConsentItem, ConsentItem.group_id == ConsentGroup.id)
            .where(ConsentItem.testimonial_id == row.id, ConsentItem.disclosure_id == pointer.disclosure_id)
            .order_by(ConsentGroup.created_at.desc(), ConsentGroup.id.desc()).limit(1))
        if group:
            from app.db.email_delivery_models import EmailAttempt
            from app.services.spotlight_consent import delivery_state
            attempt = db.get(EmailAttempt, group.email_attempt_id)
            status = delivery_state(attempt)
            info = ("Request expired. No patient decision recorded." if group.expires_at <= utcnow()
                    else "Email handoff uncertain; do not resend automatically." if status == "unknown"
                    else "Email request failed. Review request history before an explicit new request." if status == "failed"
                    else "SMTP accepted the email; inbox delivery is not confirmed." if status == "smtp_accepted"
                    else "Email request is being prepared; delivery is not confirmed.")
    return dict(templateId=disclosure.template_id, consentStatus=pointer.status, consentInfo=info)


def view(db, disclosure, keys, *, approved=False):
    data = unseal(keys, disclosure.id, disclosure.payload_ciphertext, purpose="disclosure")
    # Fail closed on unsupported rendering revisions; never label a redesigned
    # document as the content the patient previously approved.
    if (data.get("layoutVersion") not in (LEGACY_LAYOUT_VERSION, LAYOUT_VERSION)
            or digest(data) != disclosure.digest
            or (data["layoutVersion"] == LAYOUT_VERSION and not all(
                isinstance(data.get(field), str) for field in
                ("doctorName", "doctorEmail", "doctorPhone", "doctorWebsite")))):
        service.fail("This saved design needs a supported renderer. Choose a template and request new consent.",
                     409, "spotlight_disclosure")
    return dict(**data, disclosureHash=disclosure.digest, approved=approved)


def presentation(db, actor, testimonial_id, template_id=None, expected_version=None, expected_disclosure=None):
    from app.services import spotlight_revisions as revisions
    current = service.actor_scope(db, actor)
    from app.services.spotlight_capability import require
    require(db)
    found = service.scoped_row(db, current, record_id=testimonial_id)
    if not found:
        service.fail()
    row, patient = found
    row = revisions.current(db, row)
    if template_id:
        revisions.stale(db, row, expected_version, expected_disclosure)
    with encrypted.crypto_scope(db) as keys:
        pointer = (choose(db, row, patient, current.doctor, template_id, keys) if template_id
                   else db.get(Presentation, row.id))
        if not pointer:
            service.fail("Choose and save a Settings template before generating a PDF or requesting consent.",
                         409, "spotlight_template")
        data = dict(**view(db, db.get(Disclosure, pointer.disclosure_id), keys, approved=pointer.status == "Approved"),
                    version=row.version)
    db.commit()
    return data
