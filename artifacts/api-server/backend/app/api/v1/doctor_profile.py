from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.db.session import get_db
from app.schemas.doctor_profile import DoctorSelfProfile
from app.services.doctor_profile import profile

router = APIRouter(prefix="/doctor/profile", tags=["Doctor Profile"])


@router.get("", response_model=DoctorSelfProfile, operation_id="getDoctorSelfProfile")
def self_profile(response: Response, actor=Depends(require_roles("doctor")),
                 db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return profile(db, actor)
