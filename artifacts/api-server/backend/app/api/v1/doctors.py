import uuid
from typing import Literal
from fastapi import APIRouter, Depends, Header, Query, Request, Response
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool
from app.api.deps import master_router, current_identity, require_permissions
from fastapi import HTTPException
from app.core.config import Settings, get_settings
from app.services.master_policy import master_allowed
from app.api.v1.designations import read_file, UPLOAD
from app.api.v1.mrs import BINARY
from app.db.session import get_db
from app.schemas.email_delivery import InvitationResult
from app.schemas.doctors import (
    DoctorFields, DoctorEdit, DoctorStatus, DoctorContact, DoctorBulk, DoctorResponse, DoctorDeletion,
    DoctorVersion, DoctorPage, DoctorChoices, DoctorFilters, DoctorReview, DoctorImportResult,
    MRDoctorRead, MRDoctorReadPage, MRDoctorOrderPage,
    DoctorAreaCorrection, DoctorAssignmentHistoryPage, DoctorMappingReferences,
    DoctorEmailCandidate, DoctorEmailAvailability,
)
from app.services import doctors, doctor_transfer, invitations, mrs
from app.services.designations import DesignationError
from app.services.downloads import server_record
from app.schemas.mrs import PostalResponse, MRChoices
from app.services import mr_postal

router = APIRouter(prefix="/admin/doctors", tags=["Doctor Master"])
provisioner = require_permissions("admin.access", "domain.provision")
def mapping_manager(request: Request, identity=Depends(current_identity)):
    from app.services.capability_policy import readable, allowed
    name = request.scope["endpoint"].__name__
    action = {"mapping_area": "area", "mapping_history": "history"}.get(name)
    if identity.role == "mr" or not (
        readable(identity, "doctor_mapping") if action is None else allowed(identity, "doctor_mapping", action)
    ):
        raise HTTPException(403, "Admin Doctor mapping access required")
    return identity


@router.get("/mapping", response_model=DoctorPage, operation_id="listDoctorMRMapping")
def mapping_listing(area_id: str = Query("", max_length=36), headquarter_id: uuid.UUID | None = None,
                    zone_id: uuid.UUID | None = None, mr_id: uuid.UUID | None = None,
                    doctor_id: uuid.UUID | None = None,
                    status: Literal["all", "active", "inactive"] = "all",
                    limit: int = Query(20, ge=1, le=100), offset: int = Query(0, ge=0, le=1000000),
                    actor=Depends(mapping_manager), db: Session = Depends(get_db)):
    from app.services import doctor_mapping
    if area_id and area_id != "unset":
        try:
            area_id = uuid.UUID(area_id)
        except ValueError:
            raise doctors.DoctorError("Choose a valid Doctor Area.", 422, "doctor_filter") from None
    return doctor_mapping.listing(db, actor, area_id=area_id, headquarter_id=headquarter_id,
        zone_id=zone_id, mr_id=mr_id, doctor_id=doctor_id, status=status, limit=limit, offset=offset)


@router.get("/mapping/references", response_model=DoctorMappingReferences, operation_id="listDoctorMappingReferences")
def mapping_references(kind: Literal["area", "headquarter", "zone", "doctor"],
                       query: str = Query("", max_length=200), limit: int = Query(50, ge=1, le=50),
                       offset: int = Query(0, ge=0, le=1000000), include_saved: uuid.UUID | None = None,
                       cursor: uuid.UUID | None = None, actor=Depends(mapping_manager), db: Session = Depends(get_db)):
    from app.services import doctor_mapping
    return doctor_mapping.references(db, actor, kind, query, limit, offset, include_saved, cursor)


@router.get("/{doctor_id}/assignment-history", response_model=DoctorAssignmentHistoryPage, operation_id="getDoctorAssignmentHistory")
def mapping_history(doctor_id: uuid.UUID, limit: int = Query(20, ge=1, le=50),
                    offset: int = Query(0, ge=0, le=1000000),
                    actor=Depends(mapping_manager), db: Session = Depends(get_db)):
    from app.services import doctor_mapping
    return doctor_mapping.history(db, actor, doctor_id, limit, offset)


@router.post("/{doctor_id}/area", response_model=DoctorResponse, operation_id="correctDoctorArea")
def mapping_area(doctor_id: uuid.UUID, body: DoctorAreaCorrection,
                 actor=Depends(mapping_manager), db: Session = Depends(get_db)):
    from app.services import doctor_mapping
    return doctor_mapping.area_correction(db, actor, doctor_id, body)


