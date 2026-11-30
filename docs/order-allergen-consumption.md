# Order Allergen Consumption

Source-only addition to Inventory → Stock Status. The **Consumption** action
opens a dedicated page; individual-allergen rows open that page with the saved
allergen UUID filter. The owner-bound Stock Status filters and page are returned
through the existing navigation context. No quantities are retained there.

## Authority and access

`GET /api/v1/admin/inventory/consumption` uses the existing protected Super Admin
ledger boundary on server and client. It grants no MR, Doctor or ordinary Staff
access and adds no permission. Optional order links independently check existing
Immunotherapy read authority. The response contains only saved order/suborder
references, material, lot, batch, location, date, quantity, unit and attribution.
It never returns clinical, customer, attachment or pricing snapshots.

Only committed `it-approval:<order UUID>` inventory postings qualify. Every
discovered source must have its retained encrypted order consumption evidence.
Each allocation must reconcile exactly with one negative posting's lot,
location, material identity, actor, delta and before/after balances. Missing or
unreadable evidence refuses the entire read, not a partially successful page.
Orders with no committed postings do not acquire invented consumption rows.
Requirements, proposed reviews, transfers, adjustments, assemblies, disposals
and other order families are not consumption sources for this report.

## New attribution

The existing longer-life planner, fingerprint, warnings, stock eligibility,
posting order, amounts, atomic transaction and idempotency are unchanged.
Before posting, the new attribution helper distributes each **already selected**
allocation, in planner order, across the saved positive material requirements
in saved group order. It does not plan stock again. Repeated Extract and shared
Dilution requirements are accumulated by material and saved suborder identity.

`materialConsumption.suborderAttribution` is additive encrypted evidence with
policy `saved_suborder_allocation_portions_v1`. Each portion contains an
`allocationIndex`, `suborderId` and exact `quantityMl`. The allocation index
refers to the immutable actual lot/location evidence in the same document.
Allocation sums and every suborder/material sum must reconcile exactly;
unrepresentable or excessive scope aborts approval with no committed deduction.
There is no new table, migration, deduction or manual batch selection.

## Historical evidence

Existing documents are not rewritten. Without the new attribution policy,
a validated saved material requirement belonging to exactly one positive
suborder proves a `unique_historical` association for its actual allocations.
A shared material remains one order-level row per lot/location allocation with
`suborder: null`, `attribution: unavailable`. The UI displays **Unavailable**.
It never runs the new splitting algorithm over old allocations.

A suborder filter matches only known saved associations. Unknown order-level
portions cannot be counted as exact suborder matches. Missing historical
consumption is not a zero-quantity deduction. Saved names and UUIDs are used,
without joining today's catalogue, balances or active-location list. Zero
current stock and renamed/archived masters therefore do not hide retained use.

## Read bounds and presentation

Dates are inclusive UTC posting dates. Discovery is capped at 2,000 postings;
all postings for the discovered orders are fetched and independently capped at
2,000 before reconciliation. Expanded portions are capped at 20,000. Exceeding
any bound returns an explicit scope error and no rows/counts. Narrow dates to
reduce this safe scope. The server does not scan/decrypt every business order
or repair receipts/precision state during reads.

`total` counts portions in the selected UTC date scope. `filtered` adds all
literal saved-reference/material/batch/location filters using identical
predicates to page selection. Ordering is posting date descending, then stable
posting/suborder identity. Pages contain at most 25 portions. Existing exact
decimal helpers format operational quantities to two decimals without changing
the immutable original evidence.

Table and grid share the same returned page and field renderers. Filter drafts,
account, pagination and retries immediately hide mismatched results; old
requests are aborted. Malformed success responses are refused as a whole.
Loading, empty, error/retry and invalid-date states are explicit. No exports,
editing or additional summary panels were added.

## Delivery restrictions

Only source/diff inspection and narrow offline OpenAPI/client generation were
performed. No tests, builds, typechecks, regression/release/completion-validation
wrappers, browser/runtime/API probes, previews, managed workflows, starts or
restarts, migrations, deployment or startup/post-merge automation were run.
Runtime behavior, responsive rendering and operational approval remain
**unverified**. No operational activation is authorized by this delivery.

Offline generation (not verification):

```sh
python3 -B scripts/export-api-contract.py --scope order-consumption
cd lib/api-spec
pnpm exec orval --config order-consumption.orval.config.ts
```
