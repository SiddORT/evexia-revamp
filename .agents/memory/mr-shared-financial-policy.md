---
name: Shared four-order financial reporting policy
description: Confirmed sales, achievement, credit dates, Due and Lupin noncash boundary.
---

All four order families are configured for reporting. IT/KIT/Lupin use saved
order dates; SPT sales and achievement use verified allocations' saved payment
dates, never verification dates. Approval is required, including later Shipped
and Delivered. Returned orders have no sales/achievement; do not deduct their
credits again. Free KIT orders contribute no financial amounts.

Before active credits: KIT Total Sales and achievement use Business Parking
without any discount deduction. Lupin Total Sales, Gross, Actual and
achievement use its saved final total. IT achievement is (saved pre-discount order
amount + GST) minus twice saved discount, never two further deductions from a
total already discounted. Lupin uses its saved final total without any cash
prerequisite. IT Total Sales requires a saved taxable amount; Gross requires
saved order + GST − discount. IT/KIT Actual uses verified
allocations against orders in the selected order-date range, regardless of
payment date. SPT uses verified payment-period allocations for all sales metrics
and achievement.

Subtract each Active credit once from each sales metric and achievement.
IT/KIT/Lupin credit attribution follows the original order-date period; SPT
follows credit issue dates independently of payments. Reverted notes do not
count. Credit-only periods can be negative; never clamp net reporting to zero.

Due is IT/KIT/SPT only, never Lupin: saved payable minus all-date verified
allocations minus active credits (unpaid plus unverified once). Preserve
Returned payable obligations and existing saved ledger/enforcement definitions.
Credits are noncash, not verified receipts.

**Why:** The user explicitly confirmed the four-family Total Sales basis,
including Lupin saved final totals, and superseded older KIT/SPT-only,
credit-neutral achievement and SPT invoice/order-date achievement policies.
The same matrix must hold on Admin, MR-self, direct-report and Targets surfaces.

**How to apply:** Keep inclusive dates, saved ownership, financial locks,
bounded complete scans, privacy, Admin Zone/deleted-master exclusions and
independent metric availability. Missing financial components are unavailable,
not zero, inferred tax/discount, current-catalogue pricing or a partial complete
subtotal.

The user explicitly selected **Enter amounts during Admin pricing** for IT:
save manually confirmed taxable amount, pre-discount order amount, GST,
discount and final payable with the order. This is not approval for automatic
GST/discount calculation, invoice-total formula substitution or historical
backfills. Existing Admin edit safeguards still apply; this does not authorize
unlocking closed orders or new editing privileges.

**Why:** IT's absent financial evidence is a capture gap, not lost database
values. The user chose explicit Admin evidence rather than inferred history.

**How to apply:** Preserve the reporting formulas above and the saved payable.
Keep current-policy estimates separate from authoritative amounts, accept
confirmed zero without turning unknown into zero. Lupin Total Sales uses its
saved final total; this does not authorize Lupin cash entry or listings. Keep
Lupin out of cash entry/listings and reject new direct cash posts, while
preserving historical receipts and the separate protected credit-note workflow.
