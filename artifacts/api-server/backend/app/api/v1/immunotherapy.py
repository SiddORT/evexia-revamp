"""Shared saved orders; MRs are restricted to their verified saved assignment.

The existing Admin API paths remain stable. MR listings, exports, references,
direct reads/edits and reviewed imports enforce ownership in the service before
search/decryption. Patient registration/language assistance is workflow-specific.
"""
import uuid
import asyncio
from datetime import date
from typing import Literal
from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import Response
from pydantic import ValidationError
from starlette.concurrency import run_in_threadpool
from sqlalchemy.orm import Session
from app.api.deps import current_identity, operation_router
from app.db.session import get_db
from app.schemas.immunotherapy import ImmWrite, ImmImport, ImmRecord, ImmPage, Status, ImmReferencePage, ImmUploadPolicy, ImmImportReview, ImmImportResult, ImmRegisteredPatient, ImmNextDosage
from app.services import immunotherapy as service
from app.core.config import get_settings
from app.schemas.files import UploadRequest, FileResponse
from app.services import files as file_service
from app.services.file_policy import FileError
from app.api.v1.files import storage_dependency, order_upload_operation
from app.schemas.patients import PatientFields, PatientLanguageChoices
from app.services import patients as patient_service

from app.schemas.order_approval import OrderApproval, OrderRejection
from app.schemas.immunotherapy_approval import ImmBatchApproval
from app.schemas.immunotherapy import ImmBatchReview, ImmBatchCheckPage
from app.schemas.order_irn import OrderIRNInput, ImmIRNCorrectionInput
from app.schemas.immunotherapy import ImmIRNCorrectionRecord
from app.services.order_irn import record as record_order_irn
from app.services.order_approval import approve as approve_order, resubmit as resubmit_order
from app.schemas.immunotherapy_documents import BoxLabelStatus, BoxLabelRetry

router = APIRouter(prefix="/admin/immunotherapy-orders", tags=["immunotherapy"],
    dependencies=[Depends(operation_router("immunotherapy", {
        "listing": None, "detail": None, "references": None, "next_dosage": None, "finished_matches": None, "export": "export",
        "review": "import", "commit": "import", "create": "add", "edit": "edit",
        "approve": "edit", "batch_review": "edit", "batch_shortages": "edit", "reject": "edit", "resubmit": "edit", "record_irn": "edit", "correct_irn": "edit",
        "policy": "upload_attachment", "prescription": "upload_attachment",
        "box_label_status": "print", "box_label_retry": "print", "box_label_pdf": "print", "box_label_prepare": "print",
        "bottle_label_status": "print", "bottle_label_retry": "print", "bottle_label_pdf": "print", "bottle_label_prepare": "print",
        "shipping_address_status": "print", "shipping_address_retry": "print",
        "shipping_address_pdf": "print", "shipping_address_prepare": "print",
        "abroad_letter_status": "print", "abroad_letter_retry": "print",
        "abroad_letter_pdf": "print", "abroad_letter_prepare": "print",
        "instructions_pdf": "print", "invoice_pdf": "print",
    }, allow_mr=True))])
MULTIPART = {
    "requestBody": {
        "required": True,
        "content": {
            "multipart/form-data": {
                "schema": {
                    "type": "object",
                    "required": ["file"],
                    "properties": {"file": {"type": "string", "format": "binary"}},
                }
            }
        },
    }
}


from app.schemas.immunotherapy import ImmFinishedMatchInput
from app.schemas.finished import FinishedMatches


@router.post("/finished-matches", response_model=FinishedMatches, operation_id="matchReturnedImmunotherapy")
def finished_matches(body: ImmFinishedMatchInput, offset: int = Query(0, ge=0, le=2000),
                     limit: int = Query(10, ge=1, le=25),
                     actor=Depends(current_identity), db: Session = Depends(get_db)):
    from app.services.finished_inventory import matches
    return matches(db, actor, body, offset, limit)


from app.schemas.order_eligibility import ImmEligibilityInput, EligibilityPreview
from app.services.order_eligibility import preview as eligibility_preview


