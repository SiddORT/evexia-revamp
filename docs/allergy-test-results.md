# Allergy Test Results workflow

## Clean results entry — source delivery only

The entry choices are now **Enter manually** and **Parse PDF**, with a visible
saved-template selector (no automatic template selection). Choosing a saved
version renders its complete ordered form. The main row has one **Histamine
Wheal** and one **Saline Wheal** field. Independent control Erythema values remain
mounted in optional details, including retained values after reopening. Saved
multilingual labels remain visible beside compact measurements; name corrections
and explicit control association are available without displaying item UUIDs.

### Complete control associations

The optional result-input template selection now accepts `controls`, an object
mapping saved item UUIDs to `histamine` or `saline`. The draft keeps every source
item in saved order. Associated items render their exact labels and a reference
to the shared controls, not duplicate measurement inputs or allergen rows.
An all-nonblank-label exact English control match can initialize an association;
mixed/unrecognized labels are not translated or fuzzy-matched. Known conflicting
or unresolved control labels require explicit association. Blank allergen names
still require correction. Reassociation uses participant confirmation; existing
row measurements/source evidence are transferred only through that confirmation,
and switching back to allergen entry retains the independent shared controls.

At save, `rows` contains only allergens in source order. The server reads the
immutable source version and requires every identity exactly once across these
rows and `template.controls`, rejects foreign identities and known opposite-control
associations, and retains the links with the encrypted template evidence. Shared
control provenance remains validated against this appointment's ready report.
Reopening reconstructs the ordered form from the retained projection and links,
not the current template library. Missing/empty `controls` preserves old canonical
retry bodies; old template and template-less result reads are not converted.
No table, migration, historical rewrite or template-library change is included.

### Match-first findings

Readable parsed proposals show an immediately visible **unreviewed, not saved**
summary. Duplicate/invalid names or invalid measurements are excluded from this
summary and remain in mapping/source details for explicit correction. Only one
unambiguous readable Histamine proposal can enable calculation. Matching compares
integer millionths (six-place decimal strings), without rounding or binary-float
subtraction. For Histamine `10`, only `9`, `8`, `7` match, not `6`, `9.5`, `10`,
`11` or `7.000001`. Blank, zero and invalid Histamine have an unable-to-calculate
state, separate from a valid calculation with no matches.

Saved insights prioritize only exact matches from the server's authoritative
saved rankings and name the saved revision. Other measured and missing allergens
remain in **All results**, with controls separate. Erythema is displayed
independently and never classifies Wheal. A short adjacent rule note makes clear
that these are not diagnoses, clinical severity or treatment advice.
Source evidence, explicit mapped imports, participant review/save, original
participant authorization, frozen retries, stale revision guards and separate
revision-bound Doctor clinical review retain their prior boundaries.

**Verification boundary for this cleanup:** source inspection only. The narrow
offline OpenAPI exporter and direct client/validator generator produced the
changed source contract without a check/build wrapper or server startup. No
tests, regression/release checks, builds, typechecks, lifecycle wrappers, service
starts/restarts, preview restoration, screenshots, migrations, real uploads or
result writes were performed. Signed-in rendering, responsive/focus behavior,
actual parsing, control round trips and save/retry behavior remain unverified.
Older verification notes below are historical, not evidence for this cleanup.

## Dedicated recording journey — source delivery only

Appointment details now keep the saved appointment, MR confirmation and explicit
Conducted action together. **Record results** (or **Edit results** for a saved
revision) opens a dedicated page instead of scrolling through a combined page.
The original MR and Doctor use the same four exact participant-scoped views:

- `/{mr|doctor}/allergy-tests/:id` — appointment and saved-result/review summary.
- `/{mr|doctor}/allergy-tests/:id/results` — choose **Enter manually** or **Parse
  PDF**; only the selected work area is shown.
- `/{mr|doctor}/allergy-tests/:id/results/review` — review/correct the draft,
  explicitly acknowledge participant review and **Save reviewed results**.
