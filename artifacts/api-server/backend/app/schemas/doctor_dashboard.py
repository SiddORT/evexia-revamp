"""Contracts for the private, read-only Doctor practice dashboard."""
from datetime import date as CalendarDate
from typing import Literal
import uuid

from pydantic import Field

from app.schemas.follow_ups import Strict

Period = Literal["30d", "3m", "12m", "custom"]
DashboardDetailKind = Literal[
    "registrations", "response", "followUps", "allergyTests", "age", "gender",
]


class DashboardAvailability(Strict):
    available: bool
    reason: str | None = None


class DashboardCount(Strict):
    available: bool
    count: int | None = Field(default=None, ge=0)


class DashboardComparison(Strict):
    available: bool
    current: int | None = Field(default=None, ge=0)
    previous: int | None = Field(default=None, ge=0)


class DashboardResponseHealth(Strict):
    available: bool
    responding: int | None = Field(default=None, ge=0)
    atRisk: int | None = Field(default=None, ge=0)
    notResponding: int | None = Field(default=None, ge=0)
    unrecorded: int | None = Field(default=None, ge=0)


class DashboardPeriod(Strict):
    key: Period
    label: str
    start: CalendarDate
    end: CalendarDate
    previousStart: CalendarDate
    previousEnd: CalendarDate


class DashboardCoverage(Strict):
    registrations: DashboardAvailability
    response: DashboardAvailability
    followUps: DashboardAvailability
    allergyTests: DashboardAvailability
    demographics: DashboardAvailability
    orders: DashboardAvailability


class DashboardSummary(Strict):
    currentPatients: DashboardCount
    registrations: DashboardComparison
    responseHealth: DashboardResponseHealth
    followUps: DashboardComparison
    allergyTests: DashboardComparison
    orders: DashboardComparison


class DashboardPoint(Strict):
    label: str
    start: CalendarDate
    end: CalendarDate
    count: int = Field(ge=0)


class DashboardStatusCount(Strict):
    status: Literal["Scheduled", "Completed", "Cancelled", "Missed", "pending", "confirmed", "rejected"]
    count: int = Field(ge=0)


class DashboardDistribution(Strict):
    bucket: str
    count: int = Field(ge=0)


class DashboardRegistrationSeries(Strict):
    current: list[DashboardPoint]
    previous: list[DashboardPoint]


class DashboardOutcomeSeries(Strict):
    current: list[DashboardStatusCount]
    previous: list[DashboardStatusCount]


class DashboardDemographics(Strict):
    age: list[DashboardDistribution]
    gender: list[DashboardDistribution]


class DashboardOrdersByType(Strict):
    type: Literal["Immunotherapy", "Kits & consumables", "SPT", "Lupin"]
    count: int = Field(ge=0)


class DoctorDashboard(Strict):
    period: DashboardPeriod
    coverage: DashboardCoverage
    summary: DashboardSummary
    registrations: DashboardRegistrationSeries
    followUpOutcomes: DashboardOutcomeSeries
    allergyActivity: DashboardRegistrationSeries
    responseHealth: DashboardResponseHealth
    demographics: DashboardDemographics
    ordersByType: list[DashboardOrdersByType]


class DashboardDetailItem(Strict):
    id: uuid.UUID | None = None
    patientId: uuid.UUID
    patientCode: str
    patientName: str
    date: CalendarDate | None = None
    time: str | None = None
    status: str | None = None
    type: str | None = None


class DoctorDashboardDetails(Strict):
    kind: DashboardDetailKind
    bucket: str
    items: list[DashboardDetailItem]
    hasMore: bool

