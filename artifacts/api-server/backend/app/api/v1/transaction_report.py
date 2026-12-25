"""Super Admin only Transaction Report."""
import uuid
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Header, Query, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.api.deps import current_identity, workspace_router
from app.db.session import get_db
from app.services import transaction_report as service
from app.services.downloads import server_record
from app.services.transaction_report_export import BUILDERS

EXPORT_LIMIT = 5000
OrderType = Literal["IT", "Kit", "SPT", "Lupin"]
TransactionType = Literal["Payment", "Credit note"]
Mode = Literal["Cash", "UPI", "Bank transfer", "Cheque", "Card", "Other"]
Status = Literal["Verified", "Not verified", "Active", "Reverted"]

# No delegated operation: every endpoint here is singleton Super Admin only.
router = APIRouter(prefix="/admin/transaction-report", tags=["Transaction Report"],
                   dependencies=[Depends(workspace_router({
                       **{name: (("report_transactions", None),) for name in ("listing", "options")},
                       "export": (("report_transactions", "export"),)}))])


class Filters(BaseModel):
    model_config = ConfigDict(extra="forbid")
    date_from: date | None = None
    date_to: date | None = None
    order_from: date | None = None
    order_to: date | None = None
    transaction_type: TransactionType | None = None
    order_type: OrderType | None = None
    mr_id: uuid.UUID | None = None
    doctor_id: uuid.UUID | None = None
    patient_id: uuid.UUID | None = None
    zone_id: uuid.UUID | None = None
    hq_id: uuid.UUID | None = None
    area_id: uuid.UUID | None = None
    mode: Mode | None = None
    status: Status | None = None
    search: str = Field(default="", max_length=100)


class ExportInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    format: Literal["pdf", "xlsx", "csv"]
    scope: Literal["all", "filtered", "selected"]
    filters: Filters = Field(default_factory=Filters)
    keys: list[str] = Field(default_factory=list, max_length=EXPORT_LIMIT)


@router.get("", operation_id="listTransactionReport")
def listing(response: Response, date_from: date | None = None, date_to: date | None = None,
            order_from: date | None = None, order_to: date | None = None,
            transaction_type: TransactionType | None = None, order_type: OrderType | None = None,
            mr_id: uuid.UUID | None = None, doctor_id: uuid.UUID | None = None,
            patient_id: uuid.UUID | None = None, zone_id: uuid.UUID | None = None,
            hq_id: uuid.UUID | None = None, area_id: uuid.UUID | None = None,
            mode: Mode | None = None, status: Status | None = None,
            search: str = Query("", max_length=100),
            offset: int = Query(0, ge=0, le=20000), limit: int = Query(10, ge=1, le=25),
            actor=Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    filters = dict(date_from=date_from, date_to=date_to, order_from=order_from, order_to=order_to,
                   transaction_type=transaction_type, order_type=order_type, mr_id=mr_id,
                   doctor_id=doctor_id, patient_id=patient_id, zone_id=zone_id, hq_id=hq_id,
                   area_id=area_id, mode=mode, status=status, search=search)
    return service.listing(db, actor, filters, offset=offset, limit=limit)


@router.get("/options", operation_id="transactionReportOptions")
def options(response: Response, actor=Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return service.options(db, actor)


@router.post("/export", operation_id="exportTransactionReport")
def export(body: ExportInput, actor=Depends(current_identity), db: Session = Depends(get_db),
           initiation_id: uuid.UUID | None = Header(None, alias="X-Download-Initiation")):
    if (body.scope == "selected") != bool(body.keys):
        service.fail("Select transactions for a selected export.", 422, "transaction_report_selection")
    rows = service.export_rows(db, actor, body.filters.model_dump(), scope=body.scope,
                               keys_selected=body.keys, limit=EXPORT_LIMIT)
    build, media = BUILDERS[body.format]
    data = build(rows)
    # Recorded only after the complete file exists, and before it is released.
    evidence = server_record(db, actor, initiation_id, "transaction_report", "export", body.format.upper())
    return Response(data, media_type=media, headers={
        "Content-Disposition": f'attachment; filename="evexia-transaction-report.{body.format}"',
        "X-Download-Log": str(evidence["id"]), "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"})
