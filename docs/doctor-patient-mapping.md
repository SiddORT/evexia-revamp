# Doctor Patient Mapping — prepared source only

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
