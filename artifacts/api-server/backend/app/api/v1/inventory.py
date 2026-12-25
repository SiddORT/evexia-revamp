import uuid
from datetime import date, datetime
from typing import Literal
from fastapi import APIRouter, Depends, Header, Query, Request, Response
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session
from app.api.deps import require_permissions, operation_router, current_identity
from app.api.v1.languages import read_file as read_upload_file, FILE_RESPONSES, UPLOAD
from app.db.session import get_db
from app.schemas.inventory import (
    MoveInput, MoveCreate, InventoryStockPage, InventoryHistoryPage,
    InventoryReferencePage, InventoryInitializationPage, MovementPage,
    MovementReview, MovementSaved, MovementActivity, MovementSummary, MovementReconciliation,
)
from app.services.auth import Identity
from app.services import inventory as service
from app.services import inventory_ledger, inventory_adjustments, inventory_adjustments_transfer
from app.services.downloads import server_record
from app.services.languages import LanguageError
from app.schemas.low_stock import LowStockAlertPage
from app.schemas.order_consumption import (
    ManualConsumptionChoices,
    ManualConsumptionCreate,
    ManualConsumptionEdit,
    ManualConsumptionSaved,
    OrderConsumptionFilters,
    OrderConsumptionPage,
)
from app.schemas.inventory_ledger import (
    AdjustmentInput, AdjustmentCreate, AdjustmentEditInput, AdjustmentEditCommit,
    AdjustmentReview, AdjustmentSaved,
    AdjustmentChoices, AdjustmentFilters, AdjustmentReconciliation, AdjustmentPage,
    AdjustmentImportReview, AdjustmentImportResult, LedgerPage,
)

router = APIRouter(prefix="/admin/inventory", tags=["Inventory"])
manager = require_permissions("admin.access")
stock_reader = operation_router("stock_status", {"stock": None, "history": "history"})
movement_reader = operation_router("stock_movement", {
    "listing": None, "detail": None, "references": None, "preview": "create", "create": "create",
    "preview_edit": "edit", "edit": "edit",
    "activity": "activity", "analytics": "analytics",
}, other_operations={"reconcile": (("stock_movement", "create"), ("stock_movement", "edit"))})


adjuster = operation_router("stock_status", {
    "adjustment_preview": "adjustment_create", "adjustment_create": "adjustment_create",
    "adjustment_sample": "adjustment_import", "adjustment_import_review": "adjustment_import",
    "adjustment_import_commit": "adjustment_import",
})


