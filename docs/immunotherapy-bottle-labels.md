# Updated retained Immunotherapy bottle labels

## Vertical VIAL 1–3 stacking — accepted original-preview output

The user requested that all three vial labels appear one below another instead
of the former two-column/L-shaped group. Each SUB now stacks VIAL 1, VIAL 2 and
VIAL 3 vertically in that order. The original red, green and purple vector panels
are individually cropped and translated without resizing. Their text alignment,
saved allergens, exact extract quantity and blank unsupported dates are retained.

Complete vertical groups remain together with six-point group separation.
Five groups fit per reference-size sheet; IT-000003's nine labels still fit on
one page. Fictional offline PDFs were manually inspected for the three-group
sheet and five-group capacity with overflow to a second page.

The renderer revision changed, requiring an explicit rebuild rather than silently
overwriting saved output. The user approved the bounded API-only reload, their
signed-in IT-000003 rebuild and normal resumption after PDF confirmation.

The temporary session ran with schema synchronization and background workers
disabled, and was closed at its deadline before confirmation was received.
The user subsequently confirmed **Vertical layout is correct** against the
vertical ordering, nine-label/one-page and unchanged-content checklist. Read-only
metadata showed ready active bottle output, unchanged exact-order and box-record
hashes, and the same schema. Acceptance/revision/checksum/size evidence was
retained privately without downloading the private PDF for agent inspection.

Normal startup then resumed under the existing explicit approval. The API
reported application startup complete on port 8080, and the upload scanner
responded PONG. No regression/release checks, other-order generation or box
rebuilds were invoked. Configured normal synchronization/workers resumed only
with that normal startup, not during the temporary session.

## Compact sheet packing — accepted original-preview output

The user requested that bottle labels share a page wherever space permits,
instead of allocating one sheet per saved SUB. The renderer now packs complete
three-vial groups at their original physical size, with six-point separation,
and starts a new page only when the next group cannot fit. The existing sheet
held eight complete L-shaped groups. IT-000003's three groups therefore fit on one sheet.
Allergen text, exact extract meaning, VIAL colours, order/batch fields and blank
unsupported dates are unchanged. No group is split and no filler labels appear.

The renderer revision was advanced so obsolete output is not silently described
as the new layout. Fictional offline PDF previews were manually inspected for
the nine-label sheet and full-sheet overflow.

The user then approved a ten-minute API-only reload and explicit IT-000003
rebuild. The normal launcher/scanner were stopped, the updated API was served
with lifespan disabled and a hard timeout, and the user rebuilt through their
signed-in action. The user confirmed **Nine labels on one page**. A read-only
follow-up found a ready, active bottle object; exact-order and box-record hashes
matched their pre-rebuild baselines, with no schema change. Revision/checksum/
size and user acceptance metadata were retained privately.

The temporary API was stopped, its normal command restored without starting it,
and the closure timer cancelled. The user then separately approved normal API
startup. The normal command completed application startup on port 8080, and the
upload scanner responded PONG. Normal operation has resumed.

No regression/release checks, migration runner, unrelated workers or other-order
generation were invoked during the bounded layout session. The subsequent
separately approved normal startup includes its configured schema synchronization,
scanner and background workers; no release workflow was running when inspected.

## Original-preview activation and acceptance — 2026-12-03

Following explicit original-target recovery and bounded execution approvals,
the bottle-kind extension was committed without changing Alembic history.
The exact IT-000003 now has a ready private bottle object. The user confirmed
that its generated PDF matches the three-sheet/nine-label saved-input checklist
and that the existing box PDF opens. Before/after hashes confirmed existing
box records and the saved order were preserved.

The temporary lifespan-disabled API was stopped and its normal command restored
without starting it. After the user separately approved normal startup, the
normal API resumed successfully and the scanner responded. No automated checks
or broader migration path were run for the bounded activation.
See `docs/it-000003-bottle-activation-session.md` for the operation, user-observed
acceptance, private evidence boundary and closure. Earlier source-only and
blocked-acceptance statements below describe historical stages, not this outcome.

