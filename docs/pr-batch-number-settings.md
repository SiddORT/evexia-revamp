# PR Batch Number Settings

## Both-environment recovery — confirmed in existing sessions, 2026-12-05

### Final outcome and verification boundaries

- **UAT:** restored only the approved initial `(1,1,NULL)` singleton on the
  independently identified production-designated target. The operator command
  reported success after commit. The user confirmed Manual loads without error
  in Settings and **Error cleared, entries kept** in the existing Purchase
  Received draft after the explicit batch-default retry.
- **Replit preview:** the valid initial singleton was left unchanged. The user
  confirmed Manual loads without error in Settings and **Error cleared,
  entries kept** in the existing Purchase Received draft.
- Both environments retain Manual as the authoritative saved mode. No new
  automatic policy was selected. Intentional settings save/reload and automatic
  allocation behavior were **not exercised**; no temporary shared-policy
  changes, synthetic receipt creation or allocation consumption was used for
  verification. Existing optimistic-save and unknown-outcome safeguards were
  not modified.
- No historical batches, receipt history, allocation identities, counters,
  encryption keys, permissions or signed-in sessions were changed by the
  recovery. No code deployment, Git push, migration, service restart, normal
  startup/post-merge runner or notification send was invoked by the agent.
- Source/diff inspection, bounded read-only observations, the explicitly
  approved user-run UAT write and the user's existing-session confirmations are
  the evidence. No test/build/typecheck/release command was launched by the
  agent. Unexpected externally started release wrappers were stopped; their
  prior execution cannot be claimed absent, as detailed below.

### Subsequent UAT operator inspection

**Actual UAT repair result:** after explicit one-row approval and execution of
the fixed-target operator command, the user reported
`UAT_BATCH_RECOVERY: MISSING_CONFIGURATION_RESTORED`. The command prints this
only after the recovery transaction commits. This establishes the initial
singleton restoration on the checked UAT target, not merely source readiness.
The reused transaction leaves counters, allocations, receipts, keys,
permissions and sessions unchanged. The user then confirmed authenticated
**Load saved settings** in the existing UAT session: **Manual loads without
error**. This verifies UAT's saved-policy read after repair. An intentional
policy save/reload and automatic PR allocation remain unverified; no new
mode/prefix save or allocation was authorized.

### Subsequent Replit-preview observations and unexpected automation

After UAT's authenticated-load confirmation, a new process inspection found
15 release wrappers and already-running frontend/API processes. These were not
started by the agent. All 15 wrappers and their three present descendants were
stopped immediately; the follow-up process scan reported zero remaining release
wrappers. Their execution before discovery was not audited, and **absence of
regression/release execution in the environment cannot be claimed**. The agent
did not invoke a test, workflow start/restart, migration or startup wrapper.
The task's initial process inspection had found none of these processes.

Read-only `/api/v1/version` requests to the exact supplied preview origin
`https://9bd1d1ea-b7fe-4e8b-8aa6-02e5591a96a0-00-4nbv234okadk-urodfe5m.sisko.replit.dev`
and the already-running local API on port 8080 both returned HTTP 200 JSON,
without redirect, and the same reported identity: schema
`0124_it_order_documents`, source
`bc46aff070bafdd39897703b12a763c950cf9a981f1f79fc7a0b41ec1e4eca77`.
This now connects that preview origin to the observed API identity; it is not
an authenticated batch-policy read.

A further bounded read-only development SQL observation still found primary
database `heliumdb`, cluster `7689828272860483604`, OID `16384`, revision
`0124_it_order_documents`, the valid `(1,1,NULL)` singleton and no counters or
allocations. No development write is justified or applied. The exact preview's
authenticated **Load saved settings** result was subsequently confirmed by the
user: **Manual loads without error**. Both environments' saved-policy reads
are now confirmed. The development singleton was not deleted, rewritten or
reseeded, and no service restart was performed by the agent. The user's later
existing-draft confirmations for both environments are recorded in the final
outcome above. Intentional policy save/reload and automatic allocation remain
unverified; no temporary policy change, synthetic receipt or test allocation
was used to obtain evidence.

### UAT diagnosis and approved recovery record

The user supplied terminal output from the UAT checkout after running the
read-only inspection. It reports:

- Backend container `evexia-backend`, configured image
  `newuatallergyevexiain-backend`, image ID
  `sha256:ece648cda212a7c3a181b23e3ec30d45c2ae5972c8b016208033b5fa9b23781e`,
  network `newuatallergyevexiain_default`.
- Backend configuration `APP_ENV=production`, endpoint `postgres:5432`,
  database `newevexia_db`; connection reports primary and database OID `16389`.
- Actual Alembic revision `0131_it_abroad_letter`; all three batch tables
  exist. The settings query returns **zero rows**. Counters and allocations
  report no rows.

Together with the signed-in UAT 503 screenshot, this confirms a missing
singleton on the operator-inspected backend database, rather than absent batch
tables. The database revision is distinct from the public endpoint's declared
schema; do not downgrade, stamp or migrate to make those labels equal.
At this intermediate stage the operator output had not established the PostgreSQL cluster identifier,
active reverse-proxy binding, initialization/restore provenance or latest saved
batch policy. No repair had yet been executed. Empty operational tables do not
prove that settings were never saved.

