# Private background Immunotherapy box labels

## Activation and verification boundary

### Current stalled-job diagnosis and recovery (2026-12-01)

Current configured-development evidence, not a replay of the earlier retrieval:

- Exact reviewed identity: `60aef5ec-04b1-46c7-a724-5f926e47eeaf`,
  number **IT-000003**, status **In process**.
- Declared schema: `0124_it_order_documents`; neither document table has a
  `kind` column. The continuous worker deliberately skips that schema. Its
  compatible claim path requires both an explicit order and `box-labels`.
- The current revision was `1e2b248a-460f-48e4-9f09-770a416a7b47`,
  pending since its due time `2026-12-01T04:08:06.076595Z`, with zero attempts,
  no lease and no active object. There were **no document objects** for this
  order. The only matching preparation/open audit evidence was requested
  preparation at `04:08:05.932940Z`, not a successful PDF opening.
- The encrypted queued payload matched its fingerprint and current canonical
  inputs exactly. No input field had changed; prerequisites and verified
  order-owned prescription copies were ready. There is no evidence here that
  a replacement revision superseded the earlier recorded PDF. That earlier
  retrieval must not be used as proof of this database's current output.
- The observed API process started at `04:55:01Z` without reload mode. The
  worker/status files on disk at diagnosis predated that start. The live schema,
  untouched job and source's schema gate explain the stall; rendering, storage
  failure and an occupied lease do not explain a zero-attempt job. No
  compatibility diagnostic was called: that endpoint can run preflight.

The explicitly requested product command was run for **IT-000003 only**:

```
python3 -B scripts/prepare-it0003-box-labels.py --order IT-000003
```

It rendered and retrieved **199,349 checksum-verified private PDF bytes** at
the same current revision `1e2b248a-460f-48e4-9f09-770a416a7b47`.
A second invocation after the source edits reused that ready revision and
retrieved the same byte count. Both invocations compared all saved order
business columns before/after and found them unchanged. PDF bytes were not
written to a public asset, log or workspace file.

#### Source behavior prepared by this repair

- Box status and download reads validate current inputs but never enqueue
  replacement work. A mismatch blocks stale retrieval and requires an
  explicit retry; a matching ready revision stays intact.
- On the exact predecessor schema, authorized historical prepare/retry
  operations may execute **one** scoped box-worker claim. Only the reviewed
  IT-000003 identity and existing IT-0003 compatibility qualify. No continuous
  worker, cleanup, other order or document family is activated. Existing
  claim backoff, live lease, revision/token checks and private integrity
  validation remain authoritative. An explicit retry can reset an exhausted,
  due, non-live predecessor attempt without taking a live lease.
- Pending responses distinguish a live lease, backoff and a queue with no
  continuous processor. Recovery remains limited to the owning MR/protected
  administrator and existing print authorization; cancellation never offers
  fresh preparation.
- The box dialog always offers Refresh status, exposes the server's retry
  action and stops passive polling after at most twenty reads. Bottle-label
  behavior and the existing status-response schema are unchanged.

#### Runtime handoff and access limits

The already-running API process remained the same process after edits; no
restart/reload was requested. Therefore the new API lifecycle/recovery code is
**not established as loaded**. Starting its managed workflow would execute
automatic schema synchronization, so it was not used to load this repair.
The recovered matching ready PDF is in current shared storage independently of
those source edits, but future mismatch recovery still needs the new code
loaded through a separately authorized safe service lifecycle.

One unauthenticated request through the existing preview ingress to this exact
order's box-status route returned **401 authentication_required**. No browser
session was created, borrowed or impersonated. Thus the preview API route is
reachable and protected; **authenticated dialog access and Open saved PDF were
not demonstrated**. The successful host-operator private retrieval is separate
evidence, not a browser click-through. The user's existing action remains
**IT-000003 → Print box labels → Open saved PDF**.

