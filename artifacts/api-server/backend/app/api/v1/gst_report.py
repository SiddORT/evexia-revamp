"""Super Admin only GST Report."""
import uuid
from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Body, Depends, Header, Query, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.api.deps import current_identity, workspace_router
from app.db.session import get_db
from app.services import gst_report as service
from app.services.downloads import server_record
from app.services.gst_report_export import BUILDERS

EXPORT_LIMIT = 5000

# No delegated operation: every endpoint here is singleton Super Admin only.
router = APIRouter(prefix="/admin/gst-report", tags=["GST Report"],
                   dependencies=[Depends(workspace_router({
                       **{name: (("report_gst", None),) for name in ("sales", "purchases", "options")},
                       "export": (("report_gst", "export"),)}))])


class SalesFilters(BaseModel):
    model_config = ConfigDict(extra="forbid")
    date_from: date | None = None
    date_to: date | None = None
    order_type: Literal["IT", "Kit"] | None = None
    mr_id: uuid.UUID | None = None
    doctor_id: uuid.UUID | None = None
    zone_id: uuid.UUID | None = None
    hq_id: uuid.UUID | None = None
    area_id: uuid.UUID | None = None
    search: str = Field(default="", max_length=100)


class PurchaseFilters(BaseModel):
    model_config = ConfigDict(extra="forbid")
    date_from: date | None = None
    date_to: date | None = None
    vendor_id: uuid.UUID | None = None
    location_id: uuid.UUID | None = None
    search: str = Field(default="", max_length=100)


class ExportBase(BaseModel):
    model_config = ConfigDict(extra="forbid")
    format: Literal["pdf", "xlsx", "csv"]
    scope: Literal["all", "filtered", "selected"]
    keys: list[str] = Field(default_factory=list, max_length=EXPORT_LIMIT)


class SalesExport(ExportBase):
    report: Literal["sales"]
    filters: SalesFilters = Field(default_factory=SalesFilters)


class PurchaseExport(ExportBase):
    report: Literal["purchases"]
    filters: PurchaseFilters = Field(default_factory=PurchaseFilters)


def sales_filters(date_from: date | None = None, date_to: date | None = None,
                  order_type: Literal["IT", "Kit"] | None = None, mr_id: uuid.UUID | None = None,
                  doctor_id: uuid.UUID | None = None, zone_id: uuid.UUID | None = None,
                  hq_id: uuid.UUID | None = None, area_id: uuid.UUID | None = None,
                  search: str = Query("", max_length=100)):
    return dict(date_from=date_from, date_to=date_to, order_type=order_type, mr_id=mr_id,
                doctor_id=doctor_id, zone_id=zone_id, hq_id=hq_id, area_id=area_id, search=search)


def purchase_filters(date_from: date | None = None, date_to: date | None = None,
                     vendor_id: uuid.UUID | None = None, location_id: uuid.UUID | None = None,
                     search: str = Query("", max_length=100)):
    return dict(date_from=date_from, date_to=date_to, vendor_id=vendor_id,
                location_id=location_id, search=search)


@router.get("/sales", operation_id="listSalesGst")
def sales(response: Response, filters=Depends(sales_filters),
          offset: int = Query(0, ge=0, le=20000), limit: int = Query(10, ge=1, le=25),
          actor=Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return service.sales(db, actor, filters, offset=offset, limit=limit)


@router.get("/purchases", operation_id="listPurchaseGst")
def purchases(response: Response, filters=Depends(purchase_filters),
              offset: int = Query(0, ge=0, le=20000), limit: int = Query(10, ge=1, le=25),
              actor=Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return service.purchases(db, actor, filters, offset=offset, limit=limit)


@router.get("/options", operation_id="gstReportOptions")
def options(response: Response, actor=Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return service.options(db, actor)


@router.post("/export", operation_id="exportGstReport")
def export(body: Annotated[SalesExport | PurchaseExport, Body(discriminator="report")],
           actor=Depends(current_identity), db: Session = Depends(get_db),
           initiation_id: uuid.UUID | None = Header(None, alias="X-Download-Initiation")):
    if (body.scope == "selected") != bool(body.keys):
        service.fail("Select orders for a selected export.", 422, "gst_report_selection")
    document = service.export(db, actor, body.report, body.filters.model_dump(), scope=body.scope,
                              keys_selected=body.keys, limit=EXPORT_LIMIT)
    build, media = BUILDERS[body.format]
    data = build(document)
    # Recorded only after the complete file exists, and before it is released.
    evidence = server_record(db, actor, initiation_id, "gst_report", "export", body.format.upper())
    return Response(data, media_type=media, headers={
        "Content-Disposition": f'attachment; filename="evexia-{body.report}-gst.{body.format}"',
        "X-Download-Log": str(evidence["id"]), "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"})
