# Expanded preview cleanup: review and approval handoff

## Execution status

**Preparation only. The expanded purge is not complete.**

The user authorized planning expanded linked-record removal, not destruction of
active clinical, financial, procurement or inventory data. Task acceptance does
not supply the separate final approval required by the task.

The original workspace and running preview/API/database binding were re-established
through non-destructive inspection. The previously reviewed soft-deleted roots
were still present, still tombstoned and unchanged in version at this review.
Existing history protections prevent complete hard deletion under the current
instructions. No deletion was attempted, no partial cleanup was committed, and
no identifiers or private objects were removed.

This document is an operator handoff, **not an approved removal manifest,
an executable purge tool, recovery evidence or permission to bypass a guard**.
The earlier dependency estimate is not a final deletion count.

## Original-target boundary

Approval remains bound to all of the following independently established
properties, not values copied from whichever connection happens to be available:

- Workspace: `9bd1d1ea-b7fe-4e8b-8aa6-02e5591a96a0`.
- Preview: `https://9bd1d1ea-b7fe-4e8b-8aa6-02e5591a96a0-00-4nbv234okadk.sisko.replit.dev`.
- Running API working directory: the original workspace's API artifact.
- Application environment: `development`, as resolved by canonical application
  configuration, rather than the platform's environment label alone.
- Database service: `helium:5432`; database: `heliumdb`.
- Cluster system identifier: `7689828272860483604`; database OID: `16384`.

The inspection compared public and local `/api/v1/version` responses and the
running API's database peer with the canonical application's database endpoint.
The reviewed schema was `0120_doctor_email_release`; a different revision requires
fresh review, not automatic activation or replacement of approved pins.

A fork may prepare source or a handoff but must not access its copied database as
the original target. A physical database identifier alone is insufficient because
clones can copy it. Proxy-generated NULL database socket metadata does not justify
changing these identity requirements.

## Blocking dispositions

The actual installed DELETE trigger definitions and function bodies were read.
No write was used to test whether a trigger would reject an operation.

| Evidence or relationship | Required disposition under current authorization | Why full removal is blocked |
| --- | --- | --- |
| Doctor and Patient assignment events | Retain events and their referenced directory records | Their DELETE triggers call `inventory_immutable()`, which unconditionally raises an exception. |
| Quantity precision thresholds and inventory postings | Retain original quantity/stock evidence and its parents | Their DELETE triggers also call the unconditional `inventory_immutable()` function. |
| Settlement batches | Retain the original receipts and linked MR identities | `guard_settlement_immutable()` unconditionally rejects deletion. |
| Settlement entries | Retain allocations and verification evidence | `guard_settlement_entry_verification()` explicitly rejects DELETE; its limited verification-update path does not authorize financial rewrites. |
| Inventory lots and positive balances | Preserve stock and parent/source identity | Lot identity guards remain installed; deleting postings/lots or inventing balancing adjustments is not an approved stock operation. |
| Purchase-order lines and receipt-source links | Preserve coherent live procurement documents | Child removal reaches still-open purchase orders and active receipts. Removing children while leaving their saved financial/receipt headers is not a valid completed cleanup. |
| Audit events and quantity snapshots with logical references | Preserve history pending explicit classification | Not every ownership/reference is declared as a foreign key. Matching an MR actor does not establish exclusive ownership of the referenced business event. |
| MR logins, files, sessions and reservations | Retain until ownership and retention are resolved | No protected Admin or current Staff/Doctor identity was found in the inspected MR account set, but this alone does not establish historical exclusivity, file ownership or safe alias release. |
| Saved/draft attachments and external objects | Preserve objects and unresolved/shared metadata | Attachment membership and uploader identity are different relationships. Bulk external-object deletion is explicitly excluded. |
| Encrypted snapshots and retry outcomes | Keep unresolved references excluded from execution | The logical/encrypted reference review is not complete. Neither an old successful retry response nor an actor match is a safe blanket-deletion predicate. |

