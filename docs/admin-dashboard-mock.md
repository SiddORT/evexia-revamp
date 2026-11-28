# Super Admin dashboard: live reporting

The `/admin` dashboard no longer imports synthetic fixtures. The original
cards, collapsible filters, hover/focus breakdowns, donut, monthly chart/text
alternative, tables, themes and responsive shell are retained. The historical
`dashboardFixtures.js` remains only for old mock-specific consumers/tests; it
is not a live dependency or an error fallback.

Staff redirect/no-workspace handling remains in the existing Dashboard route.
Neither MR-self reporting nor Doctor authorization has been broadened.

## Dedicated read-only API

- `GET /api/v1/admin/dashboard/report`
- `GET /api/v1/admin/dashboard/options?resource=years|mrs|zones`

Both initialize REPEATABLE READ on the shared request session **before**
authentication queries. Service authorization revalidates the identity under
the existing policy/financial locks and then requires the active protected
Super Admin (`is_super_admin`). Staff, ordinary admins, MRs and Doctors cannot
read either endpoint. The service rolls back at the end to release locks; it
does not commit business mutations. Responses are `no-store`.

Report parameters: optional `start_year` (1–9998; omitted means server current
April–March FY in Asia/Kolkata), `mr_id`, `zone_id`, `kind`
(`IT|Kit|SPT|Lupin`), canonical `status`; MR outstanding `search` (100 characters),
`offset` (0–20000), `limit` (1–100). The live UI uses 25 outstanding rows.
UUID/enumeration/bounds validation happens before report computation. Unknown
saved statuses are report errors, not silently omitted rows.

Report metadata includes the echoed applied filters, current FY, inclusive
order period, snapshot transaction time, explicit date/scope descriptions,
field-level monetary completeness, per-type configuration, dosage coverage
and warnings. Monetary amounts are exact nullable decimal strings with two
fractional digits, not JSON floats or estimated partial totals.

## Scope and formulas

| Surface | Meaning |
| --- | --- |
| Operational cards, type shares | One saved submitted order per source, by saved order date/owner; no Doctor join; free Kits and Doctor-less Kits-to-MR included |
| Lifecycle | Canonical normalization: Confirmed/Saved → Pending, Approved → In process; Drafts excluded |
| Zone | Saved MR owner's **current saved Zone assignments**; legacy multi-Zone and unreviewed assignments retained as facts, never normalized or written |
| Directory cards | All nondeleted ordinary Super Admin Product Master, Patient, Doctor and MR records, including inactive; independent of order filters |
| Total Sales | Configured subtotal: approved chargeable Kits' saved Business Parking by order date + approved SPT verified committed allocations by original payment date |
| Gross Sales | Approved chargeable Kits' saved payable invoices by order date + the same SPT payment-date allocations |
| Actual Sales | Approved chargeable Kits' all-date verified committed allocations selected by order date + the same SPT payment-date allocations |
| Dashboard Due | Kits/SPT saved-order-date obligations with all-date receipt/verification/active-credit evidence: unpaid + unverified once, equivalently payable − verified receipts − active credits |
| Table Sales and monthly trend | Same Total Sales contributions and mixed date bases as the card |
| Achieved | Existing approved saved-order-date/owner achievement: Kits Parking, IT/SPT/Lupin saved invoice amounts; free Kits excluded; not verified collections |
| MR outstanding | Saved-owner grouping of the same configured dashboard Due, not ledger balance; globally sorted before bounded paging/search |
| Primary/Booster | Orders with explicit saved `PD` / `B1`–`B8`; DD, absent or unsupported evidence remains unclassified; unreadable/oversized evidence remains unavailable |

Moving an MR changes historical Zone reporting. This is **not** historical
geography or a new territory access grant. Semijoins prevent duplicate counts
for legacy multi-Zone membership. A nondeleted current MR directory assignment
is required for a selected Zone; missing current attribution stays in All Zones.
Saved assignment-table membership is authoritative, with the saved primary
Zone retained only when the assignment table has no members. No relationship
is inferred from Doctors, headquarters, areas, current catalogue recipes or
order-time display names.