def manager(request: Request, identity=Depends(current_identity)):
    if request.scope["endpoint"].__name__ == "references":
        from app.services.capability_policy import readable
        if readable(identity, "doctor_mapping"):
            return identity
    if request.scope["endpoint"].__name__ == "bulk":
        from app.services.capability_policy import allowed
        if allowed(identity, "doctor_mapping", "reassign"):
            return identity  # Parsed operation is checked again inside the locked writer.
    operations = {"listing": None, "detail": None, "orders": None, "filters": None, "references": None,
                  "create": "add", "email_availability": "add", "sample": "import", "review": "import",
                  "commit": "import", "export": "export", "postal": "add", "territory_references": None}
    name = request.scope["endpoint"].__name__
    if identity.role == "mr":
        if identity.mr is not None and name in operations:
            return identity
        raise HTTPException(403, "Doctor operation not available")
    if name == "email_availability":
        if master_allowed(identity, "doctor", "add") or master_allowed(identity, "doctor", "edit"):
            return identity
        raise HTTPException(403, "Doctor access denied")
    if name == "postal":
        if master_allowed(identity, "doctor"):
            return identity
        raise HTTPException(403, "Doctor access denied")
    return master_router("doctor")(request, identity)
Reference = str


@router.get("/postal/{pin}", response_model=PostalResponse, operation_id="lookupDoctorPincode")
def postal(pin: str, action: Literal["add", "edit"] = "add",
           actor=Depends(manager), db: Session = Depends(get_db)):
    return mr_postal.lookup(db, actor, pin, resource="doctor", action=action)


def reference(value):
    if not value or value == "missing":
        return value
    try:
        return uuid.UUID(value)
    except ValueError:
        raise doctors.DoctorError("Choose a valid server assignment filter.", 422, "doctor_filter") from None


@router.get("", response_model=DoctorPage | MRDoctorReadPage, operation_id="listDoctorDirectory")
def listing(query: str = Query("", max_length=200), status: Literal["all", "active", "inactive"] = "all",
            zone_id: str = Query("", max_length=36), mr_id: str = Query("", max_length=36), state: str = Query("", max_length=100),
            limit: int = Query(10, ge=1, le=100), offset: int = Query(0, ge=0, le=1000000),
            cursor: uuid.UUID | None = None,
            headquarter_id: uuid.UUID | None = None,
            actor=Depends(manager), db: Session = Depends(get_db)):
    return doctors.listing(db, actor, query, status, reference(zone_id), reference(mr_id), state, limit, offset, cursor, headquarter_id)


@router.post("", response_model=DoctorResponse | MRDoctorRead, status_code=201, operation_id="createDoctorDirectory")
def create(body: DoctorFields, actor=Depends(manager), db: Session = Depends(get_db)):
    return doctors.create(db, actor, body)


@router.post("/email-availability", response_model=DoctorEmailAvailability, operation_id="checkDoctorEmailAvailability")
def email_availability(body: DoctorEmailCandidate, response: Response,
                       actor=Depends(manager), db: Session = Depends(get_db)):
    # Candidate stays in a POST body, not URLs, access logs or cached queries.
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"
    return doctors.email_availability(db, actor, body.email, body.doctorId)


@router.get("/references", response_model=DoctorChoices, operation_id="listDoctorMRChoices")
def references(query: str = Query("", max_length=200), limit: int = Query(100, ge=1, le=100),
               offset: int = Query(0, ge=0, le=1000000), include_saved: uuid.UUID | None = None,
               cursor: uuid.UUID | None = None,
               zone_id: uuid.UUID | None = None, hq_id: uuid.UUID | None = None, area_id: uuid.UUID | None = None,
               assignment_only: bool = False,
               actor=Depends(manager), db: Session = Depends(get_db)):
    return doctors.choices(db, actor, query, limit, offset, include_saved, cursor, zone_id, hq_id, area_id, assignment_only)


@router.get("/territory-choices", response_model=MRChoices, operation_id="listDoctorTerritoryChoices")
def territory_references(kind: Literal["zones", "headquarters", "areas"],
                         zone_id: uuid.UUID | None = None, hq_ids: str = Query("", max_length=37000),
                         query: str = Query("", max_length=200), limit: int = Query(100, ge=1, le=100),
                         offset: int = Query(0, ge=0, le=1000000), include_saved: uuid.UUID | None = None,
                         actor=Depends(manager), db: Session = Depends(get_db)):
    from app.services import territories
    def work():
        doctors.authorize(db, actor, lock=False)
        result = territories.choices(db, kind, zone_id, hq_ids, query, limit, offset, include_saved)
        db.commit()
        return result
    return doctors.transaction(db, work)


@router.get("/filters", response_model=DoctorFilters, operation_id="getDoctorFilterChoices")
def filters(actor=Depends(manager), db: Session = Depends(get_db)):
    return doctors.filters(db, actor)


@router.post("/bulk", response_model=list[DoctorResponse], operation_id="bulkDoctorDirectory")
def bulk(body: DoctorBulk, actor=Depends(manager), db: Session = Depends(get_db)):
    return doctors.bulk(db, actor, body)


def file_response(db, actor, data, format, initiation_id, sample=False):
    evidence = server_record(db, actor, initiation_id, "doctor", "template" if sample else "export", format.upper())
    return Response(data, media_type="text/csv; charset=utf-8" if format == "csv" else
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": f'attachment; filename="evexia-doctor-{"sample" if sample else "master"}.{format}"',
                             "X-Download-Log": str(evidence["id"]), "Cache-Control": "no-store"})


