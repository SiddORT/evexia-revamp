# Stellergo Kit Test — prepared source, not activated

## Narrow participant read exception for Allergy Result entry

The original Doctor and MR of a saved Allergy Test appointment may now select a
saved template through appointment-scoped read-only endpoints. This exception is
limited to immutable version labels, language/item IDs and saved ordering for
that appointment's result draft; it does **not** grant either role access to this
protected authoring workspace, library, photos, stored template PDFs, receipts
or administrative provenance. All authoring remains Super Admin-only.

The result revision retains its own encrypted minimal label snapshot and item
associations. Blank translations stay blank, and explicit clinical naming
resolution is separate from reusable-template content. Later library/template
edits never rewrite the saved result. See
[Template-based entry](allergy-test-results.md#template-based-entry-extension--source-delivery-only)
for exact contracts and reviewed scan mapping.

This is source delivery only. No new migration or seed is needed or authorized;
no shared activation, preview restoration, workflow restart, regression/release
check, build, typecheck or deployment was performed for this extension.

> **Current source contract:** see [Reusable library handoff](stellergo-library-handoff.md).
> The new forward successor consolidates storage into exactly two tables and
> adds explicit saved-version PDF custody. The four-table/per-template authoring
> descriptions below document the historical implementation and investigation,
> not the new runtime contract. They remain for migration provenance only.

## Scope

Protected Super Admin profile → **Stellergo Kit Test** opens a shared, reusable
blank-template workspace at `/admin/stellergo-kit-test`. This is not a patient
reporting, diagnostic or report-issuance feature. No patient records, results,
interpretation, treatment advice, signatures, orders, stock or appointments are
connected. No new Staff permission exists. MR, Doctor and Staff are denied by
the existing identity gates and the dedicated backend services.

The supplied scanned PDF was visually inspected for the cover/table structure
only. Its images, patient identity, handwriting, watermark, clinic identity and
guidance were not extracted, seeded or used as backgrounds. Administrators
author every heading, row translation and photograph themselves.

## Contract and retained content

- Dedicated `/api/v1/admin/stellergo` API; generated contracts remain separate
  from unrelated curated clients. The portal uses the existing memory-token
  session transport with a scoped allowlist and no automatic mutation replay.
- Exactly three distinct Language Master UUIDs in explicit display order.
  English is an ordinary selection, not a fourth column. New selections must
  be active/nondeleted at save, under catalogue row locks. Bounded name search
  and offset paging never invent catalogue records or translations.
- Each saved snapshot retains ordered language IDs **and names**. Existing
  matching IDs retain their saved labels through catalogue rename, inactivation
  or deletion. Historical reads do not join today’s catalogue to reconstruct
  old content.
- Name and heading: 1–160 trimmed Unicode code points. 1–200 ordered items;
  each has a distinct UUID, exactly the three selected text keys, 1–240 trimmed
  code points per text and a verified photo ID scoped to this template.
  Unsupported control characters are rejected. Incomplete templates cannot
  be saved/exported. The mounted draft keeps off-selection text until the user
  leaves; only the selected three columns are saved.
- Complete versioned snapshots include creator/updater account UUID and UTC
  times. Read screens format those times through subscribed portal settings.
  Historical snapshots, image metadata and save receipts are immutable at the
  database boundary.
- An expected-version comparison and template advisory lock serialize writes,
  including first creation. A stale write returns 409 without overwriting.
  Request UUID plus actor, template ID and canonical body digest bind successful
  save receipts. Explicit retries resend the **original body/request UUID** and
  return its original saved snapshot, not another version. An absent GET does
  not establish that an outstanding write cannot still commit.
- The editor freezes while saving or recovering an unknown outcome, retains
  its original payload and offers safe explicit retry. A stale-version
  replacement requires an explicit comparison/rebase; it is never automatic.
  Session renewal hides/locks the mounted draft instead of discarding it.
- No saved-record Delete/removal launch controls. Unsaved newly added rows may
  be removed; saved rows remain editable/reorderable and prior snapshots remain.

## Private photographs

Images use the **existing configured storage provider** and the existing
format-verification/malware-scanning implementation; no provider is provisioned,
migrated or replaced. New logical keys are strictly
`stellergo/<template UUID>/photos/<asset UUID>.<jpg|jpeg|png|webp>`.
They are not generic `files` records and receive no patient/order attachment
grants, public URLs or signed-public-link access.

The upload route freshly authorizes the protected identity before consuming
the raw file body; media type is checked before reading. Actual streamed bytes,
including requests without Content-Length, are bounded by the smaller of the
configured limit and 10 MiB. The ingress guard shares that limit. Filename,
declared MIME and decoded image format must match. PDF/SVG and spoofed images
are not accepted. Only a clean configured scanner result plus verified private
storage metadata produces a usable asset reference. Scanner/provider failures
are explicit, without bypasses. Generic verification retains its decoded-pixel
and parser-resource limits.

Every image read is separately authenticated and template-scoped, bounded and
checksum-verified before any bytes are returned, with no-store/nosniff headers.
Browser previews use temporary Blob URLs. Replacing a photo does not remove
its predecessor: old versions must stay exportable. Interrupted/unacknowledged
uploads can leave unreferenced private objects; this task introduces no garbage
collector or data-deletion workflow.

## A4 output

`stellergoDocument.js` builds immutable A4 page images only from a saved
snapshot. The exact prepared images are used by on-screen preview, isolated-frame
printing and downloadable multi-page PDF. The existing PDF image serializer
is reused without changing procurement output.

The cover contains the authored heading and blank Date, Name, Age, Sex,
Telephone, Referred By, Histamine, Saline, Reporting Doctor and Signature lines.
Following pages repeat serial/three saved language labels/Photograph/Wheal (mm)/
Erythema headers. Rows use saved order, visible borders, constrained aspect-ratio
photos, page numbers and measured wrapped translations. Rows never split.
Excessively tall content fails explicitly instead of being clipped. There is no
clinical guidance or implied medical validation.

Local SIL OFL Noto Sans fonts cover Latin/Greek/Cyrillic, Devanagari, Bengali,
Gujarati, Gurmukhi, Tamil, Telugu, Kannada, Malayalam, Oriya and Arabic. The
renderer loads only relevant local families, checks their actual Unicode cmap,
and fails with uncovered code points rather than relying on unknown system
fallback glyphs. Language Master labels do not certify font coverage. Additional
scripts require separately bundled licensed fonts, not automatic translation.
The browser text engine shapes complex scripts **before** rasterization; text
is not independently split into code-point glyph drawings. Long tokens wrap at
grapheme boundaries. Font/asset failures prevent output.

Up to 70 table pages and 80 MiB of photo input per preparation are allowed;
larger output requires smaller photos or separate named templates. PDF output is
image-based, not a selectable/searchable-text PDF. A readable HTML text summary
includes the saved translations and blank cover/result fields for accessibility.
The dedicated print frame owns its CSS, so it cannot change other lazy-loaded
portal pages. User-selected printer settings remain outside application control.
PDF handoff requires existing durable Download Logs acceptance under the
Super Admin-only `stellergo/template/PDF` metadata; no filenames or template
content enter the log.

## Prepared schema and activation boundary

`0129_stellergo_templates` follows the existing staged
`0128_allergy_scheduling` source head and adds four independent empty tables:
templates, retained revisions, private assets and idempotent save receipts.
No catalogue, reference item, image or patient data is seeded. Normal migration
policy remains automatic; no shared database or runtime activation was performed.
The existing development target is deliberately **not advanced** to activate
unrelated staged predecessor work. Source integrity metadata includes the new
revision; no production recovery evidence or catalog attestation was fabricated.
Successor readiness probes retain the predecessor chain and add the four tables.
Populated downgrade refuses to discard authored content/private image custody.

## Loading failure investigation — 3 December 2026

**Availability remains blocked; the source changes below do not restore storage.**

Bounded read-only inspection of the configured **development** database found:

- `alembic_version.version_num = 0124_it_order_documents`.
- All four `to_regclass` lookups returned absent: `stellergo_templates`,
  `stellergo_revisions`, `stellergo_assets`, `stellergo_save_receipts`.
- A separate bounded `pg_class`/`pg_namespace` lookup found no relations with
  those names in any schema, ruling out a mere search-path mismatch.
- Scoped column, constraint and noninternal-trigger metadata returned no rows.
  No business records, template snapshots, photo references/bytes or credentials
  were read or printed. The multi-query metadata inspection used a read-only
  transaction with five-second statement and one-second lock timeouts, rolled
  back afterwards.

Source trace: `GET /api/v1/admin/stellergo` requires `admin.access`, then freshly
revalidates the protected Super Admin identity in `authorize`. `listing` first
counts `stellergo_templates`, then reads its ordered saved snapshots. The absent
table is a definite prerequisite failure for that query on the inspected
database. Neither listing query calls the photograph provider. The old transaction
wrapper mapped *any* SQLAlchemy failure (including authorization queries) to the
same storage message without recording a useful cause.

No API/Vite/release processes were found running during the initial process
inspection. No previously captured exception from the user's original request
was available in the supplied evidence. This establishes the configured
development database blocker, not a replay of the screenshot's exact request
or a diagnosis of production.

### Source repair, without activation

- Protected server diagnostics now record only a fixed action/category, validated
  SQLSTATE, an allowlisted Stellergo relation name and a validated UUID request
  reference. Missing relation/column SQLSTATEs (`42P01`/`42703`) on a
  Stellergo-table statement are distinguished from unexpected database faults.
  SQL, parameters, driver exception text, identities, snapshots and private
  object keys are not logged. This is failure classification, not a readiness
  attestation or permission to create/repair schema.
- Public guidance remains fixed and non-sensitive: preserve the draft, Retry,
  and ask the administrator to check template database availability if persistent.
  Failed listing requests still return 503, never fabricated empty success.
  The existing list Retry and genuine successful zero-row state are retained.
- Unknown-save recovery previously disabled its own **Retry original save** and
  **Open saved snapshot** buttons because unknown outcomes freeze editing.
  Those two recovery actions are now disabled only while a save is running
  (and snapshot loading still disables duplicate snapshot reads). Edits remain
  frozen; original body/request UUID, receipts, version checks, authorization,
  mounted draft and retained content are unchanged.

### Separate operational approval required

**Requested decision:** authorize a separate, coordinated activation review of
the complete ancestry below, or keep Stellergo unavailable. This document and
the source repair do **not** authorize executing that path. Do not advance the
development target, run startup/post-merge automation, upgrade to head, stamp
revisions, create tables manually, reseed or bypass guards to hide this blocker.
If only Stellergo is approved, a separately reviewed isolation plan is needed;
no safe isolated activation is claimed here.

From the observed revision, source-graph inspection identifies these **29**
pending ancestors, in one valid dependency order. Parents not listed as pending
are already ancestors of the observed revision. Identical numeric prefixes do
not imply identical revisions or ordering.

| Pending revision | Declared parent(s) |
| --- | --- |
| `0091_low_stock_alerts` | `0089_it_material_pricing` |
| `0092_low_stock_cron` | `0091_low_stock_alerts` |
| `0094_language_low_stock_merge` | `0092_low_stock_cron`, `0093_language_status` |
| `0093_designation_short_name` | `0094_language_low_stock_merge` |
| `0095_quantity_staged_merge` | `0092_quantity_hundredths`, `0093_designation_short_name` |
| `0097_hsn_staged_merge` | `0096_hsn_master`, `0095_quantity_staged_merge` |
| `0099_opening_staged_merge` | `0098_opening_corrections`, `0097_hsn_staged_merge` |
| `0101_gst_staged_merge` | `0100_applicable_gst`, `0099_opening_staged_merge` |
| `0103_tariff_staged_merge` | `0102_category_count_tariffs`, `0101_gst_staged_merge` |
| `0105_combination_staged_merge` | `0104_combination_pricing`, `0103_tariff_staged_merge` |
| `0107_combination_status_merge` | `0106_combination_rule_status`, `0105_combination_staged_merge` |
| `0107_territory_staged_merge` | `0106_territory_assignments`, `0107_combination_status_merge` |
| `0109_mapping_staged_merge` | `0108_doctor_mr_mapping`, `0107_territory_staged_merge` |
| `0111_pricing_retirement_merge` | `0110_retire_legacy_pricing`, `0109_mapping_staged_merge` |
| `0113_credits_staged_merge` | `0112_settlement_credits`, `0111_pricing_retirement_merge` |
| `0115_free_kit_staged_merge` | `0114_free_kit_limits`, `0113_credits_staged_merge` |
| `0117_history_staged_merge` | `0116_achievement_history`, `0115_free_kit_staged_merge` |
| `0119_doctor_staged_merge` | `0118_doctor_invitations`, `0117_history_staged_merge` |
| `0119_patient_mapping_merge` | `0118_patient_doctor_mapping`, `0119_doctor_staged_merge` |
| `0121_doctor_release_merge` | `0120_doctor_email_release`, `0119_patient_mapping_merge` |
| `0123_finished_staged_merge` | `0122_it_finished_inventory`, `0121_doctor_release_merge` |
| `0125_document_staged_merge` | `0124_it_order_documents`, `0123_finished_staged_merge` |
| `0126_it_bottle_labels` | `0125_document_staged_merge` |
| `0124_order_correction_grants` | `0126_it_bottle_labels` |
| `0125_admin_workflow_grants` | `0124_order_correction_grants` |
| `0126_admin_inventory_pricing` | `0125_admin_workflow_grants` |
| `0127_order_cancellation` | `0126_admin_inventory_pricing`, `0126_it_bottle_labels` |
| `0128_allergy_scheduling` | `0127_order_cancellation` |
| `0129_stellergo_templates` | `0128_allergy_scheduling` |

Effects that approval must account for:

- The 19 merge revisions above have DDL-free `upgrade: pass` bodies; traversing
  them still pulls in their unapplied branch ancestors.
- `0091_low_stock_alerts` adds four recipient/settings/request/weekly-delivery
  tables; `0092_low_stock_cron` adds three recurring schedule/occurrence/delivery
  tables. Neither seeds data. Applying these enables database prerequisites
  for staged low-stock processing; it does not authorize running workers/sends.
- `0093_designation_short_name` replaces the CHECK to permit blank trimmed
  optional short names (length 0–50), without rewriting saved values.
- `0126_it_bottle_labels` adds the document-kind discriminator to the label
  queue/object tables (default `box-labels`), changes primary/active uniqueness
  to include kind and permits `bottle-labels`. A separately applied kind
  extension must pass its existing verifier; partial/unrecognized DDL fails.
  No generation or historical backfill is performed by this migration.
- `0124_order_correction_grants` expands the custom-role permission CHECK and
  admits SPT `Delivered`; `0125_admin_workflow_grants` expands admissible mapping,
  shipment, settlement and credit-note grants; `0126_admin_inventory_pricing`
  expands admissible inventory, pricing, reporting, document and Settings grants.
  These change allowed permission values, not saved role assignments.
- `0127_order_cancellation` admits `Cancelled` on four sales-family status
  constraints, permits their cancellation grant keys, adds the encrypted
  immutable cancellation-request ledger and terminal-order triggers, and
  extends finished-unit origin metadata/constraints for cancellation stock
  (`returned_at` nullable, `registered_at`, default `source_kind=return`).
  No cancellations, data adoption or role grants are executed.
- `0128_allergy_scheduling` changes email template assignment/provenance and
  attempt-purpose CHECKs, inserts two default scheduling email templates
  (collisions fail rather than update), and creates appointment/event tables,
  indexes, constraints and retention/transition triggers. It does not create
  appointments or send email. Scheduling access repair is separate work;
  these findings do not authorize its activation.
- `0129_stellergo_templates` creates the four independent empty tables with
  identity/version, foreign-key, uniqueness and image-metadata constraints,
  the asset-scope index and the retained-history function/three immutability
  triggers. It seeds no templates, photographs or patient data and invokes no
  provider. Populated downgrade is deliberately blocked.

Any later approval must re-establish the actual revision/catalog and coordinate
target/integrity/readiness metadata without fabricating recovery evidence.
The list above is a source-derived ancestry/effect inventory, not an executed
migration preflight or proof that all pending migrations would succeed.

### Handoff and verification limits

Reviewed the focused source diff and the read-only database metadata only.
No regression/release/completion-validation commands, tests, builds, typechecks,
contract generation, migration/release preflights, API/browser probes, screenshots,
managed service/workflow starts/restarts, startup/post-merge hooks, database
writes/activation, notifications or deployments were run for this repair.
No templates, versions, receipts or photograph references were altered.
The development target remains `0124_it_order_documents`.

The patched code has not been loaded into a running service. Successful listing,
rendered recovery controls, draft retention and retained-version/photo behavior
remain runtime-unverified. After separately authorized activation and service
availability, a narrow authenticated listing read must distinguish real saved
templates from a genuine successful empty page; persistent failure must remain
visible, not become “No templates yet.”

## Acceptance criteria and evidence

Performed: reference-page visual inspection, changed-source/diff inspection,
narrow offline FastAPI contract export and scoped client/validator generation.
Source metadata generation is not database migration or release approval.

**Not performed:** tests, regression suites, release gates, builds/typechecks,
completion-validation commands, browser/runtime/API probes, app screenshots,
workflow changes/starts/restarts, shared migrations, notifications, deployments,
startup/post-merge automation or production access. Runtime persistence,
concurrency, scanner/provider integration, shaping, visual pagination, keyboard
interaction and cross-browser print/PDF behavior remain unverified.

Separately authorized checks should cover:

1. Super Admin create/reopen/edit of multiple templates; all other principals
   denied on every direct route, including raw upload before body consumption,
   photo byte reads and download-log initiation.
2. Exact-three/duplicate/inactive choices; fewer-than-three guidance; label
   snapshots through rename/inactivation/deletion; switching away/back without
   text relabelling or automatic translations.
3. Empty/overlong/control-character fields and incomplete row error locations;
   image spoofing/oversize/truncated streams; scanner/storage unavailability;
   old-photo survival and rejection of other-template photo IDs.
4. Two editors with the same version; delayed/lost save responses; identical
   request replay; changed-body rejection; no duplicate versions or destructive
   implicit rebasing; draft survival during renewal.
5. Long English/Marathi/Hindi and mixed-script headings/translations; unsupported
   glyph refusal; item ordering and photos across all prepared pages; repeated
   headers, page numbers, blank cover/results, no split rows/clipping; identical
   content in preview, printed output and independently viewed PDF.
6. Responsive editor, keyboard language picker/row order, accessible errors and
   complete text summaries; printer-frame isolation and download-log rejection.

These are a future verification checklist, not statements that checks passed.
