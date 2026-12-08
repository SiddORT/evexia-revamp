"""Authenticated Doctor Customer Spotlight; never public publishing."""
import uuid
from datetime import date, datetime
from typing import Literal
from tempfile import SpooledTemporaryFile
from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool
from app.api.deps import require_roles
from app.core.config import get_settings
from app.db.session import get_db
from app.schemas.immunotherapy import Dosage
from app.schemas.spotlight import (
    SpotlightCreate, SpotlightRecord, SpotlightPage, SpotlightPatientPage,
    SpotlightCategoryPage, SpotlightRecovery, SpotlightUpload, SpotlightEdit,
    SpotlightDownload, DoctorReportDownload, DoctorDownloadPage, SpotlightDeleted,
)
from app.schemas.downloads import DownloadEvidence
from app.services import doctor_downloads, spotlight_revisions
from app.services import spotlight as service, spotlight_images as images
from app.services import spotlight_presentations as presentations, spotlight_consent as consent
from app.schemas.spotlight_consent import (
    PresentationInput, ConsentReview, ConsentRequest, SpotlightDisclosure,
    SpotlightConsentReviewResult, SpotlightConsentRequestResult, SpotlightConsentHistory,
)


def private_response(response: Response):
    response.headers["Cache-Control"] = "no-store, private"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"


router = APIRouter(prefix="/doctor/testimonials", tags=["Doctor Customer Spotlight"],
                   dependencies=[Depends(private_response)])
doctor = require_roles("doctor")


@router.get("/download-logs", response_model=DoctorDownloadPage, operation_id="listDoctorDownloadLogs")
def download_history(limit: int = Query(25, ge=1, le=50), offset: int = Query(0, ge=0, le=1000000),
                     start: datetime | None = None, end: datetime | None = None,
                     format: Literal["PDF", "CSV", "XLSX"] | None = None,
                     actor=Depends(doctor), db: Session = Depends(get_db)):
    if any(value and value.tzinfo is None for value in (start, end)):
        service.fail("Date filters require a timezone.", 422, "spotlight_date")
    return service.transaction(db, lambda: doctor_downloads.history(db, actor, limit, offset, start, end, format))


@router.post("/report-downloads", response_model=DownloadEvidence, operation_id="initiateDoctorReportDownload")
def report_download(body: DoctorReportDownload, actor=Depends(doctor), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: doctor_downloads.allergy(db, actor, body, get_settings()))


@router.post("/{testimonial_id}/downloads", response_model=DownloadEvidence, operation_id="initiateDoctorTestimonialDownload")
def testimonial_download(testimonial_id: uuid.UUID, body: SpotlightDownload, actor=Depends(doctor), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: doctor_downloads.testimonial(db, actor, testimonial_id, body))


@router.post("/{testimonial_id}/edits", response_model=SpotlightRecord, operation_id="editDoctorTestimonial")
def edit_testimonial(testimonial_id: uuid.UUID, body: SpotlightEdit, actor=Depends(doctor), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: spotlight_revisions.edit(db, actor, testimonial_id, body))


@router.get("/{testimonial_id}/edits/{request_id}", response_model=SpotlightRecovery, operation_id="recoverDoctorTestimonialEdit")
def recover_edit(testimonial_id: uuid.UUID, request_id: uuid.UUID, actor=Depends(doctor), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: spotlight_revisions.recover(db, actor, testimonial_id, request_id))


@router.get("", response_model=SpotlightPage, operation_id="listDoctorTestimonials")
def listing(limit: int = Query(12, ge=1, le=25), offset: int = Query(0, ge=0, le=1000000),
            categoryId: uuid.UUID | None = None, dosage: Dosage | None = None,
            successOnly: bool = False, dateFrom: date | None = None, dateTo: date | None = None,
            actor=Depends(doctor), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.listing(db, actor, limit, offset, categoryId, dosage,
                                                          successOnly, dateFrom, dateTo))


@router.post("/consent-review", response_model=SpotlightConsentReviewResult, operation_id="reviewDoctorTestimonialConsent")
def consent_review(body: ConsentReview, actor=Depends(doctor), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: consent.review(db, actor, body.testimonialIds, get_settings()))


@router.post("/consent-requests", response_model=SpotlightConsentRequestResult, operation_id="requestDoctorTestimonialConsent")
def consent_request(body: ConsentRequest, actor=Depends(doctor), db: Session = Depends(get_db)):
    from app.services.password_recovery import rate_limit
    from app.services.spotlight_capability import require
    service.transaction(db, lambda: require(db))
    if not rate_limit(db, get_settings(), "testimonial-doctor-send", [str(actor.user.id)], 20):
        service.fail("Too many consent requests. Please try again later.", 429, "spotlight_rate")
    return service.transaction(db, lambda: consent.request(db, actor, body, get_settings()))