The user subsequently confirmed that Batch Number Settings were **never
successfully saved on this UAT**. This is operator-provided usage history,
not proof that a restored/copied database never contained a saved policy.
The user then confirmed that the UAT database was **created fresh**, not
restored or copied. These explicit history attestations, together with the
missing settings row and empty operational tables, support the canonical
initial-marker recovery path. Independent cluster identity, PR encryption
configuration validation and explicit production-designated one-row write
approval were then outstanding. No write approval was requested or inferred
from either history answer.

The user's final read-only inspection subsequently reported:
`PR_KEY_CONFIGURATION_VALID: True`, `RECOVERY_MODULE_PRESENT: True`,
`DATABASE_CLUSTER: 7695689362652876835`, and
`READ_ONLY_INSPECTION_COMPLETE`. This validates PR key configuration shape and
separation using the existing backend code; it does not claim decryption of a
nonexistent saved policy. The preceding script required production mode and
the exact endpoint `postgres:5432/newevexia_db` before reading this cluster.

The user explicitly approved the one-row UAT restoration after reviewing the
target, initial Manual marker, preservation boundaries and no-check/no-deploy
limitations. This is not approval for a policy save or preview restoration.

Approved recovery plan, subsequently executed as recorded above: a separately UAT-approved
operator entry point binding the reviewed backend image, endpoint, cluster
`7695689362652876835`, database OID `16389` and revision
`0131_it_abroad_letter`, restoring only `(id=1, version=1,
payload_ciphertext=NULL)`. Reinspect under writer exclusion; refuse changed or
unexpected target/state and keep an existing valid singleton unchanged.
The initial marker additionally requires counters and allocations still empty.
Reuse the transactional recovery operation rather than invoking the
development-only CLI or spoofing its environment. Do not deploy, restart,
migrate, test or change any other records. This proposed initial Manual marker
is justified by the user's fresh/never-configured attestations, not inferred
from empty counters. No settings mode/prefix save is part of this proposal.

The development-only command remains ineligible because this runtime is
production-designated. The standalone one-operation entry point is
`scripts/recover-approved-uat-batch-settings.sh`, executed from the approved UAT
checkout with `--approve-initial-marker-recovery`. It is not wired to any
workflow, HTTP route, startup, migration or post-merge runner.

This script pins the previously observed backend image and network, resolves
the immutable container ID before `docker exec`, requires actual production
mode without `REPL_ID`, checks the exact configured endpoint, validates PR key
configuration and pins the installed recovery-library SHA-256. It calls the
existing `recover` transaction; it does not duplicate the SQL or invoke that
module's development-only `main`. The shared library's legacy envelope field
`workspace_id` carries the truthful UAT checkout scope for this separate
entry point, not a fabricated Replit ID. The development CLI and all its
original-workspace/environment guards remain unchanged. No environment
override, deployed-file replacement, new image or service restart is used.

The script accepts only this already-reviewed initial marker and fixed target;
it does not offer arbitrary snapshots, mode/prefix inputs or alternate targets.
It suppresses SQL logging, never outputs ciphertext or keys, and prints success
only after transaction commit. Lock contention, source/image/target drift,
unreadable existing policy or newly present allocation evidence blocks the
operation. After an uncertain connection outcome, reinspect before retrying.
Source preparation alone was not evidence of execution. The subsequent
user-run committed result and authenticated load/draft confirmations are
recorded above. No deployment or broader runner is authorized.

### Earlier observations in this continuation

**Historical state before the operator repair; superseded by the final outcome above.**
Neither reported environment had then been established as repaired. The earlier
development recovery command was not executed or extended. No demonstrated
recovery-code defect was found: the missing singleton must be diagnosed on the
actual affected database before choosing a recovery path.

### Environment-specific observations

| Target | Observation in this continuation | What it does not prove |
| --- | --- | --- |
| Accessible task-fork development database | Connection classified as current Replit-managed development. Read-only metadata reports primary `heliumdb`, cluster `7689828272860483604`, OID `16384`, revision `0124_it_order_documents`; all three batch tables exist; exactly one bounded settings row, `(id=1, version=1, payload_ciphertext=NULL)`; no counters or allocations present. | Physical identifiers and a healthy copied marker do not map the affected original signed-in preview to this fork. No repair was applied. |
| Affected Replit development preview | No app process or release-check process was present in the initial process inspection. No workflow or preview was restored. The configured API preview path is `/api`; source routes batch settings through `/api/v1/admin/purchase-received/batch-settings`. | The affected browser origin, serving process/source and authoritative database are not independently confirmed. Its singleton state remains unknown. |
| `https://admin-uat.allergyevexia.in` | A single unauthenticated read-only GET of `/api/v1/version` returned HTTP 200, JSON, with server header `nginx/1.18.0 (Ubuntu)`. Its reported release is format `1`, contract `evexia-preview-2026-10`, schema `0124_it_order_documents`, source `abd2936d5c82d7de4a617fdb1f68889c506b9efd715bbb3c4d65abab1dee040b`. | This is a server-reported runtime identity, not independent image/checkout verification or the actual database revision. It does not establish singleton presence, decryption, authenticated access, or PR allocation behavior. |

