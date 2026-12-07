# Reusable Stellergo library — source-only handoff

## Multi-zone assignments and image-free library transfers

### Scope and activation

This source extends only the reusable **Stellergo** library, not inventory
Allergen Master. Protected Super Admin authorization is unchanged. Zones do not
grant access, change template eligibility, alter Add from library/Select all, or
rewrite saved templates or PDFs. No tables, migrations or backfills are added.
The existing two-table library must already have its retained-content guards.

No runtime verification was performed for this change. No tests, browser
automation, screenshots, builds, typechecks, regression/release checks or
completion-validation commands were run. No services/workflows were started or
restarted, and no migrations, seeds, live imports or deployments were performed.
The running preview may therefore still expose an older implementation.
Activation and runtime verification require separate authorization.

### Zone authoring and filtering

Each snapshot may store `zone_ids`, a deduplicated, sorted list of at most 100
Zone Master UUIDs. Historical missing assignments read as empty. Omission or
`null` from older save callers preserves existing assignments; `[]` explicitly
clears them. New assignments require active, non-deleted Zone Master records,
locked while validating. Unchanged retired references remain retainable and are
labelled retired; an unexpectedly missing master label falls back to its UUID.
Photo/status writes preserve the snapshot and name/translation saves explicitly
preserve assignments and internal import receipts.

The editor's searchable multi-zone control edits only the draft. Explicit Save
advances the ordinary revision. Zone IDs participate in dirty detection and
unknown-save reconciliation; photo attachment retains unsaved zone edits.
The library shows saved labels and a single optional Zone filter. That filter
resets paging and composes with name, language and status **before** count and
page selection. All zones includes unassigned entries; empty assignments never
mean membership in every zone. Listing and export share the same predicates.

Choice endpoints are bounded, paged and searchable under Stellergo's existing
authorization: `/zones` supplies eligible new assignments;
`/allergens/zones` supplies saved assigned master identities, including retired
ones. Saved-reference label resolution is returned with library responses.

### One deterministic CSV/XLSX layout

Both formats use these exact five columns in this order, one complete aggregate
per row (never a translation-per-row or zone-per-row expansion):

| Column | Meaning |
| --- | --- |
| `Entry Reference` | Exported saved library UUID; for a new local entry, an ASCII letter/number/hyphen/underscore key of at most 80 characters, e.g. `new-1`. This is never adopted as a new database identity. |
| `Library Name` | Internal library name, at most 160 characters. |
| `Status` | `active` or `inactive`; import accepts case/outer-space equivalents and reviews the normalized value. |
| `Languages JSON` | JSON array of exactly shaped `{"id":"<Language UUID>","name":"<saved label>","text":"<authored name>"}` objects. One to 100 distinct languages; each authored name is at most 240 characters. |
| `Zones JSON` | JSON array of exactly shaped `{"id":"<Zone UUID>","name":"<saved label>"}` objects. Zero to 100 distinct zones. `[]` means unassigned. |

IDs—not labels—identify languages and zones. New imports also require exact
current labels and eligible catalogue identities, with no automatic catalogue
creation or guessed translation. Repeated JSON fields/identities and extra
properties are invalid. Review shows normalized saved names/text, language
labels plus UUIDs, zones, operational status and per-entry skip reasons.

Export is ordered by saved library name and UUID. Language/zone arrays are
sorted by UUID. It projects only the explicit transfer fields: no photographs,
photo metadata, storage keys, internal receipts, public links or file paths.
Recognizable URL/path values cause explicit transfer refusal rather than
rewriting authored text. Existing source data is never changed by refusal.

CSV is UTF-8 with a BOM, normal quoted cells and CRLF records. The shared
spreadsheet protection prefixes formula-like leading characters and existing
apostrophes with one apostrophe on output; import removes only that documented
escape. XLSX contains literal values on one worksheet and no image content.
Do not remove an export escape by hand or add formula cells.

### Finite limits and refusal, not truncation

- File input and output: non-empty and at most **2 MiB**.
- At most **1,000 entry rows**, exactly five columns and at most **10,000
  characters per cell**, including the full JSON array in a cell.
- At most 100 authored languages and 100 zones per entry; a file/matching export
  set may contain at most **10,000 distinct language UUIDs** and **10,000 distinct
  zone UUIDs**.
