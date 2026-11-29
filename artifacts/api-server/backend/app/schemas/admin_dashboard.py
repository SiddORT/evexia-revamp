"""Dedicated read-only Super Admin dashboard contract."""
from typing import Annotated, Literal
from pydantic import BaseModel, Field

AdminDashboardKind = Literal["IT", "Kit", "SPT", "Lupin"]
AdminDashboardStatus = Literal["Pending", "In process", "Shipped", "Delivered", "Rejected", "Returned"]
AdminDashboardMoney = Annotated[str, Field(pattern=r"^-?(0|[1-9]\d{0,29})\.\d{2}$")]


class AdminDashboardMetric(BaseModel):
    amount: AdminDashboardMoney | None
    complete: bool


class AdminDashboardAmounts(BaseModel):
    totalSales: AdminDashboardMetric
    grossSales: AdminDashboardMetric
    actualSales: AdminDashboardMetric
    dueAmount: AdminDashboardMetric


class AdminDashboardTypeCount(BaseModel):
    kind: AdminDashboardKind
    count: int
    percentage: str


class AdminDashboardCount(BaseModel):
    label: str
    total: int
    byType: list[AdminDashboardTypeCount]


class AdminDashboardFilters(BaseModel):
    startYear: int
    mrId: str | None
    zoneId: str | None
    kind: AdminDashboardKind | None
    status: AdminDashboardStatus | None


class AdminDashboardDirectory(BaseModel):
    products: int
    doctors: int
    patients: int
    mrs: int
    scope: str


class AdminDashboardType(BaseModel):
    kind: AdminDashboardKind
    orders: int
    state: Literal["configured", "unconfigured"]
    totals: AdminDashboardAmounts | None
    achieved: AdminDashboardMetric


class AdminDashboardMonth(BaseModel):
    month: str
    sales: AdminDashboardMetric


class AdminDashboardDose(BaseModel):
    primary: int
    booster: int
    unclassified: int
    unavailable: int
    complete: bool


class AdminDashboardDueRow(BaseModel):
    id: str
    name: str
    due: AdminDashboardMetric


class AdminDashboardDuePage(BaseModel):
    items: list[AdminDashboardDueRow]
    total: int | None
    offset: int
    limit: int
    search: str
    complete: bool
    aggregate: AdminDashboardMetric


class AdminDashboardReport(BaseModel):
    filters: AdminDashboardFilters
    currentYear: int
    asOf: str
    dateFrom: str
    dateTo: str
    scope: list[str]
    orders: AdminDashboardCount
    statuses: list[AdminDashboardCount]
    directory: AdminDashboardDirectory
    totals: AdminDashboardAmounts
    achieved: AdminDashboardMetric
    byType: list[AdminDashboardType]
    monthly: list[AdminDashboardMonth]
    doses: AdminDashboardDose
    mrDue: AdminDashboardDuePage
    warnings: list[str]


class AdminDashboardOption(BaseModel):
    value: str
    label: str


class AdminDashboardOptions(BaseModel):
    resource: Literal["years", "mrs", "zones"]
    items: list[AdminDashboardOption]
    nextCursor: str | None
    currentYear: int