@router.post("/eligibility", response_model=EligibilityPreview, operation_id="previewImmunotherapyEligibility")
def eligibility(body: ImmEligibilityInput, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return eligibility_preview(db, actor, "immunotherapy", body)


@router.post("/{record_id}/irn", response_model=ImmRecord, response_model_exclude_unset=True, operation_id="recordImmunotherapyIRN")
def record_irn(record_id: uuid.UUID, body: OrderIRNInput, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return record_order_irn(db, actor, record_id, body, "immunotherapy")


@router.post("/{record_id}/irn/correct", response_model=ImmIRNCorrectionRecord,
             response_model_exclude_unset=True, operation_id="correctImmunotherapyIRN")
def correct_irn(record_id: uuid.UUID, body: ImmIRNCorrectionInput,
                actor=Depends(current_identity), db: Session = Depends(get_db)):
    from app.services.immunotherapy_irn import correct
    return correct(db, actor, record_id, body)


@router.post("/{record_id}/approve", response_model=ImmRecord, operation_id="approveImmunotherapyOrder")
def approve(record_id: uuid.UUID, body: ImmBatchApproval, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return approve_order(db, actor, record_id, body, "immunotherapy")


@router.get("/{record_id}/batch-review", response_model=ImmBatchReview, operation_id="reviewImmunotherapyBatches")
def batch_review(record_id: uuid.UUID, expected_version: int = Query(ge=1),
                 actor=Depends(current_identity), db: Session = Depends(get_db)):
    from app.services.immunotherapy_consumption import review
    return review(db, actor, record_id, expected_version)


@router.post("/{record_id}/reject", response_model=ImmRecord, operation_id="rejectImmunotherapyOrder")
def reject(record_id: uuid.UUID, body: OrderRejection, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return approve_order(db, actor, record_id, body, "immunotherapy", decision="reject")


@router.post("/{record_id}/resubmit", response_model=ImmRecord, operation_id="resubmitImmunotherapyOrder")
def resubmit(record_id: uuid.UUID, body: OrderApproval, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return resubmit_order(db, actor, record_id, body, "immunotherapy")


@router.post("/patient-registration", response_model=ImmRegisteredPatient, operation_id="registerMrOrderPatient")
def register_patient(body: PatientFields, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return patient_service.create_for_order(db, actor, body)


@router.get("/patient-languages", response_model=PatientLanguageChoices, operation_id="mrOrderPatientLanguages")
def patient_languages(query: str = Query("", max_length=200), limit: int = Query(25, ge=1, le=100),
                      cursor: uuid.UUID | None = None, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return patient_service.language_choices(db, actor, query, limit, cursor, order_workflow=True)


@router.get("/policy", response_model=ImmUploadPolicy, operation_id="immunotherapyUploadPolicy")
def policy(actor=Depends(current_identity), db: Session = Depends(get_db), settings=Depends(get_settings)):
    service.authorize(db, actor, "upload_attachment")
    return dict(maxFiles=10, maxBytes=min(settings.max_upload_bytes, 10 * 1024 * 1024),
                types=["application/pdf", "image/jpeg", "image/png", "image/webp"])


@router.post("/prescriptions/{patient_id}", response_model=FileResponse, operation_id="uploadImmunotherapyPrescription",
             openapi_extra=MULTIPART)
async def prescription(patient_id: uuid.UUID, request: Request, actor=Depends(current_identity),
                       db: Session = Depends(get_db), settings=Depends(get_settings),
                       storage_factory=Depends(storage_dependency),
                       context_file_id: uuid.UUID | None = None, order_id: uuid.UUID | None = None):
    try:
        return await prescription_body(patient_id, request, actor, db, settings, storage_factory, context_file_id, order_id)
    except TimeoutError:
        raise FileError(408, "prescription_timeout", "Prescription upload timed out. The file is not attached; retry explicitly.") from None


async def prescription_body(patient_id, request, actor, db, settings, storage_factory, context_file_id=None, order_id=None):
    # Authorize before parsing the multipart body or constructing storage.
    await run_in_threadpool(service.authorize, db, actor, "upload_attachment")
    await run_in_threadpool(file_service.quota, db, actor, settings)
    db.rollback()  # No row lock is retained while receiving a request body.
    maximum = min(settings.max_upload_bytes, 10 * 1024 * 1024)
    async with asyncio.timeout(settings.file_request_timeout_seconds), request.form(max_files=1, max_fields=0, max_part_size=maximum) as form:
        upload = form.get("file")
        # Starlette's UploadFile is the concrete parsed instance.
        if not upload or not hasattr(upload, "file") or len(form) != 1:
            raise FileError(422, "prescription_file", "Supply exactly one prescription file")
        if upload.size is None:
            raise FileError(422, "prescription_size", f"Prescription byte size is unreadable. Enforced limit: {maximum} bytes.")
        if upload.size == 0:
            raise FileError(422, "prescription_empty", f"Prescription is empty (0 bytes). Enforced limit: {maximum} bytes.")
        if upload.size > maximum:
            raise FileError(413, "prescription_size", f"Prescription is {upload.size} bytes and exceeds the enforced limit of {maximum} bytes.")
        await run_in_threadpool(service.authorize, db, actor, "upload_attachment")
        await run_in_threadpool(service.eligible, db, "patients", patient_id)
        try:
            body = UploadRequest(patient_id=patient_id, category="documents", filename=upload.filename)
        except ValidationError:
            raise FileError(422, "prescription_metadata", "Use a nonempty PDF/image filename of at most 255 characters.") from None
        file_id = await run_in_threadpool(file_service.reserve, db, actor, body, upload.content_type, settings, request.state.request_id,
                                        immunotherapy_staging=True, immunotherapy_context_file=context_file_id,
                                        immunotherapy_order_id=order_id)
        request.state.file_id = str(file_id)
        async with order_upload_operation(db, settings, file_id, actor, request.state.request_id):
            result = await run_in_threadpool(file_service.complete_upload, db, actor, file_id, upload.file,
                settings.model_copy(update={"max_upload_bytes": maximum}), storage_factory, request.state.request_id)
            return file_service.require_verified_upload(result)


@router.get("", response_model=ImmPage, operation_id="listImmunotherapyOrders")
def listing(search: str = Query("", max_length=200), status: Status | None = None,
            from_date: date | None = None, to_date: date | None = None,
            cursor: uuid.UUID | None = None, limit: int = Query(25, ge=1, le=100),
            actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.listing(db, actor, search=search, status=status or "", from_date=from_date, to_date=to_date, cursor=cursor, limit=limit)


@router.get("/export", response_model=ImmPage, operation_id="exportImmunotherapyOrders")
def export(search: str = Query("", max_length=200), status: Status | None = None,
           from_date: date | None = None, to_date: date | None = None,
           actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.listing(db, actor, search=search, status=status or "", from_date=from_date, to_date=to_date, complete=True)


@router.get("/stock-shortages", response_model=ImmBatchCheckPage, operation_id="checkImmunotherapyBatchShortages")
def batch_shortages(ids: list[uuid.UUID] = Query(min_length=1, max_length=100),
                    actor=Depends(current_identity), db: Session = Depends(get_db)):
    from app.services.immunotherapy_consumption import shortage_checks
    return shortage_checks(db, actor, ids)


@router.get("/references/{kind}", response_model=ImmReferencePage, operation_id="immunotherapyReferences")
def references(kind: Literal["patients", "doctors", "mrs", "allergens"], search: str = Query("", max_length=200),
               cursor: uuid.UUID | None = None, limit: int = Query(25, ge=1, le=100),
               selected: uuid.UUID | None = None,
               actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.references(db, actor, kind, search, cursor, limit, selected)


@router.get("/patients/{patient_id}/next-dosage", response_model=ImmNextDosage, operation_id="getImmunotherapyNextDosage")
def next_dosage(patient_id: uuid.UUID, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.next_dosage(db, actor, patient_id)


@router.post("/import/review", response_model=ImmImportReview, operation_id="reviewImmunotherapyImport")
def review(body: ImmImport, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.batch(db, actor, body)


@router.post("/import/commit", response_model=ImmImportResult, operation_id="commitImmunotherapyImport")
def commit(body: ImmImport, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.batch(db, actor, body, True)


@router.post("", response_model=ImmRecord, operation_id="createImmunotherapyOrder")
def create(body: ImmWrite, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.save(db, actor, body)


@router.get("/{record_id}", response_model=ImmRecord, operation_id="getImmunotherapyOrder")
def detail(record_id: uuid.UUID, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.detail(db, actor, record_id)


@router.post("/{record_id}/edit", response_model=ImmRecord, operation_id="editImmunotherapyOrder")
def edit(record_id: uuid.UUID, body: ImmWrite, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.save(db, actor, body, record_id)


@router.get("/{record_id}/box-labels", response_model=BoxLabelStatus, operation_id="immunotherapyBoxLabelStatus")
def box_label_status(record_id: uuid.UUID, actor=Depends(current_identity), db: Session = Depends(get_db)):
    from app.services.immunotherapy_box_labels import status
    return status(db, actor, record_id)


@router.post("/{record_id}/box-labels/retry", response_model=BoxLabelStatus, operation_id="retryImmunotherapyBoxLabels")
def box_label_retry(record_id: uuid.UUID, body: BoxLabelRetry, actor=Depends(current_identity), db: Session = Depends(get_db)):
    from app.services.immunotherapy_box_labels import status
    return status(db, actor, record_id, retry=True)


@router.post("/{record_id}/box-labels/prepare", response_model=BoxLabelStatus, operation_id="prepareRequestedImmunotherapyBoxLabels")
def box_label_prepare(record_id: uuid.UUID, body: BoxLabelRetry, actor=Depends(current_identity), db: Session = Depends(get_db)):
    from app.services.immunotherapy_box_labels import prepare_it0003
    return prepare_it0003(db, actor, record_id)


@router.get("/{record_id}/box-labels/pdf", operation_id="openImmunotherapyBoxLabels",
            response_class=Response,
            responses={200: {"content": {"application/pdf": {"schema": {"type": "string", "format": "binary"}}}}})
def box_label_pdf(record_id: uuid.UUID, actor=Depends(current_identity), db: Session = Depends(get_db)):
    from app.services.immunotherapy_box_download import current
    content, revision = current(db, actor, record_id)
    return Response(content, media_type="application/pdf", headers={
        "Content-Disposition": f'inline; filename="box-labels-{revision}.pdf"',
        "Cache-Control": "no-store, private", "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
    })


@router.get("/{record_id}/bottle-labels", response_model=BoxLabelStatus, operation_id="immunotherapyBottleLabelStatus")
def bottle_label_status(record_id: uuid.UUID, actor=Depends(current_identity), db: Session = Depends(get_db)):
    from app.services.immunotherapy_box_labels import status
    return status(db, actor, record_id, kind="bottle-labels")


@router.post("/{record_id}/bottle-labels/retry", response_model=BoxLabelStatus, operation_id="retryImmunotherapyBottleLabels")
def bottle_label_retry(record_id: uuid.UUID, body: BoxLabelRetry, actor=Depends(current_identity), db: Session = Depends(get_db)):
    from app.services.immunotherapy_box_labels import status
    return status(db, actor, record_id, retry=True, kind="bottle-labels")


@router.post("/{record_id}/bottle-labels/prepare", response_model=BoxLabelStatus, operation_id="prepareRequestedImmunotherapyBottleLabels")
def bottle_label_prepare(record_id: uuid.UUID, body: BoxLabelRetry, actor=Depends(current_identity), db: Session = Depends(get_db)):
    from app.services.immunotherapy_box_labels import prepare_it0003
    return prepare_it0003(db, actor, record_id, kind="bottle-labels")


@router.get("/{record_id}/bottle-labels/pdf", operation_id="openImmunotherapyBottleLabels",
            response_class=Response,
            responses={200: {"content": {"application/pdf": {"schema": {"type": "string", "format": "binary"}}}}})
def bottle_label_pdf(record_id: uuid.UUID, actor=Depends(current_identity), db: Session = Depends(get_db)):
    from app.services.immunotherapy_box_download import current
    content, revision = current(db, actor, record_id, kind="bottle-labels")
    return Response(content, media_type="application/pdf", headers={
        "Content-Disposition": f'inline; filename="bottle-labels-{revision}.pdf"',
        "Cache-Control": "no-store, private", "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
    })


@router.get("/{record_id}/shipping-address", response_model=BoxLabelStatus,
            operation_id="immunotherapyShippingAddressStatus")
def shipping_address_status(record_id: uuid.UUID, actor=Depends(current_identity), db: Session = Depends(get_db)):
    from app.services.immunotherapy_box_labels import status
    return status(db, actor, record_id, kind="shipping-address")


@router.get("/{record_id}/abroad-letter", response_model=BoxLabelStatus,
            operation_id="immunotherapyAbroadLetterStatus")
def abroad_letter_status(record_id: uuid.UUID, actor=Depends(current_identity), db: Session = Depends(get_db)):
    from app.services.immunotherapy_box_labels import status
    return status(db, actor, record_id, kind="abroad-letter")


@router.post("/{record_id}/abroad-letter/retry", response_model=BoxLabelStatus,
             operation_id="retryImmunotherapyAbroadLetter")
def abroad_letter_retry(record_id: uuid.UUID, body: BoxLabelRetry,
                        actor=Depends(current_identity), db: Session = Depends(get_db)):
    from app.services.immunotherapy_box_labels import status
    return status(db, actor, record_id, retry=True, kind="abroad-letter")


@router.post("/{record_id}/abroad-letter/prepare", response_model=BoxLabelStatus,
             operation_id="prepareImmunotherapyAbroadLetter")
def abroad_letter_prepare(record_id: uuid.UUID, body: BoxLabelRetry,
                          actor=Depends(current_identity), db: Session = Depends(get_db)):
    from app.services.immunotherapy_box_labels import prepare_it0003
    return prepare_it0003(db, actor, record_id, kind="abroad-letter")


@router.get("/{record_id}/abroad-letter/pdf", operation_id="openImmunotherapyAbroadLetter",
            response_class=Response,
            responses={200: {"content": {"application/pdf": {"schema": {"type": "string", "format": "binary"}}}}})
def abroad_letter_pdf(record_id: uuid.UUID, actor=Depends(current_identity), db: Session = Depends(get_db)):
    from app.services.immunotherapy_box_download import current
    content, revision = current(db, actor, record_id, kind="abroad-letter")
    return Response(content, media_type="application/pdf", headers={
        "Content-Disposition": f'inline; filename="abroad-letter-{revision}.pdf"',
        "Cache-Control": "no-store, private", "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
    })


@router.post("/{record_id}/shipping-address/retry", response_model=BoxLabelStatus,
             operation_id="retryImmunotherapyShippingAddress")
def shipping_address_retry(record_id: uuid.UUID, body: BoxLabelRetry,
                           actor=Depends(current_identity), db: Session = Depends(get_db)):
    from app.services.immunotherapy_box_labels import status
    return status(db, actor, record_id, retry=True, kind="shipping-address")


@router.post("/{record_id}/shipping-address/prepare", response_model=BoxLabelStatus,
             operation_id="prepareImmunotherapyShippingAddress")
def shipping_address_prepare(record_id: uuid.UUID, body: BoxLabelRetry,
                             actor=Depends(current_identity), db: Session = Depends(get_db)):
    from app.services.immunotherapy_box_labels import prepare_it0003
    return prepare_it0003(db, actor, record_id, kind="shipping-address")


@router.get("/{record_id}/shipping-address/pdf", operation_id="openImmunotherapyShippingAddress",
            response_class=Response,
            responses={200: {"content": {"application/pdf": {"schema": {"type": "string", "format": "binary"}}}}})
def shipping_address_pdf(record_id: uuid.UUID, actor=Depends(current_identity), db: Session = Depends(get_db)):
    from app.services.immunotherapy_box_download import current
    content, revision = current(db, actor, record_id, kind="shipping-address")
    return Response(content, media_type="application/pdf", headers={
        "Content-Disposition": f'inline; filename="shipping-address-{revision}.pdf"',
        "Cache-Control": "no-store, private", "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
    })


def _printed(db, actor, record_id, kind):
    from app.services.immunotherapy_print import current
    content, number = current(db, actor, record_id, kind=kind)
    return Response(content, media_type="application/pdf", headers={
        "Content-Disposition": f'inline; filename="{kind}-{number}.pdf"',
        "Cache-Control": "no-store, private", "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
    })


@router.get("/{record_id}/instructions/pdf", operation_id="openImmunotherapyInstructions",
            response_class=Response,
            responses={200: {"content": {"application/pdf": {"schema": {"type": "string", "format": "binary"}}}}})
def instructions_pdf(record_id: uuid.UUID, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return _printed(db, actor, record_id, "instructions")


@router.get("/{record_id}/invoice/pdf", operation_id="openImmunotherapyInvoice",
            response_class=Response,
            responses={200: {"content": {"application/pdf": {"schema": {"type": "string", "format": "binary"}}}}})
def invoice_pdf(record_id: uuid.UUID, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return _printed(db, actor, record_id, "invoice")