- `/{mr|doctor}/allergy-tests/:id/insights` — current loaded saved revision only,
  with saved controls, original-source access, provenance, revision history and
  the independent revision-bound Doctor clinical-review action.

Both shells key the result workspace by participant identity and appointment,
not child URL or session-renewal epoch. All work areas remain mounted (hidden
when not selected), retaining draft values, selected File objects, imported
suggestions and explicit mapping choices. Recognized navigation within this
appointment, including browser Back/Forward and breadcrumbs, retains that owner
without a discard prompt. Truly leaving a guarded appointment still uses the
existing platform confirmation; tab close/reload keeps the native unload guard.
Only recognized child paths are admitted; a guessed appointment still requires
the unchanged server participant authorization.

Templates are optional and their selector is directly visible. An unavailable catalogue offers
retry and template-less entry without blocking manual entry or PDF parsing.
Template selection/replacement and naming-language confirmation retain their
existing rules. Pagination is shown only for multiple pages.

The PDF path distinguishes a selected file, processing outcome, retained original
PDF, unaccepted parsed suggestions, explicit import into an unsaved draft, and an
acknowledged saved measurement revision. Upload alone never claims verified
results. The private local extraction, PDF-only 10 MiB/12-page limits, explicit
source/destination selection and unresolved upload/processing controls are
unchanged. Review warns about an unacknowledged selected PDF or suggestions not
yet imported. Source documents remain available in a collapsed disclosure during
review and on saved insights.

Successful acknowledged saves (including an established pending-save outcome)
name their saved revision and offer **Get insights**. With an older saved
revision and an unsaved draft, insights explicitly exclude the draft. With no
saved measurements, insights show an explanatory unavailable state. Rankings and
exact Histamine x−1/x−2/x−3 matches still come from the unchanged saved-result
response, with independent Erythema, missing/unresolved controls and prominent
non-diagnostic wording. Viewing insights does not save or clinically review.

The appointment-only capability fallback still offers saved appointment details
and MR confirmation, without enabled result actions or inferred empty history.
No API policy, persistence, clinical formula, migration, activation or deployment
was changed for this journey.

**Verification boundary:** the changes were inspected as source only. No tests,
regression/release checks, builds, typechecks, startup/lifecycle wrappers,
service starts/restarts, preview restoration, migrations, real uploads or result
writes were run. A read-only screenshot of the already-running Doctor entry URL
reached the sign-in page only; no sign-in or preview restoration was performed.
Signed-in rendering, keyboard/browser history behavior, responsive layout,
upload/extraction and actual saves remain unverified at runtime. The historical
check outcomes below do not verify this delivery.

## Template-based entry extension — source delivery only

The original appointment Doctor and MR can read a **minimal saved-template
projection** on Allergy Test details. This is not access to the Super Admin
Stellergo authoring workspace, its allergen library, photographs, retained PDFs,
storage keys, receipts or administrative provenance. No protected authoring
endpoint/grant was changed.

- `GET /api/v1/allergy-tests/{appointment_id}/templates?limit=25&offset=0`
  returns at most 25 latest-version choices plus paging metadata.
- `GET /api/v1/allergy-tests/{appointment_id}/templates/{template_id}/versions/{version}`
  returns only the immutable version's ID, version, name, heading, ordered
  language IDs/names and ordered item IDs/texts. Both reads revalidate the
  appointment's original participant boundary before reading any template.
- Template-storage failure is an explicit unavailable/retry state, not an empty
  catalogue. The current form/retained labels remain usable. The selector has
  loading, true-empty, unavailable, refresh and bounded previous/more states.