Consequently, there is **no compatible complete hard-purge procedure under the
current combination of full-removal requirements and unchanged history
protections**. An approval of row counts or a successful backup cannot resolve
that policy conflict. No `DELETE` command or execution switch is provided here.

## Policy decision needed before further destructive preparation

The user must choose between:

1. **Retain the existing protected history and linked parents.** Keep the affected
   data in place and report full hard deletion as blocked. Do not silently perform
   only an easier subset. A separately approved narrower cleanup would need its
   own explicit retained-record list and must not be described as a full purge.
2. **Request a separately reviewed retention-exception design.** Identify exactly
   which clinical, settlement, stock, procurement and assignment evidence may be
   removed and why. Review any required schema/retention changes and deployment
   permissions separately; current instructions prohibit migrations and changing
   protections. Planning such an exception is not permission to install it,
   disable triggers/FKs, clear history or perform deletion.
3. **Pause the cleanup** without changing data.

If the user chooses the second path, the final design must preserve unrelated
history and cannot introduce a reusable unrestricted bypass. Approval of that
design is still distinct from approval of the exact eventual removal manifest.

## Requirements for a later authorized operation

Only proceed after the policy conflict is resolved and the execution scope is
explicitly approved:

1. Re-inventory from one read-only consistent snapshot on the original target.
   Follow declared dependencies, upward document/source ownership, current and
   historical account ownership, generic references, encrypted snapshots and
   retry outcomes. Deduplicate overlaps. Classify shared or active records
   individually rather than expanding a cascade automatically.
2. Produce a private fixed manifest with exact keys, versions or equivalent row
   fingerprints, tombstones, membership reasons, affected amounts/quantities,
   retained exclusions and expected postconditions. Do not assume the original
   dependency estimate includes additional procurement parents or logical history.
   Keep all row-level and personal/clinical details out of Git and public reports.
3. Present the irreversible clinical, financial, physical-stock and identity
   effects for separate explicit approval. Changes to roots, versions,
   dependencies, schema, writers or scope invalidate the reviewed manifest.
   Establish the actual reported identifier before claiming it will be available.
4. Reuse approved one-time recovery tooling. Capture a consistent complete
   database backup, perform an actual independent restoration on a distinct
   disposable cluster with required extensions, and separately establish
   encryption/signing-key recovery. Keep durable evidence in approved private App
   Storage with authenticated readback and anonymous-access rejection. Do not add
   in-app scheduled backups or backup schemas inside the managed database.
5. Establish exclusive maintenance ownership and writer exclusion; revalidate
   target and manifest inside the final bounded transaction. Any changed row,
   unknown dependency, shared ownership, unexpected affected-row count or guard
   failure must abort the whole operation. Never disable constraints/triggers,
   reset numbering or fabricate clinical/financial/stock adjustments.
6. Verify only this operation's exact before/after counts, preserved unrelated
   facts, retained references and actual identifier availability. Report retained
   files/reservations and archive/key custody explicitly. Retaining private blobs
   or backups must not be represented as complete erasure of all copies.

## Evidence custody and outstanding work

Row-level review material is private operator scratch, outside Git, with
directories restricted to `0700` and files to `0600`. Scratch is temporary, not
durable backup evidence or a finalized executable allowlist; obtain a fresh
inventory before any later operation. Do not publish these files through the
Library, static assets, task descriptions or public download links.

For this preparation pass:

- No records, accounts, reservations, stock, counters or external objects changed.
- No final removal manifest was approved; logical/encrypted reference review
  remains incomplete.
- Full backup, independent restoration and separate key recovery were not
  performed or claimed.
- Reported email availability was not established; no reservation was released.
- No regression/release checks, tests, builds, typechecks, completion/release
  wrappers, screenshots, workflow starts/restarts, migrations, deployments or
  live emails were run.

Do not mark the removal task complete on the strength of this document.
