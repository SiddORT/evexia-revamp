# Configured Immunotherapy material pricing and consumption

## Order-specific effective values (source-only delivery)

The current order path treats combination MRP and category/dosage/count/rank
Extract & Dilution as defaults. Authorized creators/editors, including the
owning MR, can save one effective total SUB MRP and independent child Extract
and Dilution ml. Explicit `"0"`/`"0.00"` survives serialization; missing/null
is not zero. Money retains two-place exactness and clinical quantities retain
the existing half-up hundredth normalization.

Ready new entries load missing defaults once per clinical selection after the
required people, results and verified prescription are available. **Load missing
standard defaults** retries explicitly. Neither operation replaces entered
values. The final financial confirmation shows every effective header amount
and child quantity. Returning to the editor does not place an order.

Ordinary saved edits retain configured tariff/clinical assignment evidence.
Effective evidence is marked `effectivePolicy: order_values_v1` inside the
existing encrypted snapshot. `amount`, `basis`, `components`, and `totalMinor`
describe effective order values, not a claim that an override is a tariff.
`standardAmount`, `tariff`, `mrpSource`, and `quantitySources` distinguish
configured evidence from manual entry. Earlier evidence is retained separately
as `sourceEvidence`/`previousQuote`; encrypted `orderValueHistory` records
server-issued actor, time and before/after values only during a committed save.
Clients cannot submit those provenance fields through the strict write schema.

Same-clinical-basis MRP/quantity edits rebuild evidence from the saved snapshot
without consulting current defaults. A composition/dosage change resolves
missing defaults but retains complete supplied effective values. An explicit
**Replace this order’s MRP and quantities with current standards** selection
replaces both only after showing the proposed values in financial confirmation.
No operation writes Pricing Rules or Extract & Dilution Settings.

Complete manual values are valid when no applicable active tariff/quantity
default exists. The real bound Dilution material is still required. Missing
values, unreadable encrypted configuration, schema/storage failures, inactive
materials and invalid grouping still fail explicitly; no zero or successful
quote is fabricated. Price precedence for default selection is unchanged.

Financial confirmation binds effective evidence and current eligibility.
Import review resolves the same effective quote and binds it and financial
evidence into the reviewed import token before atomic commit. MR transfer
serialization retains effective values; older omitted fields retain the saved
occurrence values. Retry bodies remain immutable, versions/ownership and
attachment checks remain mandatory. Approved/closed orders remain locked.

Approval validates effective saved totals/components rather than requiring
equality to the original tariff. Existing atomic consumption posts saved Extract
and the sum of saved child Dilution, using the existing order-linked duplicate
guard and usable allocated-stock rules. Historical reads cause no adoption,
repricing or stock posting. Explicit historical adoption retains original
groups/pricing and exact server-issued SUB identities.

**Verification limit:** reviewed source and diffs only across initialization,
blank/zero serialization, manual and reset quotes, MR/staff edits, imports,
draft restoration, immutable retries, financial confirmation, approval and
stock evidence. No tests, type checks, release/regression checks, workflow
starts/restarts, migrations, deployment, browser or runtime verification were
performed. End-to-end persistence and stock postings remain runtime-unverified.

> New governed placements now use
> [dated category/count Total Suborder MRP](category-count-pricing.md), not
> `configured_material_ml_v1`. The per-ml monetary formula and separate material
> pricing prerequisite described below apply only to retained legacy-policy
> orders. The new policy still requires the real bound Dilution inventory
> material, explicit per-allergen quantities and these approval/stock safeguards.
> New tariffs add no Extract or Dilution charge. Migration and runtime behavior
> remain unapplied/unverified under the source-only restriction.

## Authorized scope

New MR category/Mix Immunotherapy placements (including final submission of a
creator-private incomplete draft) use `configured_material_ml_v1`. Historical and
unrestricted Admin orders retain their prior pricing/approval path and receive
no retrospective consumption. Other order types, clinical defaults, dosage
suggestions, prescriptions, settlements, notifications and the separate in-house
concentrate dilution workflow are not extended.

## Prerequisites and explicit setup

Forward schema `0089_it_material_pricing` adds an empty singleton binding to a
real Allergen master UUID. It seeds no master, category, storage location,
rate, cutoff, formulation or stock. Apply through the existing automatic
migration lifecycle only when that lifecycle is separately run; this task has
not executed it.

Protected Super Admin opens Allergen Master → Add product and explicitly checks
the dummy Dilution setup option. Supply the actual name, active category and
storage reference, required master description and GST. Use Active, Mix and
blank selling price for this setup. Dilution always uses Mix; the form selects
and locks it for setup and explicit edits of the UUID-bound material. An optional
low-stock alert in ml accepts the ordinary exact nonnegative quantity (up to
12 integer and 6 fractional digits, without rounding), including zero. Blank
disables alerts; zero alerts at zero usable stock, and an entered threshold
uses the ordinary inventory at-or-below low-stock reporting. Required unknowns
stay blank until supplied. The description is not an inferred clinical
concentration. A similarly named record causes a conflict; setup never adopts
or overwrites it. Unchanged actor/request retries return the same bound identity.
The binding cannot be silently reassigned or replaced by rerunning setup.
Original unchanged committed setup retries are recognized before the new Mix
policy, including older No Mix requests. Replays and reads never backfill Mix,
thresholds or request digests; a subsequent explicit material edit must save Mix.

