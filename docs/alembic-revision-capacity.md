# Alembic revision capacity — source-only repair

## Scope and status

The shared PostgreSQL Alembic environment now prepares space for full existing
revision identifiers, including `0137_spotlight_revisions_downloads`. This is a
bookkeeping compatibility repair, not a new feature migration or an activation.
No live database was inspected or changed for this task. In particular, the
original preview database has **not** been repaired or verified by this work.

The approved application/development target remains
`0136_allergy_consent_merge`. All revision names, parent relationships (including
the `0138_reporting_spotlight_merge` join), migration bytes and policy
classifications are unchanged. This repair does not authorize the staged
reporting or Spotlight editing/download migrations.

## Source ordering and case analysis

`artifacts/api-server/backend/alembic/env.py` registers a PostgreSQL
implementation using Alembic's `version_table_impl` hook, supported by the
declared Alembic dependency. It delegates table construction to the inherited
implementation, then changes only the new table's `version_num` type to
`VARCHAR(128)`. The inherited primary key, nullability, table name and schema
behavior are retained. No installed third-party files are modified.

Both online execution and offline SQL generation perform the compatibility
step **inside** `context.begin_transaction()`, before `context.run_migrations()`:

- **Absent table:** the guarded SQL does nothing. Alembic creates its normal
  version table with the larger type before writing any revision values.
  Offline base scripts likewise emit a `VARCHAR(128)` version-table creation.
- **Existing empty or populated narrow table:** only bounded `VARCHAR` capacity
  below 128 is widened, with an in-place `ALTER COLUMN TYPE`. There is no row
  insertion, deletion, stamping, truncation or table/primary-key replacement.
  Multiple branch version rows remain intact.
- **Already wide/unbounded:** `VARCHAR(128)`, larger `VARCHAR`, unbounded
  `VARCHAR` and `TEXT` are untouched. PostgreSQL's varchar typmod includes four
  bytes, so the guarded bounded range is `4 < atttypmod < 132`.
- **Repeated/concurrent widening:** a candidate narrow table is locked before
  alteration and its type is rechecked under that lock. A wider column installed
  while waiting is not narrowed. An already compatible table needs no lock from
  this repair. Existing migration serialization/locks remain required.
- **Offline non-base scripts:** the same conditional SQL is emitted before
  migration steps; it inspects the destination only when an operator eventually
  executes the generated SQL. No SQL was generated or executed in this task.

The compatibility SQL resolves the default `alembic_version` relation through
the same search path as this environment's unqualified Alembic table. No custom
version-table/schema configuration is introduced.

There is no new connection, commit, rollback or autocommit block. Alembic-owned
transactions retain their normal boundary. A supplied active PostgreSQL
connection retains its caller-owned transaction: capacity repair, historical
DDL and version writes can all roll back together. Existing supplied-connection
validation and fresh-install pristine-catalog/approval guards are unchanged.
Fresh-install source/catalog review requirements are not refreshed or waived.

## Source integrity alignment

Only the Alembic environment digest in
`scripts/development-schema-review.json` was updated, by hashing the edited
file and changing that single manifest entry. The source-review tool was read,
not executed. Its refresh/review commands, development synchronization and API
startup were not invoked. The generated `app/core/schema.py` already matches
`development-contract.json`, so neither needed an edit. No production/fresh-install
approval manifests or catalog expectations were regenerated.

## Narrow operator retry after the repaired source is deployed

These are handoff instructions, **not authorization or actions performed here**:

1. In the original authorized database/service context, coordinate the repaired
   source with the service and retain the existing maintenance, stopped-writer,
   identity, recovery and migration-approval requirements. Do not restore
   previews or use startup/release wrappers to apply this repair.
2. Establish that the failed transaction has ended/rolled back. Inspect the
   actual saved version rows and migration effects through the existing
   authorized read-only procedure. Do not infer the current revision from the
   prior error. Unexpected or partially applied state needs separate review.
3. Retry **the same previously authorized fixed-target migration operation**,
   using the same explicit literal revision, database binding and approval
   parameters, with this repaired shared Alembic environment loaded. Do not run
   a separate manual `ALTER`, stamp, edit version rows, or add a repair revision.
   The repair executes automatically in that migration's transaction before
   bookkeeping. A caller-owned fresh-install operation must retry through its
   existing guarded transaction owner, not a separate Alembic process.
4. The current development authorization stops at
   `0136_allergy_consent_merge`. Retrying a failed operation to
   `0137_spotlight_revisions_downloads` is allowed only if that **exact** operation
   and its ancestors have independent prior activation approval. Such approval
   is not established by this handoff. The merge
   `0138_reporting_spotlight_merge` additionally reaches reporting and must not
   be substituted as a target. Never retry an unrestricted `upgrade head` or
   `upgrade heads`; stop for a separately scoped operation instead.
5. Under that operation's existing scope, confirm committed version rows and
   capacity after success. Do not report database recovery on source inspection
   alone or expand into service restarts, feature activation or other checks.

No concrete failed operator invocation/database identity was supplied for this
task; inventing a runnable command with guessed approval parameters would bypass
that boundary. The precise retry is the original independently approved
fixed-target invocation, not a newly granted migration command.

## Verification limits

Source and diff inspection only. **No regression or release checks were run.**
No tests, builds, typechecks, compatibility suites, completion-validation
commands, startup/post-merge wrappers, workflows, preview restoration, live
migrations, deployments or version stamping were run. Online behavior, generated
offline SQL execution, transaction rollback and runtime readiness remain
unverified; the case analysis above describes source behavior, not test results.