The platform reports no active Replit publication for this task workspace.
That does not identify or disprove an independently hosted UAT deployment.
Repository Compose/nginx source describes frontend `/api/` proxying to
`backend:8080` and a separate PostgreSQL service; this is not confirmation of
the running UAT topology. Historical operator documentation names checkout
`/var/www/admin-uat.allergyevexia.in`. No approved VPS connection or UAT database
connection was available in this continuation; GitHub deployment secret names
are not access to their values or permission to run that deployment.

### Automation boundary inspected before service interaction

**Subsequent user-supplied browser evidence:** the UAT screenshot shows the
signed-in Settings page at
`https://admin-uat.allergyevexia.in/admin/settings?tab=batch-numbers`,
with GET
`https://admin-uat.allergyevexia.in/api/v1/admin/purchase-received/batch-settings`
returning **503 Service Unavailable**, alongside the exact visible
“Batch Number Settings configuration is missing” message. This establishes the
affected UAT origin and failed request; it does not independently identify its
database or supply the latest saved policy. The previously requested original
preview origin has also been supplied through preview context, but its serving
backend/database has not been inspected or restored.

- `.replit` Project workflow fans out into release checks. It was not started.
- The managed API launcher regenerates schema metadata and runs
  `development-sync.py`; it was not started, restarted or invoked directly.
- `scripts/post-merge.sh` installs dependencies and synchronizes schema; it
  was not invoked.
- `.github/workflows/deploy.yml` runs release validation and Docker
  initialization checks on push to `main`, then deploys/migrates on the VPS.
  No push, workflow dispatch, deployment, image build or service replacement
  was performed.
- No tests, harnesses, regression/release/completion wrappers, builds,
  typechecks, readiness suites, migrations, synthetic receipts, settings
  saves, allocations, logins, notification sends or screenshots were run.

### Required next action, before any write

1. Supply the exact affected original preview origin and an independently
   approved mapping to its running API/source and database. Do not restore its
   normal workflow merely to inspect it: startup can synchronize schema and the
   Project workflow can launch prohibited checks.
2. An authorized UAT operator must independently confirm the active checkout,
   backend image/source identity, proxy target, database endpoint/name,
   primary cluster/OID and actual Alembic revision. Confirm whether UAT is
   production-designated. Do not expose `.env`, passwords, keys, connection
   strings, container environments, ciphertext or business records.
3. On each confirmed target, obtain only bounded read-only metadata: presence
   of the three batch tables; up to two settings rows projected to id/version/
   null-payload flag; counter/allocation existence. Review initialization,
   restore and settings-change provenance independently. If ciphertext exists,
   authenticate it inside the target using its existing PR keys without
   printing it or its decrypted contents.
4. If the singleton is absent, obtain the exact latest authoritative encrypted
   settings row and original version through private operator custody, or
   reliable never-configured evidence. Empty counters and this fork's initial
   marker are insufficient. Do not extract a policy from allocation tokens,
   guess Manual, reset anything or rewrite a valid record.
5. Use the existing development command only if its original-workspace,
   endpoint and provenance guards genuinely match. UAT is **not eligible** for
   that development-only entry point. Once UAT's actual target, state and
   approvals are available, determine whether a separately approved UAT
   recovery entry point is needed; preserve equivalent target binding,
   encryption validation, latest-state evidence, writer exclusion and
   existing-valid-record no-op safeguards. Never spoof `APP_ENV=development`
   or remove workspace guards. Any production-designated write or required
   code deployment needs separate explicit approval; ordinary deployment
   remains out of scope.
6. After a confirmed eligible repair, use the user's existing authorized
   sessions: **Load saved settings** preserves kept Settings edits; compare
   them against the loaded version before an agreed intentional save.
   **Retry batch defaults** preserves entered PR values and reuses any pending
   allocation identity. Do not refresh/discard a kept receipt draft, create a
   receipt or consume allocations merely for verification. A deliberate retry
   in an automatic mode can allocate numbers and must be intentional, not a
   read-only probe. Agree the desired policy before any settings save.

Authenticated policy load/save/reload and automatic PR defaults remain
**unverified on both reported targets**. Existing policies, versions, counters,
allocations, receipts, encryption keys, permissions and sessions were not
modified. The task remains blocked on actual-target access/mapping and, if a
missing singleton is confirmed, authoritative recovery provenance and any
required environment-specific approval.

## Missing-singleton recovery — development inspection, 2026-12-04

**The reported signed-in failure is not established as repaired.** The task
workspace's accessible database already has the valid initial singleton. No
database writes, repair execution, login, session replacement, key changes,
migrations, readiness checks or service restarts were performed by this work.

### Observed state, not an assumption about the affected browser

Bounded read-only development queries established:

- `DATABASE_URL` was classified as the current Replit-managed development
  connection. Physical metadata matched the historical development binding:
  database `heliumdb`, cluster `7689828272860483604`, database OID `16384`,
  primary, revision `0124_it_order_documents`.
- All three public batch tables exist. Settings contains `(id=1, version=1,
  payload_ciphertext=NULL)`, the canonical migration-owned Manual marker.
  No ciphertext or business rows were selected for output.
