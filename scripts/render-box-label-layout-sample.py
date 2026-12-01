#!/usr/bin/env python3
"""Create a fictional layout sample only; no database, queues or private files."""
from pathlib import Path

from app.services.immunotherapy_box_pdf import render


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "docs" / "previews" / "box-label-layout-sample.pdf"

SAMPLE = {
    "renderer": "evexia-box-suborder-a4-v1",
    "orderId": "sample-only",
    "number": "SAMPLE-000001",
    "date": "2026-12-01",
    "patient": "Sample Patient",
    "doctor": "Sample Doctor",
    "company": {
        "company_name": "EVEXIA - SAMPLE COMPANY DETAILS",
        "address": "Sample office address, Sample City, 000000",
        "email": "sample@example.invalid",
        "customer_care": "Sample contact",
    },
    "cards": [
        {
            "id": f"SAMPLE-SUB-{index}",
            "dosage": "PD",
            "allergens": [
                {"id": f"sample-{index}-{item}", "name": name}
                for item, name in enumerate(names, 1)
            ],
        }
        for index, names in enumerate(
            (("Almond", "Anjeer", "Ajinomoto"), ("Mite (D Farinae)",), ("Artemisia",)),
            1,
        )
    ],
}


if __name__ == "__main__":
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_bytes(render(SAMPLE).getvalue())
    print("Created fictional layout sample:", OUTPUT.relative_to(ROOT))
