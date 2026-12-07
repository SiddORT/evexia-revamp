"""Exact Doctor-only operations. No management clinical route exists."""
import uuid
from tempfile import SpooledTemporaryFile
from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool
from app.api.deps import require_roles
from app.core.config import get_settings
from app.db.session import get_db
from app.schemas.episodes import (
    EpisodeCreate, EpisodeRecord, EpisodePage, EpisodeRecovery, EpisodeUpload,
    EpisodePatientPage, EpisodeSymptomPage, EpisodeITPage, EpisodeListingPage,
)
from app.services import episodes as service, episode_images as images


def private_response(response: Response):
    response.headers["Cache-Control"] = "no-store, private"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"


router = APIRouter(prefix="/doctor/episodes", tags=["Doctor Episodes"], dependencies=[Depends(private_response)])
doctor = require_roles("doctor")


@router.get("", response_model=EpisodeListingPage, operation_id="listSavedDoctorEpisodes")
def saved_listing(patient_id: uuid.UUID | None = Query(None, alias="patientId"),
                  limit: int = Query(25, ge=1, le=25), offset: int = Query(0, ge=0, le=1000000),
                  actor=Depends(doctor), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.saved_listing(db, actor, patient_id, limit, offset))


@router.get("/patients", response_model=EpisodePatientPage, operation_id="listEpisodePatients")
def patients(query: str = Query("", max_length=200), limit: int = Query(25, ge=1, le=25),
             cursor: uuid.UUID | None = None, actor=Depends(doctor), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.patients(db, actor, query, limit, cursor))


@router.get("/symptoms", response_model=EpisodeSymptomPage, operation_id="listEpisodeSymptoms")
def symptoms(query: str = Query("", max_length=200), limit: int = Query(25, ge=1, le=25),
             cursor: uuid.UUID | None = None, actor=Depends(doctor), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.symptom_choices(db, actor, query, limit, cursor))


@router.get("/patients/{patient_id}/it-suborders", response_model=EpisodeITPage, operation_id="listEpisodeDeliveredSuborders")
def it_suborders(patient_id: uuid.UUID, query: str = Query("", max_length=200),
                 limit: int = Query(25, ge=1, le=25), offset: int = Query(0, ge=0, le=1000000),
                 actor=Depends(doctor), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.it_choices(db, actor, patient_id, query, limit, offset))


@router.get("/patients/{patient_id}", response_model=EpisodePage, operation_id="listDoctorEpisodes")
def listing(patient_id: uuid.UUID, limit: int = Query(25, ge=1, le=25),
            offset: int = Query(0, ge=0, le=1000000), actor=Depends(doctor), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.listing(db, actor, patient_id, limit, offset))


@router.post("", response_model=EpisodeRecord, status_code=201, operation_id="createDoctorEpisode")
def create(body: EpisodeCreate, actor=Depends(doctor), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.create(db, actor, body))


@router.get("/requests/{request_id}", response_model=EpisodeRecovery, operation_id="recoverDoctorEpisode")
def recover(request_id: uuid.UUID, actor=Depends(doctor), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.recover(db, actor, request_id))


@router.post("/patients/{patient_id}/images", response_model=EpisodeUpload, operation_id="uploadEpisodePhoto",
             openapi_extra={"requestBody": {"required": True, "content": {
                 media: {"schema": {"type": "string", "format": "binary"}} for media in images.MEDIA}}})
async def upload(patient_id: uuid.UUID, request: Request, actor=Depends(doctor), db: Session = Depends(get_db)):
    settings = get_settings()
    media = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if media not in images.MEDIA:
        service.fail("Choose a JPEG, PNG or WebP image.", 415, "episode_media")
    def authorize():
        current = service.actor_scope(db, actor)
        service.patient_scope(db, current, patient_id)
        db.commit()
    await run_in_threadpool(service.transaction, db, authorize)
    with SpooledTemporaryFile(max_size=1024 * 1024, mode="w+b") as stream:
        size = 0
        async for chunk in request.stream():
            size += len(chunk)
            if size > min(settings.max_upload_bytes, images.MAX_BYTES):
                service.fail("Choose a photo up to 5 MiB.", 413, "episode_size")
            stream.write(chunk)
        if not size:
            service.fail("Choose a nonempty photo.", 422, "episode_media")
        stream.seek(0)
        return await run_in_threadpool(images.upload, db, actor, patient_id, stream, media, settings)


@router.get("/{episode_id}/images/{image_id}", operation_id="readEpisodePhoto",
            responses={200: {"content": {media: {"schema": {"type": "string", "format": "binary"}} for media in images.MEDIA}}})
def image(episode_id: uuid.UUID, image_id: uuid.UUID, actor=Depends(doctor), db: Session = Depends(get_db)):
    data, media = images.read(db, actor, episode_id, image_id, get_settings())
    return Response(data, media_type=media, headers={
        "Cache-Control": "no-store, private", "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "inline", "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": "default-src 'none'; sandbox",
    })
