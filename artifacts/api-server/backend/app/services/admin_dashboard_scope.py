"""Saved-owner/current-territory predicates; never a territory access grant."""
from sqlalchemy import or_, select
from app.db.mr_models import MRDirectory, MRZoneAssignment
from app.db.doctor_models import DoctorDirectory
from app.db.patient_models import PatientDirectory
from app.db.lupin_models import LupinOrder, LupinPatient
from app.db.spt_models import SptOrder, SptMembership
from app.services.mr_dashboard import presented_status
from app.services.order_lifecycle import filter_status


def clauses(model, filters, start=None, end=None):
    result = [model.status.notin_(("Draft", "Cancelled")), *owner_clauses(model, filters),
              ~select(DoctorDirectory.id).where(
                  DoctorDirectory.id == model.doctor_id,
                  DoctorDirectory.deleted_at.is_not(None)).exists()]
    if hasattr(model, "patient_id"):
        result.append(~select(PatientDirectory.id).where(
            PatientDirectory.id == model.patient_id,
            PatientDirectory.deleted_at.is_not(None)).exists())
    # A multi-patient order is excluded as a whole if any saved master Patient
    # was deleted. Never prorate its saved invoice or alter payment history.
    membership = LupinPatient if model is LupinOrder else SptMembership if model is SptOrder else None
    if membership is not None:
        patient_id = membership.patient_id if model is LupinOrder else membership.master_patient_id
        result.append(~select(membership.order_id).join(
            PatientDirectory, PatientDirectory.id == patient_id).where(
                membership.order_id == model.id,
                PatientDirectory.deleted_at.is_not(None)).exists())
    if start is not None:
        result.extend((model.date >= start, model.date <= end))
    if filters["status"]:
        value = filters["status"]
        result.append(model.status.in_(("Confirmed", "Saved", "Pending")) if value == "Pending"
                      else filter_status(model.status, value))
    return result


def owner_clauses(model, filters):
    result = [~select(MRDirectory.id).where(
        MRDirectory.id == model.mr_id, MRDirectory.deleted_at.is_not(None)).exists()]
    if filters["mrId"]:
        result.append(model.mr_id == filters["mrId"])
    # Optional explicit owner set for callers that match territory themselves.
    if filters.get("mrIds") is not None:
        result.append(model.mr_id.in_(filters["mrIds"]))
    if filters["zoneId"]:
        # EXISTS/IN semijoins: legacy multi-Zone membership never multiplies an
        # order. Unreviewed assignments remain saved facts, not inferred breadth.
        assignments = select(MRZoneAssignment.mr_id).where(
            MRZoneAssignment.zone_id == filters["zoneId"])
        no_members = ~select(MRZoneAssignment.mr_id).where(
            MRZoneAssignment.mr_id == MRDirectory.id).exists()
        owners = select(MRDirectory.id).where(
            MRDirectory.deleted_at.is_(None),
            or_(MRDirectory.id.in_(assignments),
                (MRDirectory.zoneId == filters["zoneId"]) & no_members))
        result.append(model.mr_id.in_(owners))
    return result


def selected(kind, filters):
    return not filters["kind"] or kind == filters["kind"]


def normalized(value):
    return presented_status(value)
