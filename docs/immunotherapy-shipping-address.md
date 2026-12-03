# Retained Immunotherapy shipping addresses

## Original-preview availability repair — PDF accepted, normal operation confirmed

The reported IT-000003 dialog was traced to the original preview database's
validated box/bottle-only kind constraints. A read-only catalog review confirmed
the exact original target and `0124_it_order_documents`: box/bottle capability
passed, while shipping capability failed. The exact order remained In process
with saved approval, verified order-owned prescriptions and valid saved
recipient/Invoice Details sender inputs. No prescription recovery is needed.

Two additional guards would have blocked this requested historical identity
after a constraint-only update: its special scope admitted only bottles, and
the predecessor's explicit recovery path did not admit shipping. The prepared
source repair adds shipping only for the exact previously reviewed UUID plus
IT-000003 number; protected actor/print/ownership, saved approval, existing
prescription copies, namespace, lease and publication checks remain unchanged.
It never starts a predecessor-wide worker sweep or copies prescriptions.

`scripts/enable-requested-it-shipping-address.sql` is a separate, narrowly
guarded transactional extension for that original target. It widens only the
two kind constraints, requires their exact validated predecessor definitions
and no active lease/write, and does not stamp Alembic, install staged ancestry,
insert queue work or modify saved orders or prior label records. A host operator
must also verify the complete catalog through `verified_kinds`, stop writers,
capture preservation evidence and review recovery coverage before applying it.

The user explicitly approved this activation, exact IT-000003 generation and
normal resumption after PDF confirmation. Existing private archive integrity,
recorded independent restoration and user-attested independent key custody
were reviewed. This was not a fresh backup/restoration, and the recorded archive
predates subsequent document revisions; private blob bytes are outside it.

With the normal API stopped, the guarded transaction committed successfully.
Shipping catalog verification passed afterward; all pre-existing document rows
and the exact order matched pre-activation hashes. Alembic stayed at
`0124_it_order_documents`. Activation and recovery-review metadata were retained
privately with matching authenticated readback and denied anonymous access.

The changed API was loaded in a ten-minute lifespan-disabled session. It did
not synchronize schema, activate a queue sweep or start unrelated workers.
That session expired before PDF confirmation was received and was closed;
the normal command was restored. The user subsequently confirmed that the
exact order's generated Shipping address PDF opens and its details are correct.
Follow-up read-only inspection confirmed a ready shipping state with an active
22,155-byte retained object and checksum. The original database identity matched.
Normal API operation was already running on port 8080 under the restored startup
command, so no additional restart was needed. The scanner answered PONG, and
existing service logs showed successful shipping-status and PDF responses.
PDF content acceptance is the user's observation, not an agent visual inspection.
The earlier temporary preservation hashes were not re-measured in this follow-up.
No regression/release checks, broader migration ancestry, prescription copying,
other-order generation or order reapproval were invoked.

## Authority and layout

The backend shipping renderer explicitly identifies the sole Settings design,
`evexia-shipping-address-reference-v1`, with retained renderer revision
`evexia-shipping-address-reference-v1:retained-v1`. It does not read browser
preferences, localStorage, sample values or the separate Bulk Print layout.

The reference sheet is 598.08 × 841.92 pt. The TO/FROM panel begins 3% from
the left and 1.5% from the top, at 61% sheet width. It has a separate horizontal
rule before CHECKED BY, checker CONTACT NO and SIGN. Text wraps at a fixed
readable 11 pt; measured content expands the panel vertically. Content that
cannot fit above the bottom margin, unsupported glyphs and control characters
block publication with a specific explanation rather than clipping, shrinking,
transliterating or silently omitting saved content.

TO uses only the order's saved `recipient` snapshot and its saved Patient/Doctor
selection, checked against the corresponding saved recipient ID. No current
Patient or Doctor directory lookup is used. Required evidence is the saved
recipient identity/name and structured line1, city, state, pincode and country.
Optional line2, landmark and recipient phone may be blank. FROM uses the saved
Invoice Details company name/address, as box labels do; customer care/email
are not required for this shipping design.

