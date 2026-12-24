"""Super Admin only inventory reports."""
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Header, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.api.deps import current_identity, workspace_router
from app.db.session import get_db
from app.services import inventory_reports as service
from app.services.downloads import server_record
from app.services.inventory_reports_export import BUILDERS

EXPORT_LIMIT = 5000

# No delegated operation: every endpoint here is singleton Super Admin only.
router = APIRouter(prefix="/admin/inventory-reports", tags=["Inventory Reports"],
                   dependencies=[Depends(workspace_router({}))])


class ExportInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    format: Literal["pdf", "xlsx", "csv"]
    scope: Literal["all", "filtered", "selected"]
    filters: dict[str, str] = Field(default_factory=dict, max_length=20)
    keys: list[str] = Field(default_factory=list, max_length=EXPORT_LIMIT)


@router.get("/{report}", operation_id="listInventoryReport")
def listing(report: str, request: Request, response: Response,
            offset: int = Query(0, ge=0, le=100000), limit: int = Query(10, ge=1, le=25),
            actor=Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    filters = {k: v for k, v in request.query_params.items() if k not in ("offset", "limit")}
    return service.listing(db, actor, report, filters, offset=offset, limit=limit)


@router.get("/{report}/options", operation_id="inventoryReportOptions")
def options(report: str, response: Response, actor=Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return service.options(db, actor, report)


@router.post("/{report}/export", operation_id="exportInventoryReport")
def export(report: str, body: ExportInput, actor=Depends(current_identity), db: Session = Depends(get_db),
           initiation_id: uuid.UUID | None = Header(None, alias="X-Download-Initiation")):
    if (body.scope == "selected") != bool(body.keys):
        service.fail("Select rows for a selected export.", 422, "inventory_report_selection")
    data = service.export_data(db, actor, report, body.filters, scope=body.scope,
                               keys=body.keys, limit=EXPORT_LIMIT)
    build, media = BUILDERS[body.format]
    content = build(data)
    # Recorded only after the complete file exists, and before it is released.
    evidence = server_record(db, actor, initiation_id, service.definition(report)["source"],
                             "export", body.format.upper())
    return Response(content, media_type=media, headers={
        "Content-Disposition": f'attachment; filename="evexia-{report}-report.{body.format}"',
        "X-Download-Log": str(evidence["id"]), "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"})
