---
name: Inventory report cost basis
description: User-chosen valuation and netting rules for the Super Admin inventory reports.
---

- Purchase figures are PO value: accepted (or pending) quantity at the saved PO line rate, GST shown separately. Never call it invoiced or actual cost, and never use catalogue rates or current GST settings. **Why:** the user chose this basis.
- Every other inventory figure is saved actual cost only; unknown stays Unavailable and totals say how many items are left out.
- A dilution is made from its in-house entry, so its volume is not added again when both are totalled.
- Consumption nets out stock a cancellation restored; transfers, conversions and disposal are not consumption.
