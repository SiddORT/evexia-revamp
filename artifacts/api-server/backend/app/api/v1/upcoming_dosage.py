"""Super Admin-only Upcoming Dosage Notifications report. Read-only; sends nothing."""
import uuid
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Header, Query, Response
from sqlalchemy.orm import Session

from app.api.deps import current_identity, operation_router
from app.db.session import get_db
from app.services import downloads, upcoming_dosage as service, upcoming_dosage_export as files

# No listed operations: every endpoint requires the protected Super Admin.
router = APIRouter(prefix="/admin/reports/upcoming-dosage", tags=["reports"],
                   dependencies=[Depends(operation_router("dashboard", {}))])

XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def filters(search: str = Query("", max_length=200), zone_id: uuid.UUID | None = None,
            mr_id: uuid.UUID | None = None,
            next_dosage: Literal["B1", "B2", "B3", "B4", "B5", "B6", "B7", "B8"] | None = None,
            from_date: date | None = None, to_date: date | None = None):
    return dict(search=search, zone_id=zone_id, mr_id=mr_id, next_dosage=next_dosage,
                from_date=from_date, to_date=to_date)


@router.get("")
def listing(values=Depends(filters), offset: int = Query(0, ge=0, le=20000),
            limit: int = Query(25, ge=1, le=100), actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.report(db, actor, **values, offset=offset, limit=limit)


@router.get("/export")
def export(format: Literal["xlsx", "pdf"], values=Depends(filters),
           initiation: uuid.UUID | None = Header(None, alias="X-Download-Initiation"),
           actor=Depends(current_identity), db: Session = Depends(get_db)):
    items = service.report(db, actor, **values, complete=True)["items"]
    content = files.xlsx(items) if format == "xlsx" else files.pdf(items)
    log = downloads.server_record(db, actor, initiation, "dosage_report", "export", format.upper())
    return Response(content, media_type=XLSX if format == "xlsx" else "application/pdf", headers={
        "Content-Disposition": f'attachment; filename="upcoming-dosage-notifications.{format}"',
        "Cache-Control": "private, no-store", "X-Export-Rows": str(len(items)), "X-Download-Log": str(log["id"])})
