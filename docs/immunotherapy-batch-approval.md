# Returned finished-product substitution

The existing reviewed planner now excludes explicitly selected, atomically
revalidated returned bottles from the new raw preparation stream, including
their shared Dilution. The longer-life preference/fallback is unchanged for
newly prepared SUBs. See `returned-it-finished-inventory.md`. This is prepared
source only; no runtime or operational verification was performed.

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

### Reported generic “Not Found” response

Source tracing confirms the frontend's `BatchAllocationReview` requests
`/{order.id}/batch-review` with `expected_version`; `serverImmunotherapy`
selects `immunotherapy-orders`, and the authenticated transport constructs
`GET /api/v1/admin/immunotherapy-orders/{id}/batch-review?expected_version=N`.
Its dedicated allowlist accepts that read only, with a valid version and no MR
identity. The backend router declares the identical path and query parameter,
and `main.py` registers that router under `/api/v1`. No source route mismatch
was established, so no endpoint, permission or allocation rule was changed.

The transport now recognizes only a 404 with the generic `not_found` /
`Not Found` envelope (or the default `detail: "Not Found"` envelope) for this
specific read and supplies endpoint-availability guidance. Real
`imm_not_found` (“Order not found.”), authorization and stale-order failures
retain their existing meanings. Failed reads still clear review evidence,
remain explicitly retryable and do not indicate zero stock or authorize
approval.

An older running API or routing mismatch is plausible, **not confirmed**.
The earlier batch feature was delivered as source without service activation.
No running version, route availability or restored service has been verified.
Confirming the running API or activating a compatible service requires
**separately authorized operational work**; do not start or restart services
as an implicit follow-on to this source-only change.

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

## Later authorized development diagnosis — 2026-11-30

This section supersedes only the earlier statement that runtime availability
has never been checked. It does not turn the source-only scenario table above
into executed test coverage.

### Authorization and scope

The user explicitly authorized read-only diagnosis of the **development
preview**, then separately authorized diagnostic sign-in using the configured
inspection account and identified **IT-000003**. Sign-in/session audit writes
were disclosed before that second approval. Credentials, cookies, access
tokens, review tokens and personal order contents were not logged or saved.
The diagnostic session was signed out afterwards (HTTP 204).

No services or workflows were started, stopped or restarted by this diagnosis.
No migration, deployment, order approval, stock adjustment, stock deduction,
automated release suite or browser test was invoked. Release workflows and
application services were already running when their status was first read;
their pre-existing activity is not evidence produced by this diagnosis.

### Running release evidence

At approximately **09:47–09:49 UTC (15:17–15:19 Asia/Kolkata)**:

- `GET /api/v1/version` returned HTTP 200 through the direct API listener
  (`127.0.0.1:8080`), preview router (`127.0.0.1:80`) and public HTTPS
  development origin. All three returned the same frozen loaded identity:
  contract `evexia-preview-2026-10`, schema `0120_doctor_email_release`,
  backend source fingerprint
  `61026faf175b483782642770c66afc1485543585be56e76315653658b470164f`.
- An independent read-only calculation using the documented backend fingerprint
  inputs matched that loaded identity. The checkout observed during this
  comparison was `9a8a5dd1333126b9b85b6c49b39b19e3e5961a18`. The API reports
  a content fingerprint, **not** a loaded Git commit; these are distinct facts.
- The routed and public `/release-runtime.json` responses both matched the
  independently calculated frontend fingerprint
  `fe3384b09e0cda79609f83a1f95c5981f9e92e2447ff664c11da27cfb0fab34b`.
  Both also expected the same backend identity that the live API returned.
- The existing API process was PID 788, started at 09:46:01 UTC, using
  `app.main:app` with this checkout's backend app directory. Workflow output
  confirmed completed application startup and matched the batch-review route
  for the unauthenticated probes.

These observations establish the running content at the time of inspection,
not the content running when the earlier screenshot was taken. Other project
work can subsequently change the checkout.

### Routed response evidence

The unauthenticated probes were made at 09:47:48 UTC. Authenticated
order-specific probes began at **09:49:52 UTC**, through the public HTTPS
development origin using the normal login and authorization mechanisms.

| Request / condition | Observed response |
| --- | --- |
| Exact batch-review route, no credentials, through all three paths above | HTTP 401, `authentication_required`, “Authentication required” |
| Deliberately nonexistent API route, through all three paths above | HTTP 404, `not_found`, “Not Found” |
| Authorized search and detail for IT-000003 | HTTP 200; saved version 1, status `Confirmed` |
| IT-000003 batch review with `expected_version=1` | HTTP 200, `state: insufficient`; 6 required materials, 5 proposed allocations, 1 warning, 1 shortage; review token present but not retained |
| Same order with `expected_version=2` | HTTP 409, `order_stale`, “Order changed. Reopen the saved version before reviewing batches.” |
| Well-formed nonexistent order UUID with `expected_version=1`, signed in | HTTP 404, `imm_not_found`, “Order not found.” |

The successful review used business date `2026-11-30` and timezone
`Asia/Kolkata`. Allocation counts describe proposals only, not posted
consumption. No approval request was sent to test the shortage blocker.
No separate staff/MR permission-denial probe was made: the observed 401
establishes the authentication gate, not all role-specific 403 behavior.
Those permission branches were inspected in source only.

### Conclusion and any next action

**The batch-review endpoint is currently available for IT-000003.** Its current
review reports a real stock shortage rather than endpoint unavailability.
Generic router 404, missing-order 404, authentication failure and stale-version
409 are demonstrably different responses.

The reported earlier generic “Not Found” was **not reproduced**. An older API
or routing mismatch remains an unproven explanation for that earlier event;
neither is supported as a current fault by these observations. The earlier
request URL, time and response evidence would be needed to attribute its
historical cause. A current stock shortage must not be presented as the cause
of that earlier router error.

No activation or routing repair is justified by the current evidence.
If a new failure occurs, capture its exact request path, status, error code,
request ID and time without credentials or review tokens. Obtain separate
explicit approval before any service activation, restart, migration,
deployment, routing change or stock remediation. Keep the existing successful
review/token requirement, version checks and atomic stock safeguards intact.