- Import admission inspects at most **10,000 existing library identities/names**;
  a larger library is explicitly refused for administrator review.
- XLSX: one worksheet, at most 100 archive members, 8 MiB expanded, 4 MiB per
  archive member; shared inert parsing also bounds row/cell coordinates.
- Macros, formulas, images/drawings/thumbnails, embedded objects, unsupported
  archive members and external/internal worksheet hyperlinks are rejected.
  No links or remote images are fetched.

Export selects the entire matching set with a single ordered, limited statement
using a 1,001st-row sentinel. It never exports only the visible page or silently
returns the first 1,000. If any output/cell/reference/archive limit or missing
reference label prevents a complete portable file, the whole download fails
with guidance to narrow filters or review the affected entry. XLSX output is
also checked against the same expanded/archive limits needed for re-import.
Incomplete historical entries may be exported as saved; they are not silently
completed and cannot become valid new entries without all required text.

### Review, create-only confirmation and uncertain outcomes

Static `/allergens/import/sample`, `/review`, `/commit`, `/allergens/export` and
zone routes are reserved before entry-ID routes. Uploads are raw binary with
`filename` and `request_id` query parameters; the API authorizes before consuming
bounded upload bytes and reauthorizes for review/commit. The ASGI boundary gives
these two raw-upload routes exactly 2 MiB without widening unrelated JSON limits.

Review parses and validates but saves **nothing**. It returns a keyed digest
bound to the actor, original file bytes, request UUID, normalized aggregate
content and the complete eligible/skipped review. Duplicate local references,
case-folded/trimmed library names and existing saved UUIDs or equivalent names
are skips, never updates. The name admission comparison follows the seed's
existing case-folded/trimmed comparison; it does not introduce fuzzy matching.
An exported existing entry remains a skip even when its source status, zones,
names or photographs differ. Existing data is never overwritten.

Confirmation explicitly posts the same file, UUID and digest with
`confirm=true`. It freshly locks/validates reference eligibility and serializes
with ordinary library saves and first-time setup through the same admission
lock. A changed eligible selection/content requires a new review; it never
silently imports a smaller selection. Valid new entries receive fresh
server-generated UUIDs, complete authored text, reviewed operational status
and validated zone assignments. Invalid entries are skipped atomically as
whole aggregates with their reasons. The valid subset commits in one transaction.

Every imported entry starts with `photo=null` and `photos=[]`. “Text-only” does
not mean template-complete: the existing library gaps and verified-photo upload
workflow remain authoritative before template use. Nothing is translated,
invented, downloaded, scanned or attached during text import.

The first new snapshot retains an internal `_transfer_receipt` containing the
actor/file/digest binding and the committed aggregate result. It commits
atomically with the whole valid subset and survives subsequent name, zone,
translation, photo and status edits. It is excluded from API library
presentation, template selection snapshots and transfer output. This preserves
the two-table design without introducing a journal table or schema change.
The same confirmed operation returns its durable result before checking current
eligibility, even after later edits or retirement. A retry waits for any earlier
admission transaction; it does not misreport a busy lock as proof of no import.

The page keeps the original file/review locked after an unknown confirmation
outcome, displays its request reference and permits only safe original retry.
Navigation is blocked while confirming/unknown; reload retains the browser's
native warning rather than claiming an HTML dialog can prevent tab closure.
A definitive stale review requires a fresh request UUID and explicit review.
Saved/skipped counts and row outcomes remain visible after success.

### Downloads, contracts and source inspection

Sample downloads use one actual active Language Master identity; sample text is
clearly example input, not an imported/fetched translation. CSV/XLSX exports and
samples pass through authenticated Stellergo transport, bounded MIME checking,
captured identity guards and existing browser-reported download acceptance
logging **before** browser file release. The download log allowlist adds only
Stellergo `sample`/`export` CSV/XLSX combinations; retained PDF logging remains.

Only narrow offline contract generation was executed:

```text
python3 -B scripts/export-api-contract.py --scope stellergo
cd lib/api-spec && pnpm exec orval --config stellergo.orval.config.ts
```

The direct generator's existing Stellergo-only postprocessor was extended so
import review/results retain arbitrary authored language counts instead of
inheriting the blank-template exactly-three-translations validator. No package
codegen wrapper or chained check was invoked. Source/diff inspection found
semantic OpenAPI changes only to the library listing's optional zone filter,
library zone response/save properties and the new Stellergo transfer/zone
contracts. Unrelated path values remain byte-for-byte unchanged; use a histogram
diff for this large repetitive JSON contract to avoid misleading alignment.

