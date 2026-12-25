import asyncio
import uuid
from typing import Literal
from fastapi import APIRouter, Depends, Path, Query, Request, Response, HTTPException
from sqlalchemy.orm import Session
from app.api.deps import workspace_router
from app.core.config import get_settings, Settings
from app.db.session import get_db
from app.schemas.stellergo import StellergoSave, StellergoTemplate, StellergoPage, StellergoLanguagePage
from app.schemas.stellergo import StellergoAllergenSave, StellergoAllergen, StellergoAllergenPage, StellergoPdfFailure
from app.schemas.stellergo import StellergoNameSuggestionRequest, StellergoNameSuggestions
from app.schemas.stellergo import StellergoAllergenStatus
from app.schemas.stellergo import StellergoSeedStep, StellergoSeedStatus
from app.schemas.stellergo import StellergoZonePage, StellergoTransferReview, StellergoTransferResult
from app.schemas.stellergo import StellergoVisibility, StellergoVisibilityInput
from app.services.auth import Identity
from app.services import stellergo as service
from app.services import stellergo_library as library, stellergo_pdf as pdf_service

router = APIRouter(prefix="/admin/stellergo", tags=["Stellergo Kit Test"])
def _grants(*actions):
    return tuple(("stellergo", action) for action in actions)


# Unlisted endpoints (first-time library setup) stay with the protected Super Admin.
protected = workspace_router({
    **{name: _grants(None) for name in (
        "languages", "language_labels", "library_languages", "listing", "allergens", "zone_choices",
        "library_zones", "allergen", "allergen_photo", "detail", "photo", "pdf")},
    **{name: _grants("add", "edit") for name in ("save", "save_allergen", "name_suggestions", "upload")},
    **{name: _grants("add", "edit", "export") for name in ("persist_pdf", "pdf_failure")},
    **{name: _grants("status") for name in ("allergen_status", "visibility")},
    "library_export": _grants("export"),
    **{name: _grants("import") for name in ("library_sample", "library_import_review", "library_import_commit")},
})


@router.get("/languages", response_model=StellergoLanguagePage, operation_id="stellergoLanguages")
def languages(query: str = Query("", max_length=200), limit: int = Query(25, ge=1, le=100),
              offset: int = Query(0, ge=0, le=1000000), actor: Identity = Depends(protected), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.languages(db, actor, query, limit, offset), action="languages")


@router.get("/languages/labels", response_model=StellergoLanguagePage, operation_id="stellergoLanguageLabels")
def language_labels(ids: str = Query(min_length=36, max_length=3699),
                    actor: Identity = Depends(protected), db: Session = Depends(get_db)):
    try:
        values = [uuid.UUID(value) for value in ids.split(",")]
    except ValueError:
        raise HTTPException(422, "Provide one to 100 distinct language UUIDs.") from None
    if not 1 <= len(values) <= 100 or len(set(values)) != len(values):
        raise HTTPException(422, "Provide one to 100 distinct language UUIDs.")
    return service.transaction(db, lambda: service.language_labels(db, actor, values), action="languages")


@router.get("", response_model=StellergoPage, operation_id="listStellergoTemplates")
def listing(limit: int = Query(10, ge=1, le=25), offset: int = Query(0, ge=0, le=1000000),
            actor: Identity = Depends(protected), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.listing(db, actor, limit, offset), action="listing")


@router.post("", response_model=StellergoTemplate, operation_id="saveStellergoTemplate")
def save(body: StellergoSave, actor: Identity = Depends(protected), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.save(db, actor, body), action="save")


@router.get("/allergens", response_model=StellergoAllergenPage, operation_id="listStellergoAllergens")
def allergens(query: str = Query("", max_length=200), limit: int = Query(25, ge=1, le=100),
              offset: int = Query(0, ge=0, le=1000000), actor: Identity = Depends(protected),
              db: Session = Depends(get_db), language_id: uuid.UUID | None = Query(None),
              status: Literal["all", "active", "inactive"] = Query("all"),
              zone_id: uuid.UUID | None = Query(None)):
    return service.transaction(db, lambda: library.listing(
        db, actor, query, limit, offset, language_id, status, zone_id), action="library")


@router.get("/zones", response_model=StellergoZonePage, operation_id="stellergoZoneChoices")
def zone_choices(query: str = Query("", max_length=200), limit: int = Query(25, ge=1, le=100),
                 offset: int = Query(0, ge=0, le=1000000),
                 actor: Identity = Depends(protected), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: library.zone_choices(db, actor, query, limit, offset), action="library")


