# Fixed-target scheduling migration tool

## Implementation status

`scripts/activate-development-0128.py` implements the explicit operator entry
point described in the [guarded procedure](doctor-scheduling-activation-procedure.md).
Supporting modules live in `scripts/doctor_scheduling_activation/`.

**Activation remains incomplete.** The initial delivery was source only.
A separately approved original-workspace attempt on 5 December stopped with
an unexpected failure before reaching commit. Read-only reconciliation found
the exact 0124 revision and unchanged table contents, live catalog and sequence
states against the retained recovery baseline. No automatic retry occurred.
The original failure stage and underlying exception were not retained.

The user subsequently authorized source-only failure diagnostics. Those changes
have not been invoked or runtime-verified. No tests, compilation, builds,
typechecks, migration preflight or completion-validation commands were run.
They invalidate the previous source approval; source inspection is not proof
that the next separately approved execution will succeed.

The user subsequently approved a **source-only handoff for merge**. See the
main-app continuation instructions at the start of the guarded procedure.
Task completion means the tool source is handed off, not that scheduling or
the database has been repaired.

The initial handoff changed no startup hook, workflow command, migration
classification, active development target, generated source pin, applied
migration or application guard. On 5 December, the user separately approved
original-workspace source-only coordination to 0128 and reconciliation of the
operator's expected holds with all three existing policy holds. This permits
the documented source generation, not invocation of the migration tool.
Migration policy and migration files remain unchanged. Separate final source,
recovery-receipt and execution approval are still required before activation.

## What it does, if execution is separately authorized

- Rejects any workspace other than the independently recorded original
  development workspace, and any environment other than development, before
  opening a database connection or reading recovery inputs.
- Requires explicit execution/isolation/key-custody attestations and independently
  approved SHA-256 digests of both source and private recovery receipt.
- Checks for known local API/Vite/startup/scanner/release processes before
  proceeding and again before DDL and commit. This complements, not replaces,
  external workflow isolation and original-preview routing confirmation.
- Uses the existing normal full-graph/source review; requires the literal 0128
  declaration, exact 28 pending revisions and their parent links, no added
   dependencies, and precisely the three existing operator-only holds:
   `0121_doctor_release_merge`, `0126_it_bottle_labels` and
   `0127_order_cancellation`. A missing or additional hold still blocks execution.
- Holds the normal source-metadata read lock and database operator lock
  `145002`, locks all predecessor tables against writers and reconfirms database
  identity, predecessor, source bytes and recovery coverage after waiting.
- Requires the existing recognized document-kind generation and leaves the
  unchanged migration's reconciliation in control. Hashes its full relevant
  column, constraint and index definitions before/after; a broader compatible
  document generation must not be narrowed.
- Executes unchanged Alembic history to the literal 0128 target in one
  caller-owned transaction, then runs actual in-process readiness, inherited
  account/directory/encryption probes and low-stock capability projections.
- Compares all existing table contents and sequence state without logging
  values. Only the Alembic revision, two new default-template rows and approved
  finished-unit added columns are accommodated. New evidence tables must be
  empty; prior templates, auth, role arrays, notification attempts/claims and
  configuration stay covered by the unchanged-data comparison.
- Writes a create-once, fsynced private precommit report. Only after commit
  acknowledgement and a separate exact-target identity/revision read does it
  create the separate `.committed` report and emit `SCHEMA_ACTIVATED`.

It does **not** export, create, upload or restore a backup; generate a recovery
receipt or operator approval; run migration rehearsals or mutation probes;
launch services; activate SMTP; send mail; create appointments; confirm
appointments; start a worker; or invoke tests/release/compatibility wrappers.
Its success message always leaves scheduling availability **UNVERIFIED**.

## Inputs and custody

The CLI has no target override, alternate workspace, stamp, bootstrap, bypass,
head upgrade, rehearsal, service-start or automatic-retry mode. All arguments
below are required. No command is supplied with prefilled attestations, private
paths or approval hashes, because none has been established for execution.

| Argument | Operator obligation |
| --- | --- |
| `--execute-approved-0124-to-0128` | Separate approval for executing this exact tool and path |
| `--attest-original-route-and-stopped-writers` | Independently confirmed preview/API/database routing and original writers stopped |
| `--attest-workflows-and-delivery-workers-stopped` | Workflow owners stopped; background services excluded |
| `--attest-independent-key-recovery` | Independently recoverable matching historical encryption/signing keys |
| `--approved-source-sha256` | Independently reviewed source digest, not a self-approved runtime value |
| `--recovery-receipt` | Canonical absolute private path to independently reviewed recovery JSON |
| `--approved-receipt-sha256` | Independently approved SHA-256 of those exact JSON bytes |
| `--archive` | Canonical absolute private path to the already retained recovery archive |
| `--report` | New canonical absolute private report path; never an existing report or recovery input |

The private files must be operator-owned regular files with no group/other
access, in operator-owned directories with no group/other access, outside the
repository. Symlinks, noncanonical paths and overwriting reports are rejected.
The receipt is limited to 1 MiB. The existing archive is hashed as a stream
and compared with the receipt before connection and again under database locks.
Do not put any of these private inputs in Git or a public download.

### Source digest contract

