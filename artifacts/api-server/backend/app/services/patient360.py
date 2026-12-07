"""Read composition only: no new grants, storage, clinical inference or caches."""
from collections import Counter
from datetime import date

from sqlalchemy import func, select, text
from sqlalchemy.exc import SQLAlchemyError

from app.db.patient_models import PatientDirectory as Patient
from app.db.episode_models import DoctorEpisode as Episode
from app.db.allergy_schedule_models import AllergyAppointment as Appointment
from app.db.allergy_result_models import AllergyResultRevision as Revision, AllergyConducted as Conducted, AllergyReport as Report
from app.services import doctor_patients, patients, directory_runtime as encrypted, episodes, allergy_results, allergy_schedules
from app.services.file_policy import FileError
from app.services.capability_policy import readable, allowed
from app.schemas.patient360 import P360Identity, P360Findings, P360Episodes, P360Orders, P360Reports

PAGE = 25
MAX_EPISODES = 2000


def fail(message, status=503, code="patient360_unavailable"):
    raise FileError(status, code, message)


def transaction(db, work, model):
    """Validate the outward projection while locks/crypto scope are still held."""
    try:
        db.execute(text("SET LOCAL lock_timeout='5s'"))
        db.execute(text("SET LOCAL statement_timeout='10s'"))
        result = model.model_validate(work()).model_dump(mode="json")
        db.commit()
        return result
    except SQLAlchemyError:
        db.rollback()
        fail("This section is unavailable. Its saved-source prerequisites may not be active. Retry explicitly.")
    except allergy_schedules.SchedulingUnavailable:
        db.rollback()
        fail("Saved allergy results are unavailable. Source activation may be pending.")
    except Exception:
        db.rollback()
        raise


def patient_scope(db, actor, patient_id):
    # Patient Master grants do not grant any private clinical source.
    if actor.role == "doctor":
        current = doctor_patients.authorize(db, actor, lock=True)
        from app.services.mrs import graph_lock
        graph_lock(db)
        row = episodes.patient_scope(db, current, patient_id)
    else:
        current = patients.authorize(db, actor, lock=True)
        row = patients.find(db, patient_id)
    return current, row


def order_read_locks(db, actor, family):
    """Match the existing order policy -> financial -> identity lock order."""
    if actor.role == "doctor":
        return
    from app.services.zone_policy import lock_policy
    from app.services.order_eligibility import lock
    lock_policy(db)
    lock(db)
    if family == "immunotherapy":
        from app.services.immunotherapy_material_pricing import configuration_locks
        configuration_locks(db)


def identity(db, actor, patient_id):
    def work():
        _, row = patient_scope(db, actor, patient_id)
        with encrypted.crypto_scope(db):
            return dict(id=row.id, code=row.code, name=row.name, gender=row.gender,
                        status=row.status, dateOfBirth=row.dateOfBirth, registeredAt=row.created_at)
    return transaction(db, work, P360Identity)


def private_appointments(db, current, patient_id):
    # Scope before counts, source reads or result decryption.
    allergy_schedules.authorize(db, current)
    allergy_results.ready(db)
    return (Appointment.patient_id == patient_id, *allergy_schedules.scope(current))


def report_projection(row, patient_id):
    return dict(id=row.id, type="Original allergy-result PDF", source="Saved allergy appointment",
                recordedAt=row.recorded_at,
                sourcePath=f"/api/v1/patient-360/{patient_id}/reports/{row.appointment_id}/{row.id}/source")


def findings(db, actor, patient_id, offset):
    def work():
        current, _ = patient_scope(db, actor, patient_id)
        if current.role != "doctor":
            # Do not probe private tables or expose their existence.
            return dict(state="restricted")
        clauses = private_appointments(db, current, patient_id)
        latest = (select(Revision.appointment_id, func.max(Revision.revision).label("latest"))
                  .join(Appointment, Appointment.id == Revision.appointment_id).where(*clauses)
                  .group_by(Revision.appointment_id).subquery())
        # One current saved result per appointment, not one 'test' per revision.
        source = (select(Appointment, Revision, Conducted.recorded_at)
                  .join(latest, latest.c.appointment_id == Appointment.id)
                  .join(Revision, (Revision.appointment_id == Appointment.id) & (Revision.revision == latest.c.latest))
                  .outerjoin(Conducted, Conducted.appointment_id == Appointment.id).where(*clauses))
        total = db.scalar(select(func.count()).select_from(Appointment).where(
            *clauses, select(Revision.id).where(Revision.appointment_id == Appointment.id).exists()))
        rows = db.execute(source.order_by(Appointment.scheduled_at.desc(), Appointment.id)
                          .limit(PAGE).offset(offset)).all()
        items = []
        crypto = allergy_results.crypto()
        for appointment, revision, conducted_at in rows:
            saved = crypto.open(revision)
            # Reports have their own bounded page. No unbounded nested report scan.
            items.append(dict(appointmentId=appointment.id, scheduledAt=appointment.scheduled_at,
                testRecordedAt=conducted_at, resultsRecordedAt=revision.recorded_at,
                histamine=saved["histamine"], saline=saved["saline"], rows=saved["rows"],
                ranked_rows=allergy_results.ranked(saved["rows"], saved["histamine"]), reports=[]))
        return dict(state="available", items=items, total=total, offset=offset, limit=PAGE)
    return transaction(db, work, P360Findings)


