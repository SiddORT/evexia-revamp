"""Minimal protected reporting contract; no order/customer/clinical snapshots."""
from datetime import datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict


class OrderConsumptionPortion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str
    allergenId: str
    allergenName: str
    lotId: str
    batchNo: str | None
    locationId: str
    locationName: str
    orderId: str
    orderNumber: str
    suborder: str | None
    attribution: Literal["exact", "unique_historical", "unavailable"]
    quantity: str
    unit: Literal["ml"]
    consumedAt: datetime


class OrderConsumptionPage(BaseModel):
    model_config = ConfigDict(extra="forbid")
    items: list[OrderConsumptionPortion]
    filtered: int
    total: int
    offset: int
    limit: int
