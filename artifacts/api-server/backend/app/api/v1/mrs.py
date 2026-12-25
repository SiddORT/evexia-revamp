import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Path, Query, Request, Response
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool
from app.api.deps import require_permissions, master_router, require_master
from app.api.v1.designations import read_file as read_master_file, UPLOAD
from app.core.config import Settings, get_settings
from app.db.session import get_db
from app.schemas.email_delivery import InvitationResult
from app.schemas.mrs import (
    MRCreate, MREdit, MRVersion, MRStatus, MRContact, MRDirectoryResponse, MRCreated, MRPage,
    MRChoices, MRUsername, MRReview, MRImportResult, PostalResponse,
    MRDoctorPage, MREmailCandidate, MREmailAvailability, MRManagerChoices,
    MRReportingFilterChoices,
)
from app.services import invitations, mrs, mr_transfer, mr_postal
from app.services.designations import DesignationError
from app.services.downloads import server_record

router = APIRouter(prefix="/admin/mrs", tags=["MR Master"])
manager = master_router("mr")
provisioner = require_permissions("admin.access", "domain.provision")

def zone_filter(zone_id, zone_ids):
    if not zone_ids:
        return zone_id
    try:
        ids = list(dict.fromkeys(uuid.UUID(value) for value in zone_ids.split(",")))
    except ValueError:
        raise mrs.MRError("Use comma-separated zone UUIDs.", 422, "mr_filter") from None
    if len(ids) > 10000:
        raise mrs.MRError("Select at most 10,000 zones or use Select all.", 422, "mr_filter")
    return list(dict.fromkeys([*ids, *([zone_id] if zone_id else [])]))


def reporting_filter(reporting_to: str):
    if not reporting_to:
        return None
    parts = reporting_to.split(":", 1)
    if len(parts) != 2 or parts[0] not in ("mr", "admin", "staff"):
        raise mrs.MRError("Use a valid reporting parent filter.", 422, "mr_filter")
    try:
        return (parts[0], uuid.UUID(parts[1]))
    except ValueError:
        raise mrs.MRError("Use a valid reporting parent filter.", 422, "mr_filter") from None


@router.get("", response_model=MRPage, operation_id="listMRDirectory")
def listing(query: str = Query("", max_length=200), status: Literal["all", "active", "inactive"] = "all",
            zone_id: uuid.UUID | None = None, hq_id: uuid.UUID | None = None,
            designation_id: uuid.UUID | None = None,
            reporting_to: str = Query("", max_length=64),
            limit: int = Query(10, ge=1, le=100), offset: int = Query(0, ge=0, le=1000000),
            cursor: str | None = Query(None, max_length=128),
            zone_ids: str = Query("", max_length=370000),
            actor=Depends(manager), db: Session = Depends(get_db)):
    return mrs.listing(db, actor, query, status, zone_filter(zone_id, zone_ids), hq_id, limit, offset, cursor,
                       designation_id=designation_id, reporting_to=reporting_filter(reporting_to))


@router.post("", response_model=MRCreated, status_code=201, operation_id="createMRDirectory")
def create(body: MRCreate, actor=Depends(manager), db: Session = Depends(get_db)):
    return mrs.create(db, actor, body)


@router.get("/references", response_model=MRChoices, operation_id="listMRReferenceChoices")
def references(kind: Literal["zones", "headquarters", "managers", "designations", "staff"],
               query: str = Query("", max_length=200), limit: int = Query(100, ge=1, le=100),
               offset: int = Query(0, ge=0, le=1000000), include_saved: uuid.UUID | None = None,
               cursor: uuid.UUID | None = None,
               active_only: bool = False,
               actor=Depends(manager), db: Session = Depends(get_db)):
    return mrs.references(db, actor, kind, query, limit, offset, include_saved, cursor, active_only)


@router.post("/email-availability", response_model=MREmailAvailability, operation_id="checkMREmailAvailability")
def email_availability(body: MREmailCandidate, response: Response,
                       actor=Depends(require_master("mr", "add")), db: Session = Depends(get_db)):
    # Candidate stays in a POST body, not URLs, access logs or cached queries.
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"
    return mrs.email_availability(db, actor, body.email)


