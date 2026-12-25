from typing import Literal
from uuid import UUID
from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session
from app.api.deps import current_identity
from app.db.session import get_db
from app.schemas.mr_sales import MRSalesReport, MRSalesYears
from app.schemas.mr_dashboard import MRDashboardReport, MRDoctorPaymentsPage
from app.schemas.mr_direct_reports import (MRDirectReportAvailability, MRDirectReportOrderPage,
                                          MRDirectReportPage)
from app.services import mr_sales as service

router = APIRouter(prefix="/mr/sales-achievement", tags=["mr-sales-achievement"])


def dashboard_database(db: Session = Depends(get_db)):
    from app.services.mr_dashboard import begin_snapshot
    begin_snapshot(db)
    return db


@router.get("/direct-reports/availability", response_model=MRDirectReportAvailability,
            operation_id="mrDirectReportAvailability")
def direct_report_availability(response: Response, db: Session = Depends(dashboard_database),
                               actor=Depends(current_identity)):
    from app.services.mr_direct_reports import availability
    response.headers["Cache-Control"] = "no-store"
    return availability(db, actor)


@router.get("/direct-reports", response_model=MRDirectReportPage, operation_id="mrDirectReportPerformance")
def direct_report_performance(response: Response, start_year: int | None = Query(None, ge=1, le=9998),
                              period: Literal["all", "Q1", "Q2", "Q3", "Q4"] = "all",
                              offset: int = Query(0, ge=0, le=20000), limit: int = Query(5, ge=1, le=5),
                              db: Session = Depends(dashboard_database), actor=Depends(current_identity)):
    from app.services.mr_direct_reports import report
    response.headers["Cache-Control"] = "no-store"
    return report(db, actor, start_year, period, offset, limit)


@router.get("/direct-reports/{report_mr_id}/orders", response_model=MRDirectReportOrderPage,
            operation_id="mrDirectReportOrders")
def direct_report_orders(report_mr_id: UUID, response: Response,
                         start_year: int | None = Query(None, ge=1, le=9998),
                         period: Literal["all", "Q1", "Q2", "Q3", "Q4"] = "all",
                         offset: int = Query(0, ge=0, le=20000), limit: int = Query(10, ge=1, le=10),
                         db: Session = Depends(dashboard_database), actor=Depends(current_identity)):
    from app.services.mr_direct_reports import orders
    response.headers["Cache-Control"] = "no-store"
    return orders(db, actor, report_mr_id, start_year, period, offset, limit)


@router.get("/doctor-payments", response_model=MRDoctorPaymentsPage, operation_id="mrDoctorPayments")
def doctor_payments(response: Response, search: str = Query("", max_length=100),
                    offset: int = Query(0, ge=0, le=20000),
                    limit: int = Query(25, ge=1, le=100),
                    db: Session = Depends(dashboard_database), actor=Depends(current_identity)):
    from app.services.mr_doctor_payments import report
    response.headers["Cache-Control"] = "no-store"
    return report(db, actor, search=search, offset=offset, limit=limit)


@router.get("/dashboard", response_model=MRDashboardReport, operation_id="mrDashboard")
def dashboard(response: Response, start_year: int | None = Query(None, ge=1, le=9998),
              period: Literal["all", "Q1", "Q2", "Q3", "Q4"] = "all",
              db: Session = Depends(dashboard_database), actor=Depends(current_identity)):
    # Resolve the snapshot dependency before current_identity, which reuses the
    # cached get_db session. No isolation changes after authentication queries,
    # no extra connection per request, and no commit of pending business writes.
    from app.services.mr_dashboard import report as dashboard_report
    response.headers["Cache-Control"] = "no-store"
    return dashboard_report(db, actor, start_year, period)


@router.get("/years", response_model=MRSalesYears, operation_id="mrSalesYears")
def years(response: Response, offset: int = Query(0, ge=0, le=10000),
          limit: int = Query(50, ge=1, le=100),
          actor=Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return service.years(db, actor, offset, limit)


@router.get("", response_model=MRSalesReport, operation_id="mrSalesAchievement")
def report(response: Response, start_year: int | None = Query(None, ge=1, le=9998),
           period: Literal["all", "Q1", "Q2", "Q3", "Q4"] = "all",
           search: str = Query("", max_length=100),
           offset: int = Query(0, ge=0, le=20000), limit: int = Query(25, ge=1, le=100),
           actor=Depends(current_identity), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return service.reporting(db, actor, start_year, period, offset, limit, search)
