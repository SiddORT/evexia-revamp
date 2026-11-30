# Saved Admin IT pricing — display-only GST estimate

Only the existing saved Admin Immunotherapy editor's Pricing card changes.
Suborder rows retain their existing basis-specific meaning. They are followed
by Order amount, GST (%), GST amount and Total order amount including GST.
New-order entry, MR screens, saved summaries and invoices are unchanged.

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

No GST values enter editor state, save bodies, approval bodies or pricing rules.
GST read failure does not participate in editing, saving or approval guards.
Accounts, collections, credit limits, tax snapshots and invoice amounts remain
unchanged. Batch-review endpoint guidance is documented separately in
`immunotherapy-batch-approval.md`.

## Source-only inspection

Reviewed exact integer arithmetic, explicit zero versus missing values, policy
loading/error/confirmation branches, owner/epoch response invalidation, draft
recalculation, existing historical subtotal selection and unchanged mutation
construction by source/diff inspection only. No tests, builds, typechecks,
regression/release checks, browser/API/runtime probes, screenshots, workflows,
service starts/restarts, migrations, deployments, startup/post-merge or
completion-validation automation were run. Runtime calculations, appearance,
accessibility and endpoint availability remain unverified.
