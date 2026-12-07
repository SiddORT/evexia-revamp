"""Dedicated bounded Patient 360 reads. No writes, activation or new grants."""
import uuid
from datetime import date
from typing import Literal
from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session
from app.api.deps import current_identity
from app.api.v1.episodes import private_response
from app.db.session import get_db
from app.core.config import get_settings
from app.schemas.patient360 import P360Identity, P360Findings, P360Episodes, P360Orders, P360Reports
from app.services import patient360 as service

router = APIRouter(prefix="/patient-360", tags=["Patient 360"], dependencies=[Depends(private_response)])


@router.get("/{patient_id}/identity", response_model=P360Identity, operation_id="getPatient360Identity")
def identity(patient_id: uuid.UUID, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.identity(db, actor, patient_id)


@router.get("/{patient_id}/results", response_model=P360Findings, operation_id="listPatient360Results")
def results(patient_id: uuid.UUID, limit: int = Query(25, ge=25, le=25), offset: int = Query(0, ge=0, le=1000000),
            actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.findings(db, actor, patient_id, offset)


@router.get("/{patient_id}/episodes", response_model=P360Episodes, operation_id="listPatient360Episodes")
def episodes(patient_id: uuid.UUID, start: date, end: date, limit: int = Query(25, ge=25, le=25),
             offset: int = Query(0, ge=0, le=1000000),
             actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.episode_period(db, actor, patient_id, start, end, offset)


@router.get("/{patient_id}/orders", response_model=P360Orders, operation_id="listPatient360Orders")
def orders(patient_id: uuid.UUID, family: Literal["immunotherapy", "kits", "lupin", "spt"] = "immunotherapy",
           limit: int = Query(25, ge=25, le=25), offset: int = Query(0, ge=0, le=1000000),
           actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.orders(db, actor, patient_id, family, offset)


@router.get("/{patient_id}/reports", response_model=P360Reports, operation_id="listPatient360Reports")
def reports(patient_id: uuid.UUID, limit: int = Query(25, ge=25, le=25), offset: int = Query(0, ge=0, le=1000000),
            actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.reports(db, actor, patient_id, offset)


@router.get("/{patient_id}/reports/{appointment_id}/{report_id}/source", operation_id="readPatient360Report",
            responses={200: {"content": {"application/pdf": {"schema": {"type": "string", "format": "binary"}}}}})
def report_source(patient_id: uuid.UUID, appointment_id: uuid.UUID, report_id: uuid.UUID,
                  actor=Depends(current_identity), db: Session = Depends(get_db)):
    data = service.report_source(db, actor, patient_id, appointment_id, report_id, get_settings())
    return Response(data, media_type="application/pdf", headers={
        "Cache-Control": "no-store, private", "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer", "Content-Disposition": "inline",
        "Content-Security-Policy": "default-src 'none'; sandbox",
    })
