# Super Admin reporting boundary

The current four-type formula matrix, SPT payment/credit dates and unavailable
IT/Lupin components are defined in [Unified order financial reporting](order-financial-reporting.md).
That policy supersedes the older KIT/SPT-only financial descriptions below.

Global dashboard reporting has its own protected read-only API; see
`admin-dashboard-mock.md`. MR-self authorization and the approved Kits/SPT
financial definitions in this document remain unchanged.

# Free KIT financial boundary

The separate direct-report **MR** tab retains this boundary. See
[Reporting MR dashboard summary](mr-direct-report-summary.md) for its narrow
read-only scope, independent Sales/Achievement formulas and inspection evidence.

Explicit **Free kit** orders remain in operational totals/statuses and are
labelled in recent orders. They add nothing to financial cards, achievement,
pending-pricing counts, debt or completeness failures. Normal KIT financial
definitions, including saved Business Parking achievement and the distinct
unpaid-plus-unverified Due Amount, remain unchanged.
See [Free KIT Order Limits](free-kit-limits.md). Runtime remains unverified.

# MR dashboard organization and Doctor payments

## Delivered source

- Compact shared header with identity, reporting year, order period, Refresh,
  New order and access to Doctors, Targets and Accounts.
- Overview (default), Doctor payments and Performance tabs. Tab state and
  report/search/pagination state remain mounted. Inactive content is hidden,
  and count-card portals close when leaving Overview.
- Overview retains a compact restriction status backed by the same fetched
  state as the detailed restrictions panel.
- Overview now has four shared financial cards with configured KIT + SPT subtotals
  and an explicit disclosure that IT/Lupin formulas are pending. There is
  no duplicate pending-only card group in Doctor payments.
- Dashboard-local layouts wrap controls, keep mobile KPIs compact and render
  payment records as labeled mobile records without fixed-height panels.
  Existing chart/table alternatives and global MR navigation remain intact.

## Reporting boundary

`GET /api/v1/mr/sales-achievement/doctor-payments` accepts bounded `search`
(Doctor name only), `offset` and `limit`. It has no MR selector: authorization
requires the authenticated MR and revalidates the saved identity.

The report reads a repeatable snapshot. The current nondeleted assigned Doctor
directory matches the ordinary MR listing, including inactive Doctors. Only
the signed-in MR's Doctor-linked, non-draft saved orders enter the report.
Doctor-less MR-supply orders and other MRs' orders are excluded before
decryption. No contact fields, receipt details or other MRs' balances are
returned.

Committed settlement allocations count as received independently of
verification. Active credit notes reduce dues but never count as received.
Saved-total validation, receipt/credit history, consistency checks, lifecycle
sets and pending-pricing recognition reuse the existing financial authorities.
Decimal aggregation never uses floating-point money. Fulfillment and returns
retain existing obligations; excluded lifecycle stages create no new dues.

Search and pagination happen after complete scoped aggregation. The report
fails explicitly above 20,000 Doctors/orders or existing financial-history
limits, rather than presenting a partial scan as complete.

Oldest unpaid age uses known positive saved-order obligations and the server's
Asia/Kolkata date. The current MR's inherited Doctor Days Limit determines
remaining and elapsed overdue days, including overdue on the limit day. A zero
limit disables the days restriction. Fully settled Doctors have no unpaid age
or deadline. Pending-pricing obligations produce nullable total due and a
known-partial indicator; they never become zero balances or invented dates.

The transport validates identity, pagination, exact monetary strings and aging
relationships. Aborted/older requests and previous-session responses cannot
replace the current result. One dashboard freshness timer feeds the report,
restriction summary/detail and Doctor balances, with existing order events,
cross-tab notifications, visibility, page-show, focus and explicit Refresh.
Settlements have no separate change broadcast today; their existing
polling/focus pattern and explicit Refresh provide the freshness path.

## Shared Overview financial contributions

The four shared cards add independent KIT and SPT contributions with exact
amounts and per-metric completeness. A shared amount is unavailable unless both
configured contributions are complete; IT/Lupin remain unconfigured, not zeros.
Saved MR ownership, not the current assigned-Doctor directory above, defines scope.

**KIT** uses the selected FY/quarter saved-order-date period, including
Doctor-less KIT supply orders. KIT Total Sales sums saved Business
Parking. Gross Sales sums saved invoice payable totals. Actual Sales instead
sums committed **Verified** payment allocations for eligible KIT orders;
the earlier Gross-equals-Actual rule is superseded. These three sales measures
require the existing approved-state whitelist (legacy Approved, In process,
Shipped, Delivered). Free KITs, drafts, pending, rejected and returned orders
do not contribute to sales.

KIT Actual Sales is not a receipt-date collections report. Both saved order-date
boundaries are inclusive; payments posted or verified outside the selected
period still count for orders inside it, and payments posted or verified
inside it do not bring orders outside it into the report. For a ₹1,000 order
with ₹300 verified and ₹200 unverified, Actual is ₹300; verification of the
₹200 changes it to ₹500 on a fresh read, without posting cash again. Readable
empty or unverified-only history contributes zero. Legacy Paid/Partial flags,
active credit notes and Business Parking do not add to Actual.