def _xlsx_download_response(db, actor, data, initiation_id, source, kind, filename):
    evidence = server_record(db, actor, initiation_id, source, kind, "XLSX")
    return Response(
        data,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Download-Log": str(evidence["id"]),
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.get("/consumption", response_model=OrderConsumptionPage, operation_id="listOrderConsumption")
def consumption(response: Response, query: str = Query("", max_length=200),
                suborder: str = Query("", max_length=100), allergen: str = Query("", max_length=200),
                allergen_id: uuid.UUID | None = None, category: str = Query("", max_length=200),
                batch: str = Query("", max_length=200),
                location: str = Query("", max_length=200), from_date: date | None = None, to_date: date | None = None,
                offset: int = Query(0, ge=0, le=1000000), limit: int = Query(25, ge=1, le=25),
                actor: Identity = Depends(current_identity), db: Session = Depends(get_db)):
    from app.services.order_consumption import listing
    response.headers["Cache-Control"] = "no-store, private"
    return listing(db, actor, query=query, suborder=suborder, allergen=allergen, allergen_id=allergen_id,
                   category=category, batch=batch, location=location, from_date=from_date, to_date=to_date, offset=offset, limit=limit)


@router.get("/consumption/filter-options", response_model=OrderConsumptionFilters, operation_id="getOrderConsumptionFilters")
def consumption_filter_options(response: Response, allergen: str = Query("", max_length=200),
                               allergen_id: uuid.UUID | None = None, category: str = Query("", max_length=200),
                               from_date: date | None = None, to_date: date | None = None,
                               actor: Identity = Depends(current_identity), db: Session = Depends(get_db)):
    from app.services.order_consumption import filter_options
    response.headers["Cache-Control"] = "no-store, private"
    return filter_options(db, actor, allergen=allergen, allergen_id=allergen_id, category=category, from_date=from_date, to_date=to_date)


@router.get("/consumption/export", operation_id="exportOrderConsumption", responses=FILE_RESPONSES, response_class=Response)
def consumption_export(query: str = Query("", max_length=200),
                       suborder: str = Query("", max_length=100), allergen: str = Query("", max_length=200),
                       allergen_id: uuid.UUID | None = None, category: str = Query("", max_length=200),
                       batch: str = Query("", max_length=200),
                       location: str = Query("", max_length=200), from_date: date | None = None, to_date: date | None = None,
                       actor: Identity = Depends(current_identity), db: Session = Depends(get_db),
                       initiation_id: uuid.UUID | None = Header(None, alias="X-Download-Initiation")):
    from app.services.order_consumption import export_xlsx
    data = export_xlsx(db, actor, query=query, suborder=suborder, allergen=allergen, allergen_id=allergen_id,
                       category=category, batch=batch, location=location, from_date=from_date, to_date=to_date)
    return _xlsx_download_response(db, actor, data, initiation_id, "order_consumption", "export", "evexia-consumption.xlsx")


@router.get("/consumption/choices", response_model=ManualConsumptionChoices, operation_id="getManualConsumptionChoices")
def manual_consumption_choices(response: Response, allergen_id: uuid.UUID | None = None,
                               actor: Identity = Depends(current_identity), db: Session = Depends(get_db)):
    from app.services.manual_consumption import choices
    response.headers["Cache-Control"] = "no-store, private"
    return choices(db, actor, allergen_id=allergen_id)


@router.post("/consumption/manual", response_model=ManualConsumptionSaved, status_code=201, operation_id="createManualConsumption")
def manual_consumption_create(body: ManualConsumptionCreate, response: Response,
                              actor: Identity = Depends(current_identity), db: Session = Depends(get_db)):
    from app.services.manual_consumption import create
    response.headers["Cache-Control"] = "no-store, private"
    return create(db, actor, body)


@router.post("/consumption/manual/{record_id}/edit", response_model=ManualConsumptionSaved, operation_id="editManualConsumption")
def manual_consumption_edit(record_id: uuid.UUID, body: ManualConsumptionEdit, response: Response,
                            actor: Identity = Depends(current_identity), db: Session = Depends(get_db)):
    from app.services.manual_consumption import edit
    response.headers["Cache-Control"] = "no-store, private"
    return edit(db, actor, record_id, body)


@router.get("/low-stock-alerts", response_model=LowStockAlertPage, operation_id="listLowStockAlerts")
def low_stock_alerts(response: Response, query: str = Query("", max_length=200),
                     item_kind: Literal["all", "allergen", "combo"] = "all",
                     category: str = Query("", max_length=200),
                     offset: int = Query(0, ge=0, le=1000000), limit: int = Query(25, ge=1, le=100),
                     actor: Identity = Depends(current_identity), db: Session = Depends(get_db)):
    from app.services.low_stock import listing
    response.headers["Cache-Control"] = "no-store, private"
    return listing(db, actor, query=query, item_kind=item_kind, category=category, offset=offset, limit=limit)


@router.get("/stock/{product_id}/ledger", response_model=LedgerPage, operation_id="getInventoryLedger")
def ledger(product_id: uuid.UUID, from_date: datetime | None = None, to_date: datetime | None = None,
           location_id: str | None = Query(None, max_length=36), transaction_type: str | None = Query(None, max_length=32),
           offset: int = Query(0, ge=0, le=1000000), limit: int = Query(25, ge=1, le=100),
           actor: Identity = Depends(current_identity), db: Session = Depends(get_db)):
    return inventory_ledger.ledger(db, actor, product_id, from_date, to_date, location_id, transaction_type, offset, limit)


@router.get("/stock/{product_id}/adjustment-choices", response_model=AdjustmentChoices, operation_id="getInventoryAdjustmentChoices")
def adjustment_choices(product_id: uuid.UUID, actor: Identity = Depends(current_identity), db: Session = Depends(get_db)):
    return inventory_adjustments.choices(db, actor, product_id)


@router.get("/adjustments", response_model=AdjustmentPage, operation_id="listInventoryAdjustments")
def adjustment_listing(response: Response, query: str = Query("", max_length=200),
                       allergen_id: uuid.UUID | None = None, allergen: str = Query("", max_length=200),
                       category: str = Query("", max_length=200),
                       direction: Literal["all", "add", "reduce"] = "all",
                       location: str = Query("", max_length=200), batch: str = Query("", max_length=200),
                       from_date: date | None = None, to_date: date | None = None,
                       offset: int = Query(0, ge=0, le=1000000), limit: int = Query(25, ge=1, le=100),
                       actor: Identity = Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store, private"
    return inventory_adjustments.listing(
        db, actor, query=query, allergen_id=allergen_id, allergen=allergen,
        category=category, direction=direction, location=location, batch=batch,
        from_date=from_date, to_date=to_date, offset=offset, limit=limit,
    )


@router.get("/adjustments/filter-options", response_model=AdjustmentFilters, operation_id="getInventoryAdjustmentFilters")
def adjustment_filter_options(response: Response, allergen_id: uuid.UUID | None = None,
                              allergen: str = Query("", max_length=200),
                              category: str = Query("", max_length=200),
                              from_date: date | None = None, to_date: date | None = None,
                              actor: Identity = Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store, private"
    return inventory_adjustments.filter_options(
        db, actor, allergen_id=allergen_id, allergen=allergen, category=category, from_date=from_date, to_date=to_date,
    )


@router.get("/adjustments/export", operation_id="exportInventoryAdjustments", responses=FILE_RESPONSES, response_class=Response)
def adjustment_export(query: str = Query("", max_length=200),
                      allergen_id: uuid.UUID | None = None, allergen: str = Query("", max_length=200),
                      category: str = Query("", max_length=200),
                      direction: Literal["all", "add", "reduce"] = "all",
                      location: str = Query("", max_length=200), batch: str = Query("", max_length=200),
                      from_date: date | None = None, to_date: date | None = None,
                      actor: Identity = Depends(manager), db: Session = Depends(get_db),
                      initiation_id: uuid.UUID | None = Header(None, alias="X-Download-Initiation")):
    data = inventory_adjustments_transfer.export_xlsx(
        db, actor, query=query, allergen_id=allergen_id, allergen=allergen,
        category=category, direction=direction, location=location, batch=batch,
        from_date=from_date, to_date=to_date,
    )
    return _xlsx_download_response(db, actor, data, initiation_id, "manual_adjustment", "export", "evexia-manual-adjustments.xlsx")


@router.get("/adjustments/sample", operation_id="downloadInventoryAdjustmentSample", responses=FILE_RESPONSES, response_class=Response)
def adjustment_sample(actor: Identity = Depends(adjuster), db: Session = Depends(get_db),
                      initiation_id: uuid.UUID | None = Header(None, alias="X-Download-Initiation")):
    data = inventory_adjustments_transfer.sample_xlsx()
    return _xlsx_download_response(db, actor, data, initiation_id, "manual_adjustment", "template", "evexia-manual-adjustments-sample.xlsx")


@router.post("/adjustments/import/review", response_model=AdjustmentImportReview, operation_id="reviewInventoryAdjustmentImport", openapi_extra=UPLOAD)
async def adjustment_import_review(request: Request, filename: str = Query(min_length=1, max_length=200),
                                   actor: Identity = Depends(adjuster), db: Session = Depends(get_db)):
    try:
        data = await read_upload_file(request)
    except LanguageError as exc:
        raise service.PRError(exc.message, exc.status, "adjustment_upload") from None
    return await run_in_threadpool(inventory_adjustments_transfer.review_import, db, actor, data, filename)


@router.post("/adjustments/import/commit", response_model=AdjustmentImportResult, operation_id="commitInventoryAdjustmentImport", openapi_extra=UPLOAD)
async def adjustment_import_commit(request: Request, filename: str = Query(min_length=1, max_length=200),
                                   digest: str = Query(pattern=r"^[0-9a-f]{64}$"), confirm: bool = Query(),
                                   actor: Identity = Depends(adjuster), db: Session = Depends(get_db)):
    if not confirm:
        raise service.PRError("Explicit confirmation is required.", 422, "adjustment_confirmation_required")
    try:
        data = await read_upload_file(request)
    except LanguageError as exc:
        raise service.PRError(exc.message, exc.status, "adjustment_upload") from None
    return await run_in_threadpool(inventory_adjustments_transfer.commit_import, db, actor, data, filename, digest)


@router.post("/adjustments/preview", response_model=AdjustmentReview, operation_id="previewInventoryAdjustment")
def adjustment_preview(body: AdjustmentInput, actor: Identity = Depends(adjuster), db: Session = Depends(get_db)):
    return inventory_adjustments.preview(db, actor, body)


@router.post("/adjustments", response_model=AdjustmentSaved, status_code=201, operation_id="createInventoryAdjustment")
def adjustment_create(body: AdjustmentCreate, actor: Identity = Depends(adjuster), db: Session = Depends(get_db)):
    return inventory_adjustments.create(db, actor, body)


@router.get("/adjustment-requests/{key}", response_model=AdjustmentReconciliation, operation_id="reconcileInventoryAdjustment")
def adjustment_reconcile(key: uuid.UUID, actor: Identity = Depends(current_identity), db: Session = Depends(get_db)):
    return inventory_adjustments.reconcile(db, actor, key)


@router.post("/adjustments/{record_id}/edit/preview", response_model=AdjustmentReview, operation_id="previewInventoryAdjustmentEdit")
def adjustment_edit_preview(record_id: uuid.UUID, body: AdjustmentEditInput, response: Response,
                            actor: Identity = Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store, private"
    return inventory_adjustments.edit_preview(db, actor, record_id, body)


@router.post("/adjustments/{record_id}/edit", response_model=AdjustmentSaved, operation_id="editInventoryAdjustment")
def adjustment_edit_commit(record_id: uuid.UUID, body: AdjustmentEditCommit, response: Response,
                           actor: Identity = Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store, private"
    return inventory_adjustments.edit_commit(db, actor, record_id, body)


@router.get("/adjustments/{record_id}", response_model=AdjustmentSaved, operation_id="getInventoryAdjustment")
def adjustment_detail(record_id: uuid.UUID, actor: Identity = Depends(current_identity), db: Session = Depends(get_db)):
    return inventory_adjustments.detail(db, actor, record_id)


@router.get("/stock", response_model=InventoryStockPage, operation_id="listInventoryStock")
def stock(query: str = Query("", max_length=200), category_id: uuid.UUID | None = None,
          product_ids: str = Query("", max_length=4000), snapshot: bool = False,
          stock_status: Literal["all", "in_stock", "out_of_stock", "stock_alert"] = "all",
          offset: int = Query(0, ge=0, le=1000000), limit: int = Query(25, ge=1, le=100),
          actor: Identity = Depends(stock_reader), db: Session = Depends(get_db)):
    return service.stock(db, actor, dict(query=query, category_id=category_id, product_ids=product_ids,
        stock_status=stock_status, snapshot=snapshot, offset=offset, limit=limit))


@router.get("/stock/{product_id}/history", response_model=InventoryHistoryPage, operation_id="getInventoryStockHistory")
def history(product_id: uuid.UUID, from_date: datetime | None = None, to_date: datetime | None = None,
            query: str = Query("", max_length=200),
            offset: int = Query(0, ge=0, le=1000000), limit: int = Query(25, ge=1, le=100),
            actor: Identity = Depends(stock_reader), db: Session = Depends(get_db)):
    if from_date and to_date and from_date >= to_date:
        raise service.PRError("Choose an increasing history period.", 422, "inventory_period")
    return service.stock_history(db, actor, product_id, from_date, to_date, offset, limit, query=query)


@router.get("/initialization", response_model=InventoryInitializationPage, response_model_exclude_none=True, operation_id="reviewInventoryInitialization")
def initialization(offset: int = Query(0, ge=0, le=1000000), limit: int = Query(25, ge=1, le=100),
                   actor: Identity = Depends(manager), db: Session = Depends(get_db)):
    return service.initialization_report(db, actor, offset, limit)


@router.get("/references/{kind}", response_model=InventoryReferencePage, response_model_exclude_none=True, operation_id="getInventoryReferences")
def references(kind: Literal["locations", "staff", "lots", "movement-sources", "movement-destinations", "movement-allergens", "movement-categories"], query: str = Query("", max_length=200),
               source_id: uuid.UUID | None = None, offset: int = Query(0, ge=0, le=1000000),
               limit: int = Query(25, ge=1, le=5000), unallocated: bool = False,
               purpose: Literal["movement", "opening_stock"] = "movement",
               edit_movement_id: uuid.UUID | None = None,
               actor: Identity = Depends(current_identity), db: Session = Depends(get_db)):
    # Every page of lots rebuilds the whole list, so lots may be read at once.
    if limit > 100 and kind != "lots":
        raise service.PRError("Choose a page of up to 100 choices.", 422, "inventory_filter")
    return service.references(db, actor, kind, query, offset, limit, source_id, unallocated, purpose=purpose, edit_movement_id=edit_movement_id)


@router.get("/movements", response_model=MovementPage, operation_id="listInventoryMovements")
def listing(query: str = Query("", max_length=200), offset: int = Query(0, ge=0, le=1000000),
            limit: int = Query(10, ge=1, le=100), source_id: uuid.UUID | None = None,
            destination_id: uuid.UUID | None = None, unallocated: bool = False,
            allergen_ids: str = Query("", max_length=4000),
            category_id: uuid.UUID | None = None,
            actor: Identity = Depends(movement_reader), db: Session = Depends(get_db)):
    if source_id and unallocated:
        raise service.PRError("Choose a real source or Unallocated, not both.", 422, "inventory_source")
    try:
        selected = {str(uuid.UUID(key)) for key in allergen_ids.split(",")} if allergen_ids else set()
        if len(selected) > 100:
            raise ValueError()
    except ValueError:
        raise service.PRError("Choose up to 100 valid allergen identifiers.", 422, "inventory_filter") from None
    return service.movements(db, actor, query, offset, limit, source_id=source_id,
        destination_id=destination_id, unallocated=unallocated, allergen_ids=selected, category_id=category_id)


@router.get("/requests/{key}", response_model=MovementReconciliation, operation_id="reconcileInventoryMovement")
def reconcile(key: uuid.UUID, actor: Identity = Depends(movement_reader), db: Session = Depends(get_db)):
    return service.reconcile(db, actor, key)


@router.post("/movements/preview", response_model=MovementReview, operation_id="previewInventoryMovement")
def preview(body: MoveInput, actor: Identity = Depends(movement_reader), db: Session = Depends(get_db)):
    return service.preview(db, actor, body)


@router.post("/movements", response_model=MovementSaved, status_code=201, operation_id="createInventoryMovement")
def create(body: MoveCreate, actor: Identity = Depends(movement_reader), db: Session = Depends(get_db)):
    return service.create(db, actor, body)


@router.post("/movements/{record_id}/edit/preview", response_model=MovementReview, operation_id="previewInventoryMovementEdit")
def preview_edit(record_id: uuid.UUID, body: MoveInput, actor: Identity = Depends(movement_reader), db: Session = Depends(get_db)):
    return service.preview_edit(db, actor, record_id, body)


@router.post("/movements/{record_id}/edit", response_model=MovementSaved, operation_id="editInventoryMovement")
def edit(record_id: uuid.UUID, body: MoveCreate, actor: Identity = Depends(movement_reader), db: Session = Depends(get_db)):
    return service.edit(db, actor, record_id, body)


@router.get("/movements/{record_id}", response_model=MovementSaved, operation_id="getInventoryMovement")
def detail(record_id: uuid.UUID, actor: Identity = Depends(movement_reader), db: Session = Depends(get_db)):
    return service.movements(db, actor, record_id=record_id)


@router.get("/movements/{record_id}/activity", response_model=list[MovementActivity], operation_id="getInventoryMovementActivity")
def activity(record_id: uuid.UUID, actor: Identity = Depends(movement_reader), db: Session = Depends(get_db)):
    return service.movements(db, actor, record_id=record_id, section="activity")


@router.get("/movements/{record_id}/analytics", response_model=MovementSummary, operation_id="getInventoryMovementAnalytics")
def analytics(record_id: uuid.UUID, actor: Identity = Depends(movement_reader), db: Session = Depends(get_db)):
    return service.movements(db, actor, record_id=record_id, section="summary")
