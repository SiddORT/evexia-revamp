# Doctor Patient Mapping — prepared source only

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