- Counters and allocations are empty; counter scope count is zero. The
  table statistics also reported zero inserts/updates/deletes, but those
  resettable statistics are **not** evidence that settings were never configured.
- An unauthenticated, read-only request to the already-running local API's
  `/api/v1/version` reported schema `0124_it_order_documents` and loaded source
  `b8a06156f6492397695c993a4e2bde840c3085f96f4af0b703d371605e7a6548`.
  This is this workspace's local process, not proof of which process or database
  serves the user's already-open signed-in browser.
- Historical activation documentation records the initial marker at 0045. It
  does not establish the latest settings on another target or authorize restoring
  Manual after later settings may have been saved.

**Unexpected pre-existing automation:** the first process inspection found
21 `scripts/local-release-checks.py` wrappers already running. They and their
three then-present descendants were terminated immediately; a subsequent process
inspection found no remaining release wrappers. No check command was launched
by the agent. Their pre-stop execution/results were not audited, so this handoff
does **not** claim that no checks ran in the environment. The existing Uvicorn
process was left running; startup had already occurred before inspection.

### Explicit recovery operation (prepared, not executed)

`app.pr_batch_recovery` is a standalone development-only operator command.
It is not registered in HTTP routes, startup, migrations or post-merge hooks.
The historical 0045 migration and ordinary application reads/writes are unchanged.

Invocation, **only after independent target and evidence review**, from the
backend directory:

```sh
APP_ENV=development python3 -B -m app.pr_batch_recovery \
  --evidence /absolute/private/operator-directory/reviewed-batch-evidence.json \
  --approve-evidence-sha256 REVIEWED_64_HEX_DIGEST \
  --apply
```

This is a procedure, not a command run during this task. Do not obtain the
approval digest by blindly hashing an unreviewed generated file. No evidence
producer, backup system or automatic approval is included.

The bounded UTF-8 JSON file must have exactly these fields:

- `format`: integer `1`.
- `target`: exactly `workspace_id`, `host`, `port` (integer), `database`,
  `cluster` (decimal string), `oid` (integer), `revision`. Bind these to the
  independently confirmed **original development** workspace, network endpoint
  and database; never copy a fork's identity merely to make the command pass.
- `source_reference`: nonempty reference to independently reviewed initialization,
  restore/omission, change history or authoritative latest settings evidence.
  Do not put credentials or keys here.
- `history_review_complete`: literal `true`, a human attestation that the
  available initialization/restore/settings-change history has been reviewed,
  not a conclusion from empty tables.
- `latest_state_confirmed`: literal `true`, a human attestation that the supplied
  policy is the latest authoritative state and no later settings change is
  omitted. An old archive or allocation token alone is insufficient.
- `kind`: `proven_uninitialized` or `authoritative_snapshot`.
- `row`: exactly `id`, `version`, `payload_ciphertext`. For proven uninitialized
  history use exactly `{"id":1,"version":1,"payload_ciphertext":null}`. For a
  configured policy supply the exact latest recovered encrypted singleton,
  including its original saved version; never a guessed mode/prefix or plaintext.

The evidence file must be operator-owned, mode 0600 (or stricter), in an
operator-owned private directory (0700 or stricter), with no symlink aliases.
Keep it outside Git and public assets; do not paste encrypted snapshots into
chat. Review the exact bytes/digest independently. This digest is explicit
operator approval, **not** a cryptographic substitute for recovery provenance.
If provenance/latest-state confirmation or a required old PR decryption key is
unavailable, stop. The command cannot manufacture these prerequisites.

The command checks explicit development environment, original workspace,
configured endpoint, primary database/cluster/OID and exact approved revision.
In one transaction it takes the existing operator advisory interlock and table
locks excluding normal settings, counter and allocation writes, with bounded
timeouts and immediate refusal if writers conflict. It:

1. Rejects absent schema without creating tables or invoking migrations.
2. Authenticates any existing singleton and returns an idempotent unchanged
   result; it never overwrites an existing valid policy, even when evidence
   describes another policy. An unreadable existing record is an error.
3. Inserts only when the singleton is absent and complete reviewed evidence
   is supplied. A null initial marker additionally requires both operational
   tables to be empty under lock. Emptiness alone never authorizes this path.
4. Authenticates configured recovery ciphertext with existing PR keys, owner
   `1` and purpose `batch-settings`, preserving the original version/envelope.
   It never accepts an allocation's captured policy as the current setting.
5. Does not update counters, allocations, receipt records, credentials or drafts;
   no upsert, sequence reset, re-encryption, business-data logging or key export
   is performed. A failed operation is not confirmation of commit; reinspect the
   singleton before retrying after an uncertain connection outcome.

### Source completion and remaining live prerequisite

Source inspection found no required UI/permission change: a successful explicit
reload loads the server policy; a kept draft survives reload failures and stale/
uncertain saves, and `expected_version` remains required. A failed initial load
does not select Manual. Missing schema, missing/unreadable policy and permission
denial retain their existing explicit paths. No authenticated API request or
save was attempted and no browser was opened.

