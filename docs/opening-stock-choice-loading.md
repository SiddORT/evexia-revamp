# Opening Stock choice loading — source correction and bounded diagnosis

## Established boundary

The Opening Stock form uses
`GET /api/v1/admin/opening-stock/references/items`, not a browser catalogue.
The server reads active, nondeleted Allergen and Product masters together under
the existing inventory transaction. Allergen labels include the saved
concentration; Product names are decrypted using the inventory product purpose.
The response retains typed item IDs, versions, units, server search and paging.

Both kinds of choices fail together if this transaction fails. In particular:

- Saved-role authorization may reject the request with 403.
- Inventory locking checks the coordinated quantity-precision boundary.
- The shared transaction validates encrypted-storage configuration; SQL/storage
  failures and PR crypto failures can both become `inventory_unavailable`.
- Product-name decryption may fail even when Allergen names are readable.
- Per-master and combined catalogue limits fail explicitly, not as partial lists.

The supplied screenshot's generic unavailable message cannot distinguish these
causes. It is not evidence of empty masters, a missing key, or corrupt records.
Source inspection did not establish a backend contract defect that would justify
changing this transaction, the stored data, or its safeguards.

## Narrow correction made

The shared selector previously rendered “No matches found” independently of a
failed reference read. Opening Stock now explicitly opts into distinct loading,
failed-loading and successful no-match messages. Existing selectors retain
their default presentation. Visible diagnostic guidance and Retry remain
outside informational help. A failed next page keeps loaded choices and retries
the same offset; search changes invalidate older requests before the debounce.
Selected values and the form draft are not cleared by these read states.
For an explicit search, a retained selection does not become a false search hit:
the closed control keeps its label, while the menu uses the returned references
and any matching pinned choice. Thus an unmatched query can still show the
successful no-match message without discarding the draft's chosen item.

Opening item-reference errors use the existing sanitized inventory error
formatter, retaining status, recognized error codes and safe request references.
The combined `opening_scope` limit is distinguished from a service outage.
Mutation handling, uncertain-save reconciliation, permissions and authoritative
master mapping were not changed.

The complete existing expiry guidance moved from its full-width paragraph to
the existing information disclosure beside each Expiry date label. Each row has
a stable, distinct disclosure ID and an always-present hidden description for
the date input. No expiry wording, validation or stock-eligibility rules changed.

## Observations and limits — 2026-12-04

Before diagnostic sign-in approval, two bounded read-only requests were made to
the already-running local API:
`GET /api/v1/version` reported schema `0124_it_order_documents`, and
`GET /api/v1/health/readiness` returned HTTP 200 with `status: ready`.
Existing local server logs reported the same schema and no applied startup
migrations. They contained no affected item-reference failure to diagnose.
These observations do not identify the screenshot's origin, prove Product-name
decryption, or verify authorized reference loading there.

The user then explicitly authorized diagnostic sign-in and bounded protected
reads, without business writes or service changes. Two short-lived diagnostic
sessions were established with the existing configured inspection account.
Saved-identity verification returned Super Admin. Both sessions were explicitly
signed out with HTTP 204 afterward. No credentials, tokens, catalogue names or
record IDs were printed or written to files.

The protected local reference endpoint returned HTTP 200, including the form's
actual `offset=0&limit=50` request. It returned all 10 eligible references:
10 Allergens and zero Products, with nonempty labels and unique typed item IDs.
Searching by one returned saved label succeeded with one result. The routed
development HTTPS origin also returned schema `0124_it_order_documents` and
HTTP 200 for the protected form reference request, with the same 10 references.
The routed request reference was
`57d45837-c095-4dc9-9149-d31f267df97a`.

**The reported outage was not reproduced on the current development service.**
The established source defect is the misleading empty-state presentation, not
an identified backend failure. No speculative backend repair, fallback catalogue,
corrupt-record skipping, secret change, migration, data repair, service restart
or deployment was performed. The original screenshot's precise runtime cause
remains unknown. In particular, no Product references were returned here, so
this observation does not prove Product-name decryption or that another target's
Product masters are empty. That path remains supported by the unchanged
authoritative source and was reviewed, not demonstrated with replacement data.

If the original origin still fails, its own sanitized error code/request
reference and matching server diagnostics are needed before any operational
correction. Healthy forked-development reads do not authorize data repair,
key replacement, migrations or service restarts on that origin.

Review used source, the final diff and the bounded requests above. No tests, regression suites,
release checks, builds, browser automation, preview captures, workflow starts or
service restarts were initiated. At entry, 21 release wrappers and three child
processes were already running and were stopped upon discovery; their earlier
execution is not claimed absent or passing. Application services were excluded
from that stop operation.

The selector and disclosure changes have not been browser-verified on the
affected signed-in page. No business records were saved for verification.
