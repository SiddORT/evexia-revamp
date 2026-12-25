"""Super Admin only Monthly Allergen Demand Report."""
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Header, Query, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.api.deps import current_identity, workspace_router
from app.db.session import get_db
from app.services import allergen_demand_report as service
from app.services.allergen_demand_report_export import BUILDERS
from app.services.downloads import server_record

EXPORT_LIMIT = 5000
MONTH = r"^(19|20)\d{2}-(0[1-9]|1[0-2])$"
_UUID = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
ZONE = rf"^(multiple|unassigned|{_UUID})?$"
HQ = rf"^(multiple|zone-wide|unassigned|{_UUID})?$"
AREA = rf"^(multiple|zone-wide|hq-wide|unassigned|{_UUID})?$"
View = Literal["allergen", "category", "territory"]

# No delegated operation: every endpoint here is singleton Super Admin only.
router = APIRouter(prefix="/admin/allergen-demand-report", tags=["Allergen Demand Report"],
                   dependencies=[Depends(workspace_router({
                       **{name: (("report_allergen_demand", None),) for name in ("listing",)},
                       "export": (("report_allergen_demand", "export"),)}))])


class Filters(BaseModel):
    model_config = ConfigDict(extra="forbid")
    month_from: str | None = Field(default=None, pattern=MONTH)
    month_to: str | None = Field(default=None, pattern=MONTH)
    category_id: uuid.UUID | None = None
    allergen_id: uuid.UUID | None = None
    zone: str = Field(default="", pattern=ZONE)
    hq: str = Field(default="", pattern=HQ)
    area: str = Field(default="", pattern=AREA)
    search: str = Field(default="", max_length=100)


class ExportInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    format: Literal["pdf", "xlsx", "csv"]
    view: View
    filters: Filters = Field(default_factory=Filters)


@router.get("", operation_id="listAllergenDemandReport")
def listing(response: Response, view: View = "allergen",
            month_from: str | None = Query(None, pattern=MONTH),
            month_to: str | None = Query(None, pattern=MONTH),
            category_id: uuid.UUID | None = None, allergen_id: uuid.UUID | None = None,
            zone: str = Query("", pattern=ZONE), hq: str = Query("", pattern=HQ),
            area: str = Query("", pattern=AREA), search: str = Query("", max_length=100),
            offset: int = Query(0, ge=0, le=20000), limit: int = Query(10, ge=1, le=25),
            actor=Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    filters = dict(month_from=month_from, month_to=month_to, category_id=category_id,
                   allergen_id=allergen_id, zone=zone, hq=hq, area=area, search=search)
    return service.listing(db, actor, filters, view=view, offset=offset, limit=limit)


@router.post("/export", operation_id="exportAllergenDemandReport")
def export(body: ExportInput, actor=Depends(current_identity), db: Session = Depends(get_db),
           initiation_id: uuid.UUID | None = Header(None, alias="X-Download-Initiation")):
    data = service.export(db, actor, body.filters.model_dump(), view=body.view, limit=EXPORT_LIMIT)
    build, media = BUILDERS[body.format]
    content = build(data)
    # Recorded only after the complete file exists, and before it is released.
    evidence = server_record(db, actor, initiation_id, "allergen_demand_report", "export",
                             body.format.upper())
    return Response(content, media_type=media, headers={
        "Content-Disposition": f'attachment; filename="evexia-allergen-demand-report.{body.format}"',
        "X-Download-Log": str(evidence["id"]), "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"})
