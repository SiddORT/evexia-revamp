"""Upcoming Booster Notifications and Conversion Reports."""
import uuid
from datetime import date
from typing import Literal

from fastapi import APIRouter, Body, Depends, Header, Query, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.api.deps import current_identity, operation_router, workspace_router
from app.db.session import get_db
from app.services import downloads, upcoming_dosage as service, upcoming_dosage_export as files
from app.services.immunotherapy import ImmError

_UPCOMING = (("report_upcoming_dosage", None),)
_UPCOMING_EXPORT = (("report_upcoming_dosage", "export"),)
_BOOSTER = (("report_booster", None),)
router = APIRouter(prefix="/admin/reports/upcoming-dosage", tags=["reports"], dependencies=[Depends(workspace_router({
    "listing": _UPCOMING, "export": _UPCOMING_EXPORT, "export_rows": _UPCOMING_EXPORT,
    # Both reports filter by the same MR choices.
    "admin_mr_choices": _UPCOMING + _BOOSTER,
}))])
mr_router = APIRouter(prefix="/mr/booster-notifications", tags=["reports"],
                      dependencies=[Depends(operation_router("dashboard", {}, allow_mr=True))])
conversion_router = APIRouter(prefix="/admin/reports/booster-conversions", tags=["reports"],
                              dependencies=[Depends(workspace_router({
    "admin_conversion_report": _BOOSTER, "admin_conversion_drilldown": _BOOSTER,
    "admin_conversion_export": (("report_booster", "export"),),
}))])

XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def filters(search: str = Query("", max_length=200), zone_id: uuid.UUID | None = None,
            mr_id: list[uuid.UUID] = Query(default=[]),
            next_dosage: Literal["B1", "B2", "B3", "B4", "B5", "B6", "B7", "B8"] | None = None,
            from_date: date | None = None, to_date: date | None = None,
            category: Literal["active", "reengagement", "reengagement_due"] = "active"):
    return dict(search=search, zone_id=zone_id, mr_ids=mr_id, next_dosage=next_dosage,
                from_date=from_date, to_date=to_date, category=category)


