---
name: Stellergo blank-template scope
description: User-approved blank multilingual form authoring, not patient reports or clinical content.
---

Stellergo Kit Test is a protected Super Admin authoring workspace for reusable
**blank** skin-prick report templates. Exactly three configurable Language Master
selections count all languages, including English; the catalogue supplies names
and IDs only, never translations. Administrators author the text and photographs.

**Why:** The user explicitly confirmed blank templates rather than completed
patient reports. The supplied scanned reference authorizes layout structure,
not reuse of its patient identity, clinic branding, watermark, handwritten
measurements, signature or clinical interpretation/treatment guidance.

Reusable authored Stellergo allergens and their photographs are approved for
selection across blank templates, independently of inventory/clinical Allergen
Master. Catalogue changes must never revise a saved template's content or PDF.
PDF generation is explicit and saved-version-only, not automatic on save or from
unsaved drafts; preparing this source does not authorize shared activation.

**Why:** The user confirmed reusable authoring and retained version-bound output,
not catalogue-driven historical changes or live activation.

Optional English-to-selected-language translation suggestions are now approved
for the reusable allergen-library editor only, not phonetic transliteration.
Suggestions must remain editable review text until individually accepted into
the draft; the existing explicit save alone creates a library revision.
No saved template/PDF or inventory Allergen Master translation is authorized.

**Why:** The user explicitly chose layout plus translation assistance for this
editor, superseding its prior manual-only policy without changing clinical,
historical-content or activation boundaries.

**How to apply:** Keep patient selection/results, clinical interpretation,
report issuance, staff/MR/Doctor grants and order/inventory/scheduling integrations
outside this feature unless separately requested. Do not infer translation or
font coverage from a catalogue label.

The user subsequently approved a one-time reusable-library import of the
scanned reference's printed English, Marathi and Hindi names and tightly bounded
source photographs, plus a manually invoked seed. Adding the missing Marathi
Language Master choice was explicitly approved. This supersedes the earlier
layout-only reference restriction for those reusable printed names/photos only.

**Why:** The user requested this specific data import and seed, not patient-report
reuse, spelling correction, translation activation or automatic startup seeding.

**How to apply:** Preserve uncertain fields as missing; never substitute Gujarati
for Marathi. Keep the cover, patient data, handwriting/results and clinic branding
out of seed inputs. Missing source photographs do not authorize invented images
or claims of template completeness. Import approval does not authorize production
execution or unrelated service activation.

Diagnose seeded-library visibility using the affected preview's running API and
actual saved rows, not a successful import report from another task context.

**Why:** Historical import/reconciliation reports described a populated library
while the original preview's database was genuinely empty. The user confirmed
that a target-specific import through its existing running API restored
visibility, search and paging without UI changes or service restoration.

**How to apply:** Establish the target and inspect stable source identities before
any import. Reuse the existing conflict-preserving manual seed only for approved
missing data, and record the actual target with its resulting evidence.

Library “Select all” means every eligible result matching the current search
across pagination, not only the visible page. An empty search means the entire
library; bulk addition is still an unsaved template-draft edit.

**Why:** The user explicitly confirmed the all-matching-results scope while
retaining the existing explicit template-save boundary.

**How to apply:** Do not replace this with page-only selection or automatic
saving when changing the picker.

First-time library seeding is an explicit protected Super Admin development
setup action, not an import/reset or authorization to reseed a populated preview.
Existing edited names, inactive states, photos and template/PDF history must
survive; setup eligibility must not depend on visible filters or paging.
Language Master additions, including Marathi, remain separate explicit actions.

**Why:** The user approved a first-time setup control using the reviewed source,
while explicitly excluding production execution, overwrite/reset behavior and
running the seed on their currently populated preview.

**How to apply:** Preserve exact source identities/equivalents, uncertain blanks
and private photos. Reconcile interrupted setup explicitly; do not silently
resume writes from page load or use missing filtered results as permission.

UAT/production setup must report the development-only restriction without
requiring the optional private development seed package. Repairing setup
availability does not authorize populating an empty non-development library.

**Why:** The user explicitly retained development-only write authorization while
requesting a deployment-safe setup explanation, not a production data import.

**How to apply:** Keep non-development denial ahead of asset inspection. A source
packaging defect is not proof of an affected VPS's loaded revision or failure;
require separately authorized target-specific evidence before claiming recovery.

Reusable library activation is approved independently of completeness and of
Language Master/inventory status. Entries default Active; deactivation excludes
new selections and new template saves, not historical snapshot/PDF reads.

**Why:** The user requested operational library controls while explicitly
prohibiting historical rewrites, reseeding and shared activation/migrations.

**How to apply:** Preserve inactive state through authoring/photo edits and keep
new-selection eligibility separate from historical content and successful-save
recovery. Do not treat this approval as permission to change clinical masters.

Missing template translations are explicitly allowed, including a row blank in
all three chosen columns. Missing selected-language names must remain blank,
not block saving, substitute another language or trigger automatic translation.
Exactly three distinct language choices remain mandatory; a library entry still
needs at least one authored name in any language and a verified photograph.

**Why:** The user explicitly superseded the all-three-translations-required
template rule without making library identity, language choices or photos optional.

**How to apply:** Preserve saved blanks through reopening, preview and explicit
saved-version PDF generation. Later library translations require explicit row
refresh and a new version save; never retrofit historical templates or PDFs.

Do not default a missing library status to Active in the frontend merely to
accommodate an older running API.

**Why:** An older API omitted status and ignored the active/inactive query filter
while the updated editor required confirmed status. A client fallback could
silently offer inactive entries; the underlying problem was runtime mismatch,
not missing library records.

**How to apply:** Compare the affected API's actual response and filtering with
the current contract before changing validation or importing data. If a runtime
reload is needed and authorized, inspect its command first; it must not
implicitly authorize migrations or background processing. Keep Retry within
the mounted editor so recovery need not discard an unsaved draft.

Reusable library entries may belong to multiple Zone Master zones. Empty
assignments mean unassigned, not all-zone membership. Library entry zones are
organization metadata only, not access grants. Text-only
CSV/XLSX transfers are create-only, reviewed and explicitly confirmed; they
must never overwrite saved entries or transfer photographs/locations.

**Why:** The user explicitly approved multi-zone reusable-library assignments
and image-free transfers, while excluding inventory Allergen Master, template
picker changes, historical rewrites and shared activation.

**How to apply:** Retain retired saved references without permitting new retired
assignments. Keep missing-photo completeness honest and preserve durable
confirmation evidence across later edits.

The user later replaced the "zones are metadata only" rule for **template
visibility only**: each template is All zones, selected zones or Hidden, matched
to the appointment Doctor's saved zone on confirmed appointments. Templates with
no saved choice stay All zones. A template retained in a saved result stays
readable after its visibility changes.

**Why:** The user asked to control which zone's MRs and Doctors see a template.

**How to apply:** Keep visibility outside the immutable template versions (no
new version or PDF), never infer a zone for a Doctor without one, and do not
extend access through library-entry zones. Picker Select all is limited to the
current zone and search.
