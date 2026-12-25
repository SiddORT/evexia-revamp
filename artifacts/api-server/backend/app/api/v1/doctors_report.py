"""Super Admin only Doctors Report."""
import uuid
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Header, Query, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.api.deps import current_identity, workspace_router
from app.db.session import get_db
from app.services import doctors_report as service
from app.services.doctors_report_export import BUILDERS
from app.services.downloads import server_record

EXPORT_LIMIT = 5000
OrderType = Literal["IT", "Kit", "SPT", "Lupin"]

# No delegated operation: every endpoint here is singleton Super Admin only.
router = APIRouter(prefix="/admin/doctors-report", tags=["Doctors Report"],
                   dependencies=[Depends(workspace_router({
                       **{name: (("report_doctors", None),) for name in ("listing", "options")},
                       "export": (("report_doctors", "export"),)}))])


class Filters(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mr_id: uuid.UUID | None = None
    doctor_id: uuid.UUID | None = None
    order_type: OrderType | None = None
    zone_id: uuid.UUID | None = None
    hq_id: uuid.UUID | None = None
    area_id: uuid.UUID | None = None
    date_from: date | None = None
    date_to: date | None = None
    search: str = Field(default="", max_length=100)


class ExportInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    format: Literal["pdf", "xlsx", "csv"]
    scope: Literal["all", "filtered", "selected"]
    filters: Filters = Field(default_factory=Filters)
    keys: list[str] = Field(default_factory=list, max_length=EXPORT_LIMIT)


@router.get("", operation_id="listDoctorsReport")
def listing(response: Response, mr_id: uuid.UUID | None = None, doctor_id: uuid.UUID | None = None,
            order_type: OrderType | None = None, zone_id: uuid.UUID | None = None,
            hq_id: uuid.UUID | None = None, area_id: uuid.UUID | None = None,
            date_from: date | None = None, date_to: date | None = None,
            search: str = Query("", max_length=100),
            offset: int = Query(0, ge=0, le=20000), limit: int = Query(10, ge=1, le=25),
            actor=Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    filters = dict(mr_id=mr_id, doctor_id=doctor_id, order_type=order_type, zone_id=zone_id,
                   hq_id=hq_id, area_id=area_id, date_from=date_from, date_to=date_to, search=search)
    return service.listing(db, actor, filters, offset=offset, limit=limit)


@router.get("/options", operation_id="doctorsReportOptions")
def options(response: Response, actor=Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return service.options(db, actor)


@router.post("/export", operation_id="exportDoctorsReport")
def export(body: ExportInput, actor=Depends(current_identity), db: Session = Depends(get_db),
           initiation_id: uuid.UUID | None = Header(None, alias="X-Download-Initiation")):
    if (body.scope == "selected") != bool(body.keys):
        service.fail("Select doctors for a selected export.", 422, "doctors_report_selection")
    filters = {} if body.scope == "all" else body.filters.model_dump()
    doctors = service.export_doctors(db, actor, filters, scope=body.scope,
                                     keys_selected=body.keys, limit=EXPORT_LIMIT)
    build, media = BUILDERS[body.format]
    data = build(doctors, filters)
    # Recorded only after the complete file exists, and before it is released.
    evidence = server_record(db, actor, initiation_id, "doctors_report", "export", body.format.upper())
    return Response(data, media_type=media, headers={
        "Content-Disposition": f'attachment; filename="evexia-doctors-report.{body.format}"',
        "X-Download-Log": str(evidence["id"]), "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"})
