"""Super Admin only KIT Report."""
import uuid
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Header, Query, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.api.deps import current_identity, workspace_router
from app.db.session import get_db
from app.services import kit_report as service
from app.services.downloads import server_record
from app.services.kit_report_export import BUILDERS

EXPORT_LIMIT = 5000
Status = Literal["Confirmed", "In process", "Shipped", "Delivered", "Rejected", "Returned"]

# No delegated operation: every endpoint here is singleton Super Admin only.
router = APIRouter(prefix="/admin/kit-report", tags=["KIT Report"],
                   dependencies=[Depends(workspace_router({
                       **{name: (("report_kit", None),) for name in ("listing", "options")},
                       "export": (("report_kit", "export"),)}))])


class Filters(BaseModel):
    model_config = ConfigDict(extra="forbid")
    date_from: date | None = None
    date_to: date | None = None
    state: str = Field(default="", max_length=200)
    city: str = Field(default="", max_length=200)
    doctor_id: uuid.UUID | None = None
    status: list[Status] = Field(default_factory=list, max_length=6)  # Empty means every status.
    search: str = Field(default="", max_length=100)


class ExportInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    format: Literal["pdf", "xlsx", "csv"]
    scope: Literal["all", "filtered", "selected"]
    filters: Filters = Field(default_factory=Filters)
    keys: list[str] = Field(default_factory=list, max_length=EXPORT_LIMIT)


@router.get("", operation_id="listKitReport")
def listing(response: Response, date_from: date | None = None, date_to: date | None = None,
            state: str = Query("", max_length=200), city: str = Query("", max_length=200),
            doctor_id: uuid.UUID | None = None, status: str = Query("", max_length=100),
            search: str = Query("", max_length=100),
            offset: int = Query(0, ge=0, le=20000), limit: int = Query(10, ge=1, le=25),
            actor=Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    statuses = status.split(",") if status else []
    if any(value not in service.STATUSES for value in statuses):
        service.fail("Choose a listed order status.", 422, "kit_report_status")
    filters = dict(date_from=date_from, date_to=date_to, state=state, city=city, doctor_id=doctor_id,
                   status=statuses, search=search)
    return service.listing(db, actor, filters, offset=offset, limit=limit)


@router.get("/options", operation_id="kitReportOptions")
def options(response: Response, actor=Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return service.options(db, actor)


@router.post("/export", operation_id="exportKitReport")
def export(body: ExportInput, actor=Depends(current_identity), db: Session = Depends(get_db),
           initiation_id: uuid.UUID | None = Header(None, alias="X-Download-Initiation")):
    if (body.scope == "selected") != bool(body.keys):
        service.fail("Select orders for a selected export.", 422, "kit_report_selection")
    orders = service.export_orders(db, actor, body.filters.model_dump(), scope=body.scope,
                                   keys_selected=body.keys, limit=EXPORT_LIMIT)
    build, media = BUILDERS[body.format]
    data = build(orders)
    # Recorded only after the complete file exists, and before it is released.
    evidence = server_record(db, actor, initiation_id, "kit_report", "export", body.format.upper())
    return Response(data, media_type=media, headers={
        "Content-Disposition": f'attachment; filename="evexia-kit-report.{body.format}"',
        "X-Download-Log": str(evidence["id"]), "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"})
