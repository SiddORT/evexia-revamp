"""Admin publishing and Doctor-only access to the private Best Practices library."""
import asyncio
import uuid
from tempfile import SpooledTemporaryFile

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.api.deps import require_capability, require_roles
from app.core.config import get_settings
from app.db.session import get_db
from app.schemas.best_practices import BestPracticeArchive, BestPracticeSave
from app.services import best_practice_thumbnails as thumbnails
from app.services import best_practices as service

admin_router = APIRouter(prefix="/admin/best-practices", tags=["Admin Best Practices"])
doctor_router = APIRouter(prefix="/doctor/best-practices", tags=["Doctor Best Practices"])
manage = require_capability("best_practices", "manage")
doctor = require_roles("doctor")


def private(response: Response):
    response.headers["Cache-Control"] = "no-store, private"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"


def _file_response(response: Response, data, content_type):
    private(response)
    response.headers["Content-Disposition"] = "inline; filename=\"best-practice-resource\""
    response.headers["Content-Security-Policy"] = "default-src 'none'; sandbox"
    return Response(content=data, media_type=content_type, headers=dict(response.headers))


@admin_router.get("", operation_id="listAdminBestPractices")
def admin_listing(response: Response, actor=Depends(manage), db: Session = Depends(get_db)):
    private(response)
    return service.transaction(db, lambda: service.listing_admin(db, actor))


@admin_router.get("/doctor-choices", operation_id="listBestPracticeDoctorChoices")
def doctor_choices(response: Response, query: str = Query("", max_length=120),
                   limit: int = Query(100, ge=1, le=200), offset: int = Query(0, ge=0, le=1000000),
                   actor=Depends(manage), db: Session = Depends(get_db)):
    private(response)
    def work():
        service.admin_scope(db, actor)
        needle = query.strip().casefold()
        matches = [
            {"id": str(row.id), "name": row.name, "doctorNumber": row.doctorNumber}
            for row, _user_id in service.eligible_doctors(db)
            if not needle or needle in str(row.name).casefold() or needle in row.doctorNumber.casefold()
        ]
        items = matches[offset:offset + limit]
        db.commit()
        return {"items": items, "total": len(matches), "limit": limit, "offset": offset}
    return service.transaction(db, work)


@admin_router.post("", status_code=201, operation_id="createBestPractice")
def create(body: BestPracticeSave, response: Response, actor=Depends(manage), db: Session = Depends(get_db)):
    private(response)
    return service.transaction(db, lambda: service.save(db, actor, body))


@admin_router.post("/uploads", operation_id="uploadBestPracticeFile")
async def upload(request: Request, response: Response, filename: str = Query(..., min_length=1, max_length=255),
                 actor=Depends(manage), db: Session = Depends(get_db)):
    private(response)
    content_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    # Reject path-like names before the body is accepted.
    try:
        if "/" in filename or "\\" in filename or any(ord(char) < 32 for char in filename):
            raise ValueError()
    except ValueError:
        service.fail("Choose a plain file name.", 422, "best_practices_media")
    settings = get_settings()
    await run_in_threadpool(
        service.transaction, db, lambda: (service.admin_scope(db, actor), db.commit()))
    with SpooledTemporaryFile(max_size=1024 * 1024, mode="w+b") as stream:
        size = 0
        try:
            async with asyncio.timeout(settings.file_request_timeout_seconds):
                async for chunk in request.stream():
                    size += len(chunk)
                    if size > min(settings.max_upload_bytes, service.MAX_BYTES):
                        service.fail("File exceeds the 100 MiB limit.", 413, "best_practices_size")
                    stream.write(chunk)
        except TimeoutError:
            service.fail("Upload timed out. No file was attached.", 408, "best_practices_timeout")
        if not size:
            service.fail("Choose a nonempty PDF, MP4 or WebM file.", 422, "best_practices_media")
        stream.seek(0)
        result = await run_in_threadpool(
            service.transaction, db,
            lambda: service.upload(db, actor, stream, filename, content_type, settings))
    return result