@router.get("/manager-choices", response_model=MRManagerChoices, operation_id="listMRReportingChoices")
def reporting_choices(edited_id: uuid.UUID | None = None, selected_id: uuid.UUID | None = None,
                      query: str = Query("", max_length=200), limit: int = Query(100, ge=1, le=100),
                      cursor: uuid.UUID | None = None,
                      parent_type: Literal["mr", "admin"] = "mr",
                      actor=Depends(manager), db: Session = Depends(get_db)):
    if parent_type == "admin":
        from app.services.mr_admin_references import choices
        return choices(db, actor, edited_id, selected_id, query, limit)
    from app.services.mr_manager_references import choices
    return choices(db, actor, edited_id, selected_id, query, limit, cursor)


@router.get("/reporting-filter-choices", response_model=MRReportingFilterChoices,
            operation_id="listMRReportingFilterChoices")
def reporting_filter_choices(query: str = Query("", max_length=200),
                             limit: int = Query(100, ge=1, le=100),
                             offset: int = Query(0, ge=0, le=1000000),
                             include_saved: str | None = Query(None, max_length=64),
                             actor=Depends(manager), db: Session = Depends(get_db)):
    if include_saved:
        reporting_filter(include_saved)
    return mrs.reporting_filter_choices(db, actor, query, limit, offset, include_saved)


@router.get("/username", response_model=MRUsername, operation_id="generateMRUsername")
def username(actor=Depends(manager), db: Session = Depends(get_db)):
    return mrs.username(db, actor)


@router.get("/territory-choices", response_model=MRChoices, operation_id="listMRTerritoryChoices")
def territory_references(kind: Literal["zones", "headquarters", "areas"],
                         zone_id: uuid.UUID | None = None, hq_ids: str = Query("", max_length=37000),
                         query: str = Query("", max_length=200), limit: int = Query(100, ge=1, le=100),
                         offset: int = Query(0, ge=0, le=1000000), include_saved: uuid.UUID | None = None,
                         actor=Depends(manager), db: Session = Depends(get_db)):
    from app.services import territories
    def work():
        mrs.authorize(db, actor, lock=False)
        result = territories.choices(db, kind, zone_id, hq_ids, query, limit, offset, include_saved)
        db.commit()
        return result
    return mrs.transaction(db, work)


@router.get("/postal/{pin}", response_model=PostalResponse, operation_id="lookupMRPincode")
def postal(pin: str, action: Literal["add", "edit"] = "add",
           actor=Depends(require_master("mr")), db: Session = Depends(get_db)):
    return mr_postal.lookup(db, actor, pin, resource="mr", action=action)


BINARY = {200: {"content": {
    "text/csv": {"schema": {"type": "string", "format": "binary"}},
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": {"schema": {"type": "string", "format": "binary"}},
}}}


def file_response(db, actor, data, format, initiation_id, sample=False):
    evidence = server_record(db, actor, initiation_id, "mr", "template" if sample else "export", format.upper())
    return Response(data, media_type="text/csv; charset=utf-8" if format == "csv" else
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": f'attachment; filename="evexia-mr-{"template" if sample else "master"}.{format}"',
                             "X-Download-Log": str(evidence["id"]), "Cache-Control": "no-store"})


@router.get("/sample", operation_id="downloadMRSample", responses=BINARY)
def sample(format: Literal["csv", "xlsx"] = "csv", actor=Depends(manager), db: Session = Depends(get_db),
           initiation_id: uuid.UUID | None = Header(None, alias="X-Download-Initiation")):
    def check():
        mrs.authorize(db, actor, action="import")
        db.commit()
    mrs.transaction(db, check)
    return file_response(db, actor, mr_transfer.sample(format), format, initiation_id, True)


@router.get("/export", operation_id="exportMRDirectory", responses=BINARY)
def export(query: str = Query("", max_length=200), status: Literal["all", "active", "inactive"] = "all",
           zone_id: uuid.UUID | None = None, hq_id: uuid.UUID | None = None,
           designation_id: uuid.UUID | None = None,
           reporting_to: str = Query("", max_length=64),
           format: Literal["csv", "xlsx"] = "csv", actor=Depends(manager), db: Session = Depends(get_db),
           zone_ids: str = Query("", max_length=370000),
           initiation_id: uuid.UUID | None = Header(None, alias="X-Download-Initiation")):
    data = mr_transfer.export(db, actor, query, status, zone_filter(zone_id, zone_ids), hq_id, format,
                              designation_id=designation_id, reporting_to=reporting_filter(reporting_to))
    return file_response(db, actor, data, format, initiation_id)


async def read_file(request):
    try:
        return await read_master_file(request)
    except DesignationError as exc:
        raise mrs.MRError(exc.message, exc.status, "mr_invalid_file") from None