Source inspection is **not** evidence that rendering, persistence, request
limits, reference locking, download logging, retries, authorization or retained
PDF behavior worked at runtime. Those remain explicitly unverified.

## Setup and library-filter repair — 2026-12-07

**Confirmed source defect, unconfirmed VPS runtime cause.** The old seed service
evaluated `Path(__file__).resolve().parents[5]` at import time. In the backend
image it lives at `/app/app/services/stellergo_seed.py`, whose ancestor sequence
is too short; the setup route's lazy import can therefore raise `IndexError`.
The image also lacked the repository's reviewed seed inputs. The supplied
screenshot's working empty listing does not contradict a setup-only import
failure, but neither does it establish the deployed revision or traceback.
No new VPS log/revision evidence was available or requested remotely.
Do not diagnose the entire API as failing, or treat the empty listing as
authorization to populate production/UAT.

Setup now authorizes the protected actor, then rejects non-development with a
non-cached **403** and explicit development-only guidance before asset resolution,
manifest reads or library/language inspection. POST independently denies writes
before the admission lock. Absent/invalid development inputs give sanitized
**503** package-restoration guidance. Both use the existing feature-owned error
envelope consumed by the client, with setup disabled and no fabricated counts,
fingerprint or “eligible” response. No successful API schema/client generation
change is needed. Reconcile remains read-only; it never auto-resumes setup.
Private asset resolution and opt-in **development-seed** Docker packaging are
documented in `seeds/stellergo/README.md`. Default images do not include the crops;
environment classification, Compose configuration and source hashes are unchanged.

The library-only filter variant puts the saved selection and chevron in one
labelled button. Name search, Language and Status share label spacing and 38px
controls. Searchable/paged language choices, exact saved IDs, All languages reset,
request cancellation, retry, native keyboard buttons, search autofocus, Escape
and focus return are retained; tabbing outside the filter closes it. Scoped
styles stack filters below 800px, constrain the popup to the field and bound its
height with internal scrolling and wrapping. Template/editor slot presentation
and saved templates/PDFs are unchanged. These are source observations, not
browser assertions.

### Operator prerequisites and remaining evidence

- To establish the actual VPS cause, separately authorize read-only collection
  of deployed source/image revision, effective environment classification,
  setup endpoint status/error envelope and matching sanitized server traceback.
  Do not collect credentials, private photographs or database snapshots.
- Distinguish an import/path failure from a development package 503, an expected
  non-development 403, and database capability failures (missing relation/column
  or retained-content guards). Existing historical migration/runtime notes are
  not evidence of today's VPS schema. Do not run migration/startup wrappers to
  obtain that evidence or change the environment to bypass denial.
- Non-development needs no seed package, languages or scanner to report the
  restriction, but still needs working authentication/database access for the
  protected actor. It remains intentionally unseeded by this change.
- Any future approved first-time development run requires the exact private
  reviewed package, a compatible existing schema/guards, protected Super Admin,
  three exact active English/Marathi/Hindi choices, configured clean-image
  scanner and verified private storage. Missing languages require a separate
  explicit Language Master action. No setup/reset operation was performed here.
- Image builds, operational rollout/restarts, live diagnosis, disposable testing
  and browser review require separate approval. The existing post-merge script
  installs dependencies and synchronizes development schema; do not run it or
  request automatic post-merge verification as part of this source-only repair.

**Review limits:** changed source/diffs only. No tests, builds, typechecks,
syntax execution, checksums, generation, regression/release/completion checks,
screenshots, browser/API probes, workflows, service starts/restarts, database
operations, migrations, deployments or post-merge automation were invoked.
Nothing establishes live VPS recovery, development image execution or rendered
layout/keyboard behavior. Historical evidence below predates this repair.

## First-time library setup control

See `seeds/stellergo/README.md`, **First-time setup from the library page**, for
the setup protocol, development packaging prerequisites, separate explicit
Language Master action, failure recovery and exact verification limits.
The implementation is source-only: no shared-preview seeding, service
restoration, migration, production execution or document generation was
performed. Existing library contents and saved template/PDF histories were not
accessed or changed for this addition. The populated preview must not be used
as an import test target.

