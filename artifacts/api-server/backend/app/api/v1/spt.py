"""Shared Admin/MR SPT operations; service ownership is mandatory."""
import uuid
from datetime import date
from typing import Literal
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from app.api.deps import current_identity, operation_router
from app.db.session import get_db
from app.schemas.spt import SptWrite, SptRegistration, SptPatient, SptRecord, SptPage, SptImport, SptImportResult, Status
from app.schemas.immunotherapy import ImmReferencePage, ImmImportReview
from app.services import spt as service
from app.schemas.order_approval import OrderApproval, OrderRejection
from app.schemas.order_irn import OrderIRNInput, ImmIRNCorrectionInput
from app.schemas.spt import SptIRNCorrectionRecord
from app.services.order_irn import record as record_order_irn
from app.schemas.spt import ReadStatus
from app.services.order_approval import approve as approve_order, resubmit as resubmit_order

router = APIRouter(prefix="/admin/spt-orders", tags=["spt"],
    dependencies=[Depends(operation_router("spt", {
        "listing": None, "detail": None, "references": None, "export": "export",
        "review": "import", "commit": "import", "create": "add", "edit": "edit", "approve": "edit", "reject": "edit",
        "register": ("add", "import"),
        "resubmit": "edit", "record_irn": "edit", "correct_irn": "edit",
        "financial_review": "edit", "eligibility": "edit",
    }, allow_mr=True))])


def filters(search: str = Query("", max_length=200), status: ReadStatus | None = None,
            doctor_id: uuid.UUID | None = None, mr_id: uuid.UUID | None = None,
            patient_id: uuid.UUID | None = None, from_date: date | None = None, to_date: date | None = None):
    return dict(search=search, status=status, doctor_id=doctor_id, mr_id=mr_id,
        patient_id=patient_id, from_date=from_date, to_date=to_date)


from app.schemas.order_eligibility import SptEligibilityInput, EligibilityPreview, FinancialReview, MRFinancialSummary
from app.services.order_eligibility import preview as eligibility_preview
from app.services.order_financial_review import saved_review, dashboard


@router.get("/mr-financial-summary", response_model=MRFinancialSummary, operation_id="getMrFinancialSummary")
def mr_financial_summary(offset: int = Query(0, ge=0), limit: int = Query(25, ge=1, le=100),
                         actor=Depends(current_identity), db: Session = Depends(get_db)):
    return dashboard(db, actor, offset=offset, limit=limit)


@router.get("/{record_id}/financial-review", response_model=FinancialReview, operation_id="getSptFinancialReview")
def financial_review(record_id: uuid.UUID, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return saved_review(db, actor, record_id, "spt")


@router.post("/eligibility", response_model=EligibilityPreview, operation_id="previewSptEligibility")
def eligibility(body: SptEligibilityInput, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return eligibility_preview(db, actor, "spt", body)


@router.post("/{record_id}/irn", response_model=SptRecord, response_model_exclude_unset=True, operation_id="recordSptIRN")
def record_irn(record_id: uuid.UUID, body: OrderIRNInput, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return record_order_irn(db, actor, record_id, body, "spt")


@router.post("/{record_id}/irn/correct", response_model=SptIRNCorrectionRecord,
             response_model_exclude_unset=True, operation_id="correctSptIRN")
def correct_irn(record_id: uuid.UUID, body: ImmIRNCorrectionInput,
                actor=Depends(current_identity), db: Session = Depends(get_db)):
    from app.services.immunotherapy_irn import correct
    return correct(db, actor, record_id, body, "spt")


@router.post("/{record_id}/approve", response_model=SptRecord, operation_id="approveSptOrder")
def approve(record_id: uuid.UUID, body: OrderApproval, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return approve_order(db, actor, record_id, body, "spt")


@router.post("/{record_id}/reject", response_model=SptRecord, operation_id="rejectSptOrder")
def reject(record_id: uuid.UUID, body: OrderRejection, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return approve_order(db, actor, record_id, body, "spt", decision="reject")


@router.post("/{record_id}/resubmit", response_model=SptRecord, operation_id="resubmitSptOrder")
def resubmit(record_id: uuid.UUID, body: OrderApproval, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return resubmit_order(db, actor, record_id, body, "spt")


@router.get("", response_model=SptPage, operation_id="listSptOrders")
def listing(values=Depends(filters), cursor: uuid.UUID | None = None, limit: int = Query(25, ge=1, le=100),
            actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.listing(db, actor, **values, cursor=cursor, limit=limit)


@router.get("/export", response_model=SptPage, operation_id="exportSptOrders")
def export(values=Depends(filters), actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.listing(db, actor, **values, complete=True)


@router.get("/references/{kind}", response_model=ImmReferencePage, operation_id="sptReferences")
def references(kind: Literal["patients", "doctors", "mrs"], search: str = Query("", max_length=200),
               cursor: uuid.UUID | None = None, limit: int = Query(25, ge=1, le=100), selected: uuid.UUID | None = None,
               actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.references(db, actor, kind, search, cursor, limit, selected)


@router.post("/patients", response_model=SptPatient, operation_id="registerSptPatient")
def register(body: SptRegistration, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.register(db, actor, body)


@router.post("/import/review", response_model=ImmImportReview, operation_id="reviewSptImport")
def review(body: SptImport, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.batch(db, actor, body)


@router.post("/import/commit", response_model=SptImportResult, operation_id="commitSptImport")
def commit(body: SptImport, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.batch(db, actor, body, True)


@router.post("", response_model=SptRecord, operation_id="createSptOrder")
def create(body: SptWrite, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.save(db, actor, body)


@router.post("/{record_id}/edit", response_model=SptRecord, operation_id="editSptDraft")
def edit(record_id: uuid.UUID, body: SptWrite, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.save(db, actor, body, record_id)


@router.get("/{record_id}", response_model=SptRecord, operation_id="getSptOrder")
def detail(record_id: uuid.UUID, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.detail(db, actor, record_id)
