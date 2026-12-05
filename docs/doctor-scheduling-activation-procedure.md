# Guarded Doctor scheduling activation procedure

## Status and authority

**Prepared for review; not executed. Doctor scheduling is not restored.**

### Source-only handoff accepted

The user explicitly chose **“Hand off for merge”** after being told that this
task runs in an isolated copy and cannot activate the original development
workspace. Completion of this task therefore covers source preparation and
operator implementation only. It does not certify schema activation, loaded
API/frontend agreement or restored scheduling.

After reviewing and applying the task changes, continue operational work from
the main app chat in the original development workspace. Do not create another
task fork and change the expected workspace to make it pass. Confirm the actual
execution context and current target again; the preview URL alone is not proof.

Suggested main-app handoff:

> Continue the Doctor scheduling activation using this procedure and
> `scripts/activate-development-0128.py`. First independently confirm the
> original development workspace, preview/API/database routing, current revision,
> stopped automation/writers and genuine current recovery/key-custody evidence.
> Coordinate only the approved 0124-to-0128 ancestry through the documented
> source and operator process. Do not activate 0129 or any later successor.
> Do not run tests, builds, typechecks, regression/release checks or completion
> validation suites, and do not start ordinary delivery workers, send email,
> create bookings, confirm appointments, rewrite accounts or touch production.
> Keep all identity, recovery, catalog, reconciliation and readiness guards.
> If prerequisites or the normal operational path cannot meet these boundaries,
> report the exact blocker instead of bypassing it. Report committed schema
> separately from authorized, worker-free scheduling availability.

The initial handoff deliberately left the declaration at
`0124_it_order_documents`. During original-workspace maintenance on 5 December,
the user separately authorized source-only coordination to
`0128_allergy_scheduling` and reconciliation of all three existing policy holds.
This does not authorize database activation, an unattended lifecycle, or an
ordinary API restart. Generated source metadata is not an applied revision.
Unexpected automatic workflows were observed and stopped again at handoff;
earlier incidental activity is documented in the diagnosis record rather than
represented as successful verification.

### Preview-only recovery after the incomplete activation

**Subsequent full development synchronization:** the user later approved the
entire pending development ancestry through `0134_spotlight_category_merge`.
Following the separately approved shipping/Abroad-letter compatibility repair,
all 35 pending revisions committed, including 0128. The earlier 0124 preview-only
recovery below is historical, not the current database revision. Background
workers remain disabled under the same explicit preview-only launcher. See
`docs/development-migration-sync-attempt.md`; this is not production approval or
evidence that live scheduling bookings or delivery have been exercised.

The user subsequently approved restoring preview availability without Doctor
scheduling. The original database was reconfirmed at `0124_it_order_documents`;
the development declaration and normally generated metadata are coordinated
back to that existing revision, not used to downgrade or restore the database.
The managed API uses `EVEXIA_PREVIEW_ONLY=1`: it skips schema synchronization
and runs Uvicorn with `--lifespan off`, retaining request authentication,
development compatibility and document/storage gates. The existing conditional
upload scanner remains supervised normally. Background notification, expiry,
low-stock and document workers remain disabled. Production configuration is
unchanged. This disclosed preview mode is not an ordinary-processing restart.

Previous 0128 source/receipt approvals are no longer executable against this
source. Any future scheduling activation requires renewed coordination, source/
recovery review and explicit execution approval. Resuming ordinary workers is
also outside this preview-only recovery.

### Earlier preparation and implementation authority

The user approved preparation of this procedure after the ordinary activation
path was found unable to meet the operational boundaries. That preparation
approval does not authorize execution, recovery operations, service changes or
an alternative migration mechanism.

This is an operator runbook. After preparation, the user separately approved
**code-only implementation** of `scripts/activate-development-0128.py`; see its
[input contract and limitations](doctor-scheduling-activation-tool.md).
The initial tool was not invoked during its source-only preparation. A later
separately approved original-workspace attempt stopped before commit;
read-only reconciliation confirmed the exact 0124 recovery baseline unchanged.
Subsequent failure-diagnostic changes are source only and require new
source/receipt and execution approval. Its existence is not authorization to
execute it. The existing
operators for 0037→0038, 0040→0044 and 0044→0045 must not be repurposed by changing
their constants or supplying their historical attestations.