## Bottle generation button: source-only discoverability update

The Bottle labels modal now always exposes **Generate bottle labels** while
no ready saved PDF is reported, including initial loading, unavailable status,
failed reads and blocked prerequisites. Both existing `prepare` and `retry`
actions use this label and show **Generating…** only while a request is awaiting
its response. A pending status by itself is not called active generation.

The button is enabled only when authenticated status explicitly supplies
`preparationAction: prepare` or `retry`, Print / PDF access is present, and the
existing protected administrator / owning MR gate for `prepare` permits it.
Schema support, eligibility, approval and prescription messages from the server
remain visible; disabled-button explanations are linked accessibly to the
control. Neither an order number nor message wording grants write permission.
No new permission, endpoint or historical eligibility has been introduced.
Before bottle status offers an action, it also checks the existing prescription
and bottle-input validators and withholds the action with their specific message
when a prerequisite is missing. This does not authorize a write or enqueue work.

Clicks reuse the existing per-order, bottle-only authenticated request helper.
The synchronous in-flight lock, identity guards and stale-read protections
remain in place. After a failed write response, generation stays disabled and
passive polling stops until the user explicitly chooses **Refresh status**.
Only a successful fresh status response can offer another permitted action;
no mutation is automatically resent. Ready output retains **Open saved PDF**,
including its existing protected download and storage-error rebuild handling.
Refresh and Close remain available; opening or refreshing does not generate.
Box-label behavior is unchanged.

This update was inspected in source/diff only. No tests, builds, typechecks,
regression/release checks, completion-validation commands, runtime/API/browser
probes, screenshots, workflow starts, service restarts, startup migrations,
database activation, historical backfill or PDF generation were performed.
Runtime behavior and actual PDF output were not verified.

**The button does not resolve the outstanding schema activation blocker or
prove a bottle PDF was generated.** IT-000003 remains subject to the separate
activation/recovery approval below and in the approval handoff document.

## Requested IT-000003 preparation: blocked before activation

The user requested main-workspace approval rather than activation from this
execution workspace. The approval request and required evidence are recorded
in `docs/it-000003-bottle-activation-approval.md`; execution is not yet approved.
The user subsequently approved **Hand off source only**. This completes only
source preparation; live recovery approval, activation, PDF generation and
authenticated PDF acceptance remain explicitly deferred, not successfully
completed. Source was inspected without running validation commands.

Narrow read-only inspection on 2026-12-01 established:

- The available development database reports exactly `0124_it_order_documents`.
  Neither document table has a `kind` column; the state primary key is
  `order_id` only. This is actual box-only storage, not an active bottle service.
- The reviewed UUID `60aef5ec-04b1-46c7-a724-5f926e47eeaf` has the exact saved
  number `IT-000003`, saved approval and status **In process**. Its saved
  prescription copies are verified, clean, finalized and order-owned.
- Saved SUBs `IT-000003A`, `IT-000003B`, `IT-000003C` contain respectively
  3, 1, 1 allergens; each exact saved extract sum is **6.50 ml**. The existing
  bottle-input validator found no missing authoritative inputs. These are
  source-input findings, not evidence of a generated PDF.
- The existing retained box PDF was read privately and its 199456 bytes
  matched its retained checksum. It was not replaced or regenerated.
- Startup logs show the already running API used the ordinary launcher,
  performed automatic schema synchronization with `applied: []`, and started
  application lifespan services. That process has **not** been restarted to
  load this task's changes. No bottle attempt, bottle storage write or
  authenticated bottle-PDF retrieval has been performed.

Release workflows were already running at initial process inspection. They
were stopped as soon as identified. Logs show that some checks executed before
they were stopped; this work cannot claim that no checks ran in the workspace.
No tests, builds, typechecks, release/completion wrappers, automatic migrations,
workflow starts or screenshots were deliberately invoked for verification.

### Prepared source, not authorization or completed generation

