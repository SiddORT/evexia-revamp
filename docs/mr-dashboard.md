# Live MR dashboard

Current financial formulas and evidence limitations are defined in
[Unified order financial reporting](order-financial-reporting.md). Its four-type,
credit-net and SPT payment-date rules supersede older descriptions below.

Direct-report MR tab scope, API boundaries and focused inspection evidence are
documented in [Reporting MR dashboard summary](mr-direct-report-summary.md).

The dedicated global Super Admin report is documented in
`admin-dashboard-mock.md`. It does not reuse or broaden the MR-self endpoints
below, and does not impersonate an MR.

## Scope and deferred definitions

The existing `/mr/home` route keeps the MR navigation shell, saved display
identity and financial-restriction feedback. It replaces only the old dashboard,
including its fictional activity feed. Settings, Targets and unrelated demo
workflows retain their behavior.

| Surface | Scope |
| --- | --- |
| Total Orders, six statuses, order-type distribution, recent orders | Selected April–March financial year or quarter; submitted, saved orders owned by authenticated MR |
| Currently Assigned Doctors | Current nondeleted MR-owned Doctor directory, including inactive Doctors as the ordinary directory does |
| Currently Assigned Patients | Current MR-visible active Patient references: active nondeleted Patient Directory and identity owner, active nondeleted assigned Doctor and saved MR ownership |
| Annual target and four quarterly panels | Entire selected financial year; explicit quarter date ranges |
| Monthly and quarterly achievement graphs | Entire selected financial year regardless of order-period selection |
| Total Sales, Gross Sales, Actual Sales, Due Amount | Shared KIT + SPT configured subtotals; selected FY/quarter uses KIT order dates, SPT payment dates for sales, and order dates for both Due contributions |

The shared financial cards display configured subtotals, not complete all-order
totals. KIT and SPT formulas are authorized; Immunotherapy and Lupin remain
unconfigured, not zero. Missing evidence shows unavailable with retry; a report
failure shows the dashboard error and retry, never stale amounts.
Directory counts do not change their meaning with
historical order periods or order types. MR does not gain generic Patient-master
access; the Patient total matches the existing eligible reference surface,
not Admin's broader Patient directory or historical order participants.

## Read-only contract

### Existing financial-restrictions summary

The separate restrictions section uses the existing MR-self
`GET /api/v1/admin/spt-orders/mr-financial-summary` endpoint, not the reporting
endpoint below. Its authenticated transport permits this exact SPT path with
an omitted method or explicit `GET`, no body or file, and no download mode
(`download` omitted or `false`). Other resources, sibling paths and write-method
variants gain no access. A saved MR identity is required; existing session
renewal, identity/generation checks and caller cancellation remain in place.

The component requests 25 Doctors per page using `offset` and `limit`, passes its
abort signal and rejects stale results after refresh, paging or session changes.
It displays saved payment/day limits and the business evaluation date separately
from the four shared Overview financial cards. Refresh retries the read. Valid empty
and disabled responses retain their distinct messages; failures remain
unavailable, never zero balances or an assertion that no restrictions exist.
The backend still revalidates the active MR and scopes obligations and currently
assigned Doctors to that MR; financial policy and pending-pricing semantics
are unchanged.

This transport repair was reviewed through source and diff inspection only.
No tests, builds, typechecks, regression/release/completion-validation wrappers,
browser/runtime probes, managed workflows, service starts/restarts, migrations,
live business writes or deployments were performed. The live data outcome
remains unverified.

### Dashboard reporting

`GET /api/v1/mr/sales-achievement/dashboard`

- Inputs: optional `start_year` (1–9998; server's current Kolkata financial year
  when omitted) and `period=all|Q1|Q2|Q3|Q4`. No MR selector.
- Uses existing authenticated MR-self authorization, active saved identity,
  directory graph validation and financial/lifecycle locks. Admin and staff
  cannot use this endpoint.
- The dashboard database dependency initializes PostgreSQL repeatable-read
  **before** the token-identity dependency reads through the same cached request
  session. All widgets use one snapshot and one connection; no isolation change
  is attempted after authentication queries. A consumed initialization marker
  prevents the reporting service from silently running without this boundary.
  Concurrent changes that cause serialization failure produce an explicit
  unavailable response. Authorization locks require a normal read transaction,
  not PostgreSQL's `READ ONLY` mode. No business rows are inserted or changed.
- Response is `no-store` and includes authenticated `mrId`, resolved year,
  period and date bounds for client verification.
- `orders` and `statuses` have `label`, `total` and four `byType` rows (`IT`,
  `Kit`, `SPT`, `Lupin`), each with count and decimal-string percentage of that
  card's total. Zero denominators return `"0.00"` and all types remain present.