Selection is an unsaved draft operation. It creates all saved items in order
with missing Wheal/Erythema values and independent missing Histamine/Saline
controls. It never copies measurements from another result or patient.
All three exact saved label cells remain visible, including blanks. The first
saved language initially supplies clinical names; changing that naming language
requires platform confirmation and preserves measurements and source references.
A blank name does not fall back to another language. Blank/all-blank labels,
duplicate names, reserved control names, invalid names and names exceeding the
existing 200-character clinical limit require explicit participant resolution
in the separate clinical-name field. No rows are dropped and labels are not
truncated or translated. Template item IDs are independent of clinical names.
Template rows cannot be removed or supplemented within template mode;
template-less entry remains available after explicit form replacement.

The entry choices now switch the visible manual or private PDF work area on the
dedicated recording page without unmounting either. Both paths retain values,
report/file selections and mapping choices. Replacing a nonempty form/template, changing its clinical naming
language, replacing a selected file, importing suggestions, attaching source
evidence, reloading over draft edits and discarding edits use the existing
platform confirmation. Pending operations freeze draft controls; failed/stale
template loads never replace the current form. Selecting or refreshing templates
never saves results.

PDF ingestion, malware scanning, custody and local extraction are unchanged:
PDF only, 10 MiB (or a smaller configured limit), 12 pages, no external/cloud
OCR or AI transfer. Every suggestion in template mode starts **unmatched**.
The participant must select an exact item or separate control; no positional,
fuzzy-name or inferred-translation matching is used. Duplicate selected
destinations stop the import, and unreadable/empty measurement proposals cannot
be imported as completed results. Existing measurements/source references are
replaced only by explicit reviewed import, with missing cells disclosed.
Extracted names are no longer silently shortened to fit clinical limits.
Unmatched/unreadable lines remain in Source lines, where the participant can
attach an actual page/row reference to a chosen form destination **without
copying any name or measurement**, then manually correct values in the form.
The server still checks every source reference against the same appointment's
ready report/evidence.

`AllergyResultInput` adds an optional `template` selection
(`id`, `version`, `language_id`) and optional per-row `template_item_id`.
For a templated save, the server requires every source item once in exact saved
order and a language actually present in that version. It reads the immutable
source itself, rather than trusting caller-supplied labels, and freezes its
minimal projection as `template_evidence` **inside the existing encrypted result
revision**. No new table, column, migration, seed or backfill was added.
Multilingual evidence uses compact Unicode JSON in the existing encryption/AAD
domain; old escaped JSON remains readable. Successful-save replay omits absent
new fields from legacy canonical payloads and is checked before template reads.

Details return the retained projection as `results.template`; reopening restores
it and its row associations without reading today's library. The saved-results
panel separately discloses the retained labels even while another template is
being drafted. Historical template-less results are neither converted nor
required to select a template. Participant review remains mandatory for saves;
original-Doctor clinical review remains separate and bound to the saved revision.
Exact Histamine offsets, missing-value handling and ranking are unchanged.

An unknown save outcome keeps its frozen identical retry payload, including
template/version/item associations. A reload that does not prove the pending
request was the latest saved result does not unlock or discard that retry.
Failed reloads retain the current draft and optimistic revision. PDF files and
ambiguous upload references survive path/template changes and unsuccessful
reloads; a successful matching report read can reconcile the selected upload.
Session verification pauses controls while preserving the mounted draft.
Appointment navigation remounts the entry workspace so old template responses
cannot populate another appointment.

### Evidence and runtime prerequisites for this extension

This delivery is source preparation and source/contract inspection, **not
confirmation of actual signed-in preview availability**. No preview restoration,
screenshot, workflow start/restart, migration, activation or deployment was
performed. No regression/release checks, test suites, builds, typechecks or
startup/post-merge wrappers were run. Historical results elsewhere in this
document are not new verification of this extension.

The scoped offline FastAPI contract exporter and direct Allergy Results client/
validator generator were used solely to produce source contracts, without the
package codegen wrapper that chains typechecking. Inspection of parsed contract
changes found only the two participant template reads and their result/template
schemas; unrelated contracts were retained.

