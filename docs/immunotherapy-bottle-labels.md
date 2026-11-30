# Updated retained Immunotherapy bottle labels

## Source-only delivery and activation boundary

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
- Exactly one reference-size sheet per saved SUB, three occupied label slots
  numbered 1–3. Two SUBs produce two sheets and six labels, not sheet fillers.
  Every sheet is made from a fresh immutable artwork page; prior SUB text never
  accumulates. The unused lower sheet remains blank as in the supplied reference.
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
