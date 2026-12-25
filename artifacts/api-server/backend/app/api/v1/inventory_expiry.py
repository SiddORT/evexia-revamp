import uuid
from datetime import date
from typing import Literal
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from app.api.deps import current_identity
from app.db.session import get_db
from app.services.auth import Identity
from app.schemas.expiry import (
    CostInput, DisposalInput, DisposalCreate, InventoryExpiryPage,
    ExpiryDisposalReview, InventoryExpiryRow, ExpiryCostEvidence, ExpiryReconciliation,
)
from app.services import inventory_expiry as service

router = APIRouter(prefix="/admin/inventory/expiry", tags=["Inventory expiry"])

from app.schemas.finished import FinishedPage, FinishedFloorDetail, FinishedReview, FinishedAction, FinishedCommit
from app.services import finished_inventory as finished


@router.get("/finished", response_model=FinishedPage, operation_id="listFinishedInventory")
def finished_list(status: Literal["", "available", "expired", "used", "disposal", "disposed", "unavailable"] = "",
                  offset: int = Query(0, ge=0, le=1000000), limit: int = Query(25, ge=1, le=100),
                  query: str = Query("", max_length=200), arrived: Literal["", "return", "cancellation"] = "",
                  expiry_from: date | None = None, expiry_to: date | None = None,
                  actor: Identity = Depends(current_identity), db: Session = Depends(get_db)):
    return finished.listing(db, actor, status, offset, limit, query, arrived, expiry_from, expiry_to)


@router.get("/finished/{identity}", response_model=FinishedFloorDetail, operation_id="getFinishedInventory")
def finished_detail(identity: uuid.UUID, actor: Identity = Depends(current_identity), db: Session = Depends(get_db)):
    return finished.detail(db, actor, identity)


@router.post("/finished/review", response_model=FinishedReview, operation_id="reviewFinishedDisposal")
def finished_review(body: FinishedAction, actor: Identity = Depends(current_identity), db: Session = Depends(get_db)):
    return service.transaction(db, actor, lambda _, crypto: finished.review_disposal(db, crypto, body),
        capability=("finished_floor", "separate") if body.operation == "push" else ("disposal", "dispose"))


@router.post("/finished/disposals", response_model=dict, operation_id="commitFinishedDisposal")
def finished_dispose(body: FinishedCommit, actor: Identity = Depends(current_identity), db: Session = Depends(get_db)):
    return finished.mutate_disposal(db, actor, body)


@router.get("", response_model=InventoryExpiryPage, operation_id="listInventoryExpiry")
@router.get("/reconcile", response_model=InventoryExpiryPage, operation_id="refreshInventoryExpiry")
def listing(view: Literal["soon", "expired", "history", "disposal"] = "expired",
            group: Literal["all", "today", "next15", "six_months"] = "all",
            product_type: Literal["all", "allergens", "finished"] = "all",
            query: str = Query("", max_length=200),
            offset: int = Query(0, ge=0, le=1000000), limit: int = Query(25, ge=1, le=100),
            actor: Identity = Depends(current_identity), db: Session = Depends(get_db)):
    return service.listing(db, actor, view, group, query, offset, limit, product_type)


@router.post("/early-flush/review", response_model=ExpiryDisposalReview, operation_id="reviewNearExpiryFlush")
def early_review(body: DisposalInput, actor: Identity = Depends(current_identity), db: Session = Depends(get_db)):
    return service.preview(db, actor, body, early=True)


@router.post("/early-flush", response_model=InventoryExpiryRow, operation_id="flushNearExpiryInventory")
def early_flush(body: DisposalCreate, actor: Identity = Depends(current_identity), db: Session = Depends(get_db)):
    return service.dispose(db, actor, body, early=True)


@router.post("/review", response_model=ExpiryDisposalReview, operation_id="reviewExpiryDisposal")
def review(body: DisposalInput, actor: Identity = Depends(current_identity), db: Session = Depends(get_db)):
    return service.preview(db, actor, body)


@router.post("/disposals", response_model=InventoryExpiryRow, operation_id="disposeExpiredInventory")
def dispose(body: DisposalCreate, actor: Identity = Depends(current_identity), db: Session = Depends(get_db)):
    return service.dispose(db, actor, body)


@router.post("/costs", response_model=ExpiryCostEvidence, operation_id="recordActualBatchCost")
def cost(body: CostInput, actor: Identity = Depends(current_identity), db: Session = Depends(get_db)):
    return service.supply_cost(db, actor, body)


@router.get("/requests/{key}", response_model=ExpiryReconciliation, operation_id="reconcileExpiryRequest")
def reconcile(key: uuid.UUID, actor: Identity = Depends(current_identity), db: Session = Depends(get_db)):
    return service.reconcile(db, actor, key)