Actual availability still requires the existing result capability and saved
Stellergo template storage in the target database, an already authorized service
refresh to load this source, and (for uploads/scans) the private local storage,
clean scanner and local extraction dependencies described below. Missing
template/extraction support is not permission to activate shared migrations,
seed data, relax custody or claim that OCR succeeded. Any runtime restoration or
exercise of patient-result flows requires separate approval.

## Delivery and activation boundary

This extends the existing Doctor/MR appointment workflow. It does not grant staff
or Admin access to results, change Patient Master permissions, or add booking,
notification, rescheduling or cancellation operations.

The coordinated development target is now the exact results-only successor
`0135_allergy_results`. This is **prepared source**, not evidence that the original
development preview has migrated or refreshed its services. The approved original
development lifecycle may apply only this reviewed path from
`0134_spotlight_category_merge`; never activate it from a task fork.
Do not run `alembic upgrade head` or activate the unrelated testimonial-consent
branch or its `0136_allergy_consent_merge` source join. See
[the preview restoration handoff](allergy-results-preview-restoration.md).
The new endpoints probe
their own columns and retention guards. The exact, completely unactivated
predecessor provides an explicitly labelled **appointment-only** details page:
MR confirmation stays available while reports/results/Conducted recording are
unavailable. It does not present empty results as real history. Partial or broken
successor capabilities fail closed. Existing booking/listing and MR confirmation
remain on their prior persistence/notification contracts.

The explicitly recognized successor inherits predecessor account and health
readiness probes. Recognition is not execution or approval of that migration.

The Doctor breadcrumb now recognizes the existing UUID details route as
Dashboard → Schedule Allergy Test → Allergy Test, without using patient names
or granting access to any additional route.

## Participants and retention

Detail pages are `/mr/allergy-tests/:id` and `/doctor/allergy-tests/:id`.
Authorization uses both the originally saved user and MR/Doctor identities on
every detail, mutation and report read. A subsequent Doctor/MR or Patient mapping
change does not change those original participants or grant directory access.

Conducted is independent retained evidence for a confirmed appointment. It does
not change the confirmation version, confirm pending appointments or dispatch
mail. The first actor/time wins under an appointment row lock; repeated and
competing participant requests return that evidence.

Results are immutable encrypted revisions. Explicit participant entry review is
required for every save. Clinical review is an independent original-Doctor-only
marker bound to exactly one revision. An edit never inherits the previous review.
Controls, allergen rows and extraction evidence use authenticated encryption in a
separate AAD domain with the existing directory keyring. Key rotation/retention
therefore must keep the keys needed for historical appointment evidence.

## Private PDF custody and recovery

Raw PDF uploads go to `POST /api/v1/allergy-tests/:id/reports?request_id=:uuid`.
They do not use multipart or the generic patient/order file lifecycle. A report
belongs to exactly one appointment and its actor/request reference is bound to
the uploaded byte digest. Retrying that reference never creates another report;
changing its file or appointment is rejected.

The separate logical key is `allergy/<appointment-uuid>/reports/<report-uuid>.pdf`
in the configured private **local** storage root. No cloud migration, public URL,
generic FileRecord, generic download grant or externally hosted viewer is used.
Generic `/files` routes cannot resolve these report IDs; storage's existing
no-follow, private-directory, immutable-publication protections are reused.

Source reads recheck the original participant and the appointment/report link,
require a clean, ready report, and verify its exact length and SHA-256 digest.
The client receives a no-store PDF Blob and revokes viewing URLs on close,
unmount or actor change.

Limits: 10 MiB raw request/file (or a smaller configured upload limit), 12 pages,
20 report attempts and 200 result revisions per appointment, 200 allergen rows
per revision, and 2,000 extracted evidence lines. The global ASGI body counter
recognizes only the exact PDF-upload route; JSON result requests keep their
existing 1 MiB boundary. Existing authenticated file quotas apply to uploads
and source reads. Existing cross-process file-operation slots bound concurrent
PDF validation, scanning, local OCR, storage and source retrieval.