def episode_period(db, actor, patient_id, start, end, offset):
    def work():
        current, _ = patient_scope(db, actor, patient_id)
        base = dict(start=start, end=end, offset=offset, limit=PAGE)
        if current.role != "doctor":
            return dict(**base, state="restricted", coverage="Private Doctor records are not available to this role.")
        if end < start or (end - start).days > 365:
            fail("Choose a date range of at most 366 days.", 422, "patient360_range")
        episodes.ready(db)
        # Episode occurrence date lives in encrypted immutable evidence. Read a
        # complete, capped owner-scoped set or fail; never aggregate a list page.
        rows = db.scalars(select(Episode).where(*episodes.predicate(current, patient_id))
            .order_by(Episode.created_at, Episode.id).limit(MAX_EPISODES + 1)).all()
        if len(rows) > MAX_EPISODES:
            fail("Complete episode coverage exceeds the safe read limit; no partial trends are shown.",
                 422, "patient360_coverage")
        with encrypted.crypto_scope(db) as keys:
            saved = [episodes.record(row, keys) for row in rows]
        selected = [item for item in saved if start <= date.fromisoformat(item["date"]) <= end]
        selected.sort(key=lambda item: (item["date"], item["createdAt"], item["id"]), reverse=True)
        counts = Counter(item["date"] for item in selected)
        symptoms = Counter((item["date"], symptom["name"]) for item in selected for symptom in item["symptoms"])
        return dict(**base, state="available", items=selected[offset:offset + PAGE], total=len(selected),
            frequency=[dict(date=day, count=count) for day, count in sorted(counts.items())],
            symptoms=[dict(date=day, name=name, count=count) for (day, name), count in sorted(symptoms.items())],
            coverage=f"Complete authorized occurrence-date coverage, {start} through {end}, inclusive. "
                     "Only episodes created by you for this currently assigned patient; not the current list page.")
    return transaction(db, work, P360Episodes)


def order_source(family):
    from app.services import immunotherapy, kits, lupin, spt
    from app.db.immunotherapy_models import ImmunotherapyOrder
    from app.db.kits_models import KitsOrder
    from app.db.lupin_models import LupinOrder, LupinPatient
    from app.db.spt_models import SptOrder, SptMembership
    return {
        "immunotherapy": (immunotherapy, ImmunotherapyOrder, None, "immunotherapy"),
        "kits": (kits, KitsOrder, None, "kits-consumables"),
        "lupin": (lupin, LupinOrder, LupinPatient, "lupin"),
        "spt": (spt, SptOrder, SptMembership, "spt"),
    }[family]


def membership(model, link, patient_id):
    field = (getattr(link, "master_patient_id", None) if link is not None else None)
    if field is None and link is not None:
        field = link.patient_id
    return (model.id.in_(select(link.order_id).where(field == patient_id))
            if link is not None else model.patient_id == patient_id)


def orders(db, actor, patient_id, family, offset):
    def work():
        order_read_locks(db, actor, family)
        current, patient = patient_scope(db, actor, patient_id)
        base = dict(offset=offset, limit=PAGE)
        if current.role == "doctor" and family != "immunotherapy":
            return dict(**base, state="restricted", explanation="General order-family access is not granted by Patient 360.")
        if current.role != "doctor" and not readable(current, family):
            return dict(**base, state="restricted", explanation="Your saved role does not permit this order family.")
        service, model, link, slug = order_source(family)
        if current.role == "doctor":
            # Reuse the existing private episode delivered-SUB eligibility,
            # without granting Doctor access to general order projections.
            episodes.ready(db)
            page = episodes.it_choices(db, current, patient_id, "", PAGE, offset, commit=False)
            items = [dict(id=item["orderId"], family=family, number=item["orderNumber"],
                          identifiers=[item["suborderId"]], date=None, status="Delivered")
                     for item in page["items"]]
            return dict(**base, state="available", items=items, total=page["total"],
                explanation="Delivered Immunotherapy SUB eligibility only. Order and delivery dates are not exposed "
                            "by this source. Delivery is not administration; clinical report links are not recorded.")
        service.authorize(db, current)
        from app.services.mr_orders import scope
        clauses = [membership(model, link, patient_id), *scope(db, model)]
        if family == "spt":
            # Incomplete SPT entries are creator-private drafts, not saved
            # patient history. Never merge source=spt registrations by name.
            clauses.append(model.status != "Draft")
        total = db.scalar(select(func.count()).select_from(model).where(*clauses))
        rows = db.scalars(select(model).where(*clauses).order_by(model.created_at.desc(), model.id)
                          .limit(PAGE).offset(offset)).all()
        items = []
        with encrypted.crypto_scope(db) as keys:
            for row in rows:
                # Only actor-authorized existing domain projections; minimize
                # before serialization so no prices, contacts or unrelated people leave.
                from app.services.order_lifecycle import read_result
                saved = read_result(service.project(keys, row))
                identifiers = (episodes.saved_suborders(keys, row) if family == "immunotherapy"
                               else [f"Explicit Patient Master membership: {patient.code}", "Line identifier not recorded"])
                delivery = {}
                if readable(current, "shipment"):
                    from app.services.shipments import delivery_facts
                    shipping = delivery_facts(saved)
                    delivery = dict(deliveryState="available", actualDeliveryDate=shipping["actualDeliveryDate"],
                                    shippedAt=shipping["shippedAt"])
                items.append(dict(id=row.id, family=family, number=saved["number"],
                    date=saved.get("date"), status=saved["status"], identifiers=identifiers,
                    detailPath=f"/admin/orders/{slug}/{row.id}", **delivery))
        return dict(**base, state="available", items=items, total=total, explanation=
            "Explicit saved patient memberships only. Order status is not a clinical administration record. "
            "Delivery dates require existing Shipment read access. Delivery-entry timestamps and clinical report "
            "associations are not exposed by these source projections. Unlinked SPT registrations and private drafts are excluded.")
    return transaction(db, work, P360Orders)


