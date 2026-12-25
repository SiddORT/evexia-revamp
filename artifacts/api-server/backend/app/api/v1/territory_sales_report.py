"""Super Admin only Territory Sales Summary."""
import uuid
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Header, Query, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.api.deps import current_identity, workspace_router
from app.db.session import get_db
from app.services import territory_sales_report as service
from app.services.downloads import server_record
from app.services.territory_sales_report_export import BUILDERS

View = Literal["zone", "hq", "area"]
OrderType = Literal["IT", "Kit", "SPT", "Lupin"]
Sort = Literal["territory", "orders", "sales", "verified", "unverified", "due"]
Direction = Literal["asc", "desc"]
_ID = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
ZONE_KEY = rf"^({_ID}|multiple|unassigned)$"
HQ_KEY = rf"^({_ID}|multiple|zone-wide|unassigned)$"
AREA_KEY = rf"^({_ID}|multiple|hq-wide|zone-wide|unassigned)$"

# No delegated operation: every endpoint here is singleton Super Admin only.
router = APIRouter(prefix="/admin/territory-sales-report", tags=["Territory Sales Summary"],
                   dependencies=[Depends(workspace_router({
                       **{name: (("report_territory_sales", None),) for name in ("listing", "options")},
                       "export": (("report_territory_sales", "export"),)}))])


class Filters(BaseModel):
    model_config = ConfigDict(extra="forbid")
    view: View = "zone"
    date_from: date | None = None
    date_to: date | None = None
    order_type: OrderType | None = None
    zone_id: str | None = Field(default=None, pattern=ZONE_KEY)
    hq_id: str | None = Field(default=None, pattern=HQ_KEY)
    area_id: str | None = Field(default=None, pattern=AREA_KEY)
    mr_id: uuid.UUID | None = None
    search: str = Field(default="", max_length=100)
    sort: Sort = "territory"
    direction: Direction = "asc"


class ExportInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    format: Literal["pdf", "xlsx", "csv"]
    filters: Filters = Field(default_factory=Filters)


@router.get("", operation_id="listTerritorySalesReport")
def listing(response: Response, view: View = "zone", date_from: date | None = None,
            date_to: date | None = None, order_type: OrderType | None = None,
            zone_id: str | None = Query(None, pattern=ZONE_KEY),
            hq_id: str | None = Query(None, pattern=HQ_KEY),
            area_id: str | None = Query(None, pattern=AREA_KEY),
            mr_id: uuid.UUID | None = None, search: str = Query("", max_length=100),
            sort: Sort = "territory", direction: Direction = "asc",
            offset: int = Query(0, ge=0, le=20000), limit: int = Query(10, ge=1, le=500),
            actor=Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    filters = dict(view=view, date_from=date_from, date_to=date_to, order_type=order_type,
                   zone_id=zone_id, hq_id=hq_id, area_id=area_id, mr_id=mr_id, search=search,
                   sort=sort, direction=direction)
    return service.listing(db, actor, filters, offset=offset, limit=limit)


@router.get("/options", operation_id="territorySalesReportOptions")
def options(response: Response, actor=Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return service.options(db, actor)


@router.post("/export", operation_id="exportTerritorySalesReport")
def export(body: ExportInput, actor=Depends(current_identity), db: Session = Depends(get_db),
           initiation_id: uuid.UUID | None = Header(None, alias="X-Download-Initiation")):
    found = service.export_data(db, actor, body.filters.model_dump())
    build, media = BUILDERS[body.format]
    data = build(*found)
    # Recorded only after the complete file exists, and before it is released.
    evidence = server_record(db, actor, initiation_id, "territory_sales_report", "export",
                             body.format.upper())
    return Response(data, media_type=media, headers={
        "Content-Disposition": f'attachment; filename="evexia-territory-sales-summary.{body.format}"',
        "X-Download-Log": str(evidence["id"]), "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"})
