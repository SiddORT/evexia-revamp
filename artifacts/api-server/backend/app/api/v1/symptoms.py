import uuid
from typing import Literal
from fastapi import APIRouter, Depends, Header, Query, Request, Response
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool
from app.api.deps import master_router
from app.api.v1.designations import UPLOAD, read_file as read_master_file
from app.db.session import get_db
from app.schemas.episodes import (
    SymptomCreate, SymptomEdit, SymptomImportResult, SymptomPage, SymptomRecord, SymptomReview,
    WaitingSymptomDecision, WaitingSymptomPage,
)
from app.services import symptom_transfer, symptoms
from app.services.designations import DesignationError
from app.services.downloads import server_record
from app.services.master_policy import authorize_master


def private_response(response: Response):
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(prefix="/admin/symptoms", tags=["Symptoms Master"], dependencies=[Depends(private_response)])
manager = master_router("symptom")

BINARY = {200: {"content": {
    "text/csv": {"schema": {"type": "string", "format": "binary"}},
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": {"schema": {"type": "string", "format": "binary"}},
}}}


def file_response(db, actor, data, format, initiation_id, sample=False):
    evidence = server_record(db, actor, initiation_id, "symptom", "template" if sample else "export", format.upper())
    return Response(
        data,
        media_type="text/csv; charset=utf-8" if format == "csv" else
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="evexia-symptom-{"template" if sample else "master"}.{format}"',
            "X-Download-Log": str(evidence["id"]),
            "Cache-Control": "no-store",
        },
    )


async def read_file(request):
    try:
        return await read_master_file(request)
    except DesignationError as exc:
        raise symptoms.SymptomError(exc.message, exc.status, "symptom_invalid_file") from None


@router.get("", response_model=SymptomPage, operation_id="listSymptomsMaster")
def listing(query: str = Query("", max_length=200), status: Literal["All", "Active", "Inactive"] = "All",
            limit: int = Query(25, ge=1, le=100), offset: int = Query(0, ge=0, le=1000000),
            actor=Depends(manager), db: Session = Depends(get_db)):
    return symptoms.transaction(db, lambda: symptoms.listing(db, actor, query, status, limit, offset))


@router.get("/waiting", response_model=WaitingSymptomPage, operation_id="listWaitingSymptoms")
def waiting_symptoms(limit: int = Query(25, ge=1, le=100), offset: int = Query(0, ge=0, le=1000000),
                     actor=Depends(manager), db: Session = Depends(get_db)):
    return symptoms.transaction(db, lambda: symptoms.waiting_listing(db, actor, limit, offset))


@router.post("/waiting/{record_id}/approve", response_model=WaitingSymptomDecision, operation_id="approveWaitingSymptom")
def approve_symptom(record_id: uuid.UUID, actor=Depends(manager), db: Session = Depends(get_db)):
    return symptoms.transaction(db, lambda: symptoms.decide(db, actor, record_id, "approved"))


@router.post("/waiting/{record_id}/decline", response_model=WaitingSymptomDecision, operation_id="declineWaitingSymptom")
def decline_symptom(record_id: uuid.UUID, actor=Depends(manager), db: Session = Depends(get_db)):
    return symptoms.transaction(db, lambda: symptoms.decide(db, actor, record_id, "declined"))


@router.get("/sample", operation_id="downloadSymptomSample", responses=BINARY)
def sample(format: Literal["csv", "xlsx"] = "csv", actor=Depends(manager), db: Session = Depends(get_db),
           initiation_id: uuid.UUID | None = Header(None, alias="X-Download-Initiation")):
    def check():
        authorize_master(db, actor, "symptom", "import", error=symptoms.SymptomError)
        db.commit()
    symptoms.transaction(db, check)
    return file_response(db, actor, symptom_transfer.sample(format), format, initiation_id, True)


@router.get("/export", operation_id="exportSymptomsMaster", responses=BINARY)
def export(query: str = Query("", max_length=200), status: Literal["All", "Active", "Inactive"] = "All",
           format: Literal["csv", "xlsx"] = "csv", actor=Depends(manager), db: Session = Depends(get_db),
           initiation_id: uuid.UUID | None = Header(None, alias="X-Download-Initiation")):
    data = symptom_transfer.export(db, actor, query, status, format)
    return file_response(db, actor, data, format, initiation_id)


@router.post("/import/review", response_model=SymptomReview, operation_id="reviewSymptomImport", openapi_extra=UPLOAD)
async def review(request: Request, filename: str = Query(min_length=1, max_length=200),
                 actor=Depends(manager), db: Session = Depends(get_db)):
    data = await read_file(request)
    return await run_in_threadpool(symptom_transfer.transfer, db, actor, data, filename)


@router.post("/import/commit", response_model=SymptomImportResult, operation_id="commitSymptomImport", openapi_extra=UPLOAD)
async def commit(request: Request, filename: str = Query(min_length=1, max_length=200),
                 digest: str = Query(pattern=r"^[0-9a-f]{64}$"), confirm: bool = Query(),
                 actor=Depends(manager), db: Session = Depends(get_db)):
    if not confirm:
        raise symptoms.SymptomError("Explicit confirmation is required.", 422, "symptom_confirmation_required")
    data = await read_file(request)
    return await run_in_threadpool(symptom_transfer.transfer, db, actor, data, filename, True, digest)


@router.post("", response_model=SymptomRecord, status_code=201, operation_id="createSymptom")
def create(body: SymptomCreate, actor=Depends(manager), db: Session = Depends(get_db)):
    return symptoms.transaction(db, lambda: symptoms.save(db, actor, body))


@router.post("/{record_id}/edit", response_model=SymptomRecord, operation_id="editSymptom")
def edit(record_id: uuid.UUID, body: SymptomEdit, actor=Depends(manager), db: Session = Depends(get_db)):
    return symptoms.transaction(db, lambda: symptoms.save(db, actor, body, record_id))