The blocker is an independently confirmed mapping from the **affected existing
signed-in page** to its actual development API/database, followed by current
singleton metadata on that target. This fork's valid record must not be deleted,
rewritten or treated as recovery evidence for another copy. If the affected
target is truly missing its singleton, the latest authoritative settings
snapshot—or reliable proof of never-configured state—is also required.

After those prerequisites, an authorized operator may invoke only the narrow
command above if eligible. The user can then use **Load saved settings** in
their existing session, compare any kept edits, and save an intentional change.
Actual authenticated load/save, stale-version and concurrent-repair behavior
remain unverified. No regression/release/completion-validation suites, builds,
typechecks, tests, startup/post-merge runners or previews were invoked by the
agent. Only source/diff inspection and the bounded read-only observations above
were used.

## Alignment repair — main-workspace handoff accepted, 2026-10-19

The user directed continuation using the updated main-workspace handoff and
explicitly prohibited rerunning 0045. The current main-workspace version of
[`development-schema-activation.md`](development-schema-activation.md), section
**Original-development 0045 activation completed — 2026-10-19**, supersedes the
earlier activation blockers recorded below. No migration, restoration, backup
rehearsal, compatibility command or service restart was repeated on this
continuation.

### Authoritative main-workspace evidence — not executed by this fork

The updated handoff records:

- Confirmed original development primary `helium` / `heliumdb`, cluster
  `7689828272860483604`, OID `16384`, PostgreSQL 16.10.
- Stopped services, advisory lock `145002`, predecessor table writer exclusion,
  full snapshot backup, authenticated private-storage readback and denied
  anonymous access. The main-workspace archive SHA-256 is
  `8f5d47df03d23c599621b6a99b446438908936d5f58b6bf8dde267afcf1e8856`.
  Its separate recovery/activation receipts, not this fork's earlier backup,
  are authoritative for that live operation.
- Actual independent restoration of **43 tables / 2,199 rows**, complete
  canonical schema/data agreement, successful exact-path rehearsal and
  readiness. Existing keys validated without replacement; the previously
  confirmed separate key recovery remained a prerequisite.
- Committed original database revision: **`0045_pr_batch_numbers`**.
  All original business rows/columns remained unchanged.
  `pr_batch_settings` contained exactly `(1, 1, NULL)`, and both
  `pr_batch_counters` and `pr_batch_allocations` were present and empty.
- Both managed services restarted. Loaded backend schema and served frontend
  declaration agreed with database **`0045_pr_batch_numbers`**;
  `pnpm verify:development` passed in the main workspace. That handoff also
  records 75 focused activation/recovery/policy checks, not a full release
  result. None of those commands was run by this task continuation.

This closes the original-workspace activation handoff without replaying it.
The supplied handoff does not retain the individual runtime source/frontend
hashes or raw HTTP readiness response, so those values are not invented here.
The Settings typography/error-recovery changes in this task remain additional
source changes to be merged; the main handoff does not claim to have tested
those later changes.

### Fork observations and verification limits

The fork's independently queried database remains at **0044**, with all three
batch tables absent. Its configured physical target identifiers match the
recorded binding, but this is not proof that its database copy is the same
original-workspace resource. The fork API remains stopped by its pending
operator path. **Do not migrate this copy to imitate the main-workspace
result, or treat its old revision as evidence that the main activation failed.**

Read-only requests to the original preview origin named in main's configuration
returned HTTP 200 **HTML**, not application JSON, for `/api/v1/version`,
`/api/v1/health/readiness`, `/release-runtime.json` and the protected batch
settings path. These do not establish any API status, loaded identity,
authorization result or successful settings read. No login or write was
attempted. A static fork screenshot showed the hostname-lookup unavailable
screen with a gateway failure, not the Settings panel; it is not a layout pass.

Source inspection confirms unchanged literal route order, input-free GET,
versioned POST, authorization and counter semantics. Failure states never
select Manual as a fallback; failed reloads retain edits and require an explicit
successful saved-state read before another save. The typography changes are
Settings-scoped and preserve the global display heading and theme tokens.
Authenticated load/save, stale-save recovery, long-format wrapping, themes and
narrow-screen rendering have **not** been exercised by this task. The earlier
reported 422 remains historically unattributed; it is not explained away as a
missing-table validation error.

No tests, builds, source-review checkers, compatibility checks, deployment,
inventory migration or sequence reset was run during this continuation.
The inventory task retains ownership of its successor migration and alignment
gate. Never downgrade a newer approved release to reproduce this handoff.

## Historical fork investigation and recovery preparation

The following records describe the fork's earlier state and actions, before the
main-workspace completion handoff. They are not current activation instructions
or a request to repeat backup or migration work.

### Authorized recovery preparation — 2026-10-19

The user authorized private backup/recovery checks and **only** the development
0044→0045 activation after all safeguards pass. This permission does not itself
attest independently recoverable current keys or maintenance ownership.

`scripts/prepare-batch-settings-recovery.py` completed a fresh full-database
backup, actual independent restoration, complete schema/data comparison and
exact 0044→0045 migration/readiness rehearsal **on the disposable restoration
only**. It has no live activation mode and does not invoke the predecessor
activation entry points, a source-review runner or any test/release suite.

