"""Narrow reporting-link summaries; never another MR's dashboard payload."""
from typing import Literal
from pydantic import BaseModel
from app.schemas.mr_dashboard import MRDashboardAchievement, MRDashboardFinancialMetric


class MRDirectReportAvailability(BaseModel):
    mrId: str
    available: bool


class MRDirectReportPerformance(BaseModel):
    mrId: str
    name: str
    accountId: str
    status: Literal["active", "inactive"]
    sales: MRDashboardFinancialMetric
    achievement: MRDashboardAchievement


class MRDirectReportPage(BaseModel):
    mrId: str
    startYear: int
    period: Literal["all", "Q1", "Q2", "Q3", "Q4"]
    dateFrom: str
    dateTo: str
    total: int
    offset: int
    limit: int
    items: list[MRDirectReportPerformance]
