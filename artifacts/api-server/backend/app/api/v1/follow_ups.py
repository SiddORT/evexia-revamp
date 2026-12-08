"""Doctor-only follow-up scheduling and management endpoints."""
import uuid
from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.db.session import get_db
from app.schemas.follow_ups import (
    FollowUpCreate,
    FollowUpMode,
    FollowUpPage,
    FollowUpRecord,
    FollowUpStatus,
    FollowUpStatusUpdate,
    FollowUpType,
)
from app.services import follow_ups as service


def private_response(response: Response):
    response.headers["Cache-Control"] = "no-store, private"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"


router = APIRouter(prefix="/doctor/follow-ups", tags=["Doctor Follow-ups"], dependencies=[Depends(private_response)])
doctor = require_roles("doctor")


@router.get("", response_model=FollowUpPage, operation_id="listDoctorFollowUps")
def listing(
    patient_id: uuid.UUID | None = Query(None, alias="patientId"),
    mode: FollowUpMode | None = Query(None),
    followup_type: FollowUpType | None = Query(None, alias="type"),
    status: FollowUpStatus | None = Query(None),
    limit: int = Query(25, ge=1, le=100),
    offset: int = Query(0, ge=0, le=1000000),
    actor=Depends(doctor),
    db: Session = Depends(get_db),
):
    return service.transaction(
        db,
        lambda: service.listing(
            db,
            actor,
            patient_id=patient_id,
            mode=mode,
            followup_type=followup_type,
            status=status,
            limit=limit,
            offset=offset,
        ),
    )


@router.post("", response_model=FollowUpRecord, status_code=201, operation_id="createDoctorFollowUp")
def create(body: FollowUpCreate, actor=Depends(doctor), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.create(db, actor, body))


@router.patch("/{followup_id}/status", response_model=FollowUpRecord, operation_id="updateDoctorFollowUpStatus")
def update_status(
    followup_id: uuid.UUID,
    body: FollowUpStatusUpdate,
    actor=Depends(doctor),
    db: Session = Depends(get_db),
):
    return service.transaction(db, lambda: service.update_status(db, actor, followup_id, body))