@router.get("")
def listing(values=Depends(filters), offset: int = Query(0, ge=0, le=20000),
            limit: int = Query(25, ge=1, le=100), actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.report(db, actor, **values, offset=offset, limit=limit)


@router.get("/mrs")
def admin_mr_choices(search: str = Query("", max_length=200), offset: int = Query(0, ge=0, le=20000),
                     limit: int = Query(25, ge=1, le=100), actor=Depends(current_identity),
                     db: Session = Depends(get_db)):
    return service.mr_choices(db, actor, search=search, offset=offset, limit=limit)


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


class ExportFilters(BaseModel):
    model_config = ConfigDict(extra="forbid")
    search: str = Field(default="", max_length=200)
    zone_id: uuid.UUID | None = None
    mr_id: list[uuid.UUID] = Field(default_factory=list)
    next_dosage: Literal["B1", "B2", "B3", "B4", "B5", "B6", "B7", "B8"] | None = None
    from_date: date | None = None
    to_date: date | None = None
    category: Literal["active", "reengagement", "reengagement_due"] = "active"


class ExportInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    format: Literal["pdf", "xlsx", "csv"]
    scope: Literal["all", "filtered", "selected"]
    filters: ExportFilters = Field(default_factory=ExportFilters)
    keys: list[uuid.UUID] = Field(default_factory=list, max_length=service.EXPORT_LIMIT)


@router.post("/export")
def export_rows(body: ExportInput, initiation: uuid.UUID | None = Header(None, alias="X-Download-Initiation"),
                actor=Depends(current_identity), db: Session = Depends(get_db)):
    if (body.scope == "selected") != bool(body.keys):
        raise ImmError("Select notifications for a selected export.", 422, "dosage_report_selection")
    # "All" ignores every filter and keeps the report's default Active category.
    values = (ExportFilters() if body.scope == "all" else body.filters).model_dump()
    values["mr_ids"] = values.pop("mr_id")
    items = service.report(db, actor, **values, complete=True,
                           keys_selected=body.keys if body.scope == "selected" else None)["items"]
    if not items:
        raise ImmError("No notifications to export.", 422, "dosage_report_empty")
    build, media = {"csv": (files.csv_bytes, "text/csv; charset=utf-8"), "xlsx": (files.xlsx, XLSX),
                    "pdf": (files.pdf, "application/pdf")}[body.format]
    content = build(items)
    # Recorded only after the complete file exists, and before it is released.
    log = downloads.server_record(db, actor, initiation, "dosage_report", "export", body.format.upper())
    return Response(content, media_type=media, headers={
        "Content-Disposition": f'attachment; filename="upcoming-dosage-notifications.{body.format}"',
        "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
        "X-Export-Rows": str(len(items)), "X-Download-Log": str(log["id"])})


class StopBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    source_order_id: uuid.UUID


def conversion_filters(month_from: str | None = Query(None, min_length=7, max_length=7),
                       month_to: str | None = Query(None, min_length=7, max_length=7),
                       mr_id: list[uuid.UUID] = Query(default=[]),
                       search: str = Query("", max_length=200)):
    return dict(month_from=month_from, month_to=month_to, mr_ids=mr_id, search=search)


def drilldown_filters(month: str = Query(..., min_length=7, max_length=7),
                      mr_id: uuid.UUID = Query(...),
                      metric: Literal["due", "convertedDueMonth", "convertedLater", "converted",
                                      "notConverted", "stopped"] = Query(...)):
    return dict(month=month, mr_id=mr_id, metric=metric)


def _conversion_export(db, actor, values, initiation, *, audience):
    report_filters = {key: value for key, value in values.items() if key != "format"}
    result = service.conversion_report(db, actor, **report_filters, audience=audience, complete=True)
    items = result["items"]
    content = files.conversion_xlsx(items) if values.get("format") == "xlsx" else files.conversion_pdf(items)
    log = downloads.server_record(db, actor, initiation, "booster_report", "export",
                                  values["format"].upper())
    extension = values["format"]
    return Response(content, media_type=XLSX if extension == "xlsx" else "application/pdf", headers={
        "Content-Disposition": f'attachment; filename="booster-conversions.{extension}"',
        "Cache-Control": "private, no-store", "X-Export-Rows": str(len(items)),
        "X-Download-Log": str(log["id"])})


@conversion_router.get("")
def admin_conversion_report(values=Depends(conversion_filters),
                            offset: int = Query(0, ge=0, le=20000),
                            limit: int = Query(25, ge=1, le=100),
                            actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.conversion_report(db, actor, **values, offset=offset, limit=limit)


@conversion_router.get("/drilldown")
def admin_conversion_drilldown(values=Depends(drilldown_filters),
                               offset: int = Query(0, ge=0, le=20000),
                               limit: int = Query(25, ge=1, le=100),
                               actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.conversion_drilldown(db, actor, **values, offset=offset, limit=limit)


@conversion_router.get("/export")
def admin_conversion_export(values=Depends(conversion_filters), format: Literal["xlsx", "pdf"] = Query(...),
                            initiation: uuid.UUID | None = Header(None, alias="X-Download-Initiation"),
                            actor=Depends(current_identity), db: Session = Depends(get_db)):
    return _conversion_export(db, actor, {**values, "format": format}, initiation, audience="admin")


@mr_router.get("/scope")
def mr_scope(actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.scope(db, actor)


@mr_router.get("")
def mr_listing(search: str = Query("", max_length=200),
               mr_id: list[uuid.UUID] = Query(default=[]),
               category: Literal["active", "reengagement", "reengagement_due"] = "active",
               next_dosage: Literal["B1", "B2", "B3", "B4", "B5", "B6", "B7", "B8"] | None = None,
               from_date: date | None = None, to_date: date | None = None,
               offset: int = Query(0, ge=0, le=20000), limit: int = Query(25, ge=1, le=100),
               actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.report(db, actor, search=search, mr_ids=mr_id, category=category,
        next_dosage=next_dosage, from_date=from_date, to_date=to_date,
        offset=offset, limit=limit, audience="mr")


@mr_router.get("/mrs")
def mr_mr_choices(search: str = Query("", max_length=200), offset: int = Query(0, ge=0, le=20000),
                  limit: int = Query(25, ge=1, le=100), actor=Depends(current_identity),
                  db: Session = Depends(get_db)):
    return service.mr_choices(db, actor, search=search, offset=offset, limit=limit)


@mr_router.post("/{patient_id}/stop")
def stop(patient_id: uuid.UUID, body: StopBody = Body(...), actor=Depends(current_identity),
         db: Session = Depends(get_db)):
    return service.stop(db, actor, patient_id, body.source_order_id)


@mr_router.get("/conversions")
def mr_conversion_report(values=Depends(conversion_filters),
                         offset: int = Query(0, ge=0, le=20000),
                         limit: int = Query(25, ge=1, le=100),
                         actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.conversion_report(db, actor, **values, offset=offset, limit=limit, audience="mr")


@mr_router.get("/conversions/drilldown")
def mr_conversion_drilldown(values=Depends(drilldown_filters),
                            offset: int = Query(0, ge=0, le=20000),
                            limit: int = Query(25, ge=1, le=100),
                            actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.conversion_drilldown(db, actor, **values, offset=offset, limit=limit, audience="mr")


@mr_router.get("/conversions/export")
def mr_conversion_export(values=Depends(conversion_filters), format: Literal["xlsx", "pdf"] = Query(...),
                         initiation: uuid.UUID | None = Header(None, alias="X-Download-Initiation"),
                         actor=Depends(current_identity), db: Session = Depends(get_db)):
    return _conversion_export(db, actor, {**values, "format": format}, initiation, audience="mr")