## Delivery and evidence boundary

This prepares reusable authored allergens and privately retained PDFs in the
existing EVEXIA Portal/API Server. It does **not** restore live availability.
No shared migration, DDL, development-target advancement, service restart,
deployment, activation, database inspection or file move was performed.
No regression/release/completion suite, build, typecheck or browser run was
executed. The dedicated offline OpenAPI exporter and scoped Orval generator
were used to prepare contracts, without the package wrapper that chains checks.
Changed Python and JavaScript/TypeScript sources were parsed for syntax only
(no imports/startup, emit or typechecking); whitespace and unrelated parsed API
contract preservation were also checked. These passed. Focused source/diff
inspection is not runtime or migration evidence.

The previously documented inspection found development at
`0124_it_order_documents` with all four original Stellergo tables absent.
That is historical evidence, not a new inspection or an assertion about the
current shared database. `development-contract.json` remains unchanged.

## Exactly two feature tables

* `stellergo_allergens`: mutable authored library entries with optimistic
  revision, explicit Language Master ID → authored-name mappings, current photo
  metadata and an append-only list of **all** previous verified photo metadata.
  New entries may be saved without a photograph, but are clearly incomplete.
  Photos are attached only to a saved entry using its expected revision.
* `stellergo_templates`: composite `(id, version)` primary key, one row per
  immutable saved version. Contains frozen language IDs/labels, selected ordered
  allergen IDs/revisions, selected text, photo IDs/keys/checksums/types/sizes,
  timestamps/actors, canonical source digest, successful-save evidence and PDF
  state. No separate asset/revision/request table is introduced.

Successful-save evidence includes globally unique request UUIDs, actor UUIDs,
canonical request digests and original responses. A PostgreSQL admission guard
serializes request-ID admission across logical templates; a GIN array index
supports receipt lookup. Historical multiple receipts can be retained on one
version without creating fictional extra versions. Reads return the version
that originally committed even after later saves. Request reuse with a different
actor/body/template is rejected. Legacy row-entry payloads can recover existing
successful saves; they cannot author new content.

Version content/evidence is immutable. The only updateable field is PDF state.
Ready PDF metadata is terminal, and version/library DELETE and TRUNCATE are
blocked. Library edits increment revision and cannot remove historical photo
metadata. These guards are included in successor readiness probes.

## Authoring and selection

Only freshly revalidated protected Super Admin may read or write this feature,
including every byte read. Existing inventory/clinical Allergen Master is
unchanged. No role/grant or patient reporting feature was added.

Library authoring uses 1–100 explicit Language Master-labelled names. Optional,
deliberately requested translation suggestions are prepared for this editor only
(see below); no background translation or automatic acceptance occurs.
New/changed translations require active, nondeleted
languages; unchanged historical translations can be retained. A separate bounded
ID-label lookup resolves retired saved language names without scanning the whole
catalogue; normal language choices remain active-only.

Templates retain exactly three distinct ordered languages, name and authored
heading, and 1–200 unique ordered library selections. New entries are searched
and selected rather than retyped. The server locks and resolves the selected
revisions at save time, not client-provided text or photo metadata. Missing
translations now save as empty strings for their selected language keys, including
when all three selected cells are blank. The library entry still needs at least
one authored name in any language and a verified photograph. Missing/unverified
photographs prevent saving. Changed revisions
return 409 and require explicit refresh/review. Snapshot reopening never silently
refreshes current catalogue content.

Latest-version listing groups by logical ID before counting and paging. Historical
detail and photograph reads use an explicit saved version. Draft recovery retains
the existing captured-request, unknown-outcome and explicit conflict-review
behavior; mounted forms are not replaced by background catalogue refreshes.
There are no saved-entry deletion controls.

### Missing template translations — bounded source change

Missing Marathi, English or any other selected-language name no longer blocks
the editor or shared template-save validation. The editor and library picker
explain neutrally that missing cells save and print blank. Exactly three distinct
language choices, required template name/heading, 240-code-point text limits,
safe-text rules, unique row identities/revisions and verified photographs remain.
Fully nameless library authoring is not enabled.

The saved-response model has a separate blank-permitting text constraint.
Ordinary library authoring and legacy row-body replay retain their original
nonempty constraints, request shapes and digest calculation. The OpenAPI change
is restricted to saved snapshot text values; scoped generated validators accept
blanks in list, save, detail and PDF-state responses. String/UUID, text-size,
safe-character and three-key checks remain.