No suites, builds, typechecks, release/completion wrappers, browser checks,
preview screenshots, workflow starts/restarts, migrations, unrelated queue
operations or deployment were invoked for this repair. On first process
inspection, release-check workflows and a migration child were **already
running**, with start times preceding this work's inspection. Their remaining
process trees were stopped; the preview services were not targeted. It would
be inaccurate to claim no checks ran in the environment, or to report those
pre-existing processes as successful validation.

### Earlier IT-000003 recovery record (not current-runtime proof)

The order-specific product operation completed successfully against the
configured development database and private storage:

```
python3 -B scripts/prepare-it0003-box-labels.py --order IT-000003
```

It returned **ready** and retrieved the current checksum-verified private PDF:
199,349 bytes, revision `60f6a278-7d6f-4ca2-94e8-8f4b23837565`.
The operation compared the saved order's business fields before and after and
found them unchanged. It used the existing preparation path, restricted the
renderer to this one order and document kind, and retrieved through the shared
current-revision private download service. It did not create an authenticated
browser session or a public file. A ready result does not establish whether the
PDF was newly rendered or valid retained output was reused.

Open the saved order **IT-000003 → Print box labels → Open saved PDF**.
This retrieval is host-operator evidence, not a claimed browser click-through.
The dialog source now consumes an authoritative `preparationAction` from the
protected status response instead of matching the displayed order number.
Historical preparation still requires a protected administrator or the owning
MR with print access. IT-0003 access remains; the exact reviewed immutable
IT-000003 identity is box-only, never suffix/padding matched.

Missing approval, document-schema/ownership prerequisites and historical
prescription preparation now have distinct status guidance. Storage/rendering
errors retain explicit retry, and ready PDFs retain identity-bound opening.
The status contract and its generated client/validator declarations were
updated using only narrow offline source generation, not a check wrapper.

No regression/release checks, suites, builds, typechecks, browser probes,
managed workflow starts/restarts, migrations, unrelated workers or deployment
were run. Services were not restarted to load source changes because their
startup hooks can activate unrelated schema changes. The PDF was actually
retrieved; the revised dialog/status source still follows the normal task
merge and service-loading lifecycle.

### Earlier implementation evidence

The original implementation was source-prepared. No regression/release/completion
checks, builds, typechecks, browser tests, managed workflow starts/restarts,
migrations or deployment were run for this change.

Offline API/client source generation and development source-integrity metadata
generation do not establish runtime correctness or authorize schema activation.
Fresh-install catalog/release evidence has not been fabricated or refreshed:
reproducing a new catalog requires execution excluded by this task.

The explicitly requested product operation was attempted once:

```
python -B scripts/prepare-it0003-box-labels.py --order IT-0003
```

It stopped before copying or generating anything because the configured
database lacks `0124_it_order_documents`'s document tables. It performed no
approval, order edit, prescription copy, broad historical sweep or migration.
After the normal authorized schema lifecycle supplies the prerequisite, the
same command prepares only IT-0003 and uses the production worker once for that
order. It does not create or impersonate a browser session. Further blockers
(missing explicit approval, saved clinical facts, Invoice Details, verified
prescriptions, encryption keys or private storage) are reported rather than
repaired by changing business data.

The document migration descends from the declared finished-inventory baseline,
not the independent staged Doctor branch. The separate DDL-free join preserves
a single source head without activating that unrelated branch.

## Trigger, inputs and retention

- Initial Confirmed placement reserves/retains prescriptions but never queues
  labels. Explicit approval transactionally persists the job. A background
  worker renders only after the approval commits, independent of any browser.
- The snapshot contains saved patient/Doctor names, parent number/date, ordered
  saved SUB identities, saved dosage meaning and only each SUB's own saved
  allergen identities/names. Legacy rows sharing an explicit saved SUB identity
  remain one card; no current catalogue/category rule regroups historical data.
- PD prints Primary Dose, DD prints Double Dilution Dose, and B1–B8 retain their
  saved literal designation. No batch, manufacture, expiry, box-count inference
  or new clinical instruction is introduced.
