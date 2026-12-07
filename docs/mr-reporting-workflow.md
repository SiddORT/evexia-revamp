# MR reporting workflow

## Original-preview read compatibility repair

After the consent merge, bounded read-only inspection found actual revision
`0136_allergy_consent_merge` with Admin reporting still absent. The original
single-revision compatibility rule therefore rejected MR reads again.
Read compatibility now also admits this exact reviewed consent-only join and
the two-head Allergy Results/consent state immediately preceding it. Those
migrations do not change MR reporting storage. All existing absence and exact
validated-constraint checks remain mandatory; partial installs and unknown
future revisions remain blocked. This does not enable Admin reporting writes
or apply any migration.

The earlier read-only inspection confirmed the original development database was
at `0135_allergy_results`, with one nondeleted MR and no Admin reporting column,
foreign key or target guard. The merged feature's unconditional readiness gate
therefore blocked even ordinary listing/detail reads.

Listing and detail authorization now admit this exact predecessor only when the
Admin reporting inventory is wholly absent and the two original validated
reporting constraints remain. Their shared projection (including bounded search)
does not select the absent column. No historical Admin links are invented: the
predecessor cannot store that field. Existing saved MR/Staff parent projections
remain intact.

All mutation/import/reference-choice entry points retain the full reporting
readiness requirement. Unknown revisions, partial installs and wrong-type
columns still fail explicitly. This restores reading, not schema activation or
new Admin relationships. No migration is authorized by this compatibility fix.

The existing saved MR was projected and validated against `MRDirectoryResponse`
inside a read-only database transaction without exposing its contents. The API
was reloaded using its existing preview-only command; the original routed
version endpoint now serves the corrected source and unauthenticated MR listing
still returns 401. No database mutation, migration, test suite, regression/release
check, build or typecheck was run. The signed-in MR Master screen was not
independently exercised. Add/edit/import and Admin-parent choices remain blocked
pending separately approved activation; only the displayed read failure is
addressed here.

The later consent-join repair was likewise confirmed by projecting the one saved
MR against `MRDirectoryResponse` inside an explicitly read-only transaction.
Only the preview-only API service was reloaded, retaining scanner supervision
and disabled background workers. No migration, record change, regression/release
check, build, typecheck or email was initiated for this repair. The signed-in
screen remains independently unverified.

## Delivery boundary

This delivery prepares source and an additive migration only. No workflows or
previews were started/restarted, no runtime requests or browser verification were
performed, and no suites, regression/release checks, builds, typechecks, migration
commands, activation, deployment or post-merge automation were run.
Runtime behavior, responsive layout and migration application remain unverified.

The coordinated development schema target and startup configuration are
unchanged. The prepared migration is `0136_mr_reporting_admin`, based only on
`0135_allergy_results`. It does not depend on or approve the separately staged
Spotlight consent/revision branches. An operator must review and separately
authorize application of this exact successor; do not use unrestricted
`upgrade heads`. MR Master operations fail explicitly until its required column,
constraints and account-target guard exist.

Readiness accepts this exact successor only and then follows all predecessor
probes. No arbitrary later head is admitted. The checked-in OpenAPI source is
updated. Client generation was not run because its wrapper runs prohibited
typechecks; this form uses the existing handwritten session-guarded transport,
not generated clients. Regenerate derived clients in a separately authorized
verification session before using them for the new field.

## Configure a chain after approved schema application

1. Open **MR Master**, then Add or Edit the highest MR.
2. In **Assignment & work**, choose **Reports to → Admin**, then explicitly
   select **Super Admin · Account ID: …**. Save. Reopen to inspect the saved
   relationship; the MR list and cards also show the Admin account parent.
3. Add or edit each regional/area MR, choose **Reports to → MR**, search the
   highest MR's name or actual User ID, select that MR, and save.
4. For each field MR, select its immediate saved MR manager in the same way.
   “Highest”, “regional/area” and “field” illustrate an organization; they are
   not mandatory designations or ranks. Multiple MRs may share one parent.
5. Choose **No parent — clear relationship** or **Clear reporting parent** to
   deliberately remove a parent. **Keep saved parent** restores the original
   relationship in the current draft without discarding unrelated form edits.

Selecting a different parent type does not replace the relationship. Save is
blocked until a matching parent is explicitly selected or the relationship is
explicitly cleared. Browsing, search failures, territory changes and asynchronous
reference hydration never clear or assign a parent.

## Data and access boundaries

- MR choices are active, nondeleted, exclude the edited MR, and use the existing
  encrypted bounded search (at most 500 candidates per section, 100 results).
  Continue search explicitly when later sections may match. No Zone/HQ/Area or
  designation matching is required.
- The Admin option is the protected active system account, not a dummy MR or
  arbitrary Staff account. Its account UUID is a relationship identifier, not
  a login credential. No personal name, email or password is invented/exposed.
- `reportingAdminId` references `users.id`; `reportingManagerId` references an
  MR directory record; historical `reportingStaffId` retains its existing
  meaning. Request validation, saved-reference checks and a database constraint
  enforce at most one parent. New Staff links remain rejected.
- Admin identity is checked on writes and by a migration-owned target guard.
  MR writes retain lifecycle, self/cycle checks, graph serialization, optimistic
  record versions, audit attribution and separate territory validation.
- The existing encrypted reporting-parent label slot stores either MR or Admin
  labels. Its ciphertext/AAD and historical encryption inventories do not change.
  Response fields keep Admin and MR labels separate.
- Old edit clients omitting the new Admin field retain it. A conflicting parent
  replacement is rejected rather than silently removing the unknown link.
- Existing historical MR/Staff links remain visible and retained on unrelated
  edits, including inactive/deleted links; replacement or clearing is deliberate.
- Only saved MR-to-MR links feed the established direct-report summaries.
  Admin references cannot satisfy that MR-ID predicate. No recursive rollups,
  new dashboards, permissions, Doctor/Patient/order access, approval routing
  or notifications are added.
- CSV/XLSX entry and backup contracts include **Reporting Admin Account ID**,
  and exports include the distinct saved **Reporting Admin Name**. Admin UUIDs
  never enter MR/Staff columns or resolve by human labels. All previously
  accepted entry/backup header shapes remain accepted with absent Admin = null.
  Imports remain reviewed, create-only, cycle-checked and digest-bound; they
  do not reassign existing records. Invalid Admin targets are rejected.
- No saved record was bulk reassigned. The migration adds only a nullable
  reference and guards, with no data backfill; downgrade refuses silent loss.

## Source-only trace

Reviewed the changed paths for empty parents, cross-territory MR selection,
same-batch import dependencies/cycles, type switches, stale choice responses,
failed hydration, explicit clearing, old-client field omission, historical
Staff retention, forged/inactive Admin targets, saved-label projection and
CSV/XLSX header compatibility. These are source traces, not passing test results
or evidence of a successful save, reopen, import or migration.
