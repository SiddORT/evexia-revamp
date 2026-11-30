# Private background Immunotherapy box labels

## Activation and verification boundary

This implementation is source-prepared. No regression/release/completion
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

Only IT-0003 has historical-copy preparation. Its independent verified copies
retain a source-file reference, original uploader/scanner/checksum evidence and
the untouched historical attachments; original objects are never moved/deleted.
Copy intents survive storage failures, and incomplete copies are not readable.
IT-0003 labels cannot be published until all saved prescription copies finalize.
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
