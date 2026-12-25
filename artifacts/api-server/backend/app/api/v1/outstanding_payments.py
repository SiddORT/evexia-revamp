"""Super Admin only Outstanding Payments report."""
import uuid
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Header, Path, Query, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.api.deps import current_identity, workspace_router
from app.db.session import get_db
from app.services import outstanding_payments as service
from app.services.downloads import server_record
from app.services.outstanding_payments_export import BUILDERS

EXPORT_LIMIT = 5000
OrderType = Literal["IT", "Kit", "SPT"]

# No delegated operation: every endpoint here is singleton Super Admin only.
router = APIRouter(prefix="/admin/outstanding-payments", tags=["Outstanding Payments"],
                   dependencies=[Depends(workspace_router({
                       **{name: (("report_outstanding", None),) for name in ("listing", "options", "drilldown")},
                       "export": (("report_outstanding", "export"),)}))])


class OutstandingFilters(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mr_id: uuid.UUID | None = None
    order_type: OrderType | None = None
    zone_id: uuid.UUID | None = None
    hq_id: uuid.UUID | None = None
    area_id: uuid.UUID | None = None
    date_from: date | None = None
    date_to: date | None = None
    doctor_id: uuid.UUID | None = None
    search: str = Field(default="", max_length=100)


class OutstandingExportInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    format: Literal["pdf", "xlsx", "csv"]
    scope: Literal["all", "filtered", "selected"]
    filters: OutstandingFilters = Field(default_factory=OutstandingFilters)
    keys: list[str] = Field(default_factory=list, max_length=EXPORT_LIMIT)


def query_filters(mr_id: uuid.UUID | None = None, order_type: OrderType | None = None,
                  zone_id: uuid.UUID | None = None, hq_id: uuid.UUID | None = None,
                  area_id: uuid.UUID | None = None, date_from: date | None = None,
                  date_to: date | None = None, doctor_id: uuid.UUID | None = None,
                  search: str = Query("", max_length=100)):
    return dict(mr_id=mr_id, order_type=order_type, zone_id=zone_id, hq_id=hq_id,
                area_id=area_id, date_from=date_from, date_to=date_to, doctor_id=doctor_id,
                search=search)


@router.get("", operation_id="listOutstandingPayments")
def listing(response: Response, filters=Depends(query_filters),
            offset: int = Query(0, ge=0, le=20000), limit: int = Query(10, ge=1, le=25),
            actor=Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return service.listing(db, actor, filters, offset=offset, limit=limit)


@router.get("/options", operation_id="outstandingPaymentsOptions")
def options(response: Response, actor=Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return service.options(db, actor)


@router.get("/mr/{key}", operation_id="outstandingPaymentsMr")
def drilldown(response: Response, key: str = Path(max_length=36), filters=Depends(query_filters),
              actor=Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return service.drilldown(db, actor, key, filters)


@router.post("/export", operation_id="exportOutstandingPayments")
def export(body: OutstandingExportInput, actor=Depends(current_identity), db: Session = Depends(get_db),
           initiation_id: uuid.UUID | None = Header(None, alias="X-Download-Initiation")):
    if (body.scope == "selected") != bool(body.keys):
        service.fail("Select MRs for a selected export.", 422, "outstanding_payments_selection")
    groups = service.export_groups(db, actor, body.filters.model_dump(), scope=body.scope,
                                   keys_selected=body.keys, limit=EXPORT_LIMIT)
    build, media = BUILDERS[body.format]
    data = build(groups)
    # Recorded only after the complete file exists, and before it is released.
    evidence = server_record(db, actor, initiation_id, "outstanding_payments", "export", body.format.upper())
    return Response(data, media_type=media, headers={
        "Content-Disposition": f'attachment; filename="evexia-outstanding-payments.{body.format}"',
        "X-Download-Log": str(evidence["id"]), "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"})