- Confirmed target remained the recorded development primary at 0044.
  The standard operator mutex and SHARE writer-exclusion locks were held during
  backup/rehearsal. No competing operator held the mutex when acquired.
- Used the existing PostgreSQL **16.10** tools, matching the source server,
  not the default PostgreSQL 17 tools. All **43 original tables / 2,199 rows**
  matched after full archive restoration into a distinct private cluster.
  A separate schema-only reference database reproduced the complete canonical
  restored schema; no SQL definitions or constraints were normalized away.
- Private App Storage retained the archive and recovery report under
  `operator-recovery/development-0045/evexia-batch-recovery-87ud4g9d/`.
  Archive SHA-256:
  `9e6f196a98c50a9d14c930505195deeb4dfc5658706c8d71c2d2ee8e0d8c798e`.
  Authenticated readback matched and anonymous access was denied. Local
  recovery directory/files are outside the repository, mode 0700/0600.
- The disposable successor contained exactly the three new batch tables,
  the `(1, 1, NULL)` initial configuration, empty counters and allocations.
  Every historical table's row content was preserved. Direct explicit
  readiness returned `{"status":"ready"}` **on the disposable connection**.
  This is not a loaded managed API or HTTP-readiness observation.
- The real target was rechecked at **0044**, with **zero live migrations
  applied**. Keys were validated through the application but were not exported,
  replaced, reset or independently recovered by this process. The disposable
  PostgreSQL server was stopped on completion.

Remaining safeguards: current independent key-custody/recovery confirmation,
confirmed activation ownership with the active inventory task, and an approved
operator execution context. This task runs in a fork; the original-development
workspace identifier used by the historical activation command does not match.
That command's original-only restriction has not been changed or bypassed.
The read-only physical target binding does match, but it must not be used to
silently waive a workspace or operator restriction. No new live migration
runner, broader approval flag or target override was introduced here.

Recovery evidence alone does not establish activation. A future original-target
operation must recheck the revision, keys, source bytes, writer exclusion and
inventory owner immediately before mutation; a newer approved release must
never be downgraded to this candidate.

### Actual development observations

- A read-only transaction using the configured development connection matched
  the independently recorded binding in `scripts/development-database.json`.
  The committed database revision was exactly `0044_purchase_received`.
  `public.pr_batch_settings`, `public.pr_batch_counters` and
  `public.pr_batch_allocations` were all absent; no seeded configuration exists.
- Both managed API and portal workflows were initially `not_started`.
  Port 8080 refused connections. There was no loaded backend identity,
  route contract or healthy readiness response to inspect.
- One coordinated service start was attempted after the source edits. The API
  startup stopped before Uvicorn with `OPERATOR_MIGRATION_REQUIRED`:
  current `["0044_purchase_received"]`, required `0045_pr_batch_numbers`,
  pending and operator-only both `["0045_pr_batch_numbers"]`,
  `migrations_applied: 0`. The startup/operator protection was not bypassed.
  No release, test, CI or compatibility workflows were started by this repair.
- The portal started successfully. Its served `/release-runtime.json` declared
  schema `0045_pr_batch_numbers`, contract `evexia-preview-2026-10`, frontend
  identity `a4bf4ec06e6a992832565b75e855d8ae9d76d893122ee0661a540bc0a7046e91`,
  and candidate backend source
  `8b6a5344c248cf053c65bbbb931f5aa9592628af667abcdf7ce3df91003c5f45`.
  This is a **frontend-served candidate declaration**, not a loaded API identity.
- After the startup attempt, direct API readiness still had no listener
  (curl HTTP `000`); the actual preview-origin readiness request returned
  gateway HTTP **502**, not API HTTP 200 or an API schema error.

The screenshot shows `Invalid request`, but does not establish its HTTP status,
response fields or the process that served it. Current source sends
`GET /api/v1/admin/purchase-received/batch-settings` without a body or query
fields. Its literal route precedes the UUID receipt route; the versioned POST
contract is unchanged. Missing relations are handled as storage failures, not
request validation. The historical reported 422 has **not been reproduced or
attributed**. No credentials were accessed, no authenticated request or save
was made, and no synthetic data was written to the target.

### Source changes only

- Settings-scoped legend, mode label/help, prefix input, format examples,
  feedback and action spacing use adjacent Settings sizes and theme tokens.
  Removed dependencies on MR/Purchase Order form classes. Kept the existing
  Settings headings and global font declarations unchanged. Long examples and
  action buttons can wrap; radio and prefix focus indicators are explicit.
- Failed initial reads leave no selected mode or enabled editor. Failed
  reloads retain draft and previously loaded version, but block further saves
  until an explicit successful saved-state read. Existing stale/uncertain-save
  reconciliation, actor guards and optimistic version checks remain.
- Batch settings reads distinguish a rejected input-free GET from genuine POST
  field validation and unavailable route contracts. Backend schema absence,
  missing/unreadable configuration and general recoverable storage failure
  remain unavailable states, separate from 422 validation and 409 conflicts.
- Explicit readiness still rejects the predecessor revision. At the batch
  revision it additionally validates the actual saved policy or exact initial
  Manual marker, without issuing tokens or allocating/resetting counters.
  No automatic readiness/compatibility gate was added.