`scripts/enable-requested-it-bottle-labels.sql` contains only the kind extension
for the exact box-only predecessor. It adds independent `(order_id, kind)`
state and active-object uniqueness, retains existing box rows by default and
does not stamp Alembic, insert jobs, touch business facts or traverse staged
migration ancestry. It aborts on an unexpected revision, partial extension,
wrong exact order identity, outstanding lease or unresolved write intent.

**Do not execute it from a task fork using copied database binding metadata.**
Before activation, an operator must independently confirm the original
workspace/preview, server route, database, cluster and database OID against
the reviewed target; obtain approval for this exact DDL path; and supply a
verified private backup/restoration and key-recovery handoff covering that
target. Existing target names, configured keys and an old recovery manifest
are not new approval. These prerequisites were not supplied or established
for this execution workspace. No schema activation has been performed.

Once independently authorized, the main-workspace operator must:

1. Stop the ordinary API/worker before DDL. Its older worker would interpret
   the new columns as permission to drain the whole queue. Do not start any
   aggregate workflow, ordinary launcher, schema sync or notification worker.
2. Apply only the reviewed transactional SQL using the approved operator
   connection/recovery procedure. If its outcome is unknown, inspect the
   catalog first; do not rerun it or manually stamp Alembic.
3. Load the changed source through a separately approved, bounded service-only
   `uvicorn app.main:app --lifespan off` session using existing routing, auth,
   settings and storage. Stopping the ordinary launcher also stops its scanner;
   uploads must remain fail-closed. Restore ordinary configuration only after
   stopping the temporary session, without starting it under this task.
4. Sign in as the protected administrator or owning MR, open the saved exact
   order's existing **Bottle labels** action and explicitly prepare/generate.
   Secured prescriptions are reused; they do not need to be copied again.
   The explicit operation runs only this UUID and `bottle-labels` through the
   shared renderer, lease, revision and private-object lifecycle.
5. Open **Open saved PDF** through the authenticated product path. Privately
   inspect three sheets/nine labels, VIAL 1–3 per SUB, each with only that SUB's
   saved allergens and 6.50 ml. Confirm blank manufacture/expiry and unchanged
   box access. Record retained revision/checksum/access evidence privately.
   No regression/release checks are authorized by these manual steps.

Read/status/PDF operations do not enqueue or render. Pending is not an active
attempt: status distinguishes a live lease, backoff and an idle queue, with a
bounded polling UI and explicit action. The scoped 0124 extension never
enables the global worker. Before another explicit bottle attempt, abandoned
write intents for this order/kind are reread and reconciled by retiring their
immutable private keys; active output and box documents are excluded.
Deletion tombstones remain for later scoped reconciliation of late writers.
If reconciliation cannot finish, no new attempt starts. Bounded cleanup still
needs an authorized processor/operator; a ledger entry is not proof of cleanup.

Future ordinary `0126_it_bottle_labels` activation still requires its full,
separately authorized ancestry. Its convergence branch accepts only the exact
validated extension shape and skips the duplicate kind DDL, not other
migrations. Partial/unknown shapes fail closed. The development target,
migration classifications and current schema were not advanced. Existing
source-review metadata was not represented as newly validated; ordinary
startup/release remains outside this task's manual-only scope.

**Acceptance remains blocked:** no retained bottle PDF or working signed-in
bottle access has been demonstrated. Source preparation must not be reported
as completed generation or original-preview service restoration.

## Earlier bottle-renderer delivery and activation boundary

The remaining sections describe the earlier source-only renderer delivery.
The exact IT-000003 extension and current inspection/activation limits above
supersede its earlier historical-scope and execution statements.

No regression/release/completion checks, suites, builds, typechecks, browser or
API probes, services/workflows, migrations, deployment or worker activation were
run. Only source/diff inspection and offline reference-artwork preparation and
contract source generation were performed. Runtime correctness, PDF geometry
with live inputs and concurrency behavior remain unverified.

`0126_it_bottle_labels` is **prepared, not applied**, and explicitly
`operator_only`. It extends the existing state primary key and active-object
uniqueness to `(order_id, kind)`. Existing records default to `box-labels`;
there is no bottle history generation/backfill in the migration. Do not restart
the changed backend/worker against the predecessor schema. Existing deployment
and development migration targets are not advanced. Operator authorization,
coordinated schema/code rollout and any later verification need separate approval.
No business orders were edited, approved or activated for this task.