The list identifies the bound material as inventory/pricing only even after a
rename. Clinical reference lists and submitted clinical references exclude its
UUID; it is never an extra child, skin-test rank, bottle, dosage or prescription
entry, regardless of its Mix flag. Mix is catalogue metadata, not authorization
for a stock-mixing operation. Normal protected master/inventory management remains available.

Save a Pricing Rule explicitly targeting that material in its actual category,
and rules for every clinical allergen. Enter both cutoff branches, including
explicit zero if intended. Separately configure actual ml pairs for each
category/dosage/actual bottle membership/rank in Extract & Dilution settings.
No missing combination falls back to a larger bottle's values or a legacy table.

## Quote, confirmation and write

Preview resolves the same grouping and ranked assignments as placement, but
allocates no IT/SUB/batch numbers and persists no clinical assignments. Each
child's Extract ml is multiplied by its allergen's applicable INR/ml. Within
each actual SUB, child Dilution ml is summed and charged once against the
separate Dilution material rate. Volumes are not multiplied by bottle count.
Each Extract component and each SUB's Dilution component is rounded exact
decimal half-up to two places; rounded components sum to the SUB MRP and total.

Saved order date strictly before cutoff selects `before`; equality/later selects
`onOrAfter`. Snapshot evidence includes material/category UUIDs and labels,
rule UUID/version, cutoff/branch/rate, quantities, ranked assignment provenance,
components and header/order amounts. Future rule/settings changes do not reprice
saved orders. A changed saved composition, quantity or MRP cannot silently keep
the old snapshot: explicitly select Refresh configured quote and review/save
the new quote. Unsupported historical orders cannot adopt this path implicitly.

The existing themed confirmation shows selected-Doctor pending amount,
configured MR Doctor Days Limit, oldest relevant unpaid-order saved date/age,
MR unpaid balance, proposed amount, resulting exposure and MR Payment Limit.
Unavailable evidence is not presented as zero; a days setting alone is not
overdue-payment evidence. Positive MR payment limit requires exposure **<** the
limit for this supported IT policy. Positive MR Doctor Days Limit blocks only
selected-Doctor unpaid orders older than the allowance, from saved order date.
Each zero independently disables its restriction. No Doctor Master limit is
added; other order types keep their prior equality policy.

Confirmation binds actor, relationships, composition, effective date, actual ml,
quote and financial result. Final submission recalculates under the same ordered
policy/financial/configuration locks; drift requires fresh review. It does not
silently submit a new price. Replays of the original committed request precede
fresh evaluation. Both direct and saved-draft submission retain the exact
confirmed payload through uncertain retries. Terminal rejection remains durable;
absence is not reported as proof of cancellation. Entry/uploads remain available.

Initial submission awaits normal explicit Admin review. Stock advice is advisory
at submission; no reservation or deduction is made. Incomplete drafts need no
complete quantities/prices and allocate no order numbers or notifications.

## Approval and historical evidence

Explicit approval of a supported pending order validates its saved evidence and
consumes saved Extract and Dilution quantities in the same order transaction.
Only allocated balances at active saved locations with usable expiry evidence
qualify. FEFO allocation uses stable lot/location ties. Expired, expiry-today
(Kolkata), unknown-expiry, Unallocated and reserve quantities are excluded.
Insufficiency names each material and required/available ml, rolls back the whole
approval and leaves the order awaiting review; no negative or partial posting.

Every posting has durable `it-approval:<order UUID>` identity and actor/time.
The encrypted order snapshot retains transition version and immutable material,
lot, location, batch/expiry, quantity and before/after allocation evidence.
Stock history exposes the source and negative postings. Receipt corrections
cannot change a consumed lot's product/batch/expiry identity.
The order lock, existing inventory lock, version checks, posting source and
idempotent replay protect concurrent/retried approval. Refreshes, shipment
transitions and returns do not reconsume/restock; rejection never consumes.
Existing In process orders are not deducted retrospectively.

Admin review/detail surfaces show saved price components and lot allocations.
MR sees only its saved financial and consumption summaries, not general
inventory/configuration access or location/lot allocations.

## Delivery limitation

This Dilution setup correction used source/diff inspection only. No tests, regression or
release checks, builds, typechecks, validation/completion command wrappers,
runtime/browser probes, service restarts, migrations, production activation,
emails or live order/stock/rate demonstrations were run. Runtime behavior and
migration execution remain unverified.