- Company name, postal address, customer care and email come from saved
  **Invoice Details** settings, not the reference's fixed company data or a
  browser-local template preference. Missing/unreadable settings block the
  label job without substituting fictional details or rolling back approval.
- The supported structured layout uses the supplied A4 reference: one bordered
  card per saved SUB, sequential Box No., three vertically stacked cards when
  their measured content fits. Wrapping increases a card's height; subsequent
  cards move to later sheets. It never repeats cards to fill space or drops text.
  An exceptionally long logical card continues across sheets with open side
  borders and a saved-SUB continuation caption; its Box No. is printed once,
  not duplicated as another card. A character unsupported by the bundled font
  produces an explicit blocked result rather than garbled output; it must not
  be "fixed" by changing an approved clinical order.
- A canonical fingerprint includes renderer revision, membership/order and
  actual displayed inputs. Ordinary permitted saves compare that fingerprint;
  saved IRN-only changes do not touch labels. Invoice Details commits invalidate
  tracked PDFs and queue the new company presentation transactionally.
- Revision changes immediately remove the active retrieval pointer. Superseded
  keys enter durable cleanup. Cleanup revisits deletion tombstones to catch a
  process that resumes an immutable write after losing its lease.
- Jobs use bounded leases, token/revision checks, five bounded automatic
  attempts and explicit retry. A late job cannot publish over newer inputs.
  A partial unique index permits only one active label object per order.
- Internally generated PDFs have a separate 20 MiB bound and document ledger;
  they are not uploaded prescriptions and are not falsely marked virus-scanned.

## Storage and prescription ownership

The configured provider/root is unchanged. Logical private keys are:

```
staging/immunotherapy/<staging-uuid>/prescriptions/<file-uuid>.<extension>
orders/immunotherapy/<immutable-order-uuid>/prescriptions/<file-uuid>.<extension>
orders/immunotherapy/<immutable-order-uuid>/box-labels/<revision-uuid>.pdf
orders/immunotherapy/<immutable-order-uuid>/invoices/  (reserved convention only)
```

Upload reserves an immutable order identity without placing an order. A
creator-private uploaded file can anchor subsequent uploads into that same
reserved context, including after a draft is reopened. The uploader, selected
patient, context and current authorization are checked; an opaque file/context
UUID grants no access. The patient reference on an order prescription is
clinical validation, not its permanent storage or authorization owner.

The normal scanner and verified byte/checksum evidence remain mandatory.
Placement copies verified staging bytes into the reserved order namespace,
verifies the target bytes, and commits the finalized association in the same
order transaction. A failed save retains staging/context; deterministic target
keys permit recovery after an interrupted copy without duplicate final copies.
Database guards prevent reassignment and cross-order attachment.

Unattached creator staging older than 30 days is cleaned in bounded work,
excluding all draft/order references. Cleanup includes a possible orphan target
left by a rolled-back placement. It never touches other historical patient
objects. A newly placed order cannot select a historical patient-owned file.

IT-0003 and the separately reviewed immutable IT-000003 identity have
historical-copy preparation; IT-000003 is restricted to box labels.
Their independent verified copies
retain a source-file reference, original uploader/scanner/checksum evidence and
the untouched historical attachments; original objects are never moved/deleted.
Copy intents survive storage failures, and incomplete copies are not readable.
These labels cannot be published until all saved prescription copies finalize.
Other historical orders retain their existing paths/access and are not backfilled.
Their consolidation is not enabled by this change.

## Application handoff

Only Print box labels is connected. Other row document placeholders and bulk
printing are unchanged. The dialog shows pending, failed/blocked and ready states;
ready PDFs open from an explicit trusted click without regeneration. A blocked
popup causes no PDF request. Closing during opening cancels the request/closes
the placeholder tab; opened private viewers retain an identity-change guard.

Status, preparation, retry and PDF endpoints preserve existing Super Admin and
owning-MR document access. PDFs are checksum-verified, reauthorized after storage
I/O and served as no-store `application/pdf`, never as permanent public URLs.
Actual serving records a protected order audit event; opening is not reported as
proof that a printer printed a label.