Source tracing of the three missing-name cases (Marathi, another selected
language, all three selected cells) reaches the same path:

- The server resolves the locked library revision and writes `""` for an absent
  selected-language key. An all-selected-cells-blank row remains eligible only
  when another library language has an authored name and the photo is verified.
- Response confirmation accepts empty strings. Reopening copies the frozen
  snapshot without fetching current library names. Library changes increment
  revision; saving a stale selection conflicts rather than silently adopting it.
  Explicit row refresh plus a new version save is required to adopt later names.
- Document preparation still requires a saved version. It collects only saved
  language labels and cell strings for fonts. Wrapping `""` yields an empty
  line, with existing minimum row height, borders and photograph unchanged.
  The renderer receives no editor hint, alternate-language fallback or invented
  translation. The accessible saved-summary table also uses the snapshot strings.
- The preview, font loader, PDF serializer, source-digest function and retained
  PDF custody code are unchanged. Ready versions still use stored bytes without
  re-rendering; no existing snapshot, digest or PDF was rewritten or generated.

Verification for this bounded change is source/diff inspection and offline scoped
contract generation, with syntax-only parsing. No regression/release checks,
test suites, builds, typechecks, completion-validation commands, shared migrations,
database writes, service starts/restarts, startup/post-merge workflows, deployment
or activation were run. No signed-in save/reopen or actual canvas/font/PDF
generation was exercised. Runtime save confirmation, browser layout and printed
output therefore remain unverified; source tracing is not runtime evidence.

## Photo and PDF custody

All bytes use the **existing** configured private folder/S3-compatible adapter.
No provider provisioning/replacement or file relocation is included.

* New photos: `stellergo/allergens/<allergen UUID>/photos/<photo UUID>.<image>`
* Legacy photos: original `stellergo/<template UUID>/photos/<photo UUID>.<image>`
* PDFs: `stellergo/templates/<template UUID>/versions/<version>/pdf/<object UUID>.pdf`

Keys are strictly allowlisted and server-constructed. Neither patient/order file
grants nor public folders/URLs are used. A library photo read resolves only its
retained library manifest; a template photo read resolves the frozen version
manifest, even after replacement in the library. Reads are bounded and
checksum-verified, with no-store/nosniff responses.

Photograph uploads are authorized before streaming, bounded by the smaller of
10 MiB/configured maximum, format/filename/parser checked and fail-closed scanned.
Only clean images with matching put/head metadata become usable references.
Replacing/failed uploads never overwrite historical files.

### Explicit saved-version PDF generation

Template saving always succeeds or fails independently from PDF generation.
New saved versions start `pending`; no unsaved draft generates an artifact and
there is no worker or automatic generation on save.

The explicit Generate PDF action uses the guarded, multilingual A4 renderer and
the exact saved version. Its Blob is uploaded to the version-specific endpoint
with the saved source digest and fixed renderer identity `stellergo-a4-v1`.
The raw body has the same 10 MiB/configured bound and timeout as photos. PDFs are
untrusted input: the existing isolated PDF parser, active-content refusal,
resource limits and clean malware-scanner result are mandatory. Matching
private put/head metadata is required before ready.

**Trust boundary:** the source digest binds the requested immutable version and
the renderer identity is a client assertion. Neither is server-side verification
that PDF pixels/text match the saved snapshot. File safety and custody checks
are not clinical validation or a semantic rendering attestation. The endpoint
is narrowly tied to an existing Stellergo saved version, not a generic arbitrary
document-attachment API.

A per-version database row lock serializes verification/publication. The first
committed ready file wins; later/concurrent uploads return it without replacing
bytes or creating another version. Renderer failures have a fixed failure-state
endpoint; it cannot demote ready. Verification/storage failures record `failed`
while the template remains saved, and explicit retry uses that same version.
Unknown uploads are reconciled by reloading exact-version status or safe retry,
never by inventing a failed save. A crash before metadata commit can leave an
unreferenced immutable private object; no cleanup/deletion job is introduced.

