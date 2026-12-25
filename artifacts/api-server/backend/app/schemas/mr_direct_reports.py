"""Narrow reporting-link summaries; never another MR's dashboard payload."""
from typing import Literal
from pydantic import BaseModel
from app.schemas.mr_dashboard import (MRDashboardAchievement, MRDashboardFinancialAmounts,
                                      MRDashboardFinancialMetric)


class MRDirectReportAvailability(BaseModel):
    mrId: str
    available: bool


class MRDirectReportType(BaseModel):
    kind: Literal["IT", "Kit", "SPT", "Lupin"]
    orders: int
    totals: MRDashboardFinancialAmounts
    awaitingPrice: int
    needsReview: bool


class MRDirectReportPerformance(BaseModel):
    mrId: str
    name: str
    accountId: str
    status: Literal["active", "inactive"]
    types: list[MRDirectReportType]
    totals: MRDashboardFinancialAmounts
    achievement: MRDashboardAchievement
    quarters: list[MRDashboardAchievement]
    awaitingPrice: int
    needsReview: bool


class MRDirectReportTeam(BaseModel):
    sales: MRDashboardFinancialMetric
    achievement: str | None
    achievementComplete: bool
    unavailableOrders: int
    target: str | None
    missingTargets: int
    awaitingPrice: int
    needsReview: bool


class MRDirectReportPage(BaseModel):
    mrId: str
    startYear: int
    period: Literal["all", "Q1", "Q2", "Q3", "Q4"]
    dateFrom: str
    dateTo: str
    total: int
    offset: int
    limit: int
    team: MRDirectReportTeam
    items: list[MRDirectReportPerformance]


class MRDirectReportOrder(BaseModel):
    number: str
    kind: Literal["IT", "Kit", "SPT", "Lupin"]
    date: str
    status: Literal["Pending", "In process", "Shipped", "Delivered", "Rejected", "Returned"]
    freeKit: bool


class MRDirectReportOrderPage(BaseModel):
    mrId: str
    reportMrId: str
    startYear: int
    period: Literal["all", "Q1", "Q2", "Q3", "Q4"]
    total: int
    offset: int
    limit: int
    items: list[MRDirectReportOrder]
