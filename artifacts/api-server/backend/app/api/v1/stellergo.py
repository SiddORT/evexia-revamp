import asyncio
import uuid
from fastapi import APIRouter, Depends, Query, Request, Response, HTTPException
from sqlalchemy.orm import Session
from app.api.deps import require_permissions
from app.core.config import get_settings, Settings
from app.db.session import get_db
from app.schemas.stellergo import StellergoSave, StellergoTemplate, StellergoPage, StellergoLanguagePage, StellergoPhoto
from app.services.auth import Identity
from app.services import stellergo as service

router = APIRouter(prefix="/admin/stellergo", tags=["Stellergo Kit Test"])
protected = require_permissions("admin.access")


@router.get("/languages", response_model=StellergoLanguagePage, operation_id="stellergoLanguages")
def languages(query: str = Query("", max_length=200), limit: int = Query(25, ge=1, le=100),
              offset: int = Query(0, ge=0, le=1000000), actor: Identity = Depends(protected), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.languages(db, actor, query, limit, offset), action="languages")


@router.get("", response_model=StellergoPage, operation_id="listStellergoTemplates")
def listing(limit: int = Query(10, ge=1, le=25), offset: int = Query(0, ge=0, le=1000000),
            actor: Identity = Depends(protected), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.listing(db, actor, limit, offset), action="listing")


@router.post("", response_model=StellergoTemplate, operation_id="saveStellergoTemplate")
def save(body: StellergoSave, actor: Identity = Depends(protected), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.save(db, actor, body), action="save")


@router.get("/{template_id}", response_model=StellergoTemplate, operation_id="getStellergoTemplate")
def detail(template_id: uuid.UUID, version: int | None = Query(None, ge=1),
           actor: Identity = Depends(protected), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.detail(db, actor, template_id, version), action="detail")


@router.post("/{template_id}/photos", response_model=StellergoPhoto, operation_id="uploadStellergoPhoto",
             openapi_extra={"requestBody": {"required": True, "content": {
                 mime: {"schema": {"type": "string", "format": "binary"}} for mime in ("image/jpeg", "image/png", "image/webp")}}})
async def upload(template_id: uuid.UUID, request: Request, filename: str = Query(min_length=1, max_length=200),
                 actor: Identity = Depends(protected), db: Session = Depends(get_db),
                 settings: Settings = Depends(get_settings)):
    # Fresh authoritative identity BEFORE consuming any upload bytes.
    service.transaction(db, lambda: service.authorize(db, actor), action="authorize")
    db.commit()
    media = request.headers.get("content-type", "")
    if media not in ("image/jpeg", "image/png", "image/webp"):
        raise HTTPException(415, "Choose a raw JPEG, PNG or WebP photograph.")
    limit = min(settings.max_upload_bytes, 10 * 1024 * 1024)
    chunks, size = [], 0
    try:
        async with asyncio.timeout(30):
            async for chunk in request.stream():
                size += len(chunk)
                if size > limit:
                    raise HTTPException(413, "Photograph exceeds the configured limit (maximum 10 MiB).")
                chunks.append(chunk)
    except TimeoutError:
        raise HTTPException(408, "Photograph upload timed out. Retry explicitly.") from None
    return service.transaction(db, lambda: service.upload(
        db, actor, template_id, b"".join(chunks), filename, media, settings), action="upload")


@router.get("/{template_id}/photos/{asset_id}", response_class=Response, operation_id="getStellergoPhoto",
            responses={200: {"content": {mime: {"schema": {"type": "string", "format": "binary"}}
                                        for mime in ("image/jpeg", "image/png", "image/webp")}}})
def photo(template_id: uuid.UUID, asset_id: uuid.UUID, actor: Identity = Depends(protected),
          db: Session = Depends(get_db), settings: Settings = Depends(get_settings)):
    data, content_type = service.transaction(db, lambda: service.photo(db, actor, template_id, asset_id, settings), action="photo")
    return Response(data, media_type=content_type, headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})