- `directory` contains only two scalar counts, computed in SQL using
  `doctors.predicates`/`owned_clauses` and `mr_orders.reference_scope` plus the
  reference endpoint's active/nondeleted Patient predicates. No directory is
  downloaded or decrypted to count people.
- `annual` and `quarters` include period bounds, target state and amount,
  approved-order total, known sales, unavailable-price count, completeness,
  remaining target and percentage.
- `monthly` contains all twelve chronological `YYYY-MM` entries with
  `knownSales`, `unavailableOrders` and `amount`; `amount=null` when incomplete.
- `recent` contains at most six own selected-period saved orders: source-qualified
  key, number, kind, date, normalized status. No amount, patient, contact,
  attachment, approval actor, contribution or server-provided URL is exposed.
  Order-list links are selected locally from a fixed four-type allowlist.

Period order counts and status splits are SQL aggregates over each of the four
saved order tables. `Draft` SPT rows and the separate incomplete-draft storage
are excluded. `Confirmed`/`Saved` display as **Pending**; legacy `Approved`
displays as **In process**. Shipped, delivered, rejected and returned states are
included wherever supported. Unexpected saved statuses fail rather than vanish.
Kits-to-MR orders are included: there is no Doctor join or recipient restriction.
The recent feed retrieves six candidates per type, then sorts by saved date and
source-qualified key descending and takes six globally. This bounded list does
not supply any report-wide aggregate.

## Shared financial cards and configured contributions

Overview shows **Total Sales**, **Gross Sales**, **Actual Sales** and **Due Amount**
in one responsive shared row/grid, not a KIT-only group or filter. Each card
discloses “KIT + SPT included · IT / Lupin pending”. The old pending-only
disclosure has been removed from Doctor payments.

The MR-self response's `financial` member has `scope="configured-subtotal"`,
four `totals` metrics, and four `contributions` entries in IT/Kit/SPT/Lupin order.
Each metric contains only decimal-string `amount` (null when incomplete) and
`complete`. Kit and SPT are configured and carry independent amounts; IT and Lupin have
`state="unconfigured"` and `totals=null`. These nulls do not suppress the valid
configured subtotals and are not zero contributions. Each shared metric is the
exact sum of KIT and SPT when both are complete, otherwise null/incomplete.
Individual contribution completeness survives another type's failure. Readable,
genuinely empty configured sets contribute `"0.00"`.

### Unchanged KIT contribution

For the authenticated MR's saved KIT orders in the selected order-date period:

- **Total Sales:** exact sum of independently saved `businessParking`.
- **Gross Sales:** exact sum of saved `pricing.total` invoice payable totals,
  not pre-discount gross, taxable value, Parking, `mrSales` or `mrAchievement`.
- **Actual Sales:** exact sum of committed payment allocations with authoritative
  **Verified** status against eligible orders. This supersedes the earlier
  Gross-equals-Actual definition. The inclusive saved order dates select orders,
  including both period boundaries; payment posting and verification dates never
  filter their history. This is **not collections during the period**.
  An in-period ₹1,000 order with ₹300 verified and ₹200 unverified contributes
  ₹300 Actual; verifying the ₹200 makes it ₹500 on a fresh report without
  posting money again. Payments posted/verified outside the period still count
  for an in-period order; payments posted/verified within it never bring an
  out-of-period order into scope. Readable empty or unverified-only payment
  history contributes zero. Legacy payment flags, active credits and Business
  Parking are not verified cash and never add to Actual Sales.
- Those three sales cards include only Approved/In process/Shipped/Delivered.
  Drafts, pending submissions, rejected and returned orders do not contribute.
  Free KITs also remain excluded from all financial cards and completeness.
- **Due Amount:** existing active obligations, including returned orders and
  pending submissions where applicable, use saved payable minus all committed
  receipts minus active credits, **plus only unverified allocation amounts**.
  This equals saved payable minus verified receipts minus active credits.
  Receipt dates do not narrow history. Mixed verification is evaluated per
  allocation, not by marking a whole order unverified.

For a ₹1,000 obligation with ₹300 unverified receipts and no credits, ordinary
unpaid is ₹700 and dashboard Due Amount is ₹1,000. Verification makes this card
₹700 without reposting cash. A fully received, entirely unverified ₹1,000 stays
₹1,000 here until verification; it is not a second ledger balance.

### SPT contribution and independent date bases

- **Total Sales, Gross Sales and Actual Sales** each add the **same** exact
  committed Verified allocation amount. Select by the authoritative settlement
  batch's saved payment date, inclusive of both FY/quarter boundaries. Do not
  use order, creation or verification dates to attribute these sales.
