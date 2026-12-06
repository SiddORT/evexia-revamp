# Doctor Patient Mapping — prepared source only

## Named Doctor investigation — development read-only findings

The accessible development snapshot contains exactly one case-insensitive,
trimmed name match for **Test Doctor Immuno portal**, saved Doctor number
**DR-005**. A bounded scalar name-only read examined all five Doctor records,
including tombstones; no Patient names, contacts or clinical fields were read
or included in this handoff.

Observed saved facts:

- The Doctor is active and not deleted. Its saved MR and that MR's Zone both
  exist, are active and are not deleted. It meets the existing destination
  eligibility rule; no extra verification or location requirement applies.
- One explicit Doctor portal account link exists. This is linkage evidence,
  not a successful login or a claim that the account/session is usable.
- **Zero nondeleted Patient directory rows reference this Doctor's stable
  UUID**, across all Patient statuses. The Doctor-self list and count use this
  same UUID predicate and deleted-row exclusion. The shared directory and
  unfiltered mapping list likewise have no current Patient rows for it.
- The first unfiltered mapping page contains seven Patients: one with an
  eligible Doctor and six with unavailable saved Doctor references, across
  three other Doctor identities. Those six Patients' saved Doctors are
  deleted; their linked MRs are also deleted and inactive. Their Zones remain
  active. These are not null/unmapped Doctor references, and none points to
  DR-005. The existing projection retains the saved Doctor labels and reports
  the deleted Doctor and missing/deleted MR warnings.

Therefore, **in the inspected development snapshot**, the named Doctor has no
heading because it has no saved nondeleted Patients, not because it fails
eligibility. No retrieval defect was demonstrated. No code, status, mapping,
MR/Zone assignment, ownership or history change is warranted by these facts.
Creating a Patient or changing an existing relationship requires separate
explicit approval and must not be used merely to force a heading to appear.

### Environment and verification limits

The development SQL connection and the application's normal configured
database connection both reported `heliumdb`, revision
`0134_spotlight_category_merge`. The already-running local API and this
workspace's routed development-preview origin returned identical public
release identities reporting that schema. The seven-row distribution agrees
with the described screenshot, but that agreement and a public source/schema
identity do **not** prove the screenshot's original signed-in origin, account,
database connection or response. No screenshot origin or reusable authorized
read session was available for that final comparison. No login, session
replacement, credential inspection or authenticated mapping/Doctor-portal
request was performed.

Counts and relationship facts were read directly with narrow SELECTs; the
application-configured inspection used an explicitly read-only transaction,
a five-second statement timeout and rollback. Source inspection confirmed:

- Mapping filters and counts apply saved Doctor UUID and eligibility before
  paging or bounded encrypted search; grouping uses only returned Patients.
- Refresh restarts paging/continuation and reloads Doctor choices. Search
  sections retain unknown totals and explicit continuation rather than
  claiming complete counts.
- Saved unavailable references remain distinct from null Doctor references.
  Request failures render an error/retry state rather than a valid empty list.

These are source findings, not executed UI or endpoint validation. Rendered
labels, filters, refresh, paging and authenticated Doctor portal behavior
remain runtime-unverified. To investigate a contradictory signed-in view,
first identify its exact development origin and authorized saved Doctor
identity; then compare only its bounded read responses and counts. Do not
repair or reassign records on the basis of a name or this snapshot.

No regression/release checks, tests, builds, typechecks, completion-validation
wrappers, code generation, service/workflow starts or restarts, migrations,
production access, data writes or automated post-merge validation were
initiated. Twenty-one pre-existing release-check wrappers were found running
at entry and stopped; their earlier execution cannot be claimed absent.
Existing API and preview services were left running.

## Current Doctor visibility correction — source only

Current eligibility means exactly the existing new Patient assignment rule:
a nondeleted active Doctor with a nondeleted active MR whose saved Zone is
nondeleted and active. Names, sample/demo labels, verification, Doctor location
completeness and the Patient's retained owner are not additional eligibility
tests. No pictured record has been classified from live data or from its name.

Patient projections now include `doctorAvailable` and
`doctorUnavailableReason`, evaluated against the saved Doctor's relationship
before projecting the Patient's independent saved MR owner. Tombstone names
remain readable; a missing Doctor has an explicit missing-record reason.
Only a null Doctor reference is genuinely unmapped.