These are source-inspected changes, **not** observed successful load/save,
visual, narrow-screen, theme, stale-response or concurrent-writer checks.
No automated suites, builds, schema-review commands or UI automation were run.
The later authorized recovery/rehearsal above is separate from these UI/write
claims.

### Earlier required continuation — superseded by main-workspace handoff

Keep this task open until a separately approved operator can satisfy the exact
development `0044_purchase_received` → `0045_pr_batch_numbers` target,
independent existing PR-key custody/recovery evidence, approved execution
context and coordinated writer exclusion. A fresh durable backup and verified
restoration/rehearsal have now been prepared as recorded above. Neither the
earlier 0040→0044 runner nor its previous recovery evidence authorizes this
successor; do not widen or reuse its execution target.

The active Live Stock Inventory work owns its subsequent migration and live
alignment gate. No successor beyond 0045 is present in this checkout. Activation
ownership/maintenance coordination with that work remains **unconfirmed**;
no inventory code, successor migration, source/review declaration, production
authorization or historical migration was modified here. Reinspect the actual
revision and full pending chain immediately before any future operation. If a
newer approved release has activated, do not downgrade it to 0045.

After authorized activation, restart managed services and record the committed
revision, all three batch tables and configuration metadata, loaded API identity,
served frontend identity and explicit HTTP readiness. Separately obtain
permission for any authenticated save/UI acceptance that exceeds read-only
inspection. Do not infer working saves or layout from declarations or source.

## Original delivery and verification boundary

This is a source-only delivery. **No tests were added or run.** No browser
automation, screenshots, diagnostic harnesses, builds, type checks, release
gates, compatibility checks, live API calls, database migrations or key changes
were performed. Runtime behavior, concurrency, browser behavior, layout and
PDF/export output are **unverified**.

Static source inspection covered:

- Protected Super Admin UI registration and repeated backend identity checking.
- Version-checked settings writes, explicit missing-schema errors, captured
  policy semantics, failed/lost-response handling and encrypted retry binding.
- Transactional counter locks, first-use inserts, deterministic product lock
  ordering, actor/request isolation and source PO-line/product identities.
- PR row initialization, manual overrides, removal/restoration, review return,
  same-account session renewal, PO changes and obsolete response suppression.
- The existing saved batch path through server review, encrypted receipt,
  encrypted history/retry, detail, document model/renderer and CSV export.

The FastAPI contract and shared clients/validators were regenerated as source
artifacts only. The underlying generators were invoked directly, **not** the
package codegen script that also invokes TypeScript checking.

## Shared policy

Settings > **Batch Number Settings**, stable section ID `batch-numbers`, is
searchable through the existing Settings navigation. Both endpoints and UI
are protected Super Admin-only; custom staff master permissions grant nothing.

Modes are shown in this order:

1. **Manual**: the explicit initial migration marker. Users must enter batches
   for positive received rows. The required, non-whitespace batch and
   120-character backend limit remain enforced.
2. **System sequence**: one persistent counter, shared by every product, PO,
   PR and authenticated browser. Optional prefix is up to 64 ASCII letters,
   digits, dots, underscores and hyphens, copied literally with no implicit
   separator. For prefix `BATCH-`, the initial output is `BATCH-00000001`.
3. **Product-based**: a separate persistent counter per full catalogue product
   UUID. Output is `P-<32 uppercase UUID hex digits>-00000001`. All 128 bits
   distinguish products without depending on mutable names or changing
   Product Master. Two PO lines for the same product consume separate numbers
   from that product's shared counter, not a single reused product preview.

Every suffix starts at 1 and is zero-padded to **at least eight decimal
digits**, expanding rather than wrapping when needed. The operational bigint
stores the next unused number. At exhaustion the operation refuses further
allocation; it never resets, wraps or fabricates a number. All outputs fit
within the existing 120-character batch limit.

Mode and prefix changes never reset or migrate counters. Manual edits,
including valid reused supplier batches, neither advance nor reset them.
There is deliberately **no uniqueness constraint on saved batch strings**.
Batch text is checked for non-whitespace content and length but the exact
validated submitted string is saved; the system does not strip or replace a
manual override. PR document numbering remains independent and unchanged.

Allocations reserve real numbers at row initialization, not just at receipt
save. Removed/skipped rows, abandoned drafts, changed POs and replaced automatic
batches may leave **gaps**. This is not gapless numbering. Prefix changes can
make formatted values in different scopes resemble manually entered batches;
the guarantee is unique allocated numbers within each sequence scope, not
global uniqueness of arbitrary batch text.

## API and persistence

All routes are under `/api/v1/admin/purchase-received`:

- `GET /batch-settings`: current mode, prefix, version and an encrypted,
  actor-bound `policyToken`.
- `POST /batch-settings`: mode, prefix and `expected_version`; stale writes
  reject with 409. The UI retains edits and can load/display the current
  server version before an explicit new save. Uncertain writes require this
  saved-state read, not an automatic overwrite.
- `POST /batch-allocations`: a UUID `idempotencyKey`, PO UUID, one to 100
  distinct source-line UUIDs and the captured `policyToken`. Product IDs,
  labels, counters, next numbers and batch values are not accepted as input.

