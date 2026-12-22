"""Doctor-only private My Day dashboard."""
import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.api.v1.follow_ups import private_response
from app.db.session import get_db
from app.schemas.my_day import (
    EngagementUpdate,
    MyDay,
    MyDaySectionName,
    NotRespondingUpdate,
    PatientEngagement,
)
from app.services import my_day as service

router = APIRouter(prefix="/doctor/my-day", tags=["Doctor My Day"], dependencies=[Depends(private_response)])
doctor = require_roles("doctor")


@router.get("", response_model=MyDay, response_model_exclude_unset=True, operation_id="getDoctorMyDay")
def dashboard(section: MyDaySectionName | None = Query(None),
              offset: int = Query(0, ge=0, le=1000000),
              actor=Depends(doctor), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.dashboard(db, actor, section=section, offset=offset))


@router.get("/patients/{patient_id}", response_model=PatientEngagement, operation_id="getDoctorPatientEngagement")
def engagement(patient_id: uuid.UUID, actor=Depends(doctor), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.engagement(db, actor, patient_id))


@router.post("/patients/{patient_id}", response_model=PatientEngagement, operation_id="updateDoctorPatientEngagement")
def update(patient_id: uuid.UUID, body: EngagementUpdate,
           actor=Depends(doctor), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.update_engagement(db, actor, patient_id, body))


@router.post("/patients/{patient_id}/not-responding", response_model=PatientEngagement,
             operation_id="markDoctorPatientNotResponding")
def not_responding(patient_id: uuid.UUID, body: NotRespondingUpdate,
                   actor=Depends(doctor), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.mark_not_responding(db, actor, patient_id, body))