@admin_router.put("/{item_id}", operation_id="updateBestPractice")
def update(item_id: uuid.UUID, body: BestPracticeSave, response: Response,
           actor=Depends(manage), db: Session = Depends(get_db)):
    private(response)
    return service.transaction(db, lambda: service.save(db, actor, body, item_id))


@admin_router.get("/{item_id}/activity", operation_id="getBestPracticeActivity")
def item_activity(item_id: uuid.UUID, response: Response, actor=Depends(manage), db: Session = Depends(get_db)):
    private(response)
    return service.transaction(db, lambda: service.activity(db, actor, item_id))


@admin_router.get("/{item_id}/history", operation_id="getBestPracticeHistory")
def item_history(item_id: uuid.UUID, response: Response, actor=Depends(manage), db: Session = Depends(get_db)):
    private(response)
    return service.transaction(db, lambda: service.history(db, actor, item_id))


@admin_router.get("/{item_id}/revisions/{revision_id}/file", operation_id="readBestPracticeRevisionFile")
def revision_file(item_id: uuid.UUID, revision_id: uuid.UUID, response: Response,
                  actor=Depends(manage), db: Session = Depends(get_db)):
    settings = get_settings()
    data, content_type, _name = service.transaction(
        db, lambda: service.read_admin_file(db, actor, item_id, revision_id, settings))
    return _file_response(response, data, content_type)


@admin_router.get("/{item_id}/thumbnail", operation_id="readAdminBestPracticeThumbnail")
def admin_thumbnail(item_id: uuid.UUID, response: Response, actor=Depends(manage), db: Session = Depends(get_db)):
    settings = get_settings()
    data = service.transaction(db, lambda: thumbnails.read_admin_thumbnail(db, actor, item_id, settings))
    return _file_response(response, data, "image/jpeg")


@admin_router.post("/{item_id}/archive", operation_id="archiveBestPractice")
def archive(item_id: uuid.UUID, body: BestPracticeArchive, response: Response,
            actor=Depends(manage), db: Session = Depends(get_db)):
    private(response)
    return service.transaction(db, lambda: service.archive(db, actor, item_id, body.expectedVersion))


@doctor_router.get("", operation_id="listDoctorBestPractices")
def doctor_listing(response: Response, actor=Depends(doctor), db: Session = Depends(get_db)):
    private(response)
    return service.transaction(db, lambda: service.listing_doctor(db, actor))


@doctor_router.post("/{revision_id}/open", operation_id="openDoctorBestPractice")
def opened(revision_id: uuid.UUID, response: Response, actor=Depends(doctor), db: Session = Depends(get_db)):
    private(response)
    return service.transaction(db, lambda: service.progress(db, actor, revision_id))


@doctor_router.post("/{revision_id}/complete", operation_id="completeDoctorBestPractice")
def complete(revision_id: uuid.UUID, response: Response, actor=Depends(doctor), db: Session = Depends(get_db)):
    private(response)
    return service.transaction(db, lambda: service.progress(db, actor, revision_id, complete=True))


@doctor_router.get("/{revision_id}/thumbnail", operation_id="readDoctorBestPracticeThumbnail")
def thumbnail(revision_id: uuid.UUID, response: Response, actor=Depends(doctor), db: Session = Depends(get_db)):
    settings = get_settings()
    data = service.transaction(db, lambda: thumbnails.read_doctor_thumbnail(db, actor, revision_id, settings))
    return _file_response(response, data, "image/jpeg")


@doctor_router.get("/{revision_id}/file", operation_id="readDoctorBestPracticeFile")
def file(revision_id: uuid.UUID, response: Response, actor=Depends(doctor), db: Session = Depends(get_db)):
    settings = get_settings()
    data, content_type, _name = service.transaction(
        db, lambda: service.read_file(db, actor, revision_id, settings))
    return _file_response(response, data, content_type)