def reports(db, actor, patient_id, offset):
    def work():
        order_read_locks(db, actor, "immunotherapy")
        current, _ = patient_scope(db, actor, patient_id)
        base = dict(offset=offset, limit=PAGE)
        if current.role == "doctor":
            clauses = private_appointments(db, current, patient_id)
            clauses = (*clauses, Report.state == "ready")
            source = select(Report).join(Appointment, Appointment.id == Report.appointment_id).where(*clauses)
            total = db.scalar(select(func.count()).select_from(Report).join(
                Appointment, Appointment.id == Report.appointment_id).where(*clauses))
            rows = db.scalars(source.order_by(Report.recorded_at.desc(), Report.id).limit(PAGE).offset(offset)).all()
            return dict(**base, state="available", items=[report_projection(row, patient_id) for row in rows], total=total,
                explanation="Original safely readable allergy PDFs for your own saved appointments. Upload time is not "
                            "test time. Other private patient files are not granted by this page.")
        # There is no general attachment search. Only explicit saved IT
        # prescription links with the independent family AND file-read authority.
        if not readable(current, "immunotherapy") or not allowed(current, "immunotherapy", "read_attachment"):
            return dict(**base, state="restricted", explanation=
                "Private clinical reports are not granted by Patient Master access. Order documents require separate access.")
        from app.db.immunotherapy_models import ImmunotherapyOrder as Order, ImmunotherapyAttachment as Attachment
        from app.db.file_models import FileRecord
        from app.services import immunotherapy
        immunotherapy.authorize(db, current)
        from app.services.mr_orders import scope
        clauses = (Order.patient_id == patient_id, FileRecord.patient_id == patient_id,
                   FileRecord.state == "verified", FileRecord.scanner_status == "clean",
                   FileRecord.imm_finalized.is_(True), *scope(db, Order))
        source = (select(FileRecord, Order.id.label("order_id"), Order.number)
                  .join(Attachment, Attachment.file_id == FileRecord.id)
                  .join(Order, Order.id == Attachment.order_id).where(*clauses))
        total = db.scalar(select(func.count()).select_from(source.subquery()))
        rows = db.execute(source.order_by(FileRecord.created_at.desc(), FileRecord.id, Order.id)
                          .limit(PAGE).offset(offset)).all()
        items = [dict(id=file.id, type=f"Prescription ({file.content_type})",
            source=f"Saved Immunotherapy order {number}", recordedAt=file.created_at,
            sourcePath=f"/admin/orders/immunotherapy/{order_id}") for file, order_id, number in rows]
        return dict(**base, state="available", items=items, total=total, explanation=
            "Explicit finalized prescriptions linked to this patient and a saved order. File creation time is not "
            "a clinical report-submission date. Open the authorized source order to view its document. "
            "Other attachment types have no verified patient-report association; private Doctor/allergy records remain restricted.")
    return transaction(db, work, P360Reports)


def report_source(db, actor, patient_id, appointment_id, report_id, settings):
    """Retain current assignment through the original custody reader's commit."""
    try:
        db.execute(text("SET LOCAL lock_timeout='5s'"))
        db.execute(text("SET LOCAL statement_timeout='10s'"))
        current, _ = patient_scope(db, actor, patient_id)
        if current.role != "doctor":
            fail("This private source is not available to this account.", 403, "access_denied")
        _, appointment = allergy_results.authorized(db, current, appointment_id)
        if appointment.patient_id != patient_id:
            fail("This private source is not available to this account.", 404, "not_found")
        # Same report integrity/storage/participant checks and audit as the
        # existing reader; the current-assignment graph lock remains held.
        return allergy_results.source(db, current, appointment_id, report_id, settings)
    except SQLAlchemyError:
        db.rollback()
        fail("The private source is unavailable. Retry explicitly.")
    except Exception:
        db.rollback()
        raise
