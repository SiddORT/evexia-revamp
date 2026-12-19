from uuid import UUID
import asyncio
from fastapi import APIRouter, BackgroundTasks, Depends, Query, Response, Request, HTTPException
from starlette.concurrency import run_in_threadpool
from sqlalchemy.orm import Session
from app.api.deps import require_roles, require_cookie_origin
from app.db.session import get_db
from app.schemas.allergy_schedules import (
    Appointment, AppointmentPage, Booking, BookingOptions, BookingOutcome, Confirmation,
)
from app.services import allergy_schedules as service
from app.services.allergy_schedule_mail import dispatch_committed
from app.schemas.allergy_results import AllergyResultDetails, AllergyResultInput, AllergyReviewInput, AllergyConductInput
from app.services import allergy_results as results
from app.services import allergy_templates as templates
from app.schemas.allergy_results import AllergyTemplatePage, AllergyEntryTemplate
from app.core.config import get_settings, Settings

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


@router.post("/{appointment_id}/reject", response_model=Appointment, operation_id="rejectMRAllergyTest",
             dependencies=[Depends(require_cookie_origin)])
def reject(appointment_id: UUID, body: Confirmation,
           actor=Depends(require_roles("mr")), db: Session = Depends(get_db)):
    return service.reject(db, actor, appointment_id, body)


@router.get("/{appointment_id}", response_model=AllergyResultDetails, operation_id="getAllergyResultDetails")
def details(appointment_id: UUID, actor=Depends(participant), db: Session = Depends(get_db)):
    return results.detail(db, actor, appointment_id)


@router.post("/{appointment_id}/conducted", response_model=AllergyResultDetails, operation_id="markAllergyTestConducted",
             dependencies=[Depends(require_cookie_origin)])
def conducted(appointment_id: UUID, body: AllergyConductInput, actor=Depends(participant), db: Session = Depends(get_db)):
    return results.conduct(db, actor, appointment_id, body)


@router.get("/{appointment_id}/templates", response_model=AllergyTemplatePage, operation_id="listAllergyEntryTemplates")
def entry_templates(appointment_id: UUID, limit: int = Query(25, ge=1, le=25),
                    offset: int = Query(0, ge=0, le=1000000),
                    actor=Depends(participant), db: Session = Depends(get_db)):
    return templates.choices(db, actor, appointment_id, limit, offset)


@router.get("/{appointment_id}/templates/{template_id}/versions/{version}",
            response_model=AllergyEntryTemplate, operation_id="getAllergyEntryTemplate")
def entry_template(appointment_id: UUID, template_id: UUID, version: int,
                   actor=Depends(participant), db: Session = Depends(get_db)):
    if not 1 <= version <= 2147483647:
        raise HTTPException(422, "Choose a saved template version.")
    return templates.detail(db, actor, appointment_id, template_id, version)


@router.get("/{appointment_id}/templates/{template_id}/versions/{version}/pdf",
            operation_id="downloadAllergyEntryTemplatePdf",
            responses={200: {"content": {"application/pdf": {"schema": {"type": "string", "format": "binary"}}}}})
def entry_template_pdf(appointment_id: UUID, template_id: UUID, version: int,
                       actor=Depends(participant), db: Session = Depends(get_db),
                       settings: Settings = Depends(get_settings)):
    if not 1 <= version <= 2147483647:
        raise HTTPException(422, "Choose a saved template version.")
    from app.services.files import quota
    quota(db, actor, settings)
    data, content_type = templates.pdf(db, actor, appointment_id, template_id, version, settings)
    return Response(data, media_type=content_type, headers={
        "Content-Disposition": f'attachment; filename="stellergo-{template_id}-v{version}.pdf"',
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox; default-src 'none'",
    })


@router.post("/{appointment_id}/results", response_model=AllergyResultDetails, operation_id="saveAllergyTestResults",
             dependencies=[Depends(require_cookie_origin)])
def save_results(appointment_id: UUID, body: AllergyResultInput, actor=Depends(participant), db: Session = Depends(get_db)):
    return results.save(db, actor, appointment_id, body)


@router.post("/{appointment_id}/review", response_model=AllergyResultDetails, operation_id="reviewAllergyTestResults",
             dependencies=[Depends(require_cookie_origin)])
def review_results(appointment_id: UUID, body: AllergyReviewInput,
                   actor=Depends(require_roles("doctor")), db: Session = Depends(get_db)):
    return results.review(db, actor, appointment_id, body)


@router.post("/{appointment_id}/reports", response_model=AllergyResultDetails, operation_id="uploadAllergyTestReport",
             dependencies=[Depends(require_cookie_origin)],
             openapi_extra={"requestBody": {"required": True, "content": {
                 "application/pdf": {"schema": {"type": "string", "format": "binary"}}}}})
async def upload_report(appointment_id: UUID, request: Request, request_id: UUID,
                        actor=Depends(participant), db: Session = Depends(get_db),
                        settings: Settings = Depends(get_settings)):
    # Permission/quota before reading any bytes. Raw PDF only: no multipart parser.
    from app.services.files import quota
    await run_in_threadpool(results.authorized, db, actor, appointment_id)
    await run_in_threadpool(quota, db, actor, settings)
    if request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/pdf":
        raise HTTPException(415, "Choose a PDF report with application/pdf content type, or use manual entry.")
    data = bytearray()
    try:
        async with asyncio.timeout(settings.file_request_timeout_seconds):
            async for chunk in request.stream():
                data.extend(chunk)
                if len(data) > min(results.LIMIT, settings.max_upload_bytes):
                    raise HTTPException(413, "PDF exceeds the 10 MiB report limit.")
    except TimeoutError:
        raise HTTPException(408, "Upload timed out. Your manual draft is unchanged.") from None
    return await run_in_threadpool(results.upload, db, actor, appointment_id, request_id, bytes(data), settings)


@router.get("/{appointment_id}/reports/{report_id}/source", operation_id="readAllergyTestReport",
            responses={200: {"content": {"application/pdf": {"schema": {"type": "string", "format": "binary"}}}}})
def source_report(appointment_id: UUID, report_id: UUID, actor=Depends(participant),
                  db: Session = Depends(get_db), settings: Settings = Depends(get_settings)):
    from app.services.files import quota
    quota(db, actor, settings)
    data = results.source(db, actor, appointment_id, report_id, settings)
    return Response(data, media_type="application/pdf", headers={
        "Content-Disposition": f'attachment; filename="allergy-report-{report_id}.pdf"',
        "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox; default-src 'none'",
    })


@router.post("/{appointment_id}/reports/{report_id}/reconcile", response_model=AllergyResultDetails,
             operation_id="reconcileAllergyTestReport", dependencies=[Depends(require_cookie_origin)])
def reconcile_report(appointment_id: UUID, report_id: UUID, actor=Depends(participant), db: Session = Depends(get_db)):
    return results.reconcile_report(db, actor, appointment_id, report_id)
