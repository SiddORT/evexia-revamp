import uuid
from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.db.session import get_db
from app.schemas.doctor_patients import (
    DoctorPatient,
    DoctorPatientCreated,
    DoctorPatientEnrollment,
    DoctorPatientPage,
    DoctorPatientStatusResult,
    DoctorPatientStatusUpdate,
)
from app.schemas.patients import PatientLanguageChoices
from app.schemas.mrs import PostalResponse
from app.services import doctor_patients, patients, mr_postal

router = APIRouter(prefix="/doctor/patients", tags=["Doctor Patients"])


@router.get("", response_model=DoctorPatientPage, operation_id="listDoctorAssignedPatients")
def listing(response: Response, limit: int = Query(25, ge=1, le=100),
            offset: int = Query(0, ge=0, le=1000000),
            query: str = Query("", max_length=200),
            actor=Depends(require_roles("doctor")), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return doctor_patients.listing(db, actor, limit=limit, offset=offset, query=query)


@router.post("", response_model=DoctorPatientCreated, status_code=201, operation_id="createDoctorAssignedPatient")
def create(body: DoctorPatientEnrollment, response: Response,
           actor=Depends(require_roles("doctor")), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return doctor_patients.create(db, actor, body)


@router.get("/language-choices", response_model=PatientLanguageChoices, operation_id="listDoctorPatientLanguages")
def languages(response: Response, query: str = Query("", max_length=200),
              limit: int = Query(50, ge=1, le=100), cursor: uuid.UUID | None = None,
              actor=Depends(require_roles("doctor")), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return patients.language_choices(db, actor, query, limit, cursor, doctor_workflow=True)


@router.get("/postal/{pin}", response_model=PostalResponse, operation_id="lookupDoctorPatientPincode")
def postal(pin: str, response: Response,
           actor=Depends(require_roles("doctor")), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return mr_postal.lookup(db, actor, pin, resource="doctor_patient")


@router.get("/{patient_id}", response_model=DoctorPatient, operation_id="getDoctorAssignedPatient")
def detail(patient_id: uuid.UUID, response: Response,
           actor=Depends(require_roles("doctor")), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return doctor_patients.detail(db, actor, patient_id)


@router.post("/{patient_id}/status", response_model=DoctorPatientStatusResult, operation_id="updateDoctorAssignedPatientStatus")
def update_status(patient_id: uuid.UUID, body: DoctorPatientStatusUpdate, response: Response,
                  actor=Depends(require_roles("doctor")), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return doctor_patients.update_status(db, actor, patient_id, body)
