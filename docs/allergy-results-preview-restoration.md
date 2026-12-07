# Allergy Results development-preview restoration

## Template-entry extension does not restore preview

The template-based Allergy Result entry source adds no schema migration and does
not authorize running any of the restoration steps below. Its participant
template selector, version evidence and reviewed PDF mapping are documented in
[Allergy Test Results](allergy-test-results.md#template-based-entry-extension--source-delivery-only).
The target must already have the existing results capability and saved Stellergo
template storage. A missing template store must show unavailable/retry, not seed
or activate itself.

For this extension no workflow was started/restarted, no preview/screenshot was
opened, and no shared migration, activation, startup/post-merge operation or
deployment was performed. Regression/release checks, test suites, builds and
typechecks were intentionally not run. Source/contract delivery must not be
reported as actual signed-in preview availability or as a verified OCR import.
Existing local scanner/storage/Poppler/Tesseract prerequisites still apply.
Runtime refresh/restoration or patient-result verification is a separate
approval scope, not an automatic completion action.

## Current delivery: prepared source, original preview not restored

This work advances the coordinated development declaration, generated application
schema constant and development integrity target together to
`0135_allergy_results`. No migration bytes, policy classifications, encryption,
authorization, confirmation, retention, clinical calculations or result-entry
contracts were changed. Existing account readiness and system readiness already
check the results columns/retention guards, then walk every predecessor probe.
The obsolete predecessor-pin compatibility exception was removed; normal
readiness now requires the declared results-only revision.

The actual Doctor details route already mounts the shared participant-scoped
results screen. Its breadcrumb map now recognizes that same exact UUID route
and links back to Schedule Allergy Test rather than saying Page unavailable.
The existing disclosed appointment-only fallback is retained on the exact
completely unactivated predecessor. Partial/damaged schemas still fail closed.
No warning was hidden and no availability flag was forged.

## Observed evidence and limits

- At inspection, all configured release and artifact workflows were `not_started`;
  the process inspection found no release wrapper, startup synchronizer, Vite or
  Uvicorn process. No workflow was started or restarted.
- A bounded read-only transaction on the task workspace's configured development
  endpoint reported exactly `0134_spotlight_category_merge`.
  `allergy_appointments` exists; `allergy_conducted`,
  `allergy_result_revisions`, `allergy_clinical_reviews` and `allergy_reports`
  are absent. `spotlight_disclosures` is also absent.
- This is **not original-preview evidence**, even if a fork's connection matches
  the checked-in endpoint name. No original preview URL/session or original
  lifecycle control was available for an authorized existing-page read.
  Its running source revision, exact database revision, rendered breadcrumb and
  result capability remain unverified. No patient records were queried.
- No migrations, activation, compatibility checks, regression/release checks,
  tests, builds, typechecks, browser automation, screenshot-triggered preview
  restoration, production access, uploads, clinical writes, appointments or
  email sends were performed.

## Original-development activation handoff

Execute only in the original development workspace after merging this source,
not in the isolated task executor and not against production/VPS.

1. Keep the Project run button and all `release*` workflows stopped: `.replit`
   groups release checks under Project. Do not use a screenshot or preview
   restoration action that could auto-start the entire workflow group.
   Inspect the original workspace's current startup/post-merge files first.
   `scripts/post-merge.sh` installs dependencies, refreshes integrity metadata
   and invokes the automatic synchronizer; the checked-in version does not
   call compatibility/release checks. Do not run that broad hook just for
   verification. An automatic post-merge execution must be observed separately,
   not assumed to have succeeded.
2. Obtain narrowly scoped original-target evidence before any lifecycle action:
   the already-running `/api/v1/version` identity (if serving), the exact
   `public.alembic_version`, and the four result relations above in a read-only
   database transaction. Retain the independent checked-in database binding;
   do not regenerate it from the connected database. Do not print credentials.
3. Proceed automatically only if the original database is exactly
   `0134_spotlight_category_merge` with all four result relations absent, or
   already exactly `0135_allergy_results` with intact capability/readiness.
   The former has precisely one pending migration, `0135_allergy_results`,
   whose only parent is `0134_spotlight_category_merge`. It creates empty
   result/report evidence tables and guards, without backfill or sends.
   If the revision is different, multiple, ahead, or partially activated,
   stop and reconcile actual ancestry/capability first. Do not downgrade,
   stamp, drop partial evidence, reclassify held ancestors or upgrade to head.
4. In that original workspace, retain the existing automatic migration
   lifecycle. If post-merge has not already synchronized successfully, its
   narrow schema-only operation from the repository root is:

   ```sh
   APP_ENV=development python -B scripts/development-sync.py
   ```

   This is an activation command, **not a verification command**. It preserves
   the bound endpoint/cluster/database checks, source hashes, graph planning,
   transaction/advisory/table locks and full readiness postcondition. It does
   not invoke compatibility or release wrappers. For the predecessor above,
   require its committed output to name only `0135_allergy_results` in
   `applied`; an already synchronized target has an empty `applied` list.
   Neither `0135_testimonial_consent` nor `0136_allergy_consent_merge` belongs
   to this target's ancestry. Their bytes remain integrity-tracked but excluded.
5. Refresh only the original API and web services as necessary, never Project.
   The checked-in API artifact uses `EVEXIA_PREVIEW_ONLY=1` with
   `scripts/start-development-api.sh`: synchronization is skipped there,
   Uvicorn lifespan is off and background notification/document/expiry workers
   remain disabled. Synchronization therefore must have completed separately.
   Do not silently switch to normal lifespan processing for this repair.
   With local uploads enabled the wrapper also owns the existing scanner child;
   a scanner outage must remain fail-closed. The web's Vite startup runs no
   release/compatibility suite. Recheck actual original commands before use.
6. Read the original running version and readiness endpoint only, and reopen an
   existing authorized Doctor/MR appointment in its existing signed-in session.
   Require `results_available: true` in that existing details GET and the
   Conducted/private report/manual entry areas on the page (pending appointments
   retain confirmation-dependent disabling). Confirm the Doctor breadcrumb
   labels the page Allergy Test. Do not click Conducted, Save, Doctor review,
   upload, reconcile processing or notification actions for verification.
   Do not fetch private report bytes: that endpoint writes a read-audit event.
   No fresh login or clinical fixture is necessary or authorized.

## Remaining dependency limitations

### Doctor saved-template access repair

The original preview logged 403 responses for the appointment-scoped template
listing even while appointment details returned 200. The central Doctor gate
omitted both existing template-read endpoints. It now admits only GET for the
exact appointment UUID `/templates` route and the exact template UUID/version
route. The endpoint still validates the positive supported version range.
Participant authorization, fresh identity, original appointment scope and
results readiness remain in the service; no general Stellergo library access,
template writes or cross-appointment grant was added.

This repair does not modify appointments, results, templates or schema.
Regression/release checks, builds and typechecks were not run. Signed-in template
selection and clinical saving have not been independently exercised.

Schema availability does not prove upload/OCR readiness. Private report handling
still requires configured local private storage and clean malware scanning.
Poppler/Tesseract and its English language data must exist for local extraction;
missing extraction support must remain honestly disclosed and manual entry
remains independent. This repair neither installs dependencies nor relaxes any
storage/scanner guard. No report processing or clinical save has been exercised.

Completion of this source preparation must not be described as restoration of
the original preview until the original-target observations and existing-page
read above have actually succeeded. Regression/release checks remain explicitly
prohibited for that activation and its verification.
