from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.db.session import get_db
from app.schemas.doctor_patients import DoctorPatientPage
from app.services import doctor_patients

router = APIRouter(prefix="/doctor/patients", tags=["Doctor Patients"])


@router.get("", response_model=DoctorPatientPage, operation_id="listDoctorAssignedPatients")
def listing(response: Response, limit: int = Query(25, ge=1, le=100),
            offset: int = Query(0, ge=0, le=1000000),
            actor=Depends(require_roles("doctor")), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return doctor_patients.listing(db, actor, limit=limit, offset=offset)