- Only saved SPT orders owned by the authenticated MR and in the existing
  Approved/In process/Shipped/Delivered lifecycle qualify. Returned, pending,
  rejected and draft orders do not contribute sales. No current Doctor join or
  batch-ownership-only authorization is permitted.
- An old eligible order paid in this period contributes; an in-period order
  paid only outside it contributes no SPT sales. ₹300 Verified plus ₹200
  unverified dated in-period contributes ₹300 to **each** sales card. Later
  verification makes each ₹500 in that **original payment-date period** on a
  fresh report, not in the verification-date period, without posting cash again.
- Unverified amounts, legacy payment flags, credits and invoice totals do not
  add to SPT sales. Saved payable totals and complete all-date payment/credit
  history still validate financial consistency; they are not sales amounts.
- **Due Amount** independently selects existing active SPT obligations by
  inclusive **saved order dates**, including payable returns and pending
  submissions. All-date history applies regardless of payment dates:
  payable minus verified receipts minus active credits. For ₹1,000 payable,
  ₹300 verified, ₹200 unverified and no credits, Due is ₹700 (₹500 unpaid +
  ₹200 unverified), not ₹500 or ₹900. Entirely unverified ₹1,000 received
  remains ₹1,000 Due. Missing/pending pricing stays unavailable.
- Sales and Due have separate bounded reads/savepoints; missing evidence in one
  does not unnecessarily suppress the other or KIT. In-period batch manifests
  are checked for missing/duplicate SPT allocations and linked-order ownership.
  Complete all-date history additionally validates batch ownership, encrypted
  amount/ID/date agreement, verification pairs and balance consistency. Missing,
  corrupt, inconsistent or truncated evidence makes affected metrics unavailable.

There is no Doctor join or current-assignment filter: saved MR ownership covers
Doctor-less supply orders too. Orders, credits, receipt allocations and
verification are read under the dashboard's existing repeatable-read snapshot
and financial lock. No protected order snapshots, raw per-order Parking or
contact details are returned. Targets exposes only its already authorized
minimal per-order achievement amount and percentage.

Missing Parking affects Total Sales independently of Gross/Actual. Missing
invoice evidence makes Gross unavailable independently of valid Parking.
KIT Actual and Due share one full bounded settlement/credit history read, inside
the existing snapshot. The dashboard requests strict evidence checks: counted
entries must all survive the batch join and bounded read, allocation IDs and
batch/order allocation keys must not repeat, verification timestamp/actor must
be paired, and each allocation must agree with its committed batch result's
order and amount (and the batch ID/date). Verification is derived only from
the authoritative allocation columns, never a legacy flag or batch-wide state.
Missing, corrupt, inconsistent or truncated payment evidence makes Actual
unavailable, never an invented zero or partial cash total. Per-order balance
consistency includes all payments and active credits; credits validate that
position but do not become cash. Missing invoice evidence with any payments
or credits prevents a trustworthy balance check and makes Actual unavailable;
readable empty history can still establish zero Actual independently of Gross.
Pending pricing, inconsistent balances or unreadable settlement/credit evidence
make Due unavailable, never zero. Per-order failures on non-sales obligations
affect Due without contributing to Actual. Gross and Actual may independently
differ in both amount and completeness. Strict client checks validate each
contribution independently, the equal SPT sales metrics, and every shared sum
and completeness using exact cents. IT/Lupin configuration remains rejected.
KIT Gross need not equal KIT Actual.
A fully scanned empty set or cleared known obligation without unverified cash
may show zero. Financial reads use a
20,000-order cap, existing 50,000-entry receipt and credit history bounds,
SQL timeouts and a 15-second application budget. Limits/errors yield unavailable
metrics, not silent truncation. Savepoints keep a failed financial read from
discarding valid unrelated widgets; a failed history read preserves valid
Total and Gross Sales, counts and target achievement.
Existing key/identity/period guards hide old responses during refresh or changes.

### SPT delivery verification boundary

Only source/diff inspection was performed. Inclusive payment boundaries,
old orders paid now, new orders paid outside the period, later/mixed verification,
returned obligations, active credits, ownership isolation, independent
completeness and unchanged KIT arithmetic were reviewed in source, not executed.
The existing API response shape already permits configured contributions;
no schema regeneration was required. No tests, builds, typechecks, regression
or release checks, completion-validation wrappers, browser/runtime probes,
service starts/restarts, migrations, deployments or live writes were run.
**Runtime behavior was not verified.**

## Achievement amount policy

