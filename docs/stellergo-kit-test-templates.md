# Stellergo Kit Test — prepared source, not activated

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