`doctor_scheduling_activation.source_digest` specifies the deterministic
algorithm. It includes the root declaration/dependency files, migration policy,
development database binding and generated review manifest, Alembic config, all
Python sources under `scripts`, backend `app` and backend `alembic`, including
the new operator. Sort by workspace-relative POSIX path. Hash each path followed
by NUL and the binary SHA-256 of its file bytes into one SHA-256.

Compute and independently approve this only after the separately authorized
0128 source coordination is final. The tool never supplies its observed hash
as its own approval. Changing any covered source invalidates approval.

### Exact recovery receipt contract

No sample “verified” receipt is committed or generated by the tool. An
independent recovery operator must establish the following facts through the
approved existing recovery process, not fill booleans from expectation.
Historical reports need explicit review/translation into this contract; they
are not silently accepted because their filenames contain “recovery.”

| Top-level field | Required content |
| --- | --- |
| `format` | Integer `1` |
| `purpose` | `development-0124-to-0128` |
| `recorded_at` | Timezone-aware ISO timestamp, not in the future, reviewed within six hours |
| `approval_reference` | Nonempty independent review reference, at most 400 characters |
| `target` | Exact binding object below |
| `source_sha256` | Same independently approved digest supplied to the CLI |
| `routing_confirmed` | Boolean `true`, supported by independent routing evidence |
| `writers_stopped` | Boolean `true`, covering original writers, not merely the task fork |
| `workflows_stopped` | Boolean `true`, covering delivery and check automation |
| `key_recovery_confirmed` | Boolean `true`, supported by separate key-custody evidence |
| `archive` | Exact archive object below |
| `restoration` | Exact independent restoration object below |
| `baseline` | Exact recovery baseline object below |

- **Target:** `version=1`, `host=helium`, `port=5432`, `database=heliumdb`,
  `cluster=7689828272860483604` (string), `oid=16384`,
  `workspace=9bd1d1ea-b7fe-4e8b-8aa6-02e5591a96a0`,
  `predecessor=0124_it_order_documents`, `target=0128_allergy_scheduling`.
- **Archive:** `reference` to retained private evidence, `sha256` of the archive,
  `authenticated_readback_verified=true`, `anonymous_access_denied=true`.
- **Restoration:** `cluster` (string) independently verified different from the
  source cluster, `full_schema_verified=true`, `full_data_verified=true`,
  and `reference` to the actual restoration report. Archive integrity alone
  cannot establish these facts.
- **Baseline:** `tables` mapping every non-system `schema.table` to
  `{"rows": integer, "sha256": lowercase hex}`, `catalog_sha256` and
  `sequences_sha256`. All hashes are SHA-256. It must describe the recoverable
  predecessor and match the locked live predecessor exactly.

Duplicate or unknown JSON fields at the defined object levels are rejected.
The six-hour freshness bound limits stale human attestations; exact baseline
comparison independently detects intervening data/catalog/sequence changes.

`catalog.inventory` defines table hashes: UTC session, search path
`pg_catalog,public`, sorted non-system tables, sort each table's
`to_jsonb(row)::text`, hash UTF-8 row text followed by newline, retain row count.
The baseline includes Alembic and all predecessor tables, without post-migration
exclusions. `catalog.catalog_digest` defines the ordered catalog projection;
`catalog.sequences_digest` includes all non-system sequence definitions plus
`last_value`/`is_called`. Both use compact sorted-key JSON with `default=str`.
Use these exact definitions when independently reviewing recovered coverage.
They are operator-specific guards, not substitutes for the full-schema
restoration review or production catalog evidence.

The tool checks receipt structure, approved bytes, source/target binding, archive
bytes and current baseline. It does not itself reproduce restoration or prove
key custody. Those remain independently reviewed prerequisites. If obtaining
them requires prohibited checks, stop and request specific authorization.

## Failure and remaining work

A precommit error rolls back the transaction. A connection loss, interrupt or
failed report after commit is not proof of rollback; retain maintenance and
reconcile privately. A precommit report alone is never an activation receipt.
No automatic restore, downgrade, restamp, declaration reset or replay occurs.
Public diagnostics contain fixed categories, never SQL, bound values, exception
text, business rows, credentials or recovery paths.

Source-only diagnostic instrumentation now records the fixed execution stage,
up to eight sanitized exception-type identifiers and validated five-character
SQLSTATE codes. It does not inspect exception messages, SQL or parameters.
The transaction failure handler also attempts a new private `.failed` sibling
report through the existing create-once report writer. It never overwrites
evidence; a diagnostic write failure does not replace the original failure.
Early prerequisite failures report sanitized identifiers without creating
unvalidated private paths. No diagnostic callback replaces readiness, target,
source, baseline, transaction, isolation or preservation guards.

This instrumentation cannot reconstruct the earlier unrecorded exception.
Obtaining a new runtime diagnostic requires separate execution approval with
new source/receipt fingerprints; source-only authorization does not permit it.

Before execution, the original operator still needs genuine recovery inputs,
independent source/routing approval, contained automation, coordinated source
metadata and explicit execution authorization. Scheduling availability is
unverified and ordinary services must remain stopped.

Even successful schema activation leaves the separate worker-free API/frontend
alignment and authorized Doctor calendar/options reads in Gate 6 of the
procedure. No booking, confirmation or delivery check is included.
