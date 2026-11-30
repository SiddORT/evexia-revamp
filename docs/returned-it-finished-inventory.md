# Returned IT finished inventory — prepared source only

## Delivery boundary

This is source/diff-only preparation, not activation or verified runtime behavior.
No tests, builds, typechecks, regression/release/completion-validation wrappers,
runtime/API/browser probes, previews, workflow starts/restarts, migrations,
deployment, startup or post-merge automation were executed for this work.
Only the scoped offline FastAPI contract export, direct Orval staging, targeted
generated-declaration merge and generated-source formatting were used.

The forward `0122_it_finished_inventory` and DDL-free
`0123_finished_staged_merge` are prepared, not applied. The source declaration
and inherited readiness probes include this capability; they are not evidence
that a database has it. Existing fresh-install catalogue evidence is not
fabricated or relabelled for this successor. Do not start services, run release
commands or activate migrations merely to inspect this delivery.

## What is a bottle?

For supported saved suborder-MRP IT recipes, one persistent SUB header represents
one prepared composition/volume. Different SUBs remain different physical units
even when their formulations are equal. Legacy occurrence/bottle ambiguity does
not establish a physical finished unit.

Approval and its requirements alone never create returned stock. A prospective
committed shipment snapshots preparation evidence from the approved exact
suborder portions, independently reconciled against the existing actual
order-linked inventory postings. Actual batch/location identities, saved
descriptions, Extract/Dilution composition, component expiry and approval-time
actual-cost evidence are retained. A committed return of that shipment then
registers each evidenced bottle once, under the existing shipment request key,
locked order version and common inventory transaction lock.

Missing formulation, concentration, persistent identity, exact supplying portions
or readable source expiry produces an explicit unavailable return entry instead.
Historical Returned orders without registration are visible as read-only
reconciliation entries. Loading either directory never backfills or repairs
stock. Missing/partial cost is not a reason to invent a cost: it remains explicitly
unavailable/incomplete, separately from known zero. If actual supplying batch
concentration contradicts the saved formulation, it cannot become usable
finished stock.

The new class does not create raw lots, reserve stock, positive inventory
postings, credits or reversals of original consumption. The source order,
original costs and raw deductions remain unchanged.

## Exact matching and ownership

The matching read uses the same reference authorization, MR ownership,
saved-recipe retention and authoritative quote resolution as IT entry, but does
not require a prescription merely to display advice. Real submission still
requires its verified prescription. It authorizes Add/Edit for the actual
current order and never grants MR/Doctor or unrelated staff inventory-directory
access.

Canonical formulation identity includes:

- Every saved material/allergen UUID, component kind, exact effective quantity
  and `ml` unit, and evidenced concentration.
- Per-allergen Extract and Dilution pairs and complete dilution-material
  composition.
- Complete resulting volume, derived from the saved component ml.

Unknown or contradictory evidence fails closed. Sorting is canonical; item
ordering, source SUB numbers, display descriptions, current prices and MRP do
not turn a true formula match into a different formula. Conversely, extra,
missing, differently sized or differently concentrated components never match.
The encrypted original is compared as well as its keyed equality index.

MR/Admin entry receives only an opaque unit identity, return timestamp and
eligibility cutoff. No source order/customer/Doctor/MR, attachment, cost or
source-order snapshot is returned. Match results and unit directories are
server-paged; overlarge encrypted reconciliation/disposal/history scopes fail
explicitly rather than returning partial totals.

Suggestions are immediate advice, not a reservation or clinical certification.
They do not certify sterility, storage integrity, clinical interchangeability,
or a medically established finished-product shelf life. `Prepare new` is the
default. A positive explicit selection is bound to the entire effective recipe;
changed entry invalidates draft choices with a notice. Saved choices remain
pending, not actual use.

## Approval, competition and return cycles

The existing approval planner revalidates each selected unit, recipe, saved
order version, unit version and current Kolkata date under the same inventory
lock as raw deductions and disposal. The displayed review/fingerprint includes
the exact proposed finished uses. Another order winning a selected unit, a
disposal or expiry blocks approval and requires a fresh explicit choice; there
is no automatic substitution with another bottle or with preparation.

