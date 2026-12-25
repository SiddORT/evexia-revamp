"""Just enough identity for the two history pages, each behind its own View grant."""
import uuid

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.api.deps import current_identity, workspace_router
from app.db.session import get_db
from app.services import directory_runtime, doctors, patients
from app.services.capability_policy import authorize

router = APIRouter(prefix="/admin/history-references", tags=["History pages"], dependencies=[Depends(workspace_router({
    "patient_reference": (("patient_dosage_history", "view"),),
    "doctor_reference": (("doctor_payment_history", "view"),),
}))])


@router.get("/patients/{patient_id}", operation_id="getPatientDosageHistoryReference")
def patient_reference(patient_id: uuid.UUID, response: Response,
                      actor=Depends(current_identity), db: Session = Depends(get_db)):
    def work():
        authorize(db, actor, "patient_dosage_history", "view", error=patients.PatientError)
        directory_runtime.ready(db)
        record = patients.projection(db, patients.find(db, patient_id))
        db.commit()
        return {key: record.get(key) for key in ("name", "code", "doctorName", "mrName", "zoneName")}
    response.headers["Cache-Control"] = "no-store"
    return patients.transaction(db, work)


@router.get("/doctors/{doctor_id}", operation_id="getDoctorPaymentHistoryReference")
def doctor_reference(doctor_id: uuid.UUID, response: Response,
                     actor=Depends(current_identity), db: Session = Depends(get_db)):
    def work():
        authorize(db, actor, "doctor_payment_history", "view", error=doctors.DoctorError)
        directory_runtime.ready(db)
        record = doctors.projection(db, doctors.find(db, doctor_id))
        db.commit()
        return {key: record.get(key) for key in ("name", "registrationNumber", "clinicName")}
    response.headers["Cache-Control"] = "no-store"
    return doctors.transaction(db, work)
