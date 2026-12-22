"""Owning MR posting and narrowly protected Super Admin verification."""
import uuid
from datetime import date
from typing import Literal
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from app.api.deps import current_identity, workspace_router
from app.db.session import get_db
from app.schemas.settlements import (
    SettlementKind, SettlementInput, SettlementPage, SettlementRecord,
    SettlementReferences, SettlementBatchResult, SettlementReconciliation,
)
from app.services import settlements as service
from app.services import credit_notes as credits
from app.schemas.credit_notes import CreditInput, CreditRevertInput, CreditRecord, CreditPage, CreditReconciliation

router = APIRouter(prefix="/admin/settlements", tags=["settlements"], dependencies=[
    Depends(workspace_router({
        "listing": (("settlement", None), ("credit_note", "create")),
        "references": (("settlement", None), ("credit_note", None)),
        "order_history": (("settlement", None), ("credit_note", "create")),
        "verify": (("settlement", "verify"),),
        "credit_listing": (("credit_note", None),),
        "credit_detail": (("credit_note", None),),
        "credit_create": (("credit_note", "create"),),
        "credit_revert": (("credit_note", "revert"),),
        "credit_reconcile": (("credit_note", ("create", "revert")),),
    }, mr_operations=("listing", "references", "order_history", "post", "reconcile"))),
])


@router.get("/credit-notes", response_model=CreditPage, operation_id="listSettlementCreditNotes")
def credit_listing(date_from: date | None = None, date_to: date | None = None,
                   mr_id: uuid.UUID | None = None, search: str = Query("", max_length=100),
                   offset: int = Query(0, ge=0, le=20000), limit: int = Query(25, ge=1, le=100),
                   actor=Depends(current_identity), db: Session = Depends(get_db)):
    return credits.listing(db, actor, date_from=date_from, date_to=date_to, mr_id=mr_id,
                           search=search, offset=offset, limit=limit)


@router.post("/credit-notes", response_model=CreditRecord, operation_id="createSettlementCreditNote")
def credit_create(body: CreditInput, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return credits.create(db, actor, body)


@router.get("/credit-notes/{identity}", response_model=CreditRecord, operation_id="getSettlementCreditNote")
def credit_detail(identity: uuid.UUID, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return credits.detail(db, actor, identity)


@router.post("/credit-notes/{identity}/revert", response_model=CreditRecord, operation_id="revertSettlementCreditNote")
def credit_revert(identity: uuid.UUID, body: CreditRevertInput,
                  actor=Depends(current_identity), db: Session = Depends(get_db)):
    return credits.revert(db, actor, identity, body)


@router.get("/credit-requests/{key}", response_model=CreditReconciliation, operation_id="reconcileSettlementCreditNote")
def credit_reconcile(key: uuid.UUID, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return credits.reconcile(db, actor, key)


@router.get("", response_model=SettlementPage, operation_id="listSettlements")
def listing(kind: Literal["All", "IT", "Kit", "SPT", "Lupin"] = "All",
            order_from: date | None = None, order_to: date | None = None,
            payment_from: date | None = None, payment_to: date | None = None,
            doctor_id: uuid.UUID | None = None, mr_id: uuid.UUID | None = None,
            patient_id: uuid.UUID | None = None,
            verification: Literal["All", "No transactions", "Not verified", "Verified"] = "All",
            search: str = Query("", max_length=100),
            order_status: Literal["All", "Confirmed", "Saved", "Approved", "In process", "Shipped",
                                  "Delivered", "Returned", "Rejected", "Cancelled"] = "All",
            payment_status: Literal["All", "Unpaid", "Part paid", "Paid", "Unavailable", "Pending pricing"] = "All",
            payable_only: bool = False,
            credit_candidates: bool = Query(False, description="Create Credit candidates for one order type (payable orders only); ordinary cash listings exclude Lupin."),
            offset: int = Query(0, ge=0, le=20000), limit: int = Query(25, ge=1, le=100),
            actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.listing(db, actor, kind=kind, order_from=order_from, order_to=order_to,
                           payment_from=payment_from, payment_to=payment_to, doctor_id=doctor_id,
                           mr_id=mr_id, patient_id=patient_id, verification=verification,
                           search=search, order_status=order_status, payment_status=payment_status,
                           payable_only=payable_only, credit_candidates=credit_candidates,
                           offset=offset, limit=limit)


@router.get("/references/{kind}", response_model=SettlementReferences, operation_id="settlementReferences")
def references(kind: Literal["doctors", "mrs", "patients"],
               search: str = Query("", max_length=100),
               offset: int = Query(0, ge=0, le=20000), limit: int = Query(25, ge=1, le=100),
               actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.references(db, actor, kind, search=search, offset=offset, limit=limit)


@router.get("/history/{kind}/{identity}", response_model=SettlementRecord, operation_id="settlementOrderHistory")
def order_history(kind: SettlementKind, identity: uuid.UUID,
                  actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.order_history(db, actor, kind, identity)


@router.get("/requests/{key}", response_model=SettlementReconciliation, operation_id="reconcileSettlement")
def reconcile(key: uuid.UUID, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.reconcile(db, actor, key)


@router.post("/transactions", response_model=SettlementBatchResult, operation_id="recordSettlement")
def post(body: SettlementInput, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.post(db, actor, body)


@router.post("/transactions/{entry_id}/verify", response_model=SettlementRecord,
             operation_id="verifySettlementTransaction")
def verify(entry_id: uuid.UUID, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.verify(db, actor, entry_id)
