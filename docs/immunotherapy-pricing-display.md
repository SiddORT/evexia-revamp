# Admin IT pricing — saved manual evidence and separate GST estimate

## Saved financial evidence

The existing authorized Admin pricing editor now offers five explicit INR inputs:
taxable amount, pre-discount order amount, GST amount, discount amount and final
payable. Unknown values remain blank; a complete confirmed entry is optional,
but partial entries cannot be saved. Explicit zero GST/discount is valid.
Pre-discount + GST − discount and final payable must equal the existing order
payable. These fields never change SUB MRPs or silently add tax to a balance.
The five amounts are saved server-side in the encrypted order, with server
actor/time provenance, and shown after reopening the order. Unrelated edits
retain evidence; invalidating price changes require explicit reconciliation.
Only existing authorized Admin edits may supply evidence; imports and MR writes
cannot introduce or clear it. Existing closed-order locks remain unchanged.
See `order-financial-reporting.md` for shared reporting formulas.

## Current-policy illustration

The existing saved Admin Immunotherapy editor's Pricing card retains an estimate.
Suborder rows retain their existing basis-specific meaning. They are followed
by order payable, explicitly estimated GST and an illustrative amount plus GST.
The estimate never fills the manual fields or becomes authoritative on save.
MR entry and invoices are unchanged.

Order amount uses the editor's existing subtotal without replacement:
saved legacy-bottle totals remain authoritative; suborder MRP and historical
allergen-rate bases retain their existing editor computations. Missing prices
remain “Awaiting pricing”, not zero.

The existing shared GST Settings read validates the full schedule, current
rate and server business date. Only a confirmed policy supplies a rate.
For nonnegative subtotal paise `S` and rate in hundredths of a percentage `R`,
the illustrative GST in paise is `(S * R + 5000) / 10000`, using BigInt integer
division. This rounds half-up exactly once on the whole subtotal. The inclusive
estimate adds that rounded GST to the same subtotal; no per-SUB tax is summed.
Explicit zero subtotal and zero rate are valid. Missing prices, loading,
unavailable/invalid responses and unconfirmed policy do not yield numeric
tax-inclusive estimates.

The read remains bound to authenticated owner, session epoch and explicit retry;
obsolete responses cannot supply policy. Estimates recalculate during rendering
from the current editor subtotal and are marked draft when the editor is dirty.
The note identifies the rate's server business date in Asia/Kolkata and explains
that these are display-only estimates, not saved/applied tax or additions to
the saved payable balance.

No **estimated** GST values enter editor state, save bodies, approval bodies or pricing rules.
GST read failure does not participate in editing, saving or approval guards.
Accounts, collections, credit limits, tax snapshots and invoice amounts remain
unchanged. Batch-review endpoint guidance is documented separately in
`immunotherapy-batch-approval.md`.

## Repair verification limits

Disposable, in-memory manual examples exercised the encrypted snapshot
seal/reopen path, a nonzero breakdown (Total 90 / Gross 100 / achievement 90),
explicit zero GST/discount (100 / 100 / 100), omitted legacy evidence and
preservation on unrelated edits. MR writes, stale payable reconciliation,
null erasure, partial inputs, forged provenance and import-supplied evidence
were rejected in those examples. No real order or database was changed.
The public portal landing page rendered without browser errors; this does not
verify the protected pricing editor or reporting cards.

No regression/release suites, builds, typechecks, completion-validation
commands, workflow starts/restarts, migrations or deployments were run.
Offline contract generation was performed without its chained check wrapper.
An authenticated database save/reopen and selected-period card checks remain
unverified: no disposable authorized browser session was used, and the API
was not restarted because its startup automatically synchronizes the database.