Doctor-wise ordinary headings contain eligible Doctors and their actual saved
Patients. Other nonnull references appear together under **Saved unavailable
assignments**, with the saved Doctor label and reason on each row. Patient-wise
rows and assignment reviews disclose the same unavailable status. Change,
explicit unmap and history controls retain their existing permission checks;
immutable history labels are unchanged.

The Mapping filter now offers all assignments, eligible assignments (`mapped`),
saved unavailable assignments (`unavailable`) and genuinely unmapped Patients.
Doctor UUID filters additionally require current eligibility, so a stale
selected Doctor cannot masquerade as a current filter destination. Clear that
filter to see its Patients in the unavailable section. These predicates apply
before SQL totals/pagination and before encrypted bounded-search scanning.
All-assignment totals still include every nondeleted Patient exactly once.
Group counts remain page/section counts, not global Doctor totals. Refresh
restarts the Patient listing at the first page/search section and refreshes
Doctor choices; a shortened final page is clamped to the new last page.

The shared Patient Doctor choices endpoint now applies the same eligibility
predicate before counting, paging or encrypted scanning. Its `items` are only
eligible choices, never supplemented with an extra retained item.
`include_saved` resolves separately as `savedChoice` (including tombstones) for
the controlled label and fresh destination review; a missing reference resolves
to null and retains the editor's saved-label fallback. It is not a selectable
destination or part of the matching total. An unchanged saved reference remains
readable without granting it new-assignment eligibility. Opening the selector
refreshes choices; pending/failed loads invalidate previously resolved metadata.
The existing write-side assignment validation, version/destination checks and
unchanged-reference exceptions are untouched.

Only source and diff inspection was performed for this correction. No tests,
regression/release checks, builds/typechecks, completion-validation wrappers,
code generation, runtime/API/browser probes, screenshot capture, workflow or
service actions, migrations, seeders, live-data changes, deployment or automated
post-merge validation were run. FastAPI schemas are the updated contract source;
generated OpenAPI/client snapshots were intentionally not regenerated under
this execution restriction. The mapping uses its existing handwritten transport.
Runtime behavior, concurrency, rendered layout and accessibility remain
unverified and require separate authorization to validate.

## Doctor Patient Master creation extension — source only

The Doctor portal now prepares fresh shared-directory Patient enrollment at
`/doctor/patients/new`. This is not a Doctor mapping-management permission.
The Doctor-specific POST body reuses the Admin enrollment fields and validators
but omits `doctorId`; extra properties are forbidden, including MR ownership,
Doctor assignment, code, ID and edit/version metadata. The service revalidates
the session, derives the Doctor from that identity, then holds the existing
policy, actor, graph, Doctor, Zone and MR-owner locks through fresh enrollment.
Existing new-assignment eligibility is reused without historical-retention
exceptions. Missing/inactive MR/Zone ownership produces a creation error, not
an ownership selector or inferred replacement.

The normal encrypted insertion path allocates PAT numbers and records initial
mapping evidence and actor/session audit atomically. The create response exposes
only ID/code, never Admin contact/relationship projections. Existing mapping,
edit, deletion, transfer, historical and Admin/MR authorization rules remain.

Doctor language choices expose only bounded current names; Doctor PIN assistance
reuses the existing fixed provider, quota, response/cache bounds and post-I/O
reauthorization. Geography remains the bundled local catalogue. No Doctor
reference endpoint, MR chooser or Admin directory calls are introduced.

The shared form preserves field validation and drafts on failures, prevents
concurrent submits, and never automatically repeats a save. Unknown outcomes
pause further saves until the user leaves to inspect Patient Master. Temporary
session verification retains the hidden, inert draft. Confirmed success
unmounts the form, returns to Patient Master and fetches the scoped list again.
Listing and count still exclude deleted and other Doctors' Patients, while
showing honest active/inactive status with existing paging and recovery states.

Only source and diff inspection was performed. No tests, checks, codegen,
builds/typechecks, completion-validation commands, browser/API/runtime probes,
service/workflow actions, migrations, activation or deployment were run.
The OpenAPI source includes the new contracts; generated clients are intentionally
untouched because generation invokes typechecks. Runtime behavior remains
unverified and needs separately authorized validation.

Admin destination: `/admin/masters/doctor-patient-mapping`. Existing Patient
read capabilities control access; Patient edit controls mutations. This adds
no MR or Doctor mapping-management permission and no browser-local overlay.

## Current relationships and access

