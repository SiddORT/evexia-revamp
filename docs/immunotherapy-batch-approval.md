# Immunotherapy approval batch selection — source-only delivery

This change is limited to the existing explicit Admin approval of saved IT
orders. It does not reserve or deduct stock at placement, edit, review, shipping
or return. It does not change clinical quantities, pricing or saved grouping.
No database migration is required.

## Policy and evidence

- Use one Asia/Kolkata business date per plan. Add six **calendar** months,
  clamping the day to the last valid destination-month day.
- Prefer expiry **strictly later** than that cutoff. Within preferred stock,
  consume earliest expiry first; only then consider other currently usable
  unexpired stock, also earliest expiry first. Lot, location and balance UUIDs
  break ties deterministically.
- Projections aggregate the saved, validated material-consumption evidence,
  including the separately saved Dilution material. No current settings or
  invented historical recipe determines the requirements.
- Only positive ledger balances at active, nondeleted saved locations qualify.
  Unallocated and reserve-only stock, expired/today/unknown-expiry batches, and
  existing inventory safety failures remain excluded. Approved diluted output
  lots are not incorrectly excluded merely because they originated in a reserve
  movement.
- The review lists all requirements, intended split allocations, batch/expiry,
  location and ml. Each material with insufficient preferred stock has a
  nonblocking warning with the actual proposed fallback ml. Total usable
  shortages remain approval blockers; partial proposals are not partial writes.
- Manual/historical compositions lacking an authorized recipe show
  `not_applicable`; approval does not invent consumption. Read, crypto, coverage
  and scope failures are explicit failures, never a successful empty-stock read.

## Protected request path

`GET /api/v1/admin/immunotherapy-orders/{id}/batch-review?expected_version=N`
requires the same revalidated Edit authority as existing IT approval and
explicitly rejects MRs before reading the order. It returns only order-relevant
requirements and intended supplying lots, not a bulk stock directory.

`POST .../{id}/approve` adds optional-at-parse `batchReviewToken` to a separate
IT-only decision contract. New decisions require a matching token, including a
reviewed `not_applicable` result. Keeping the field optional at parse time lets
previously committed decisions still recover through their original unchanged
idempotent request bodies.

Review and consumption share the same planner. Both hold the order row lock
and the existing shared inventory transaction lock. The fingerprint binds actor,
order/version, saved recipe, Kolkata date/cutoff, proposed allocations, warnings,
and shortages. Consumption rebuilds the plan before any ledger posting. Changed
evidence requires a fresh review; the six-month preference is never itself a
hard stock restriction.

All shortages are checked before posting. Existing source-key checks and
transaction rollback remain in place. Business-date rollover immediately before
or during posting rejects and rolls back the attempt. Saved encrypted
`materialConsumption` retains actual allocations and before/after balances and
adds preference/date/cutoff/warning evidence. Older consumption is not rewritten.
The saved-history UI labels missing historical preference evidence honestly.
Existing MR consumption redaction excludes detailed allocations and the new
preference evidence.

IT approvals use the existing actor-bound request lock and encrypted terminal
rejection facility. A stored success replays before replanning. If there is no
stored success, a rejected attempt rolls back its savepoint and commits a
rejection under that same key. Only the existing trusted
`X-Immunotherapy-Outcome: rejected` response lets the UI resolve an already
uncertain approval as rejected. A plain error or failed read does not prove
absence. Delayed retries of a closed attempt cannot deduct after a new review.
Other order families, rejection and resubmission behavior are not changed.

The client binds reviews to order ID, saved version and signed-in session,
aborts obsolete reads, clears old evidence on refresh/error/session change and
rejects malformed responses. Refreshing does not modify an already-sent
uncertain decision body or its retry identity.

## Source-only inspection record

The following branches and wiring were inspected, **not executed**:

| Scenario | Source behavior inspected |
| --- | --- |
| Month end / leap year | Calendar month arithmetic with destination-month clamping |
| Expiry exactly on cutoff | Fallback (`<=`), not preferred |
| Expiry today / missing expiry | Existing expiry state excludes the batch |
| One preferred batch insufficient | Remaining preferred batches precede all fallback batches |
| Multiple supplying locations/batches | Explicit deterministic split allocation rows |
| Preferred absent, usable fallback sufficient | Warning with fallback ml; review remains ready |
| Total usable stock insufficient | Shortage response; approval posts nothing |
| Midnight / changed inventory or location | Rebuilt date/plan differs; stale review rejected |
| Failed review read | Explicit retry error; no inferred zero-stock result |
| Different order, version or session | Response invalidation and scoped evidence guard |
| MR request | Server denial before order/inventory detail; client also disallows route |
| Duplicate or lost-response approval | Existing actor-bound replay plus durable terminal rejection |
| Already-approved order | No reallocation; original consumption displayed |
| Historical composition without recipe | Honest not-applicable review; no invented deduction |

Only source/diff inspection, scoped offline contract/client/validator generation
and generated-source formatting were performed. No tests, builds, typechecks,
regression/release checks, completion-validation wrappers, browser/runtime/API
probes, screenshots, previews, workflow starts/restarts, migrations, deployments
or startup/post-merge automation were run. Runtime, concurrency, visual and
accessibility behavior remain unverified.