## Reference and exact display meaning

- Source: `attached_assets/Bottle_Labelsss_1796035326911.pdf`, 864 × 1296 pt.
  The offline asset-preparation script removes the nine text runs containing
  the example extract amounts and allergen names. They are removed from the
  PDF content, not covered by white rectangles. All original static vector
  artwork, embedded fonts, logos, warning panels and bilingual text are retained.
- Settings uses a cropped static raster of that same stripped artwork with
  fictional text overlaid. The retained PDF uses the vector PDF, not the raster.
  VIAL 1 is red, VIAL 2 green and VIAL 3 purple. No fourth/magenta vial, obsolete
  STALLERGO branding, example 6/5.5 ml or invented per-vial strength is retained.
- Exactly three reference-size labels per saved SUB, numbered 1–3. Complete
  groups share sheets where space permits; two SUBs produce six labels on one
  sheet, not fillers. Static artwork is cropped to its occupied group and
  translated without scaling. Each sheet is newly created and receives only its
  own groups and variable text; no previous sheet's text accumulates.
- Every vial in a SUB lists the same ordered saved allergen names and the exact
  decimal sum of that SUB's saved extract quantities. Dilution, total mixture,
  parent-order sums, current masters and clinical calculations are not inputs.
- `orderBatch.number` and the immutable saved order number fill the corresponding
  fields. Manufacture/expiry remain blank: the saved placement batch supplies
  no finished-product manufacture/expiry evidence. Missing required batch,
  SUB/name/identity or positive extract evidence blocks preparation explicitly.
- Variable text uses an embedded bundled font and measured wrapping with a
  minimum size. Unrepresentable names, list lengths, unsupported glyphs or
  metadata block the **whole** PDF rather than truncate or mislabel it.

## Shared lifecycle and privacy

The existing box queue, background loop, encrypted snapshots, lease/revision
guards, bounded retries, current-PDF transport and recoverable cleanup are
extended with `bottle-labels`. There is no second worker, storage provider or
approval mechanism. Approval and ordinary permitted saves call one shared
transactional synchronizer for both kinds. Initial Confirmed placement does
not queue labels. Existing new-order/IT-0003 scope, verified prescription
ownership gates and protected Super Admin / owning MR access remain unchanged.

Bottle inputs include renderer revision, saved SUB membership/order, allergen
identities/names/extract lexemes and displayed order/batch fields. Changes queue
a complete replacement in the same transaction; the old active pointer is
removed immediately and its immutable object becomes a cleanup intent.
Unrelated IRN, financial, contact, dilution and catalogue edits are not bottle
inputs. Invoice Details invalidation remains box-only.

Private output key:
`orders/immunotherapy/<order-uuid>/bottle-labels/<revision-uuid>.pdf`.
One active object per order **and kind** prevents a bottle job from replacing or
deleting the current box PDF. Every worker attempt uses a new immutable key;
late output is discarded and deletion tombstones are revisited after crashes.

The existing row action opens the shared retained-label dialog. GET status/PDF
never renders or creates a bottle job. A missing PDF is unavailable/not ready.
Both status and retrieval compare current source evidence without queueing;
unexpected input or renderer mismatch revokes old retrieval immediately.
Explicit retry is the queueing action and retains bounded automatic attempts.
Opening the PDF provides the browser's standard save/download/print controls.

For a later renderer revision, change `RENDERER`, then use explicit authorized
per-order **Retry preparation / Rebuild saved PDF** (POST retry). This queues a
complete replacement, including for ready PDFs. No GET generates a replacement
and no bulk historical requeue is authorized. Do not overwrite an existing
immutable object or add runtime-on-retrieval rendering.

Legacy browser bottle template IDs are resolved explicitly to the new design
on read, with no storage rewrite. Invalid/unreadable values still require
document-specific retry/reset. Other template preferences and box artwork are
unchanged.