KIT Actual reuses Due's full committed allocation history within the same snapshot,
not a listing page. Dashboard-scoped checks reject missing/truncated joined
history, duplicate allocations, incomplete verification pairs and disagreement
between allocation and committed batch evidence. Per-order balance consistency
still validates all receipts and credits against saved payable totals. Missing,
corrupt or inconsistent payment evidence makes Actual unavailable, not zero or
a partial subtotal; it does not invalidate otherwise valid Total or Gross Sales.
Gross and Actual have independent amount/completeness validation, while each
aggregate must agree with the exact sum of configured KIT and SPT contributions.

**SPT** adds the identical sum of committed Verified allocations to Total Sales,
Gross Sales and Actual Sales, selected by inclusive saved settlement-batch
**payment dates**. Order dates do not constrain SPT sales candidates. Existing
approved-sales lifecycle eligibility applies, so returned orders are excluded.
An old order paid now can contribute; an in-period order paid only outside the
period contributes zero sales. ₹300 verified plus ₹200 unverified inside the
period adds ₹300 to each sales card. Later verification changes the original
payment-date period to ₹500 on refresh, never the verification-date period.
Credits, unverified allocations, invoice totals and legacy flags are not cash.
Batch manifests, linked saved order ownership, complete bounded all-date history,
encrypted evidence and allocation deduplication are validated. Missing/inconsistent
evidence yields unavailable affected metrics, not partial amounts.

**Due Amount for both KIT and SPT** uses the selected inclusive saved-order-date
period, independently of SPT's payment-date sales. It retains existing obligation
lifecycle rules (including payable
Returned orders). It adds committed unverified allocation amounts to ordinary
unpaid balances: payable minus all receipts minus active credits plus
unverified receipts. ₹1,000 payable and ₹300 unverified means ₹700 unpaid plus
₹300 unverified = ₹1,000 Due; after verification it becomes ₹700. Fully
received but unverified is not zero on this card. The all-date Doctor balances,
ledger balances and enforcement rules above are unchanged.
For a ₹1,000 SPT obligation with ₹300 verified and ₹200 unverified and no credits,
Due is ₹700 (₹500 unpaid + ₹200 unverified). Complete payment/active-credit
history is never narrowed to the sales payment window. Pending pricing remains
unavailable. Separate SPT sales/Due savepoints preserve independent evidence;
KIT's existing formulas and target achievement are unchanged.

KIT target achievement separately uses saved Business Parking directly with no
discount, credit-note, receipt or verification deductions: ₹900 Parking means
₹900 achievement. Overview, Performance and Targets share this policy.
Non-KIT achievement is unchanged. Existing encrypted contribution/history
snapshots are neither rewritten nor used as a fallback.

See `mr-dashboard.md` for the configured-subtotal contract, independent evidence
availability, exact arithmetic, bounded snapshot read and privacy boundaries.

### Financial contribution delivery verification

The SPT extension was reviewed only in source/diffs, including cross-period and
boundary payments, later verification, mixed verification, returned obligations,
credit treatment, ownership and independent completeness. No executable checks,
code generation, completion-validation wrappers, service starts/restarts,
runtime/browser probes, migrations, deployments or live writes were performed.
**Runtime behavior was not verified.** The paragraphs below describe earlier
deliveries, not additional verification of this extension.

For the Actual Sales correction, only source/diff inspection was performed.
The partial-payment and verification transition, empty/unverified history,
cross-period payment and verification dates, inclusive order-date bounds,
ownership/Doctor-less supply orders, lifecycle/Free KIT exclusions and evidence
failure paths were inspected, not executed. Other financial definitions,
achievement and the aggregate-only response shape were retained.
No code generation, tests,
regression/release checks, completion-validation wrappers, builds, typechecks,
browser/runtime probes, migrations, managed service starts/restarts,
deployments or live business writes were performed. Runtime behavior remains
**unverified**, including totals, verification transitions, historical evidence,
authorization, concurrent changes and responsive/keyboard rendering.

The earlier shared-card delivery used narrowly scoped offline OpenAPI/direct
dashboard client and validator generation; that is historical, not evidence
of runtime verification for this correction.

## Earlier organization work: historical verification record

- Offline scoped OpenAPI export and additive dashboard client/validator
  generation. The package codegen wrapper was not used because it chains checks.
- Python AST parsing and frontend JavaScript/JSX/CSS syntax transformation only.
  These do not execute the application, query data, or constitute regression
  or release verification.
- Source/diff inspection of ownership, exact arithmetic, pending-pricing,
  pagination, refresh/session guards, tab relationships and local layout rules.
- The existing preview route `/mr/home` returned HTTP 502. No Vite or Uvicorn
  preview processes were found. A 390px screenshot attempt also failed on
  navigation before rendering the page.

**Unavailable evidence:** authenticated rendered layouts at 360/390, 768,
1024 and 1440px; before/after heights; 200% zoom/text enlargement; theme and
appearance variants; populated/empty/error/loading visuals; long names/large
amounts; keyboard/touch tab transitions; filter/popover bounds and bottom
navigation overlap. None is claimed to have passed based on CSS alone.

No regression suites, release checks, completion-validation wrappers, browser
test harnesses, service starts/restarts, migrations, staged activation, business
data changes or deployment were performed. The new endpoint was not exercised
against a running application. Inspect the requested viewport/state matrix
when an already-running authenticated preview is available, without starting
services or writing data unless separately authorized.
