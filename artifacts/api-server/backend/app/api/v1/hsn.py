import uuid
from typing import Literal
from fastapi import APIRouter, Depends, Header, Query, Request, Response
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session
from app.api.deps import master_router
from app.api.v1.locations import UPLOAD, read_file as read_master_file
from app.api.v1.product_categories import DOWNLOAD
from app.db.session import get_db
from app.schemas.hsn import (
    HsnEdit, HsnFields, HsnImportResult, HsnPage, HsnResponse, HsnReview, HsnStatus,
)
from app.services import hsn, hsn_transfer
from app.services.auth import Identity
from app.services.downloads import server_record
from app.services.locations import LocationError
from app.services.master_policy import authorize_master

router = APIRouter(prefix="/admin/hsn", tags=["HSN Master"])
manager = master_router("hsn")


def download_response(db, actor, data, format, initiation_id, kind):
    evidence = server_record(db, actor, initiation_id, "hsn", kind, format.upper())
    filename = f'evexia-hsn-{"template" if kind == "template" else "master"}.{format}'
    return Response(
        data,
        media_type="text/csv; charset=utf-8" if format == "csv"
        else "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Download-Log": str(evidence["id"]),
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.get("/sample", operation_id="downloadHsnSample", responses=DOWNLOAD, response_class=Response)
def sample(format: Literal["csv", "xlsx"] = "csv", actor: Identity = Depends(manager), db: Session = Depends(get_db),
           initiation_id: uuid.UUID | None = Header(None, alias="X-Download-Initiation")):
    def check():
        authorize_master(db, actor, "hsn", "import", error=hsn.HsnError)
        db.commit()
    hsn.transaction(db, check)
    return download_response(db, actor, hsn_transfer.sample(format), format, initiation_id, "template")


@router.get("/export", operation_id="exportHsnMappings", responses=DOWNLOAD, response_class=Response)
def export(query: str = Query("", max_length=200), status: Literal["all", "active", "inactive"] = "all",
           format: Literal["csv", "xlsx"] = "csv", actor: Identity = Depends(manager), db: Session = Depends(get_db),
           initiation_id: uuid.UUID | None = Header(None, alias="X-Download-Initiation")):
    data = hsn_transfer.export(db, actor, query, status, format)
    return download_response(db, actor, data, format, initiation_id, "export")


async def read_file(request: Request):
    try:
        return await read_master_file(request)
    except LocationError as exc:
        raise hsn.HsnError(exc.message, exc.status, exc.code.replace("location_", "hsn_")) from None


@router.post("/import/review", response_model=HsnReview, operation_id="reviewHsnImport", openapi_extra=UPLOAD)
async def review(request: Request, filename: str = Query(min_length=1, max_length=200),
                 actor: Identity = Depends(manager), db: Session = Depends(get_db)):
    data = await read_file(request)
    return await run_in_threadpool(hsn_transfer.transfer, db, actor, data, filename)


@router.post("/import/commit", response_model=HsnImportResult, operation_id="commitHsnImport", openapi_extra=UPLOAD)
async def commit(request: Request, filename: str = Query(min_length=1, max_length=200),
                 digest: str = Query(pattern=r"^[0-9a-f]{64}$"), confirm: bool = Query(),
                 actor: Identity = Depends(manager), db: Session = Depends(get_db)):
    if not confirm:
        raise hsn.HsnError("Explicit confirmation is required.", 422, "hsn_confirmation_required")
    data = await read_file(request)
    return await run_in_threadpool(hsn_transfer.transfer, db, actor, data, filename, True, digest)


@router.get("", response_model=HsnPage, operation_id="listHsnMappings")
def listing(query: str = Query("", max_length=200), status: Literal["all", "active", "inactive"] = "all",
            limit: int = Query(10, ge=1, le=100), offset: int = Query(0, ge=0, le=1000000),
            actor: Identity = Depends(manager), db: Session = Depends(get_db)):
    return hsn.listing(db, actor, query, status, limit, offset)


@router.post("", response_model=HsnResponse, status_code=201, operation_id="createHsnMapping")
def create(body: HsnFields, actor: Identity = Depends(manager), db: Session = Depends(get_db)):
    return hsn.save(db, actor, body)


@router.post("/{record_id}/edit", response_model=HsnResponse, operation_id="editHsnMapping")
def edit(record_id: uuid.UUID, body: HsnEdit, actor: Identity = Depends(manager), db: Session = Depends(get_db)):
    return hsn.save(db, actor, body, record_id)


@router.post("/{record_id}/status", response_model=HsnResponse, operation_id="statusHsnMapping")
def status(record_id: uuid.UUID, body: HsnStatus, actor: Identity = Depends(manager), db: Session = Depends(get_db)):
    return hsn.save(db, actor, body, record_id, status_only=True)