Processing reserves an encrypted digest-bound record before filesystem work.
Malformed, encrypted, active/embedded-content, oversized or unreadable PDFs are
not exposed. A clean malware scan is mandatory; unavailable/infected/error
scanner outcomes do not become readable reports. An extraction failure after a
verified safe upload leaves the original source available and asks for manual
entry. Parser/provider diagnostics and original filenames are not exposed.

If processing is interrupted, the reservation remains visible. The explicit
**Check processing outcome** action lets either original participant close an
attempt older than three minutes without reselecting its bytes. Retrying the
**same file and request** after three minutes closes an unfinished attempt as
failed; a late original response cannot publish over that terminal outcome.
Selecting a new file/request is explicit. An interrupted post-storage attempt
may retain unreachable private bytes; this task intentionally does not introduce
an unapproved cleanup/deletion job or remove retained report evidence.

## Local extraction and its prerequisites

Extraction is entirely local. No AI endpoint, external OCR API or patient
document transmission is used.

Python dependencies already used by the project (`pypdf`, `defusedxml`, Pillow)
provide bounded validation. Local executable prerequisites are Poppler's
`pdftotext`/`pdftoppm` and **Tesseract with an English language pack** for scanned
pages. Provision/verify these in the actual runtime through the existing
package-management process as part of a separately approved activation.
Tesseract was not installed or activated on the shared runtime by this task.
If an executable is missing, the source remains private and manual entry works;
the UI does not claim successful handwriting extraction.

A Python isolated child receives bytes over stdin, a restricted environment and
explicit package search roots, not credentials or a shell command. The child has
memory, CPU, file-size, descriptor, object/depth, decoded-output and page bounds.
The parent enforces a 10-second validation and 65-second extraction deadline.
Each local Poppler/Tesseract invocation has its own shorter deadline. OCR renders
at most a 2,000-pixel longest edge and limits OpenMP to one thread.

PDF dictionaries, escaped names and compressed objects are inspected, not only
raw-byte keyword matches. Forms, actions, embedded files and script content are
rejected before source publication. The existing bounded PDF parser and malware
scanner are also retained.

Text/OCR row association is page-local and geometric, requiring recognizable
Allergen/Wheal/Erythema column headers. It does not shift a later measurement
into an empty cell. Ambiguous/non-numeric and low-confidence OCR measurements
stay missing. Raw source line, page, row and method are retained. Every proposal
is marked uncertain; selecting and importing it is explicit, replacement of
existing draft values needs confirmation, and saving needs a new review.
Handwriting quality is not guaranteed. Printed advice, grades and diagnosis or
treatment recommendations from a report are not interpreted or reused.

## Exact requested rule

Measurements are decimal strings, not binary floats. A numeric cell accepts a
nonnegative value up to 1000 with up to six decimal places; excessive precision
is rejected, never rounded. Blank is missing, not zero.

For a positive, present Histamine Wheal `x`, the **only** requested matches are
Wheal values numerically equal to `x−1`, `x−2` or `x−3`. For Histamine `10`, `9`,
`8`, and `7` match; `6`, `9.5`, `10`, `11`, and `7.000001` do not. `9.000000`
is exactly the same numeric value as `9` and matches without rounding.

All measured allergens remain visible in descending numeric Wheal order,
including nonmatches and zero. Input order breaks exact ties deterministically.
Missing Wheal rows remain separate at the end. Histamine and Saline are separate
controls, never ranked allergens. Missing/zero Histamine disables calculated
flags without blocking a saved incomplete entry. Invalid/unreadable Histamine
text can be saved separately as an **unresolved control**, never a numeric
measurement; it also disables flags. Invalid allergen/Erythema numeric syntax
remains an editable draft error. Erythema is independent and is never used to classify
Wheal. The interface says explicitly that this requested rule and ranking are
not a validated diagnosis, severity scale or treatment instruction.

