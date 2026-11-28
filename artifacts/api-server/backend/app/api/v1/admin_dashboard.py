"""Global reporting is deliberately separate from MR-self reporting."""
from typing import Literal
from uuid import UUID
from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session
from app.api.deps import current_identity
from app.api.v1.mr_sales import dashboard_database
from app.schemas.admin_dashboard import (
    AdminDashboardKind, AdminDashboardStatus, AdminDashboardReport, AdminDashboardOptions,
)
from app.services import admin_dashboard as service

router = APIRouter(prefix="/admin/dashboard", tags=["admin-dashboard"])


@router.get("/report", response_model=AdminDashboardReport, operation_id="adminDashboardReport")
def report(response: Response, start_year: int | None = Query(None, ge=1, le=9998),
           mr_id: UUID | None = None, zone_id: UUID | None = None,
           kind: AdminDashboardKind | None = None, status: AdminDashboardStatus | None = None,
           search: str = Query("", max_length=100), offset: int = Query(0, ge=0, le=20000),
           limit: int = Query(25, ge=1, le=20000),
           db: Session = Depends(dashboard_database), actor=Depends(current_identity)):
    # Snapshot dependency intentionally precedes authentication queries on the
    # same cached DB session. Service revalidates protected identity under locks.
    response.headers["Cache-Control"] = "no-store"
    return service.report(db, actor, start_year, mr_id, zone_id, kind, status, search, offset, limit)


@router.get("/options", response_model=AdminDashboardOptions, operation_id="adminDashboardOptions")
def options(response: Response, resource: Literal["years", "mrs", "zones"],
            query: str = Query("", max_length=100), cursor: str | None = Query(None, max_length=40),
            limit: int = Query(50, ge=1, le=100),
            db: Session = Depends(dashboard_database), actor=Depends(current_identity)):
    response.headers["Cache-Control"] = "no-store"
    return service.options(db, actor, resource, query, cursor, limit)
