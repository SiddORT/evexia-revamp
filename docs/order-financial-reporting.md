# Unified order financial reporting

This is the current reporting policy. It supersedes older KIT/SPT-only dashboard,
invoice-based achievement, and credit-neutral sales descriptions. It changes
read-only projections, not saved orders, ledgers, eligibility rules or invoices.

## Formula and dates

All ranges are inclusive. Approval is required; Approved/In process, Shipped and
Delivered qualify. Returned orders contribute no sales or achievement, and
their credits are not deducted again. Free KIT orders contribute no finances.
Saved ownership, existing authorization and Admin current-Zone/deleted-master
exclusions continue to apply.

| Before credits | IT | KIT | Lupin | SPT |
| --- | --- | --- | --- | --- |
| Total Sales | Saved taxable amount | Saved Business Parking | Saved taxable amount | Verified allocations |
| Gross Sales | Saved amount + GST − discount | Saved invoice payable | Saved final total | Verified allocations |
| Actual Sales | Verified allocations | Verified allocations | Saved final total; no payment prerequisite | Verified allocations |
| Achievement | (Saved amount + GST) − 2 × saved discount | Saved Parking; no discount deduction | Saved final total | Verified allocations |

IT/KIT/Lupin use the original saved **order date**, never approval date.
IT/KIT Actual uses all-date verified allocations against eligible orders in that
order-date period, not collections in the period. SPT sales and achievement
use the allocation's saved **payment date**, never verification date. Payment
and credit candidates are discovered independently of order dates.

Every Active credit reduces **each** sales metric and achievement once.
Reverted notes do not count. IT/KIT/Lupin credits follow original order dates;
SPT credits follow **issue dates** even without a payment or order in that
period. Net sales and achievement may be negative and are not clamped.
Credits are never reported as received or verified cash.

Due includes IT/KIT/SPT, never Lupin:
`saved payable − all-date verified allocations − active credits`.
This is unpaid plus unverified, not the saved ledger balance. Existing payable
obligations, including Returned orders, remain. Financial locks, strict
receipt manifests, exact decimals, bounded scans and per-metric completeness
remain mandatory.

## Saved-evidence limitations

- IT can save a versioned `financialBreakdown` in its encrypted order snapshot.
  An authorized Admin explicitly enters taxable amount, pre-discount order
  amount, GST amount, discount amount and final payable during pricing.
  Each is an exact nonnegative INR string (at most two decimals, ₹10 crore).
  All five are required together; confirmed zero is accepted, blank is unknown.
  Pre-discount amount + GST − discount must equal final payable and the
  existing `totalMinor`. Taxable amount is independently confirmed, never
  inferred from MRP or today's tax policy. The server records actor/time/source
  provenance and encrypted correction history.
  Total Sales uses saved taxable amount; Gross uses pre-discount + GST − discount;
  achievement uses pre-discount + GST − twice discount. Subtract active credits
  once from each, with existing date and eligibility rules. All shared Admin,
  MR-self, direct-report and Targets projections use this same evidence.
  Missing legacy breakdowns remain unavailable; no automatic historical
  backfill occurs. Existing edit/status/financial locks still apply. Omitted
  evidence is retained, null cannot erase it, imports cannot supply it, and MR
  requests cannot write it. A price edit that invalidates saved evidence must
  explicitly reconcile a complete breakdown. It does not itself rewrite SUB
  MRPs, payable, receipts, stock, clinical quantities or issued documents.
  Verified Actual and Due retain their independent saved-payable/history sources.
- Lupin saves a final total (`patientCount × saved price`). Total Sales,
  Gross, Actual and achievement use that saved final total; no separate taxable
  base is required. Active credits reduce each applicable measure once.
- KIT Parking needs no invoice. Gross needs the saved invoice. Verified Actual
  needs trustworthy allocations, and Due additionally needs the payable.
  A missing component does not erase an independently valid field.
- Missing/unreadable components never become zero or today's catalogue/tax
  calculation. Explicit saved zero remains known zero. Empty fully scanned
  periods are known zero. No guessed “complete subtotal” is displayed.

Achievement detail pages retain one minimal row per contributing order. For
SPT the reporting date is the latest relevant payment/credit date in the
selected period; its amount is the net of **all** relevant events in that
period. Monthly and quarterly amounts use each actual event date. The same
SPT order can occur in multiple quarters, so unique order counts need not add.
Manually entered quarterly historical Sales minus Returns remains additive
and separate; it never creates portal order rows or monthly contributions.

## Lupin cash boundary

Ordinary MR/Admin cash listings, type selectors and bulk payment candidates
exclude Lupin. New direct cash posts are rejected server-side. Historical
receipts and idempotent committed replies are retained, not deleted.

Super Admin's existing Credit notes page retains a separate Lupin noncash
candidate control using `credit_candidates=true&kind=Lupin`. The server
requires the protected Super Admin for this mode. It does not offer cash entry
or verification. Existing credit permissions, saved invoice authority,
balances, immutable history and reversal rules are unchanged.

## Verification status

For this repair, regression/release suites, completion-validation commands,
migrations and deployment are prohibited. Do not start/restart the managed API:
its startup performs automatic schema synchronization. Narrow offline contract
generation is not runtime verification. See the task delivery for the manual
checks actually performed and any unavailable authorized save/reload checks.
