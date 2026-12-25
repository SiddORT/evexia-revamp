"""Super Admin only MR Mini Dashboard."""
import uuid

from fastapi import APIRouter, Depends, Header, Query, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.api.deps import current_identity, workspace_router
from app.db.session import get_db
from app.services import mr_mini_dashboard as service
from app.services.downloads import server_record
from app.services.mr_mini_dashboard_export import pdf_bytes

# No delegated operation: every endpoint here is singleton Super Admin only.
router = APIRouter(prefix="/admin/mr-mini-dashboard", tags=["MR Mini Dashboard"],
                   dependencies=[Depends(workspace_router({
                       **{name: (("report_mr_dashboard", None),) for name in ("report", "options")},
                       "export": (("report_mr_dashboard", "export"),)}))])


class Filters(BaseModel):
    model_config = ConfigDict(extra="forbid")
    year: int | None = Field(default=None, ge=1900, le=9000)
    zone_id: uuid.UUID | None = None
    hq_id: uuid.UUID | None = None
    area_id: uuid.UUID | None = None
    mr_id: uuid.UUID | None = None


class ExportInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    filters: Filters = Field(default_factory=Filters)


@router.get("", operation_id="getMRMiniDashboard")
def report(response: Response, year: int | None = Query(None, ge=1900, le=9000),
           zone_id: uuid.UUID | None = None, hq_id: uuid.UUID | None = None,
           area_id: uuid.UUID | None = None, mr_id: uuid.UUID | None = None,
           actor=Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return service.report(db, actor, dict(year=year, zone_id=zone_id, hq_id=hq_id, area_id=area_id, mr_id=mr_id))


@router.get("/options", operation_id="getMRMiniDashboardOptions")
def options(response: Response, actor=Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return service.options(db, actor)


@router.post("/export", operation_id="exportMRMiniDashboard")
def export(body: ExportInput, actor=Depends(current_identity), db: Session = Depends(get_db),
           initiation_id: uuid.UUID | None = Header(None, alias="X-Download-Initiation")):
    data = pdf_bytes(*service.export_data(db, actor, body.filters.model_dump()))
    # Recorded only after the complete file exists, and before it is released.
    evidence = server_record(db, actor, initiation_id, "mr_mini_dashboard", "export", "PDF")
    return Response(data, media_type="application/pdf", headers={
        "Content-Disposition": 'attachment; filename="evexia-mr-mini-dashboard.pdf"',
        "X-Download-Log": str(evidence["id"]), "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"})
