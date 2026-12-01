"""Reviewed historical identities, never suffix or padding normalization."""
from uuid import UUID

# The original saved creation response already used IT-000003. It is explicitly
# requested in its own right, not asserted to be a renamed IT-0003.
REQUESTED_BOX_ORDER_ID = UUID("60aef5ec-04b1-46c7-a724-5f926e47eeaf")
REQUESTED_BOX_ORDER_NUMBER = "IT-000003"


def requested_box_order(row):
    return row.id == REQUESTED_BOX_ORDER_ID and row.number == REQUESTED_BOX_ORDER_NUMBER


def historical_document_order(row):
    return row.number == "IT-0003" or requested_box_order(row)