The complete approved ancestry and effects are in
[the diagnosis and repair record](doctor-scheduling-failure-repair.md#exact-source-ancestry-requiring-separate-approval).
This procedure cannot enlarge them. Record execution approval and the person
responsible for the original development workspace before progressing past the
preparation gates below.

| Boundary | Required value |
| --- | --- |
| Environment | Original Replit development only; no UAT, VPS or production |
| Original workspace | `9bd1d1ea-b7fe-4e8b-8aa6-02e5591a96a0` |
| Connection binding | `scripts/development-database.json`, independently confirmed |
| Database identity | `helium` / port `5432` / `heliumdb`, cluster `7689828272860483604`, OID `16384`, primary |
| Exact predecessor | Single revision `0124_it_order_documents` |
| Exact target | Single revision `0128_allergy_scheduling` |
| Explicit held ancestors | `0121_doctor_release_merge`, `0126_it_bottle_labels`, `0127_order_cancellation` |
| Excluded successors | `0129_stellergo_templates`, `0130_it_shipping_address`, `0131_it_abroad_letter` and any later additions |

The identifiers above are previously recorded approval coordinates, not proof
that a newly opened workspace or connection is the intended target. Never derive
confirmation arguments from the connection being approved.

## Gate 1 — establish the original target and isolate execution

1. Work from the independently confirmed original workspace. A task fork fails
   this gate even if its copied database name/cluster/OID match. Never substitute
   the fork's workspace ID into the expected identity.
2. Independently establish original preview → loaded API → database peer mapping,
   together with host, port, database, cluster, OID and primary status. Do not
   print credentials or treat a NULL PostgreSQL server address behind a proxy as
   sufficient routing evidence.
3. Inspect workflow states and existing processes before and after any operator
   handoff or form resumption. Stop all active release workflows and ordinary
   API, portal and component-preview services through their workflow owners.
   Confirm their child processes have exited. Do not start a workflow to read
   its logs, open app-preview screenshots, or invoke startup/post-merge hooks.
4. Arrange a maintenance window with other writers and operators stopped.
   A statement that this fork is idle is not confirmation that original writers
   are stopped. Preserve existing SMTP and notification settings; do not change
   them to simulate isolation. Keep all delivery and document workers stopped.
5. Retain a sanitized incident record if automation was already running.
   Stopping it does not prove that checks, notification claims or sends never
   occurred. Do not resume release stages or interpret their results as approval.

**Stop:** wrong/unproven workspace or routing, active writers, independent
automation that cannot be contained, or any need to access production.

## Gate 2 — capture the actual predecessor, not a pristine assumption

Use one bounded read-only transaction with a five-second statement timeout and
rollback. Read metadata only; do not select credentials, business payloads,
contacts, appointment contents or decrypted values.

Record:

- The exact single Alembic revision and independently established database
  identity.
- Presence/absence of every new object in the approved non-merge ancestors,
  including the seven low-stock tables, cancellation request table, finished-unit
  origin columns, appointment/event tables and their retention guards.
- Existence/collision booleans for both scheduling event keys and fixed UUIDs,
  without reading authored template contents. Check both keys and IDs, not only
  the expected key/ID pair.
- Existing document discriminator types, lengths, nullability/defaults, both
  validated CHECKs, label-state primary key and filtered unique document index.
- Existing directory/account staging and anchor metadata, without exposing keys.
  Anchor existence is not proof that configured keys agree with saved data.

The 5 December observation found two `kind` columns, each non-null
`VARCHAR(24)` with default `box-labels`; both validated CHECKs already admitted
`box-labels`, `bottle-labels`, `shipping-address` and `abroad-letter`. The
label-state key and active-document index already included `kind`.

Preserve that recognized broader document generation. Migration
`0126_it_bottle_labels` already calls
`app.services.immunotherapy_document_schema.verified_kinds` when either column
exists. Let that unchanged reconciliation run inside the actual migration;
column presence alone cannot authorize skipping it. Do not narrow existing
CHECKs, remove kinds, backfill objects, stamp 0126 or infer 0130/0131 activation.

**Stop:** a changed/multiple/ahead revision, partial or unrecognized objects,
template collisions, or incompatible document definitions. Never patch DDL or
repair templates manually to make the transition proceed.

## Gate 3 — establish genuine recovery and key custody

Review the existing recovery records through their approved private custody
process. Establish current target coverage, archive integrity, independent
restoration evidence and separately recoverable matching encryption/signing keys
as distinct facts. A historical report or successful archive readback is not a
fresh restoration or current coverage proof.

Follow [development recovery custody](../.agents/memory/development-recovery-custody.md)
and the recovery limits in
[the existing activation handoff](development-schema-activation.md).
Retain sensitive recovery material privately, never in Git, public assets,
Library cards or this runbook. Do not invent attestations or change encryption
keys. Any additional recovery operation needs its own applicable authorization;
this preparation does not create a backup system or authorize a restoration.

Do not invoke an older operator wholesale: some older procedures also run
disposable mutation probes or migration rehearsals. Those are not authorized by
the current no-tests/no-check-suites boundary. If a genuine prerequisite cannot
be satisfied without such work, report that precise prerequisite and obtain
specific authorization rather than omitting it or quietly running the probes.

**Stop:** missing current coverage, unproven key custody, unavailable recovery
facilities, or unresolved restoration/verification authority.

## Gate 4 — coordinate source without enabling an unsafe lifecycle

Only after Gates 1–3 and execution-mechanism authorization:

1. Freeze the reviewed source and compare the full literal ancestry difference
   with the 28 revisions listed in the diagnosis record. Include every ancestry
   join; do not infer order from numeric prefixes. Validate the entire source
   graph while planning only the declared target ancestry.
2. Keep `scripts/migration-policy.json` holds unchanged. The normal
   `scripts/development-sync.py` will refuse this pending path; that refusal is
   expected, not a reason to reclassify held revisions or run bare Alembic.
3. The separately authorized, code-only fixed-target operator is now
   `scripts/activate-development-0128.py`. It uses existing identity, source-integrity,
   graph/reconciliation, transaction, lock and readiness guards, while checking
   this exact predecessor/target and the exact held-ancestor set. It must have
   no target override, head upgrade, stamp, caller-supplied readiness substitute,
   automatic replay, migration mutation or fallback to the ordinary runner.
   Its runtime behavior, approved private recovery inputs and execution
   authorization remain unresolved; implementation is not live acceptance.
4. With ordinary services and automatic lifecycle entry points still stopped,
   coordinate `development-contract.json` to exactly `0128_allergy_scheduling`
   and generate the backend schema constant and development integrity manifest
   through `scripts/review-development-schema.py --refresh`. This is the normal
   source-only generation process, not a migration or permission to start the
   API. Do not hand-edit generated hashes or suppress integrity checks.
5. Preserve production/fresh-install catalog evidence at its genuinely
   reproduced target. Do not fabricate catalog hashes or advance production
   release approval. If a mandatory catalog artifact requires prohibited checks
   to reproduce, stop and request narrowly scoped authority.
6. Capture immutable reviewed source digests for the operator, migration and
   recovery dependencies, generated development manifest and application source.
   Recheck them after waiting for locks and immediately before DDL.

Do not merge a target advance into an unattended original lifecycle before
containing startup/post-merge automation. Source/schema/API/UI alignment is a
coordinated maintenance action, not a contract-only change.

## Gate 5 — fixed-target schema transaction

This section specifies the operator's required behavior;
it is not a shell/SQL recipe for bypassing its prerequisites.

1. Start one caller-owned PostgreSQL transaction. Set finite lock/statement
   timeouts. Reconfirm original environment, connection identity and exact 0124
   predecessor. Acquire advisory transaction lock `145002` and exclude writers
   on predecessor tables through the existing table-lock process.
2. Recheck identity, catalog/recovery evidence and pinned source after locks.
   Abort if any prerequisite changed. Run all unchanged migration-internal
   reconciliation and safety guards.
3. Execute the unchanged Alembic ancestry to the literal
   `0128_allergy_scheduling` using the caller-owned connection. No subprocess
   startup wrapper, ordinary sync, head target, manual DDL or revision stamping.
4. Before committing, run the existing in-process readiness postcondition and
   its directory/account/encryption and predecessor probes. Do not replace it
   with a table-existence test. This is a migration safety postcondition, not
   permission to run the separate compatibility preflight or test suites.
5. Compare protected predecessor records against the privately retained baseline
   without logging their values. Accounts, role permission arrays, assignments,
   historical orders, document evidence and pre-existing templates must remain
   unchanged. Account for only the approved additive column effects on existing
   finished units (`source_kind=return`, `registered_at=NULL`); do not hide a
   changed existing column by excluding whole records from comparison.
6. Require exactly two newly inserted scheduling template defaults/assignments
   and no changes to prior template rows. New low-stock, cancellation request,
   appointment and appointment-event tables must be empty. Existing email
   attempts, transport configuration and notification claims must be unchanged.
   Verify new constraints, indexes and retention/cancellation guards by catalog
   inspection, not live mutation probes.
7. Require the preserved document-kind definitions and the single exact 0128
   revision. Commit only if every postcondition succeeds. After commit, re-read
   the target identity and revision and retain a separate private activation
   report.

Any precommit failure must roll back this transaction. A lost commit
acknowledgement is **unknown**, not proof of rollback. Reconcile identity,
revision, catalog and private operation evidence read-only before deciding what
to do. Never replay, downgrade, restore, restamp, or change the declaration back
automatically. A committed recovery needs separate authorization.

Report this milestone as **“schema activated at 0128”**, not “scheduling restored.”

## Gate 6 — bounded API/UI availability, without background workers

Obtain explicit authorization for a time-bounded service-only mode and its
operational limitations. The prior recovery pattern uses direct Uvicorn with
`--lifespan off`; it is not an authorized default here. It avoids the API's
lifespan workers, not authentication, request middleware or capability checks.
Do not modify those guards, persist a bypass, or run the ordinary launcher.
Review any merged API changes before relying on this pattern.

The approved service implementation must retain managed routing, development
environment, the backend import path and the real `PORT`/base path. Scope its
process lifetime and shutdown explicitly. No scanner or unrelated background
service should be silently restored; disclose any affected upload capability.
A worker-free API still permits request-triggered operations, so restrict the
maintenance session to the reads below. Do not enable general booking traffic
or treat worker isolation as a global SMTP block.

Use the actual original preview, loaded backend source/schema identity and
frontend source identity to establish agreement with the committed 0128 catalog.
Do not invoke `check:development`, `verify:development`, release wrappers or
browser test automation. A fresh source hash is not loaded-process evidence.

With an already authorized Doctor session, perform only the narrow existing
calendar GET (`/api/v1/allergy-tests?month=YYYY-MM`) and booking-options GET
(`/api/v1/allergy-tests/options`), then inspect `/doctor/allergy-tests`.
Do not bypass login or impersonate an actor; if suitable authorized access is
unavailable, stop and request it without resetting any account. Do not POST a
booking/confirmation, send test mail or change links/settings to remove guidance.

Distinguish these outcomes:

- **Available:** authorized reads succeed and the actual protected page renders
  the saved results or truthful empty state/setup guidance.
- **Schema activated, availability blocked:** readiness, identity, eligibility,
  service loading or authorized access is still failing.
- **Unverified:** no suitable signed-in session or rendered-page evidence.

Missing eligibility is not a migration failure; a calendar outage is not an
empty calendar. Preserve current fail-closed 503 and explicit Retry behavior.
Read-only availability does not prove booking, MR confirmation, concurrency or
notification delivery, and must never be reported as such.

Stop the temporary API and portal processes at the end of the agreed window.
Restore any temporarily changed workflow command only after stopping it, without
restarting ordinary processing. Keep delivery workers stopped until separately
authorized.

## Stellergo and final handoff

Coordinate shared ancestry against
[the independent Stellergo storage record](stellergo-kit-test-templates.md).
That work must consume the eventual committed 0128 evidence, re-observe its
own predecessor and obtain its own 0129 authority. Do not activate or restructure
Stellergo as part of this procedure.

The operator's handoff must separately record recovery sufficiency, committed
schema, loaded API/frontend agreement, authenticated read availability,
worker/service shutdown and any unknown effects. Leave prohibited tests,
bookings, confirmations and delivery explicitly unverified.

**Preparation/implementation outcome:** this runbook and the subsequently
approved operator source only. No active declaration, migration, policy hold,
application readiness guard, service command or recovery artifact was changed.
