"""Super Admin only MR Ledger Report."""
import uuid
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Header, Query, Response
from pydantic import BaseModel, ConfigDict
from sqlalchemy.orm import Session

from app.api.deps import current_identity, workspace_router
from app.db.session import get_db
from app.services import mr_ledger as service
from app.services.downloads import server_record
from app.services.mr_ledger_export import BUILDERS

EXPORT_LIMIT = 5000
OrderType = Literal["IT", "Kit", "SPT"]

# No delegated operation: every endpoint here is singleton Super Admin only.
router = APIRouter(prefix="/admin/mr-ledger", tags=["MR Ledger Report"],
                   dependencies=[Depends(workspace_router({
                       **{name: (("report_mr_ledger", None),) for name in ("listing", "options")},
                       "export": (("report_mr_ledger", "export"),)}))])


class Filters(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mr_id: uuid.UUID
    date_from: date
    date_to: date
    order_type: OrderType | None = None


class ExportInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    format: Literal["pdf", "xlsx"]
    filters: Filters


@router.get("", operation_id="listMrLedger")
def listing(response: Response, mr_id: uuid.UUID, date_from: date, date_to: date,
            order_type: OrderType | None = None,
            offset: int = Query(0, ge=0, le=100000), limit: int = Query(10, ge=1, le=25),
            actor=Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return service.listing(db, actor, mr_id=mr_id, order_type=order_type,
                           date_from=date_from, date_to=date_to, offset=offset, limit=limit)


@router.get("/options", operation_id="mrLedgerOptions")
def options(response: Response, actor=Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return service.options(db, actor)


@router.post("/export", operation_id="exportMrLedger")
def export(body: ExportInput, actor=Depends(current_identity), db: Session = Depends(get_db),
           initiation_id: uuid.UUID | None = Header(None, alias="X-Download-Initiation")):
    data = service.export_data(db, actor, limit=EXPORT_LIMIT, **body.filters.model_dump())
    build, media = BUILDERS[body.format]
    content = build(data)
    # Recorded only after the complete file exists, and before it is released.
    evidence = server_record(db, actor, initiation_id, "mr_ledger", "export", body.format.upper())
    return Response(content, media_type=media, headers={
        "Content-Disposition": f'attachment; filename="evexia-mr-ledger.{body.format}"',
        "X-Download-Log": str(evidence["id"]), "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"})
