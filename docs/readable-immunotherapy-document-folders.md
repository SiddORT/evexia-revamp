# Readable Immunotherapy folders and explicit box generation

## Source-only handoff

No regression, release, build, typecheck, browser or runtime checks were run.
No services or automatic startup hooks were started. No database guard
installation, file transition, approval, PDF generation, schema activation or
business-record mutation was executed during implementation.

The following operational steps are **not executed** and require separate
authorization. Existing UUID objects remain supported and readable.

## Exact permanent paths

With the existing local storage root `storage/private-files`, permanent writes
use:

- `orders/immunotherapy/<exact-saved-number>/prescriptions/<file-UUID>.<actual-extension>`
- `orders/immunotherapy/<exact-saved-number>/box-labels/<revision-UUID>.pdf`

The service reads the authoritative saved record, rejects unsafe segments and
conflicting identity, and never pads, trims, renames or normalizes a number.
`IT-0003` and the separately reviewed `IT-000003` are distinct records and
distinct folders. Database primary keys, API route IDs, file IDs and revision
IDs stay UUIDs. Unique saved numbers protect folder collisions; immutable
object writes reject conflicting destination bytes.

Creator-private staging stays UUID-based. Historical patient-library originals,
unrelated documents and bottle-label namespaces do not move.

## Narrow database prerequisite, not a schema upgrade

The predecessor database CHECK only accepts UUID order prescription keys.
`scripts/enable-readable-it-document-folders.sql` is an explicit, transactional
extension of that guard. It retains the installed predecessor predicate
verbatim and adds only exact saved-number order-owned prescription keys.
It also prevents changing a saved number once a document scope exists.
It does not change Alembic revisions, advance the development contract, start
workers or activate bottle labels, cancellations or other staged features.

Install this script with the normal authorized host PostgreSQL tooling only
after operational approval. Do not use normal app startup, development-sync,
an Alembic upgrade, a release runner or an activation bundle for this change.
The script has short lock/statement timeouts and rolls back on failure.
The ORM CHECK declaration intentionally retains its baseline contract: creating
baseline tables is not permission to install this optional database capability.

Until installation, requests that need a **new permanent prescription copy**
fail explicitly with `imm_document_namespace`; existing documents still read
through their saved legacy references. New order placement also needs this
guard before finalizing prescriptions. A box PDF whose verified order-owned
copies already exist does not need to rewrite those prescriptions to generate.

## Bounded retained-file transition

`scripts/move-immunotherapy-document-folders.py` is a host-only operation, not
an HTTP endpoint or startup hook. It imports model/service code without starting
the application. It requires `--apply`, `--order-id` (the saved UUID),
`--saved-number` (the exact saved number), and optionally `--limit` (1–100,
default 25). Do not substitute a display suffix for either identifier.

After the guard is installed, an authorized operator can run one bounded batch
for a deliberately selected saved order using the application's normal private
storage configuration. Repeat the same operation until it reports zero moved
references. There is no automatic all-orders traversal or PDF regeneration.

Each batch:

1. Locks the saved order and uses the existing label synchronization lock.
2. Selects only finalized clean verified order-owned prescriptions and active
   ready box PDFs at their exact legacy UUID keys. It skips staging, patient
   sources, bottle PDFs, writing jobs, stale outputs and deletion intents.
3. Copies immutable objects without overwriting a destination. Verifies source
   and destination metadata **and actual bounded SHA-256 byte streams** before
   switching any database reference.
4. Commits reference changes as one batch. On failure no batch references are
   committed; sources and any successfully copied destinations remain available
   for reconciliation by repeating the same operation.
5. Retains original objects even after success, so existing readers, private
   grants and older in-flight writers are not stranded. There is deliberately
   no source purge option. Never delete old order folders manually.

Run transitions only with current application writers. An already-running old
writer may publish another supported legacy reference after a batch completes;
repeat a bounded batch after that writer finishes. Active output movement
serializes with publication, supersession and cleanup through the existing
state/object locks. No business snapshot or PDF content changes.

## Explicit modal behavior

Opening Box labels performs status GETs only. For eligible saved orders the
modal offers **Generate box labels**, using the existing authenticated prepare
or retry POST and UUID route. Failed/blocked recoverable work offers an explicit
retry, and a retained ready output exposes **Open saved PDF**.

Current saved orders require qualifying approval, attached clean verified
order-owned prescriptions, complete saved label inputs, Invoice Details and
Print permission (or the owning MR identity). Historical source-copy preparation
remains limited to the separately reviewed records and protected actors. Missing
inputs are explained instead of claiming indefinite preparation. Cancelled
orders never gain a generation action; late writers cannot publish over them.

The existing queue, lease, attempt/backoff, immutable revisions, private byte
verification and post-I/O authorization remain in use. On the exact box-only
predecessor, an explicit POST runs at most one existing worker attempt, with no
background sweep or schema activation. Opening the modal does not execute it.
Lost responses require Refresh status, not an automatic mutation retry.

The independent bottle-label controls and eligibility are unchanged.