@router.post("/import/review", response_model=MRReview, operation_id="reviewMRImport", openapi_extra=UPLOAD)
async def review(request: Request, filename: str = Query(min_length=1, max_length=200),
                 actor=Depends(manager), db: Session = Depends(get_db)):
    data = await read_file(request)
    return await run_in_threadpool(mr_transfer.transfer, db, actor, data, filename)


@router.post("/import/commit", response_model=MRImportResult, operation_id="commitMRImport", openapi_extra=UPLOAD)
async def commit(request: Request, filename: str = Query(min_length=1, max_length=200),
                 digest: str = Query(pattern=r"^[0-9a-f]{64}$"), confirm: bool = Query(),
                 actor=Depends(manager), db: Session = Depends(get_db)):
    if not confirm:
        raise mrs.MRError("Explicit confirmation is required.", 422, "mr_confirmation_required")
    data = await read_file(request)
    return await run_in_threadpool(mr_transfer.transfer, db, actor, data, filename, True, digest)


@router.get("/created", response_model=MRDirectoryResponse, operation_id="resolveCreatedMR")
def created(employee_code: str = Query(min_length=1, max_length=64),
            actor=Depends(require_master("mr", "add")), db: Session = Depends(get_db)):
    return mrs.resolve_account(db, actor, employee_code=employee_code)


@router.get("/{mr_id}", response_model=MRDirectoryResponse, operation_id="getMRDirectory")
def detail(mr_id: uuid.UUID, actor=Depends(manager), db: Session = Depends(get_db)):
    return mrs.detail(db, actor, mr_id)


@router.get("/{mr_id}/doctors", response_model=MRDoctorPage, operation_id="listMRAssociatedDoctorChoices")
def associated_doctors(mr_id: uuid.UUID, limit: int = Query(10, ge=1, le=100),
                       offset: int = Query(0, ge=0, le=1000000),
                       actor=Depends(require_master("mr")), db: Session = Depends(get_db)):
    return mrs.associated_doctors(db, actor, mr_id, limit, offset)


@router.get("/account/{username}", response_model=MRDirectoryResponse, operation_id="resolveMRAccount")
def resolve_account(username: str = Path(pattern=r"^[a-z][a-z0-9._-]{2,31}$"),
                    actor=Depends(require_master("mr", "add")), db: Session = Depends(get_db)):
    return mrs.resolve_account(db, actor, username)


@router.post("/{mr_id}/edit", response_model=MRDirectoryResponse, operation_id="editMRDirectory")
def edit(mr_id: uuid.UUID, body: MREdit, actor=Depends(manager), db: Session = Depends(get_db)):
    return mrs.mutate(db, actor, mr_id, body, "edit")


@router.post("/{mr_id}/status", response_model=MRDirectoryResponse, operation_id="setMRDirectoryStatus")
def status(mr_id: uuid.UUID, body: MRStatus, actor=Depends(manager), db: Session = Depends(get_db)):
    return mrs.mutate(db, actor, mr_id, body, "status")


@router.post("/{mr_id}/contact", response_model=MRDirectoryResponse, operation_id="setMRContactRequirement")
def contact(mr_id: uuid.UUID, body: MRContact, actor=Depends(manager), db: Session = Depends(get_db)):
    return mrs.mutate(db, actor, mr_id, body, "contact")


@router.post("/{mr_id}/delete", response_model=MRDirectoryResponse, operation_id="deleteMRDirectory")
def delete(mr_id: uuid.UUID, body: MRVersion, actor=Depends(manager), db: Session = Depends(get_db)):
    return mrs.mutate(db, actor, mr_id, body, "delete")


@router.post("/{mr_id}/reset", response_model=MRCreated, operation_id="resetMRPassword")
def reset(mr_id: uuid.UUID, body: MRVersion, actor=Depends(provisioner), db: Session = Depends(get_db)):
    return mrs.mutate(db, actor, mr_id, body, "reset")


@router.post("/{mr_id}/reset-link", response_model=InvitationResult, operation_id="sendMRPasswordResetLink")
def send_reset_link(mr_id: uuid.UUID, body: MRVersion, response: Response,
                    actor=Depends(provisioner), db: Session = Depends(get_db),
                    settings: Settings = Depends(get_settings)):
    response.headers["Cache-Control"] = "no-store"
    try:
        return invitations.send_mr_reset_link(db, actor, settings, mr_id, body.expected_version)
    except HTTPException:
        db.rollback()
        raise
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(503, "Reset password link outcome could not be confirmed. Check Communication Logs before explicitly sending again.") from None
