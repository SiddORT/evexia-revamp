# Ordinary saved-order cancellation — source-only delivery

## Operational status

This is **unapplied, unactivated source**. No migrations, service starts/restarts,
startup/post-merge automation, preview/API/browser probes, tests, regression or
release checks, builds, typechecks, live cancellations, inventory postings or
deployment were performed for this work. Runtime behavior and migration SQL
remain unverified. Only narrow offline OpenAPI/client generation was executed.

`0127_order_cancellation` is a forward merge successor of
`0126_admin_inventory_pricing` and `0126_it_bottle_labels`, explicitly classified
**operator_only**, not automatic. It has not been applied. It declares:

- Cancelled status constraints for all four saved-order tables.
- Four explicit family cancellation grants without updating existing role arrays.
  The predecessor grant predicate is retained for old keys, including quoted SQL
  grant literals; only the four new cancellation keys are filtered out before
  evaluating that predicate.
- Immutable, encrypted actor-bound cancellation outcomes.
- Database guards rejecting updates/deletion of already-cancelled orders.
- A cancellation-origin Finished Floor registration timestamp independent of
  return/shipment dates. Existing return-origin units keep their original meaning.

The exact-head readiness declaration checks the new storage/terminal guards and
then inherits label, Finished Floor and earlier account readiness probes.
It does not apply the schema or activate anything. Current source requires this
forward schema before operational use; mixing the new models with the old
database is not a supported rollout.

Historic migration/encryption inventories are not rewritten. Cancellation outcome
ciphertext uses the directory key scope with the Immunotherapy service's
`cancellation_requests` AAD domain and request UUID. Preserve its decryption keys.
Existing maintenance operators must not be made to accept the new head by merely
changing their revision allowlists: they need separately reviewed coverage of
the new immutable outcome table and terminal-order guards before key retirement,
rotation or historical bulk maintenance. No such operator was run here.

## Contract and authorization

Families are `immunotherapy`, `kits`, `spt` and `lupin`. The protected routes are:

- `POST /api/v1/admin/order-cancellations/{family}/{id}/review`
- `POST /api/v1/admin/order-cancellations/{family}/{id}/cancel`
- `POST /api/v1/admin/order-cancellations/{family}/{id}/requests/{key}`

Review accepts `expected_version` and nullable `disposition` (`restore` or
`finished`, IT only). It returns identity/version, explicit blockers, exact
inventory effects and an actor/evidence-bound token. It is read-only: it does not
repair allocations, release bottles, change notifications or save a decision.
Commit adds `idempotencyKey` and `reviewToken`. Reconciliation submits the
**identical frozen body**, including its key.

Super Admin is allowed. Staff need the corresponding explicit
`immunotherapy.cancel`, `kits.cancel`, `spt.cancel` or `lupin.cancel` grant **and**
existing access to that order family. A cancel-only grant does not grant read
access. Existing Edit, Approve, approved-order editing or Settings grants do not
imply cancellation. MRs and Doctors are denied, including direct route calls.
No existing role is silently upgraded.

Only saved Confirmed/Saved/Approved/In process/Rejected orders are candidates.
Draft discard, rejection, Return and deletion remain different operations.
Current shipment/delivery/return status, retained shipment/lifecycle timestamps,
snapshot revision evidence and successful shipment audit evidence block
cancellation. A displayed status edit cannot erase those blockers.

## Financial clearance

Any recorded settlement allocation blocks, including an unverified allocation.
A zero net amount, legacy Paid flag or nominal balance does not clear it.
Settlement completeness and encrypted credit/reversal evidence must validate;
active credits and unreadable/incomplete dependencies block. Resolved credits
are accepted only through the existing authoritative history, which participates
in the review fingerprint. Cancellation never unallocates, refunds, writes off
or invents a payment/credit resolution process. Where there is no authorized
existing resolution, the order remains blocked.

Direct saved financial views retain original prices, totals and history. A
cancelled order's active outstanding projection becomes zero only with its
persisted cancellation-clearance evidence and no contrary payment/credit facts;
contradictions are errors, not silently zeroed amounts.

## IT physical disposition

The confirmation has **no default selection**. Approval is not treated as proof
of physical preparation.

**Restore inventory — not physically prepared**

- Validate the order's committed consumption, exact negative postings, original
  lots/locations, supported SUB attribution and current balances.
- Append one linked positive compensation per original negative posting.
  Increment the current balance; never replace it with a historical balance.