Immunotherapy/Lupin sales and debt contributions remain **unconfigured**,
not zero. Filtering exclusively to either type makes configured cards and the
monthly trend unavailable. Their approved saved invoice-based **achievement**
is a separate existing measure, not a newly invented sales formula.

Pending/returned obligations retain their existing Due treatment. Rejected
orders do not become payable or sales-eligible. Credits are not cash.
Verification updates SPT's original payment period on the next report; no
verification-date sales are created. SPT payments on older orders are included
even when this FY has zero selected new orders. A zero order count therefore
never hides the financial panels.

This report's Achieved covers saved portal orders only, not manually entered
historical target adjustment rows; it does not compare against targets.

## Bounded evidence and completeness

Operational and directory counts use SQL aggregates. A report uses a single
authorized database snapshot. Financial candidate counts are capped at a
combined 20,000 orders across selected types. SPT candidates include
payment-linked older orders without restricting order dates for sales.
Decryption/history reads are batched; each selected type has a complete strict
settlement/active-credit pass. There are no per-MR or per-month report calls.
The shared committed-manifest consistency rules are reproduced in the global
SPT batch check: even a batch with all SPT entries missing cannot become zero.
Batch ownership is checked against linked saved order ownership in a batched
query, not against current Doctor assignment.

Sales, invoice, verified-cash and Due availability are independent. Missing
Parking does not erase a known invoice, and missing pricing alone does not
erase independently confirmed empty receipt history. An unreadable history
cannot publish partial cash/Due. Scan/budget failures leave valid SQL counts
visible but make affected money/achievement unavailable with a narrow-filter
warning. The evidence pass has a 15-second application budget plus existing
database statement/lock timeouts. Dosage reads have a separate 20,000-order
cap and use only the saved dosage field, without retaining decrypted clinical
details in the report. Unavailable dosage evidence never appears as complete
Primary/Booster zeroes.

MR Due search/paging follows complete global aggregation and ordering.
Search/paging never changes `mrDue.aggregate` or the financial cards. If an
owner amount/name cannot be confirmed, no partial global ranking is shown.
The aggregate can remain independently available when only owner labels fail.

Metadata options are independent bounded pages, never fictional people or
fixed years. MR encrypted-name search scans at most 500 candidate names per
request and returns at most 50 UI choices with a continuation cursor; an empty
matching page may still have More choices. Saved/deleted owners and Zones can
be selected for reporting without granting directory editing or territory
access. Year choices come from current server FY plus saved order/payment
dates. Clearing/resetting FY means current server FY, not an all-years scan.

## Client behavior and contracts

Apply sends the draft filters; Reset clears selectors/search/paging and requests
the server-current FY. Refresh repeats the applied scope. Requests are aborted
on scope changes/unmount; request/session-generation guards reject stale
responses, including same-account re-login. Previous figures are hidden for
new filter scopes and never relabeled. A same-scope refresh/search/page request
can retain its old snapshot, labeled with original filters, MR search and
as-of time. Access denial clears previous report data. Errors offer explicit
retry and never import fixtures.

The additive exporter scope is `admin-dashboard`. Its dedicated Orval config
generates only the two new routes and reachable schemas into
`admin-dashboard-generated`, preserving unrelated existing contracts and
handwritten exports. The live client consumes the generated Zod response
schemas and additionally validates exact money, filter echoes, count/share
conservation, configured monetary sums, monthly/card agreement, dosage coverage
and Due pagination/order. INR uses exact string formatting with Indian
grouping; only bounded chart geometry ratios are converted to Number.

## Verification status

**Source-reviewed, not runtime-verified.** Reviewed protected denial paths,
snapshot ordering, semijoin attribution, lifecycle normalization, free Kits,
payment/order-date separation, per-field completeness, global Due paging,
exact string rendering and stale/session response guards. Offline scoped
OpenAPI/Orval generation and generated-constant hoisting completed. Existing
contract members were inspected for semantic drift: only the new routes and
AdminDashboard schemas were added.

In accordance with the task restriction, **no regression/release checks,
completion-validation wrappers, tests, build/typecheck commands, live HTTP or
database requests, screenshots/preview restoration, managed workflow/service
starts or restarts, migrations, activation, live writes or deployment** were
performed. Successful generation is not proof of runtime authorization,
financial values, browser interactions or responsive rendering.