@router.get("/allergens/zones", response_model=StellergoZonePage, operation_id="stellergoLibraryZones")
def library_zones(query: str = Query("", max_length=200), limit: int = Query(25, ge=1, le=100),
                  offset: int = Query(0, ge=0, le=1000000),
                  actor: Identity = Depends(protected), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: library.zone_choices(db, actor, query, limit, offset, saved=True), action="library")


@router.get("/allergens/export", response_class=Response, operation_id="exportStellergoLibrary",
            responses={200: {"content": {mime: {"schema": {"type": "string", "format": "binary"}}
                                         for mime in ("text/csv", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}}})
def library_export(query: str = Query("", max_length=200), language_id: uuid.UUID | None = Query(None),
                   status: Literal["all", "active", "inactive"] = Query("all"),
                   zone_id: uuid.UUID | None = Query(None), format: Literal["csv", "xlsx"] = Query("csv"),
                   actor: Identity = Depends(protected), db: Session = Depends(get_db)):
    from app.services import stellergo_transfer as transfer
    data = service.transaction(db, lambda: transfer.export(
        db, actor, query, language_id, status, zone_id, format), action="library")
    response = private_response(data, transfer.MEDIA[format])
    response.headers["Content-Disposition"] = f'attachment; filename="evexia-stellergo-library.{format}"'
    return response


@router.get("/allergens/import/sample", response_class=Response, operation_id="stellergoLibrarySample",
            responses={200: {"content": {mime: {"schema": {"type": "string", "format": "binary"}}
                                         for mime in ("text/csv", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}}})
def library_sample(format: Literal["csv", "xlsx"] = Query("csv"),
                   actor: Identity = Depends(protected), db: Session = Depends(get_db)):
    from app.services import stellergo_transfer as transfer
    data = service.transaction(db, lambda: transfer.sample(db, actor, format), action="library")
    response = private_response(data, transfer.MEDIA[format])
    response.headers["Content-Disposition"] = f'attachment; filename="evexia-stellergo-library-sample.{format}"'
    return response


TRANSFER_UPLOAD = {"requestBody": {"required": True, "content": {
    "application/octet-stream": {"schema": {"type": "string", "format": "binary"}}}}}


async def read_transfer(request, db, actor):
    from app.services import stellergo_transfer as transfer
    # Authorize before reading, and again within the final transaction.
    service.transaction(db, lambda: service.authorize(db, actor, "import"), action="authorize")
    db.commit()
    size, chunks = 0, []
    try:
        async with asyncio.timeout(30):
            async for chunk in request.stream():
                size += len(chunk)
                if size > transfer.MAX_BYTES:
                    service.fail("Transfer exceeds 2 MiB.", 413)
                chunks.append(chunk)
    except TimeoutError:
        service.fail("Transfer upload timed out. Retry explicitly.", 408)
    return b"".join(chunks)


@router.post("/allergens/import/review", response_model=StellergoTransferReview,
             operation_id="reviewStellergoLibraryImport", openapi_extra=TRANSFER_UPLOAD)
async def library_import_review(request: Request, response: Response,
                                filename: str = Query(min_length=1, max_length=200),
                                request_id: uuid.UUID = Query(),
                                actor: Identity = Depends(protected), db: Session = Depends(get_db)):
    from app.services import stellergo_transfer as transfer
    data = await read_transfer(request, db, actor)
    response.headers["Cache-Control"] = "no-store"
    return service.transaction(db, lambda: transfer.transfer(db, actor, data, filename, request_id), action="library")


@router.post("/allergens/import/commit", response_model=StellergoTransferResult,
             operation_id="commitStellergoLibraryImport", openapi_extra=TRANSFER_UPLOAD)
async def library_import_commit(request: Request, response: Response,
                                filename: str = Query(min_length=1, max_length=200),
                                request_id: uuid.UUID = Query(), digest: str = Query(pattern=r"^[0-9a-f]{64}$"),
                                confirm: bool = Query(),
                                actor: Identity = Depends(protected), db: Session = Depends(get_db)):
    from app.services import stellergo_transfer as transfer
    if not confirm:
        service.fail("Explicit confirmation is required.")
    data = await read_transfer(request, db, actor)
    response.headers["Cache-Control"] = "no-store"
    return service.transaction(db, lambda: transfer.transfer(db, actor, data, filename, request_id, digest), action="library")


@router.get("/allergens/languages", response_model=StellergoLanguagePage, operation_id="stellergoLibraryLanguages")
def library_languages(query: str = Query("", max_length=200), limit: int = Query(25, ge=1, le=100),
                      offset: int = Query(0, ge=0, le=1000000),
                      actor: Identity = Depends(protected), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: library.language_choices(
        db, actor, query, limit, offset), action="languages")


@router.get("/allergens/seed", response_model=StellergoSeedStatus, operation_id="stellergoSeedStatus")
def seed_status(response: Response, actor: Identity = Depends(protected),
                db: Session = Depends(get_db), settings: Settings = Depends(get_settings)):
    from app.services import stellergo_seed
    response.headers["Cache-Control"] = "no-store"
    return service.transaction(db, lambda: stellergo_seed.status(db, actor, settings), action="library")


@router.post("/allergens/seed/step", response_model=StellergoSeedStatus, operation_id="stellergoSeedStep")
def seed_step(body: StellergoSeedStep, response: Response, actor: Identity = Depends(protected),
              db: Session = Depends(get_db), settings: Settings = Depends(get_settings)):
    from app.services import stellergo_seed
    response.headers["Cache-Control"] = "no-store"
    return service.transaction(db, lambda: stellergo_seed.step(db, actor, settings, body), action="library")


@router.post("/allergens/{allergen_id}/status", response_model=StellergoAllergen,
             operation_id="setStellergoAllergenStatus")
def allergen_status(allergen_id: uuid.UUID, body: StellergoAllergenStatus,
                    actor: Identity = Depends(protected), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: library.set_status(db, actor, allergen_id, body), action="library")


@router.post("/allergens", response_model=StellergoAllergen, operation_id="saveStellergoAllergen")
def save_allergen(body: StellergoAllergenSave, actor: Identity = Depends(protected), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: library.save(db, actor, body), action="library")


@router.get("/allergens/{allergen_id}", response_model=StellergoAllergen, operation_id="getStellergoAllergen")
def allergen(allergen_id: uuid.UUID, actor: Identity = Depends(protected), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: library.detail(db, actor, allergen_id), action="library")


@router.post("/name-suggestions", response_model=StellergoNameSuggestions, operation_id="suggestStellergoNames")
async def name_suggestions(body: StellergoNameSuggestionRequest, response: Response,
                           actor: Identity = Depends(protected), db: Session = Depends(get_db),
                           settings: Settings = Depends(get_settings)):
    from app.services import stellergo_translation as translation
    response.headers["Cache-Control"] = "no-store"
    targets = service.transaction(db, lambda: translation.prepare(db, actor, body, settings), action="authorize")
    # Never hold identity locks/DB connections while awaiting the provider.
    db.rollback()
    result = await translation.suggest(body.english, targets, settings)
    service.transaction(db, lambda: service.authorize(db, actor, ("add", "edit")), action="authorize")
    db.rollback()
    return result


@router.post("/allergens/{allergen_id}/photos", response_model=StellergoAllergen, operation_id="uploadStellergoAllergenPhoto",
             openapi_extra={"requestBody": {"required": True, "content": {
                 mime: {"schema": {"type": "string", "format": "binary"}} for mime in ("image/jpeg", "image/png", "image/webp")}}})
async def upload(allergen_id: uuid.UUID, request: Request, expected_revision: int = Query(ge=1, le=2147483647),
                 filename: str = Query(min_length=1, max_length=200),
                 actor: Identity = Depends(protected), db: Session = Depends(get_db),
                 settings: Settings = Depends(get_settings)):
    # Fresh authoritative identity BEFORE consuming any upload bytes.
    service.transaction(db, lambda: service.authorize(db, actor, ("add", "edit")), action="authorize")
    db.commit()
    media = request.headers.get("content-type", "")
    if media not in ("image/jpeg", "image/png", "image/webp"):
        raise HTTPException(415, "Choose a raw JPEG, PNG or WebP photograph.")
    data = await bounded_body(request, settings, "Photograph")
    return service.transaction(db, lambda: library.presented(db, [service.upload(
        db, actor, allergen_id, expected_revision, data, filename, media, settings)])[0], action="upload")


async def bounded_body(request, settings, label):
    limit = min(settings.max_upload_bytes, 10 * 1024 * 1024)
    chunks, size = [], 0
    try:
        async with asyncio.timeout(30):
            async for chunk in request.stream():
                size += len(chunk)
                if size > limit:
                    raise HTTPException(413, f"{label} exceeds the configured limit (maximum 10 MiB).")
                chunks.append(chunk)
    except TimeoutError:
        raise HTTPException(408, f"{label} upload timed out. Retry explicitly.") from None
    return b"".join(chunks)


def private_response(data, content_type):
    return Response(data, media_type=content_type, headers={
        "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox; default-src 'none'",
    })


@router.get("/allergens/{allergen_id}/photos/{asset_id}", response_class=Response,
            operation_id="getStellergoAllergenPhoto")
def allergen_photo(allergen_id: uuid.UUID, asset_id: uuid.UUID, actor: Identity = Depends(protected),
                   db: Session = Depends(get_db), settings: Settings = Depends(get_settings)):
    data, content_type = service.transaction(db, lambda: service.photo(
        db, actor, allergen_id, asset_id, settings, library=True), action="photo")
    return private_response(data, content_type)


@router.get("/{template_id}", response_model=StellergoTemplate, operation_id="getStellergoTemplate")
def detail(template_id: uuid.UUID, version: int | None = Query(None, ge=1, le=2147483647),
           actor: Identity = Depends(protected), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.detail(db, actor, template_id, version), action="detail")


@router.post("/{template_id}/visibility", response_model=StellergoVisibility,
             operation_id="setStellergoTemplateVisibility")
def visibility(template_id: uuid.UUID, body: StellergoVisibilityInput,
               actor: Identity = Depends(protected), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: service.set_visibility(db, actor, template_id, body), action="save")


@router.get("/{template_id}/photos/{asset_id}", response_class=Response, operation_id="getStellergoPhoto",
            responses={200: {"content": {mime: {"schema": {"type": "string", "format": "binary"}}
                                        for mime in ("image/jpeg", "image/png", "image/webp")}}})
def photo(template_id: uuid.UUID, asset_id: uuid.UUID, actor: Identity = Depends(protected),
          version: int | None = Query(None, ge=1, le=2147483647),
          db: Session = Depends(get_db), settings: Settings = Depends(get_settings)):
    data, content_type = service.transaction(db, lambda: service.photo(db, actor, template_id, asset_id, settings, version), action="photo")
    return private_response(data, content_type)


@router.post("/{template_id}/versions/{version}/pdf", response_model=StellergoTemplate,
             operation_id="persistStellergoPdf", openapi_extra={"requestBody": {"required": True, "content": {
                 "application/pdf": {"schema": {"type": "string", "format": "binary"}}}}})
async def persist_pdf(template_id: uuid.UUID, request: Request, version: int = Path(ge=1, le=2147483647),
                      source_digest: str = Query(pattern=r"^[0-9a-f]{64}$"),
                      renderer: str = Query(pattern=r"^stellergo-a4-v1$"),
                      actor: Identity = Depends(protected), db: Session = Depends(get_db),
                      settings: Settings = Depends(get_settings)):
    service.transaction(db, lambda: service.authorize(db, actor, ("add", "edit", "export")), action="authorize")
    db.commit()
    if request.headers.get("content-type", "") != "application/pdf":
        raise HTTPException(415, "Send the generated saved-version PDF as application/pdf.")
    data = await bounded_body(request, settings, "PDF")
    return service.transaction(db, lambda: pdf_service.persist(
        db, actor, template_id, version, source_digest, renderer, data, settings), action="pdf")


@router.post("/{template_id}/versions/{version}/pdf/failure", response_model=StellergoTemplate,
             operation_id="failStellergoPdf")
def pdf_failure(template_id: uuid.UUID, body: StellergoPdfFailure, version: int = Path(ge=1, le=2147483647),
                actor: Identity = Depends(protected), db: Session = Depends(get_db)):
    return service.transaction(db, lambda: pdf_service.failed(db, actor, template_id, version, body), action="pdf")


@router.get("/{template_id}/versions/{version}/pdf", response_class=Response,
            operation_id="getStellergoPdf", responses={200: {"content": {
                "application/pdf": {"schema": {"type": "string", "format": "binary"}}}}})
def pdf(template_id: uuid.UUID, version: int = Path(ge=1, le=2147483647), actor: Identity = Depends(protected),
        db: Session = Depends(get_db), settings: Settings = Depends(get_settings)):
    data, content_type = service.transaction(db, lambda: pdf_service.read(
        db, actor, template_id, version, settings), action="pdf")
    response = private_response(data, content_type)
    response.headers["Content-Disposition"] = f'attachment; filename="stellergo-{template_id}-v{version}.pdf"'
    return response