Ready reopen/download/print use retained PDF bytes. Snapshot preview while
pending uses saved text and saved-version photos only. Existing A4 blank cover,
three authored language columns, saved row order, glyph refusal and browser
multilingual shaping remain; no clinical defaults, results or interpretation
are introduced. Download Logs metadata remains the existing Super Admin-scoped
`stellergo/template/PDF` event, not document content.

## Forward transition and ancestry

Historical `0129_stellergo_templates`, `0130_it_shipping_address` and
`0131_it_abroad_letter` source remains unchanged.
The new **prepared** successor is:

`0131_it_abroad_letter` → `0132_stellergo_library`

An empty installation reaches the original four-table schema through historical
ancestry, then consolidates to two in the successor transaction. A populated
four-table installation follows exactly the same forward transition:

1. Lock old relations and rename the old current-template table transactionally.
2. Create the two final tables; import every retained version, plus any current
   version not represented in history. Conflicting current/history identities or
   snapshots fail explicitly rather than choosing silently.
3. Import library identities from **explicit per-template row IDs**, never
   similar translated names. Separate template rows remain separate entries.
   Existing same-row history supplies its latest authored selection; historical
   template text/photo snapshots stay frozen. Imported `revision=1` is an import
   baseline, not a reconstructed clinical/catalogue edit history; snapshots
   carry `source_kind=legacy_snapshot` provenance.
4. Preserve original revision IDs as provenance, every successful-save receipt
   including its original snapshot, and every photograph metadata/key. Unreferenced
   draft/replaced photographs become clearly incomplete retained library entries;
   no translation or upload timestamp is invented. No object is moved/read/deleted.
5. Compare version, receipt and retained-photo inventories before retiring the
   three redundant relations and old current-table storage. Any mismatch aborts
   the transaction. Apply immutable-content and constrained-PDF guards.

The successor is classified `operator_only`; migration integrity hashes are prepared source only.
They do not approve execution or advance development. Account/system readiness
recognize the exact successor, check its two-table guards and retain all
predecessor capabilities without expecting the retired four tables at that head.
Predecessor four-table readiness remains separate, so preparing this source does
not break an older approved identity schema.

**Coordination:** scheduling restoration and the staged document ancestors remain
separately owned/approved. Do not run this successor merely because another
operation approves scheduling or shipping. Any activation must review the entire
actual ancestry and current schema, including those effects, and coordinate its
target rather than editing `0129` or independently advancing the shared target.

## Prepared verification cases — not executed

Database-free examples are prepared in
`artifacts/api-server/backend/tests/focused/test_stellergo_library.py`.
They cover language cardinality, duplicate/mixed selections, authored-name
refusal, hostile keys, PDF source mismatch, ready replay, scanner failure and
private metadata mismatch.

A separately authorized verification pass should additionally cover:

| Area | Cases and expected evidence |
| --- | --- |
| Migration | Disposable empty full ancestry and populated four-table restore, including multiple versions/receipts and orphan uploads. Exactly two final tables; compare every original text/label/order/actor/receipt/photo key and checksum; guard refusal and inventory-abort behavior. No heuristic name merging or file moves. |
| Revision races | Select A revision 1, edit A elsewhere, save must 409; mounted row survives, explicit refresh/review then save revision 2 snapshot. Stale library edit/photo attachment must not overwrite. |
| Completeness | Missing one selected translation, blank/symbol-only name, missing photo, spoofed image, scanner unavailable and language retirement; identify affected row/language, never fall back or translate. |
| Snapshots | Rename/retranslate/rephoto library after saving v1, create v2; reopen both and verify v1 text, labels, order and old asset checksums stay unchanged. |
| Pagination | At least 26 logical templates with different version counts; latest-only results, accurate total and boundaries without duplicate logical IDs. Search library beyond first page. |
| Save replay | Hold original save response, retry same global request ID after a newer version; return original version. Different actor/body/logical ID must 409; delayed first create must not duplicate. Verify legacy delayed request digest compatibility. |
| PDF lifecycle | Saved/pending versus failed/ready shown separately. Bad/active/encrypted/oversized PDF or unavailable scanner stores no ready metadata. Put/head mismatch and storage exceptions retain saved version and explicit retry. |
| PDF concurrency | Two uploads held at the version lock; only one ready key commits. Retry with different bytes returns that ready metadata; failure callback cannot demote ready. Disconnect before/after metadata commit; no overwrite or extra version. |
| Custody | Historical library and template photo read, exact-version PDF read, missing/corrupt object and checksum mismatch. Every unauthorized role/unauthenticated read/write denied before bytes consumed/returned. Hostile UUID/version/key/media/filename inputs rejected. |
| Rendering | All supported complex scripts, unsupported glyph refusal, 3-column order, long rows, page breaks, saved heading, blank result/cover fields and preview/print/download parity. Ready reopen must not invoke renderer/current catalogue. |
| Drafts | Keyboard ordering/search, errors with labelled focus, narrow view, session renewal, unknown save and conflict review, navigation guard and photo double-pick; unsaved edits remain mounted. |
| Readiness | Exact successor with any predecessor capability missing must fail; existing approved predecessor remains compatible; retired tables at successor fail capability readiness. |

