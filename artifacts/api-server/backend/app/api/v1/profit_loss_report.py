"""Super Admin only Profit & Loss Report."""
import uuid
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Header, Query, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.api.deps import current_identity, workspace_router
from app.db.session import get_db
from app.services import profit_loss_report as service
from app.services.downloads import server_record
from app.services.profit_loss_report_export import BUILDERS

EXPORT_LIMIT = 5000

# No delegated operation: every endpoint here is singleton Super Admin only.
router = APIRouter(prefix="/admin/profit-loss-report", tags=["Profit & Loss Report"],
                   dependencies=[Depends(workspace_router({
                       **{name: (("report_profit_loss", None),) for name in ("listing", "options")},
                       "export": (("report_profit_loss", "export"),)}))])


class Filters(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mr_id: uuid.UUID | None = None
    zone_id: uuid.UUID | None = None
    state: str = Field(default="", max_length=200)
    date_from: date | None = None
    date_to: date | None = None
    search: str = Field(default="", max_length=100)


class ExportInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    format: Literal["pdf", "xlsx", "csv"]
    scope: Literal["all", "filtered", "selected"]
    filters: Filters = Field(default_factory=Filters)
    keys: list[str] = Field(default_factory=list, max_length=EXPORT_LIMIT)


@router.get("", operation_id="listProfitLossReport")
def listing(response: Response, mr_id: uuid.UUID | None = None, zone_id: uuid.UUID | None = None,
            state: str = Query("", max_length=200), date_from: date | None = None,
            date_to: date | None = None, search: str = Query("", max_length=100),
            offset: int = Query(0, ge=0, le=20000), limit: int = Query(10, ge=1, le=25),
            actor=Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    filters = dict(mr_id=mr_id, zone_id=zone_id, state=state, date_from=date_from,
                   date_to=date_to, search=search)
    return service.listing(db, actor, filters, offset=offset, limit=limit)


@router.get("/options", operation_id="profitLossReportOptions")
def options(response: Response, actor=Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return service.options(db, actor)


@router.post("/export", operation_id="exportProfitLossReport")
def export(body: ExportInput, actor=Depends(current_identity), db: Session = Depends(get_db),
           initiation_id: uuid.UUID | None = Header(None, alias="X-Download-Initiation")):
    if (body.scope == "selected") != bool(body.keys):
        service.fail("Select orders for a selected export.", 422, "profit_loss_report_selection")
    filters = {} if body.scope == "all" else body.filters.model_dump()
    orders, summary = service.export_orders(db, actor, filters, scope=body.scope,
                                            keys_selected=body.keys, limit=EXPORT_LIMIT)
    build, media = BUILDERS[body.format]
    data = build(orders, summary, filters)
    # Recorded only after the complete file exists, and before it is released.
    evidence = server_record(db, actor, initiation_id, "profit_loss_report", "export", body.format.upper())
    return Response(data, media_type=media, headers={
        "Content-Disposition": f'attachment; filename="evexia-profit-loss-report.{body.format}"',
        "X-Download-Log": str(evidence["id"]), "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"})
