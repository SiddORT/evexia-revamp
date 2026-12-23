"""Private read-only Doctor Dashboard reporting."""
from datetime import date

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.api.v1.follow_ups import private_response
from app.db.session import get_db
from app.schemas.doctor_dashboard import DoctorDashboard, DoctorDashboardDetails, Period
from app.services import doctor_dashboard as service

router = APIRouter(
    prefix="/doctor/dashboard",
    tags=["Doctor Dashboard"],
    dependencies=[Depends(private_response)],
)
doctor = require_roles("doctor")


@router.get("", response_model=DoctorDashboard, operation_id="getDoctorDashboard")
def report(
    response: Response,
    period: Period = Query("30d"),
    start: date | None = Query(None),
    end: date | None = Query(None),
    actor=Depends(doctor),
    db: Session = Depends(get_db),
):
    response.headers["Cache-Control"] = "no-store, private"
    return service.transaction(db, lambda: service.report(db, actor, period, start, end))


@router.get("/details", response_model=DoctorDashboardDetails,
            operation_id="getDoctorDashboardDetails")
def details(
    response: Response,
    period: Period = Query("30d"),
    kind: str = Query(min_length=1, max_length=24),
    bucket: str = Query(min_length=1, max_length=40),
    start: date | None = Query(None),
    end: date | None = Query(None),
    actor=Depends(doctor),
    db: Session = Depends(get_db),
):
    response.headers["Cache-Control"] = "no-store, private"
    return service.transaction(db, lambda: service.details(db, actor, period, kind, bucket, start, end))