Real loading recovery requires separate explicit activation approval, completion
of its reviewed migration/readiness evidence, then an authenticated Stellergo
listing **and** saved-version PDF store/read check. A health socket, generated
contract, source review or successful schema change alone is insufficient.

## Name-entry layout and optional translation assistance

The library editor now has an editor-scoped entry/photo overview and bordered,
two-column printed-name grid, stacking below 800px. Its language picker remains
separate from the translation controls. The internal library search name is not
the printed English source. Other Stellergo screens retain their existing styles.

`POST /v1/admin/stellergo/name-suggestions` accepts only `english` (1–240
Unicode code points), `source_language_id` and 1–10 distinct
`target_language_ids`. All are Language Master identities, not client-supplied
language names or array positions. The source must resolve to active English;
every target must resolve to an active supported language. Names are matched by
exact NFKC/case-normalized catalogue labels, not inferred from native labels,
approximate spelling or row position. Supported labels/codes:

English/en (source only); Hindi/hi, Marathi/mr, Bengali/bn, Gujarati/gu,
Tamil/ta, Telugu/te, Kannada/kn, Malayalam/ml, Punjabi/pa, Urdu/ur, Odia/or,
Assamese/as, French/fr, German/de, Spanish/es, Portuguese/pt, Arabic/ar.
Unsupported labels remain fully manual. Historical saved-language label lookup
still works; translation additionally rejects inactive/deleted languages.
Support means this adapter accepts the code, not verified linguistic accuracy.

The endpoint freshly validates protected Super Admin authorization, consumes
the existing durable attempt ledger (five requests per rolling 15 minutes,
both actor-scoped and global across workers), revalidates after that quota
commit and releases database locks before network I/O. It revalidates again
before returning suggestions. It writes no library/template revision, name
or provider result. Only hashed quota references enter the existing ledger.
No new tables, migrations, grants or development target changes are included.

### Provider setup — not enabled or exercised

The prepared server-only adapter uses OpenAI Chat Completions, the fixed
`https://api.openai.com/v1/chat/completions` HTTPS endpoint and `gpt-4.1-mini`.
It requests strict JSON-schema output, disables response storage with
`store: false`, performs no retries, bounds output to 2,000 tokens/32 KiB,
and applies a 20-second overall deadline plus shorter connection/read timeouts.
Redirects and environment-derived proxies are disabled. There is no configurable
provider URL, browser credential, paid provisioning or service activation.

Reference: [OpenAI Create chat completion](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create).
Provider availability, pricing and retention terms must be reviewed by the
operator before enabling. `store: false` is not a zero-retention guarantee.

After explicit provider/data-sharing/cost approval, an operator can configure
`STELLERGO_TRANSLATION_API_KEY` through workspace secrets and explicitly set
`STELLERGO_TRANSLATION_ENABLED=true` in the server environment. Neither was
configured in this task. No credentials should be placed in chat, frontend
variables or tracked files. Enabling/restarting any service remains separately
approved work. Without both settings the endpoint honestly reports unavailable,
and users can still type and save names.

Only the requested English term and fixed supported language codes are sent
alongside fixed translation instructions. No catalogue IDs, search name, existing
translations, photographs, patient data or complete records are sent. This is a
blank-library authoring feature; users must not place patient information in the
English field. Request text, provider bodies/errors and credentials are not logged
by this feature.

The provider is instructed to translate meaning, never transliterate, identify
species, infer clinical meaning or guess abbreviations. Ambiguous, unknown or
unreliably translatable terms return a fixed request-to-clarify message with no
suggestions. Provider refusal, malformed/duplicate/missing/extra target output,
blank/symbol-only/oversized names, failures and timeouts return fixed safe
messages. This is conservative author assistance, **not** a guarantee that all
ambiguity will be detected or a clinical identification service.

