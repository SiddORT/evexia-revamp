from uuid import UUID
from fastapi import APIRouter, BackgroundTasks, Depends, Query, Response
from sqlalchemy.orm import Session
from app.api.deps import require_roles, require_cookie_origin
from app.db.session import get_db
from app.schemas.allergy_schedules import (
    Appointment, AppointmentPage, Booking, BookingOptions, BookingOutcome, Confirmation,
)
from app.services import allergy_schedules as service
from app.services.allergy_schedule_mail import dispatch_committed

router = APIRouter(prefix="/allergy-tests", tags=["Allergy Test Scheduling"])
participant = require_roles("doctor", "mr")


def no_store(response: Response):
    response.headers["Cache-Control"] = "no-store"


router.dependencies.append(Depends(no_store))


@router.get("", response_model=AppointmentPage, operation_id="listOwnAllergyTests")
def listing(month: str = Query(pattern=r"^(?:[2-9][0-9]{3})-(?:0[1-9]|1[0-2])$"),
            limit: int = Query(100, ge=1, le=100), offset: int = Query(0, ge=0, le=1000000),
            actor=Depends(participant), db: Session = Depends(get_db)):
    # December 9999 cannot form the exclusive upper month boundary.
    from fastapi import HTTPException
    if month == "9999-12":
        raise HTTPException(422, "Select a supported calendar month.")
    return service.listing(db, actor, month, limit, offset)


@router.get("/options", response_model=BookingOptions, operation_id="getDoctorAllergyBookingOptions")
def options(limit: int = Query(50, ge=1, le=100), offset: int = Query(0, ge=0, le=1000000),
            actor=Depends(require_roles("doctor")), db: Session = Depends(get_db)):
    return service.options(db, actor, limit, offset)


@router.get("/requests/{request_id}", response_model=BookingOutcome, operation_id="reconcileDoctorAllergyBooking")
def reconcile(request_id: UUID, actor=Depends(require_roles("doctor")), db: Session = Depends(get_db)):
    return service.reconcile(db, actor, request_id)


@router.post("", response_model=Appointment, status_code=201, operation_id="scheduleDoctorAllergyTest",
             dependencies=[Depends(require_cookie_origin)])
def create(body: Booking, background: BackgroundTasks,
           actor=Depends(require_roles("doctor")), db: Session = Depends(get_db)):
    result, event_id = service.create(db, actor, body)
    if event_id:
        background.add_task(dispatch_committed, event_id)
    return result


@router.post("/{appointment_id}/confirm", response_model=Appointment, operation_id="confirmMRAllergyTest",
             dependencies=[Depends(require_cookie_origin)])
def confirm(appointment_id: UUID, body: Confirmation, background: BackgroundTasks,
            actor=Depends(require_roles("mr")), db: Session = Depends(get_db)):
    result, event_id = service.confirm(db, actor, appointment_id, body)
    if event_id:
        background.add_task(dispatch_committed, event_id)
    return result