## Focused verification

All fixtures are synthetic; the supplied handwritten patient report was inspected
privately for layout only and was not copied into application data or fixtures.

Run the isolated backend/parser checks:

```sh
PYTHONPATH=artifacts/api-server/backend python -m unittest discover \
  -s artifacts/api-server/backend/tests/focused -p test_allergy_results.py -v
```

This creates and destroys its **own Unix-socket-only PostgreSQL cluster**. It
never uses configured DATABASE_URL, shared schema activation or business data.
It executes the new migration, row locks and retention triggers for real; the
pre-existing identity/directory readiness layer is replaced with synthetic actors.
It covers ownership after remapping, guessed identities, Conducted/edit races,
stale review, manual-only results, exact decimals/sorting, encrypted snapshots,
safe source custody, source provenance, parser rejection, missing scanner,
request limits and narrow Doctor route admission.

```sh
pnpm --filter @workspace/evexia-portal run test:allergy-results
pnpm --filter @workspace/api-spec run codegen:allergy-results
```

Frontend helpers/transport checks cover manual drafts, independent columns,
explicit extraction adoption, source references, raw PDF transfer, no automatic
mutation replay, and rejection of late decoded responses after logout.
The scoped generator deliberately preserves unrelated curated API outputs.
The repository-wide generator currently encounters an unrelated missing
HTTPValidationError reference in the Product Category tag-suggestions contract.

The repository-wide `pnpm run typecheck` currently fails on pre-existing duplicate
`AdminDashboardOptionsResource` declarations and a duplicate
`GetPatientAssignmentHistoryParams` export. Do not interpret that as a passing
full-project typecheck. Scoped generated-client checking and the portal production
build are the separate checks for this delivery.

These checks are not a real signed-in MR/Doctor browser acceptance test, a real
handwriting OCR-engine benchmark, live scanner verification or shared-runtime
activation. Those distinctions must remain explicit in handoff.

### Completion gate status

The configured repository-wide release validation was attempted and did **not**
pass. Examples include
`python3 -B scripts/local-release-checks.py run api-password-recovery`
(`saved_smtp_missing`),
`python3 -B scripts/local-release-checks.py run api-shared-phone` (older MR
fixtures missing explicit responsibility scope),
`python3 -B scripts/local-release-checks.py run api-staff` (older fixtures
submitting now-automatic Employee Codes), and
`python3 -B scripts/local-release-checks.py run api-allergens` (older fixtures
missing required low-stock thresholds). Other configured stages failed or timed
out, including `python3 -B scripts/local-release-checks.py run services`.
These earlier failures were not fixed by changing unrelated business rules.

The completion review identified an appointment-confirmation regression before
schema activation. That regression was fixed with the explicit appointment-only
capability state described above. A focused disposable predecessor-schema check
now opens a pending MR appointment, calls the unchanged confirmation service,
verifies idempotent notification intent, and confirms that neither the schema
revision nor missing result tables were activated. The complete focused suite now
passes 17 backend and 11 frontend checks, plus scoped client typechecking and the
portal production build.

The user subsequently instructed: "do not run any regression and release checks
and complete the task." All release-check workflows were stopped, the unfinished
wider test-fixture repairs were removed, and further configured regression/release
validation is intentionally skipped for completion at the user's request.
The earlier focused results above remain the available evidence, not a claim
that the wider release suite passed. No shared schema activation or deployment
was performed, and signed-in browser acceptance and real handwriting OCR remain
unverified as disclosed above.

Final source synchronization retained the separately staged testimonial-consent
work. The DDL-free `0136_allergy_consent_merge` joins the two source histories
without advancing the development contract or admitting the combined revision
through the account-readiness boundary. Combined activation requires its own
operator review; this source join is not permission to execute either feature
or its staged ancestors.