Reused SUBs are excluded from the existing raw requirement stream before
allocation. Shared materials, including Dilution, are allocated only to newly
prepared SUBs. The original longer-life preference, FEFO ordering and usable
shorter-life fallback remain unchanged for that stream. Finished-only orders
do not require raw receipt completeness or raw availability for reused portions.
Financial eligibility, MRP, taxes and prescriptions remain independent.

Actual use changes the unit to Used and appends actor/time and exact destination
order/SUB references. Only committed reuse evidence reduces actual-consumption
report requirements. Pending selections never do. The original Consumption
report continues to report raw committed portions, not reuse as another
ingredient deduction.

If the destination shipment returns, the same physical unit becomes available
again through another linked lifecycle event. Original contents, expiry and
cost are not regenerated. Source/destination references and all return/use/
disposal events remain readable on Finished Floor; there is no second independent
unit or second original cost.

## Cutoff, loss and shared Disposal

Software eligibility ends at 00:00 Asia/Kolkata on the earliest actual supplying
allergen-material batch expiry, further restricted by any saved explicit earlier
finished-product expiry. Current stock or catalogue data never supplies a
missing historical date.

Unused expired units contribute to pending loss once at evidenced actual
component purchase/manufacturing cost. Selling price, MRP and current catalogue
rates are never substituted. Partial values remain evidence but are not
presented as a complete cost. Known zero is preserved. An explicit reviewed
Push to Disposal changes the unit to pending disposal; a later explicit flush
records completed physical disposal in **the existing**
`inventory_expiry_disposals` ledger. The valuation is immutable; pending and
disposed sets are disjoint, so pushing/flushing does not add the loss twice.
Used units cannot be pushed or flushed.

Inventory → Disposal is the one shared page for All / Allergens / Finished
products with pending and history tabs. It reuses the existing expiry cost
presentation, review confirmations, immutable disposal records and owner-bound
durable request journal/cancellation reconciliation. Finished Floor is a
separate physical-unit directory, not a duplicate disposal ledger.

The old `/admin/inventory/expired` URL is a compatible alias to that same shared
page, initially filtered to Allergens; `?view=history` is retained. Stock Status
now links directly to the shared Allergens filter, preserving its owner-bound
list return context. Existing `/api/v1/admin/inventory/expiry` routes remain.

Stock Status → Expiring soon keeps its Today / tomorrow-through-day-15 window,
plus an optional six-calendar-month warning filter. Disposal includes remaining
raw allergen batch/location stock expiring on or before the six-month cutoff,
including the cutoff day with month-end clamping in Kolkata. Unexpired rows are
explicit warnings, not quarantine, deduction or loss. They remain eligible for
the existing IT fallback until expiry or explicit flush.

The distinct early-flush review/commit command accepts only a known, still
usable expiry within that window. It reviews the exact current batch/location
balance, actual cost and reason and requires destructive confirmation. It posts
the existing raw disposal deduction/loss atomically. Ordinary expired-only
disposal checks are not weakened. Changed balance, cost, cutoff/date or evidence
requires review again. The daily expiry email worker still reads only Today and
next15 raw rows; no schedule, recipient or replay behavior changed.

## Protection and unverified behavior

Unit originals, return reconciliation, lifecycle and retry contents use the
existing inventory encryption conventions. Retain historical PR decryption
keys: immutable original contents and historical formula-index keys require
them. Source identifiers, dates, state and keyed equality leakage are operational
metadata, not plaintext clinical/customer records. Unit originals cannot be
rewritten; lifecycle/return history is append-only with immutable guards.

The source inspection covered repeated/lost-response returns, separate
identical bottles, shared Dilution, mixed reuse/new and finished-only planning,
competing approval/disposal, cutoff changes, missing source/cost evidence,
cross-account projections and cancellation of unknown request outcomes.
Persistence, migration execution, runtime authorization/concurrency, browser
interactions, layout and accessibility remain unverified.