The token authenticates the saved policy captured at initialization. Later
settings changes do not invalidate it or change an already initialized draft.
It is bound to the actor UUID, not a short-lived session/access token, so
ordinary same-account session renewal preserves it. The token is memory-only
in the browser and is never a substitute for live authorization.

Allocation revalidates the protected actor, takes the request advisory lock,
and returns an already committed result only if both actor and original
request match. A new request takes the PO's existing mutation lock, verifies
the PO is open and each selected active source line belongs to that PO, and
derives scope from the source line's actual product FK. Counter rows are
created with conflict-safe inserts and locked in sorted scope order.
Counter advancement and the encrypted complete retry record commit together.
No locks or transactions span user interaction; no receipt/review token or
receiving balance is changed by allocation.

Failed or timed-out requests retain exactly the same allocation body and key in
the mounted draft. Explicit retry returns the original committed result, even
if settings changed or the PO subsequently became unavailable. It never silently
starts a replacement request. A genuine new PO/draft initialization is distinct
and may leave prior allocations unused.

The PR editor captures one policy per PO initialization, allocates new rows
once, and applies results only to untouched blank eligible rows. A touched field
stays user-owned even when cleared. Removed rows retain their full draft and
allocated value; restoration uses that retained state without another request.
Saved receipt lines are excluded regardless of the current policy, while
previously unsaved source lines in an edit may use the current default.
Review return and same-account renewal keep the mounted allocation context.
Account/PO changes and unmounting invalidate obsolete responses.

Loading/errors block review of new rows until the shared default is resolved,
but retain editable row contents. No local counters, stored business-setting
copies or automatic fallback to Manual exist. Settings changes affect future
initializations only. Existing receipt review/save/reconciliation, quantity
controls and navigation confirmation ownership are unchanged.

## Forward encryption inventory and custody

`0045_pr_batch_numbers` adds the following tables after
`0044_purchase_received`:

| Table | Plaintext operational fields | Protected payload |
| --- | --- | --- |
| pr_batch_settings | singleton ID, optimistic version | saved mode/prefix |
| pr_batch_counters | scope (`system` or full product UUID), next unused bigint | none |
| pr_batch_allocations | opaque request UUID, actual actor UUID FK | original request including captured token/PO/line IDs, result including every allocated batch |

The only null policy payload is the migration's explicit version-1 Manual
marker. A missing table/row or unreadable ciphertext is an unavailable error,
not an intentionally saved Manual choice.

All descriptive settings/allocation values use the existing independent PR
AES-GCM keyring and `v1` envelope. AAD purposes are `batch-settings` with owner
`1`, `batch-policy` with owner actor UUID, and `batch-allocation` with owner
request UUID. Descriptions/batches/prefixes are not copied into logs or
plaintext audit/history. The existing PR transaction boundary refuses SQL
parameter logging and rolls back allocation/counter writes together on error.

**Retain old PR decryption keys** for all original receipt/history/retry
payloads **and these new settings/allocation payloads**. A reviewed offline
rotation at this revision must include all five encrypted storage surfaces
(receipt, receipt history, receipt requests, batch settings, batch allocations),
with the correct AAD owners/purposes; keep counters unchanged. Drain active
memory-only draft policy tokens before retiring their old key, otherwise
unsent old-policy allocations will fail explicitly. Retrying an already
committed allocation compares the original token as opaque request data.
No rotation tool, key replacement or historical inventory rewrite is included.
The encrypted original policy token inside an allocation request is retained
for exact retry matching, not used as a second authorization mechanism.

## Operator-only activation handoff

1. Obtain separate approval for **only** the additive
   `0044_purchase_received` → `0045_pr_batch_numbers` transition. Confirm the
   target environment, existing exact revision and existing PR key custody.
   This delivery does not authorize PR predecessor activation, email-template
   changes, other pending migrations, managed/production changes or deployment.
2. Back up the complete target database and retain all independent encryption
   material separately under existing custody rules. Arrange a coordinated
   maintenance window and verified recovery before migration.
3. If the database is not exactly at `0044_purchase_received`, stop and obtain
   a separate reviewed predecessor plan. Do **not** run `upgrade head` or an
   unreviewed broader activation script to reach the batch feature.
4. Only after approval, from the backend directory, an operator may apply the
   explicit `alembic upgrade 0045_pr_batch_numbers` target against that verified
   predecessor. No migration is executed by app startup.
5. Coordinate compatible API/frontend delivery. Account/readiness recognition
   names this additive successor explicitly and inspects the new projections;
   it does not accept arbitrary future revisions. Existing development target,
   protected installer evidence, release approvals and the separate predecessor
   activation script are deliberately not advanced. The migration is classified
   `operator_only`; source-manifest hashes only record the new source bytes.
6. Runtime verification remains separately unapproved in this source-only
   task. Arrange explicit permission for acceptance/concurrency checks before
   running them. Until then, do not describe the feature as runtime-verified.

Downgrade refuses to discard any allocated counter/history or saved settings.
Use a separately reviewed external recovery plan instead of deleting batches,
resetting counters or removing keys.