### Review, acceptance and async boundaries

`Suggest names` is explicit; unsupported languages are labelled manual-only.
An empty English source produces guidance without a provider request. Results
are editable review text, never automatically inserted into draft fields.
Each language has separate acceptance/dismissal. Populated fields show the
current text and require `Accept and replace draft name`; no silent replacement.
Accepted names use the original validation and explicit Save revision path.
Accepting one keeps the remaining review items; it never saves or generates PDFs.

Requests and review are tied to the exact draft ID/revision, search name,
language IDs and printed values. Source/target/draft edits, save/photo frozen
states and conflicts invalidate review; requests are aborted with sequence and
snapshot guards against late responses, including responses after unmount.
Only the explicit acceptance transition preserves remaining suggestions against
its newly updated snapshot. The existing unknown-save lock, optimistic revision
checks, conflict review, navigation protection and private photo flow remain.
Translation transport failures never become an unknown-save outcome.
Saved templates, historical snapshots and PDFs are not changed or translated.

### Evidence boundary for this change

Only focused source/diff inspection, syntax-only parsing, the offline scoped
OpenAPI exporter and scoped Stellergo code generation were used. No regression,
release or completion suites, build/typecheck wrappers, development verification,
database operations, provider requests, browser runs or managed workflow
starts/restarts were performed. Runtime translation, authorization/rate behavior,
signed-in layout, keyboard behavior and narrow-screen rendering have **not**
been verified. Existing readiness/migration activation work remains separate.

## Library language filters and operational activation

The reusable library now has combined name, Language and Status filters. The
language picker pages through Language Master identities referenced by saved
library texts, including retired labels; choosing one matches only its nonblank
authored value. It does not request translations. Filtering applies before
counting and pagination. Filter changes reset the page, and a refreshed page
that is no longer in range moves to the last available page.

Operational Active/Inactive is separate from Complete/Incomplete. Activation
lives in the existing library JSON snapshot. Missing historical status means
Active, without a backfill, table change or migration. New name saves explicitly
start Active; existing name saves retain the saved status. Photo writes preserve
the snapshot, including its status.

`POST /v1/admin/stellergo/allergens/{allergen_id}/status` accepts only
`expected_revision` and `status`. It reuses protected Super Admin authorization,
the library advisory lock and the row revision check; a successful write advances
the same library revision and timestamp without revalidating historical names.
The existing retained-photo/revision database guard remains unchanged.

The listing keeps one pending status operation across filter/page changes.
It disables other status actions and does not automatically repeat a failed
request. Conflict/unknown outcomes offer a latest-entry read; only a newer
revision closes the original revision against a delayed write. An unchanged
read does not prove an uncertain save failed. An explicit original retry uses
the identical status and revision; after any first commit it is rejected as
stale rather than saving twice. The UI reports current state without claiming
an unproven actor attribution.

New template choices and all-matching collection reads request only Active
entries. Eligibility checks retain the independent completeness requirement.
The template-save service locks selected library rows and rejects inactive
entries even in direct requests, with a review message that preserves draft
content. An explicit row refresh also leaves an inactive row's draft content
unchanged. Existing successful-save receipt recovery runs before current
eligibility checks, so recovering a previously committed version is not a new
selection. Saved-template reads, frozen snapshots, photographs and PDF reads
were not changed.

### Checks and activation boundary

Regression suites, release checks, builds, typechecks and completion validation
commands were **not run**, as requested. The only mechanical source work was
syntax-only parsing, whitespace inspection, offline scoped OpenAPI export and
scoped client/schema generation. Contract inspection found semantic changes only
to the library list, its language/status endpoints and their library schemas.

One unauthenticated screenshot reached the Admin login page. It did **not**
verify the signed-in library layout, responsive controls, actions, persistence,
filter queries, concurrency, authorization or historical PDF behavior at
runtime. No browser interaction suite or live mutation was run.

No services were started/restarted, no database migration or seed was executed,
and no release activation/deployment was performed. This change requires no
database migration on an already initialized two-table library. Loading the new
backend process and frontend bundle remains a separately approved operator
step; the existing library readiness prerequisites still apply.
