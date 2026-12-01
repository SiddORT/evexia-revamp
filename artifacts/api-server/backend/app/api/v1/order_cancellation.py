import uuid
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from app.api.deps import current_identity, require_cookie_origin
from app.db.session import get_db
from app.schemas.order_cancellation import Family, CancellationReviewInput, CancellationInput, CancellationReview, CancellationOutcome
from app.services import order_cancellation as service

router = APIRouter(prefix="/admin/order-cancellations", tags=["order-cancellation"],
                   dependencies=[Depends(require_cookie_origin)])


@router.post("/{kind}/{identity}/review", response_model=CancellationReview, operation_id="reviewOrderCancellation")
def review(kind: Family, identity: uuid.UUID, body: CancellationReviewInput,
           actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.review(db, actor, kind, identity, body)


@router.post("/{kind}/{identity}/cancel", response_model=CancellationOutcome, operation_id="cancelSavedOrder")
def cancel(kind: Family, identity: uuid.UUID, body: CancellationInput,
           actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.mutate(db, actor, kind, identity, body)


@router.post("/{kind}/{identity}/requests/{key}", response_model=CancellationOutcome, operation_id="reconcileOrderCancellation")
def reconcile(kind: Family, identity: uuid.UUID, key: uuid.UUID, body: CancellationInput,
              actor=Depends(current_identity), db: Session = Depends(get_db)):
    if key != body.idempotencyKey:
        raise HTTPException(422, "Request key must match the frozen body.")
    return service.mutate(db, actor, kind, identity, body, reconcile=True)