@router.get("/sample", operation_id="downloadDoctorSample", responses=BINARY)
def sample(format: Literal["csv", "xlsx"] = "csv", initiation_id: uuid.UUID | None = Header(None, alias="X-Download-Initiation"),
           actor=Depends(manager), db: Session = Depends(get_db)):
    def check():
        doctors.authorize(db, actor, "import")
        db.commit()
    doctors.transaction(db, check)
    return file_response(db, actor, doctor_transfer.sample(format), format, initiation_id, True)


@router.get("/export", operation_id="exportDoctorDirectory", responses=BINARY)
def export(query: str = Query("", max_length=200), status: Literal["all", "active", "inactive"] = "all",
           zone_id: str = Query("", max_length=36), mr_id: str = Query("", max_length=36), state: str = Query("", max_length=100),
           format: Literal["csv", "xlsx"] = "csv", initiation_id: uuid.UUID | None = Header(None, alias="X-Download-Initiation"),
           actor=Depends(manager), db: Session = Depends(get_db)):
    data = doctor_transfer.export(db, actor, query, status, reference(zone_id), reference(mr_id), state, format)
    return file_response(db, actor, data, format, initiation_id)


async def upload(request):
    try:
        return await read_file(request)
    except DesignationError as exc:
        raise doctors.DoctorError(exc.message, exc.status, "doctor_invalid_file") from None


@router.post("/import/review", response_model=DoctorReview, operation_id="reviewDoctorImport", openapi_extra=UPLOAD)
async def review(request: Request, filename: str = Query(min_length=1, max_length=200),
                 actor=Depends(manager), db: Session = Depends(get_db)):
    data = await upload(request)
    return await run_in_threadpool(doctor_transfer.transfer, db, actor, data, filename)


@router.post("/import/commit", response_model=DoctorImportResult, operation_id="commitDoctorImport", openapi_extra=UPLOAD)
async def commit(request: Request, filename: str = Query(min_length=1, max_length=200),
                 digest: str = Query(pattern=r"^[0-9a-f]{64}$"), confirm: bool = Query(),
                 actor=Depends(manager), db: Session = Depends(get_db)):
    if not confirm:
        raise doctors.DoctorError("Explicit confirmation is required.", 422, "doctor_confirmation_required")
    data = await upload(request)
    return await run_in_threadpool(doctor_transfer.transfer, db, actor, data, filename, True, digest)


@router.get("/{doctor_id}", response_model=DoctorResponse | MRDoctorRead, operation_id="getDoctorDirectory")
def detail(doctor_id: uuid.UUID, actor=Depends(manager), db: Session = Depends(get_db)):
    return doctors.detail(db, actor, doctor_id)


@router.get("/{doctor_id}/orders", response_model=MRDoctorOrderPage, operation_id="listMRDoctorSavedOrders")
def orders(doctor_id: uuid.UUID, response: Response, limit: int = Query(20, ge=1, le=50),
           cursor: str | None = Query(None, min_length=1, max_length=512),
           query: str = Query("", max_length=200),
           offset: int = Query(0, ge=0, le=1000000),
           actor=Depends(manager), db: Session = Depends(get_db)):
    from app.services import doctor_orders
    response.headers["Cache-Control"] = "no-store"
    return doctor_orders.listing(db, actor, doctor_id, limit, cursor, query=query, offset=offset)


@router.post("/{doctor_id}/edit", response_model=DoctorResponse, operation_id="editDoctorDirectory")
def edit(doctor_id: uuid.UUID, body: DoctorEdit, actor=Depends(manager), db: Session = Depends(get_db)):
    return doctors.mutate(db, actor, doctor_id, body, "edit")


@router.post("/{doctor_id}/status", response_model=DoctorResponse, operation_id="setDoctorDirectoryStatus")
def status(doctor_id: uuid.UUID, body: DoctorStatus, actor=Depends(manager), db: Session = Depends(get_db)):
    return doctors.mutate(db, actor, doctor_id, body, "status")


@router.post("/{doctor_id}/contact", response_model=DoctorResponse, operation_id="setDoctorContactRequirement")
def contact(doctor_id: uuid.UUID, body: DoctorContact, actor=Depends(manager), db: Session = Depends(get_db)):
    return doctors.mutate(db, actor, doctor_id, body, "contact")


@router.post("/{doctor_id}/delete", response_model=DoctorResponse, operation_id="deleteDoctorDirectory")
def delete(doctor_id: uuid.UUID, body: DoctorDeletion, actor=Depends(manager), db: Session = Depends(get_db)):
    return doctors.mutate(db, actor, doctor_id, body, "delete")


@router.post("/{doctor_id}/reset-link", response_model=InvitationResult, operation_id="sendDoctorPasswordResetLink")
def send_reset_link(doctor_id: uuid.UUID, body: DoctorVersion, response: Response,
                    actor=Depends(provisioner), db: Session = Depends(get_db),
                    settings: Settings = Depends(get_settings)):
    response.headers["Cache-Control"] = "no-store"
    try:
        return invitations.send_doctor_reset_link(db, actor, settings, doctor_id, body.expected_version)
    except HTTPException:
        db.rollback()
        raise
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(503, "Reset password link outcome could not be confirmed. Check Communication Logs before explicitly sending again.") from None