The dashboard shares the existing target-selection helper, approval whitelist,
`achievement_amount` extraction and exact Decimal/BigInt arithmetic used by Targets.
Eligible statuses are `Approved`, `In process`, `Shipped`, `Delivered`; saved owner
and order date govern attribution. Pending/draft/rejected/returned orders never
contribute. KIT uses saved Business Parking directly, independently of invoice
pricing, discounts, credits, receipts or verification. Other types retain saved
invoice totals. Missing Parking is unavailable; explicit zero is valid. Neither
stored discount-derived contribution field is an achievement authority.

Annual/quarterly target state remains active, missing, inactive or deleted.
Active zero targets are genuine zero targets, not missing targets; their
percentages remain unavailable. An unavailable historical price contributes no
invented zero: known sales are labeled incomplete, definitive percentage and
remaining are null, monthly amount is null and incomplete chart series are not
plotted. Remaining is floored at zero. Percentages retain actual values over
100%, with only decorative progress fill capped.

Full-year approved-order decryption is capped at 20,000 orders across all types,
streamed in batches of 200, and has a 15-second application scan budget. Counts
are checked before decryption. SQL/lock timeouts are finite (the existing crypto
readiness policy may tighten SQL timeout further). Exceeding a bound is an error,
not a truncated report. Since achievement is full-year context, selecting an
order quarter cannot reduce that scan; the message directs the user to the
existing shorter-period Targets report instead. No performance claim is made.

## Client and accessibility

The portal uses the existing memory-only authenticated MR transport and session
renewal behavior. Strict dashboard validation binds the response to saved MR
identity and requested period, checks count/type/status partitions, target
arithmetic, annual/quarterly/monthly consistency and bounded recent records.
Failures never become zero. Abort signals, identity/session epoch and keyed
render guards hide old data immediately when identity, period or refresh changes.
Refresh/retry and focus/visibility/page-return reads provide freshness without
polling. During loading or failure, old reports are hidden rather than silently
reused.

Order disclosures use a separate MR component modeled on the Admin pattern;
there are no Admin fixtures/imports or Admin navigation. Hover, focus and touch
open four-type splits. Escape/outside press dismiss; fixed panels are clamped
and scroll within the visual viewport without shifting cards. Directory cards
are never split by order type; financial cards disclose configured-subtotal scope.

Charts are local React/SVG, with chronological monthly columns, grouped quarterly
comparisons and selected-period order distribution. Monthly/quarterly tables are
available through keyboard-operable view switches; distribution has its table
alongside the graph. Money uses exact decimal strings in text and normalized
bounded ratios only for geometry. Semantic theme tokens preserve Classic/Modern
and light/dark support. Responsive grids and reduced-motion rules are scoped to
this dashboard.

## Offline contract maintenance

Only the new route and its referenced schemas are merged into the canonical
JSON-formatted OpenAPI file:

```sh
python3 -B scripts/export-api-contract.py --scope mr-dashboard
pnpm --filter @workspace/api-spec exec orval --config ./mr-dashboard.orval.config.ts
```

The dedicated generator emits additive client/Zod modules without rewriting
unrelated refined contracts or invoking the standard wrapper's typecheck.
The portal's transport remains the existing MR-specific authenticated transport,
not a second token store or an unguarded generic hook. Generated modules are
also available from the shared library barrels.

## Delivery verification boundary

### Actual Sales correction

This correction was reviewed through source/diff inspection only. Inspection
covered the ₹300 verified/₹200 unverified partial-payment example and subsequent
verification, readable empty and unverified-only history, payment/verification
dates crossing the selected period, inclusive saved-order-date boundaries,
MR ownership (including Doctor-less supply orders), sales lifecycle exclusions,
Free KITs and unavailable evidence. The source retains Total Sales, Gross Sales,
Due Amount, achievement, snapshot/lock, bounded-read and stale-response policies.
No tests, builds, typechecks, regression/release/completion checks, code
generation, browser/runtime probes, screenshots, service starts/restarts,
migrations, live writes or deployments were performed for this correction.
Runtime behavior remains **unverified**.

### Earlier dashboard delivery

Source inspection covered authorization/assignment predicates, all four order
types including Kits-to-MR, draft/status compatibility, exact saved amounts,
partial-price handling, fiscal boundaries, bounded reads, minimal projections,
period/session races, disclosure events, responsive CSS and theme tokens.

Only the scoped offline OpenAPI export and dedicated direct Orval generation
were executed. No tests, regression/release suites, builds, typechecks,
completion-validation commands, browser/runtime requests or screenshots,
managed preview activation, service starts/restarts, migrations, business writes
or deployment were run. Generated output is not validation evidence.

Authenticated API execution, PostgreSQL snapshot/locking behavior, encrypted
historical prices, real directory permissions/counts, session renewal, graphical
layout across sizes/themes and keyboard/touch behavior remain **unverified at
runtime** and require separately authorized verification.