- Each Patient directory row has one nullable current Doctor FK.
- Unmapping explicitly clears only that FK. The Patient identity and its saved
  `assigned_mr_id` remain. The previous MR retains existing Patient/document
  read access under the unchanged active-owner/file-policy checks; no other MR
  gains access. An unavailable retained owner is not silently reassigned.
- Mapping/remapping derives the owner from the eligible destination Doctor.
  The review shows the destination MR; the request supplies its reviewed UUID.
  A changed destination MR rejects the save instead of silently moving access.
- Retained ownership is not order eligibility. Shared new-order references
  exclude null-Doctor Patients for both Admin and MR callers. Existing saved
  order snapshot exceptions, payments, financial ownership and document
  metadata are unchanged. No document is deleted or rewritten.
- Later transfers of the former Doctor select only currently linked Patients,
  so an unmapped Patient's retained MR is not transferred with that Doctor.

## Persistence, history and compatibility

The prepared `0118_patient_doctor_mapping` migration follows the existing
`0118_doctor_invitations` migration, preserving Doctor account/session storage,
and permits null Doctor links
and creates encrypted append-only assignment evidence. It captures current
Doctor and actual saved MR owner in keyset batches, including deleted directory
rows. Baseline recording time is not an original assignment time; the original
actor, assignment date and reason are explicitly unknown. Existing Doctor–MR
evidence is not edited. `0119_patient_mapping_merge` is a DDL-free optional
ancestry join through `0119_doctor_staged_merge`; the main target does not
activate unrelated staged branches. Readiness and encryption maintenance retain
both Doctor account and Patient assignment guards.

Creation, create-only import and MR order registration still require a Doctor.
They record initial evidence in the same transaction. Patient Master link
changes and Doctor-driven owner transfers use the same event writer as the
mapping page; no-op assignments do not create another event. Details-only
edits of an already-unmapped Patient retain null Doctor and the saved MR.
The generic Patient edit path cannot explicitly unmap a mapped Patient.
Unmapped export rows have blank Doctor reference/registration/name fields;
they are not automatically re-importable without an eligible Doctor, and
import does not restore or alter existing records.

Assignment writes use existing authorization, graph, Doctor, MR and Patient
locking, expected Patient versions, server-owned actor/time and atomic audit
events. The page requires current-state/history reconciliation after stale,
network-uncertain or server-uncertain saves and keeps drafts. Patient Master
also supports a current-state reload and history review without remounting its
form or discarding entered values. Saves never retry automatically.

History is protected by update/delete/truncate guards. Readiness inherits all
predecessor probes and checks the nullable FK and new guards. Offline Directory
maintenance authenticates/counts the new immutable archive, retaining original
keys rather than rewriting evidence. Historical encrypted field contracts
and historical migrations are unchanged.

## Bounded contracts

- `GET /api/v1/admin/patients/mappings`: Patient name/ID encrypted bounded
  scan, Doctor UUID, Patient status and mapped/unmapped filters. Ordinary pages
  have SQL counts; encrypted search sections expose scanned candidates and
  a continuation cursor, not an invented complete result count. Doctor groups
  explicitly describe the currently loaded subset, not all linked Patients.
- `POST /api/v1/admin/patients/{id}/assignment`: nullable `doctorId`,
  `expected_version`, reviewed `expected_mr_id` when changing Doctor,
  optional explanation, explicit `confirm_unmap`.
- `GET /api/v1/admin/patients/{id}/assignment-history`: bounded offset/limit,
  immutable before/after Doctor/MR, authenticated actor, recording time,
  supplied explanation and honest baselines.

The authoritative FastAPI export was merged only for Patient contracts and
direct offline generation was used, without the codegen wrapper's typecheck.
The generation postprocessor retains unrelated reviewed exports and validators,
including declarations previously added outside the main generator.

## Verification boundary

Only scoped source/static syntax inspection and offline contract generation
were performed. No regression suites, release checks, automated test suites,
typechecks/builds, startup/release gates, managed workflow restoration, runtime
requests, browser/screenshot checks, migrations, live writes or deployments
were run. Persistence, concurrency, authorization in a running environment,
visual layout and accessibility remain runtime-unverified.

No fresh-database catalog fingerprint or passing release evidence was invented.
The existing fresh-install catalog/release evidence is not certification for
this new target; a separately authorized runtime validation must establish it
before activation. This document is not migration or deployment approval.