There is no authoritative saved shipping-check record in the current contract.
The three checking fields therefore remain blank. Approval, approver identity,
sample checking details and signatures are not shipping-check evidence.

## Trigger and replacement

- A new successful explicit approval into **In process** queues shipping work
  in the approval transaction alongside independent box/bottle work, when the
  additive capability and existing document/prescription scope are available.
  Required missing sender/recipient evidence retains a blocked queue state.
- Confirmed placement does not queue shipping. Replaying an old approval or
  editing an already-approved order without shipping work does not backfill it.
- Ordinary saves synchronize existing shipping work only. Relevant committed
  recipient/sender changes replace its fingerprint and encrypted revision.
  Invoice Details changes update existing shipping states, not a scan of orders.
- Rendering/storage runs in the existing worker after commit. Each attempt has
  an immutable revision/key, existing lease/backoff and kind-isolated state.
  Publication rechecks current saved inputs, revision, lease and cancellation;
  superseded or late writes enter the existing recoverable deletion lifecycle.
- Private storage is
  `orders/immunotherapy/<exact saved IT number>/shipping-address/<revision>.pdf`.
  No padding normalization, other-category relocation or historical file
  migration occurs. Existing box/bottle and legacy reads keep their namespaces.
- Explicit preparation/retry retains print permission, MR ownership, qualifying
  approval, existing document scope and verified order-owned prescriptions.
  It introduces no historical identity exemption and never copies historical
  prescriptions. Separately approved prerequisite recovery must finish first.
- Status reads, dialog opening, automatic display and downloads do not enqueue
  or render. Reads may invalidate obsolete output, preventing stale retrieval.

## Row action

The existing Shipping address action opens the shared retained-document dialog,
with automatic protected display when ready, a saved-PDF download, explicit
preparation/retry, status refresh and the existing storage-error rebuild path.
An uncertain mutation response requires an explicit fresh status read before
another mutation. Viewer/object URLs remain identity-bound and are revoked.
The current menu visibility, print grants, historical preparation restrictions,
MR ownership and focus-return references are preserved. Bulk Print and unrelated
document placeholders are unchanged. Settings samples and browser preferences
remain independent; Settings shipping-specific help now explains retained output.

## Schema and activation prerequisites

`0130_it_shipping_address` is an **unapplied, operator-only** additive revision
after the existing staged `0129_stellergo_templates`. It only extends the two
kind CHECK constraints. It seeds nothing and queues no historical work.
The explicit capability check verifies both known CHECK generations, validated
constraints, composite state primary key and independent active-object index.
Box-only and reviewed box/bottle schemas remain supported for their operations;
shipping reports a blocked/activation-required state without installing DDL.

The coordinated development contract and generated schema target remain
`0124_it_order_documents`. They were not advanced. The ordinary worker does not
sweep queues on that predecessor, even if separately extended for scoped labels.
Do not interpret source support for a capability as an activated shipping worker.

Before live availability, a separately authorized operator must review the exact
current database/schema and staged ancestry, choose an approved activation path,
refresh required migration/source-review evidence, and coordinate the compatible
schema, API, frontend and worker rollout. Do not blindly upgrade to this head:
its ancestry includes unrelated staged features, not authorized by this task.
The original source delivery supplied no scoped older-schema installer. The
separately prepared original-preview repair above must not be mistaken for an
already applied migration or general approval of the staged ancestry.
Saved Invoice Details, configured encryption keys and functioning private storage
must be available. Historical prescription recovery remains separately scoped.

The FastAPI declarations and OpenAPI source include the four shipping routes;
the existing guarded handwritten client uses the unchanged shared status
contract. No generated client is consumed for the new routes, and contract/client
generation was not executed during this source-only task.

## Original source-delivery evidence boundary

The original source delivery performed only source and diff inspection. No tests, regression/release
checks, builds, typechecks, browser/API probes, screenshots, completion-validation
commands, workflow/service starts or restarts, migrations, database changes,
queue processing, generated PDF output, deployment or operational activation
were performed. Runtime layout, persistence, concurrency and downloads are
**unverified**, not reported as passing.