- Preserve original deductions, cost evidence, expiry, precision transitions and
  all existing stock usability rules. Restoring expired stock does not make it
  usable.
- Fail before terminal cancellation for contradictory prepared-bottle evidence,
  unrepresentable historical quantities, missing/ambiguous attribution, orphan
  compensation or balance overflow.

**Add to Finished Floor — physically prepared**

- Use the existing Finished Floor class, recipe matching, persistent SUB identity,
  original supplying portions, expiry cutoff and evidenced cost/unavailable-cost
  rules. Do not mint separate inventory or disassemble bottles.
- Register the explicitly confirmed prepared units with cancellation origin and
  registration time, without fabricated shipment or return dates.
- Retained preparation evidence, if present, must agree exactly. Existing
  physical identity collisions block instead of minting another bottle.

For either choice, previously reused finished units must still be owned by this
order/SUB at the exact post-consumption version. Release the same physical unit
back to available with a linked lifecycle event. Do not mint a replacement or
restore the raw ingredients originally used to make that unit. A subsequent
use, disposal, changed identity/version or conflicting attribution blocks.
Raw-restoration and prepared-registration plans are mutually exclusive.

A genuinely unprepared no-consumption/no-bottle order has an explicit
no-inventory-effect review and saved outcome. A prepared confirmation without
supplying/physical evidence blocks instead of silently cancelling without its
promised Finished Floor movement. Kits, SPT and Lupin have no stock restoration in their
current no-consumption workflows. Permanent Free KIT classification/usage rows
are not removed and allowances are not refunded.

## Atomicity, notifications and recovery

Use existing policy and shared financial locks before configuration/fresh
identity, actor-bound request key, saved order, notification-delivery rows and
inventory planning/movement. Approval, edits, shipment, payments/credits and
finished reuse/disposal retain their shared domain boundaries. Commit repeats
authorization, version, shipment, finance and physical review; a changed impact
requires a new review. Cancellation state, version/updater, inventory postings
or physical events, audit, notification suppression and immutable exact request
outcome commit in one transaction. Nested failure cannot leave partial stock.

Same-key retries return the original actor-bound terminal result, never repeat
stock movement. A different body/actor/order cannot reuse the key. Reconciliation
of a missing request durably closes that key as absent under the same locks,
preventing a delayed original from committing afterward.

The browser retains only frozen operation metadata in an owner-scoped journal
and serializes submissions with Web Locks. A lost response/storage problem
blocks replacement keys and disposition changes; recovery checks the same
request. An unreadable journal fails explicitly rather than being discarded.
Closing/Escape before submission changes nothing. Approval/edit controls are
locked while cancellation is unresolved; unrelated drafts are not reset.

Pending/leased order notification deliveries become blocked atomically. The
worker checks the current order under the same financial boundary before a new
provider handoff. An already-sending handoff blocks cancellation until its
in-flight outcome is resolved. Prior sent/unknown outcomes remain evidence and
are neither recalled nor automatically resent. A cancelled source cannot replay
pending delivery. Existing saved attachments and historical documents remain
private and are not deleted by cancellation.

## Projections and freshness

Saved order lists/details/exports keep Cancelled orders and their identifiers;
status filters include Cancelled. Authorized owners see actor/time and IT choice,
without receiving a cancellation grant. Terminal service guards and the forward
database guard prevent edits/import/approval/shipment from reopening the order.

Shared active reporting excludes only Cancelled rows before calculating
MR/Admin/Zone sales, achievement/targets, Business Parking, Due, aging and
Doctor summaries. Existing ownership/date/formula rules and unrelated orders
remain unchanged; credits are not subtracted a second time. New settlement and
credit candidate eligibility excludes Cancelled. Historical order, payment,
audit and immutable consumption evidence is retained, not globally reset.
The stock ledger labels linked compensation as cancellation restoration rather
than pretending the original deduction disappeared.

Successful cancellation announces the existing saved-order freshness event and
cross-tab channel. Order lists, shipments, dashboards/reports, stock and Finished
Floor refresh through their existing mechanisms; the current saved detail is
reloaded explicitly. Mounted editor drafts are not overwritten by a background
refresh.

## Verification limit

Source inspection covered the new contract/grants, terminal paths, financial
blockers, shared lock ordering, linked stock effects, reused-unit identities,
notification suppression, active report predicates and frozen retry handling.
That is **not runtime evidence**. Concurrency, database constraints/migrations,
browser focus/storage behavior, authorization and financial/inventory/reporting
results still need separately authorized isolated verification before any
operational use. No real order or stock was changed.