@router.get("/{testimonial_id}/presentation", response_model=SpotlightDisclosure, response_model_exclude_unset=True, operation_id="getDoctorTestimonialPresentation")
def presentation(testimonial_id: uuid.UUID, actor=Depends(doctor), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: presentations.presentation(db, actor, testimonial_id))


@router.post("/{testimonial_id}/presentation", response_model=SpotlightDisclosure, response_model_exclude_unset=True, operation_id="selectDoctorTestimonialPresentation")
def select_presentation(testimonial_id: uuid.UUID, body: PresentationInput,
                        actor=Depends(doctor), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: presentations.presentation(db, actor, testimonial_id, body.templateId,
                                                                      body.expectedVersion, body.expectedDisclosureHash))


@router.get("/{testimonial_id}/consent-history", response_model=SpotlightConsentHistory, operation_id="getDoctorTestimonialConsentHistory")
def consent_history(testimonial_id: uuid.UUID, actor=Depends(doctor), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: consent.history(db, actor, testimonial_id))


@router.post("", response_model=SpotlightRecord, status_code=201, operation_id="createDoctorTestimonial")
def create(body: SpotlightCreate, actor=Depends(doctor), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.create(db, actor, body))


@router.get("/patients", response_model=SpotlightPatientPage, operation_id="listSpotlightPatients")
def patients(query: str = Query("", max_length=100), limit: int = Query(25, ge=1, le=25),
             cursor: uuid.UUID | None = None, actor=Depends(doctor), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.patients(db, actor, query, limit, cursor))


@router.get("/categories", response_model=SpotlightCategoryPage, operation_id="listSpotlightCategories")
def categories(query: str = Query("", max_length=100), limit: int = Query(25, ge=1, le=25),
               cursor: uuid.UUID | None = None, actor=Depends(doctor), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.categories(db, actor, query, limit, cursor))


@router.get("/requests/{request_id}", response_model=SpotlightRecovery, operation_id="recoverDoctorTestimonial")
def recover(request_id: uuid.UUID, actor=Depends(doctor), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.recover(db, actor, request_id))


@router.post("/patients/{patient_id}/images", response_model=SpotlightUpload, status_code=201,
             operation_id="uploadSpotlightImage",
             openapi_extra={"requestBody": {"required": True, "content": {
                 media: {"schema": {"type": "string", "format": "binary"}}
                 for media in images.MEDIA}}})
async def upload(patient_id: uuid.UUID, request: Request, actor=Depends(doctor), db: Session = Depends(get_db)):
    settings = get_settings()
    media = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if media not in images.MEDIA:
        service.fail("Choose a JPEG, PNG or WebP image.", 415, "spotlight_media")
    # Authorize current assignment before accepting bytes, and again at reservation/publication.
    def authorized():
        current = service.actor_scope(db, actor)
        service.patient_scope(db, current, patient_id)
        db.commit()
    await run_in_threadpool(service.transaction, db, authorized)
    with SpooledTemporaryFile(max_size=1024 * 1024, mode="w+b") as stream:
        size = 0
        async for chunk in request.stream():
            size += len(chunk)
            if size > min(settings.max_upload_bytes, images.MAX_BYTES):
                service.fail("Choose an image up to 5 MiB.", 413, "spotlight_size")
            stream.write(chunk)
        if size == 0:
            service.fail("Choose a nonempty image.", 422, "spotlight_media")
        stream.seek(0)
        return await run_in_threadpool(images.upload, db, actor, patient_id, stream, media, settings)


@router.get("/{testimonial_id}/images/{image_id}", operation_id="readSpotlightImage",
            responses={200: {"content": {media: {"schema": {"type": "string", "format": "binary"}}
                                         for media in images.MEDIA}}})
def image(testimonial_id: uuid.UUID, image_id: uuid.UUID, actor=Depends(doctor), db: Session = Depends(get_db)):
    data, media = images.read(db, actor, testimonial_id, image_id, get_settings())
    return Response(data, media_type=media, headers={
        "Cache-Control": "no-store, private", "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "inline", "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": "default-src 'none'; sandbox",
    })


@router.get("/{testimonial_id}", response_model=SpotlightRecord, operation_id="getDoctorTestimonial")
def detail(testimonial_id: uuid.UUID, actor=Depends(doctor), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.detail(db, actor, testimonial_id))


@router.delete("/{testimonial_id}", response_model=SpotlightDeleted, operation_id="deleteDoctorTestimonial")
def delete_testimonial(testimonial_id: uuid.UUID, actor=Depends(doctor), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.delete(db, actor, testimonial_id))
