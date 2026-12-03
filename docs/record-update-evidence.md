# Record update details — source-only implementation

## Business meaning

`createdAt` / `createdBy` (and the role snake-case equivalents) retain their
existing meaning. Required `updatedAt` / `updatedBy` fields remain intact for
technical compatibility, concurrency, stored snapshots and old backups.
They must **not** be interpreted as proof that somebody edited a record.

The additive read projection `recordUpdate` describes business-update evidence:

- `changed`: a successful business mutation is bound to the current saved state;
  `by` and `at` identify its actual actor and saved business clock.
- `none`: saved creation evidence exists at the initial record revision.
- `unknown`: there is no sufficiently bound evidence. This is not a claim that
  the record has never changed.

The portal renders updater identity and date together only with a complete
`changed` projection. Fixed columns use an em dash otherwise; optional detail
lines are omitted. Missing projections from an older API also fail closed.
Creator identity equality is never a reason to hide a genuine edit.

## Evidence and legacy handling

The service allowlist explicitly names each resource's successful mutation
actions. Creation, importing a new record, account renumbering, encryption work,
notification delivery and Sales Target achievement-history writes do not
establish a record edit. Version increments alone never establish one.

For ordinary masters, staff, roles, patients and sales orders, current updater
attribution requires both the saved actor and exact saved mutation clock to
match an allowed successful event. Newly written business audit events use the
same explicit clock as the record mutation; neither old rows nor old events are
rewritten. Opening a form, reads, cancelled edits and failed transactions add no
evidence. Existing commit, rollback and unknown-outcome paths remain in charge.

Additional resource-specific evidence:

| Resource | Evidence |
| --- | --- |
| Product | Current version's typed ProductRevision, its linked audit event, saved actor and revision clock |
| Language | Existing audit event already uses the saved mutation clock |
| HSN | Typed current-version HsnChange with matching actor, clock and complete saved after-values |
| Purchase Order | Typed encrypted audit history whose after-snapshot matches the returned saved version and update clock |
| Purchase Received | Typed encrypted receipt history whose saved receipt matches the returned version and update clock |

Purchase Order's separately assigned insertion update timestamp is never
compared to its creation timestamp to infer an edit.

An old event merely being nearby in time, or being the latest event with a
plausible actor, is insufficient. Legacy records lacking exact binding remain
`unknown`; their raw technical history is retained. This can withhold visible
update attribution for a genuinely edited legacy record when its surviving
evidence is ambiguous. Historical edits with bound evidence, including edits by
the original creator, remain visible.

## Coverage inventory

| Surface | Projection / presentation |
| --- | --- |
| Zone | Create/edit/status/delete/restore; desktop and mobile |
| Headquarter | Create/import/edit/status/delete; desktop and mobile |
| MR | Create/import/edit/status/reset and retained contact actions; desktop and mobile |
| Doctor | Create/import/edit/status, verification, transfer and Area correction; desktop and mobile |
| Product Category | Create/import/edit/status; desktop and mobile |
| Product | Create/import/edit/status; drawer and saved/reconciled responses |
| Allergen | Create/import/edit/status; desktop and mobile |
| Storage Location | Create/import/edit/status; desktop and mobile |
| Vendor | Create/import/edit/status; desktop and mobile |
| Designation | Create/import/edit/status; desktop and mobile |
| Courier Partner | Create/import/edit/status; desktop and mobile |
| Sales Target | Target create/import/edit/status; desktop and mobile; achievement history unchanged |
| Opening Balance | Create/import/edit/status; desktop, mobile and saved edit form |
| HSN | Create/edit/status; desktop and mobile |
| Language | Create/import/edit/status; desktop, mobile and drawer |
| Staff Management | Create/edit/status/access/delete; desktop and mobile |
| Roles & Permissions | Create/edit/permissions/delete; details and conflict display |
| Immunotherapy / SPT / Lupin / Kits | Shared staff-only order audit columns; edits, decisions, resubmission, IRN, shipment, cancellation and Kits Parking |
| Purchase Order | Details and saved mutation/reconciliation responses |
| Purchase Received | Overview, embedded PO receipt summaries and saved/reconciled responses |
| Patient | Read and transfer projections only; no new audit UI |
| Communication / Email Template | Public schemas and client snapshots do not expose initialization updater clocks or identities as business edits; no new audit UI |

No audit columns were added to MR/Doctor views. The changed master pages use
server-backed adapters. Retained browser-local master modules are not used to
derive audit details on these pages. Local reference/demo procurement helpers
still retain their original technical/locking contracts; the live procurement
audit surfaces read the authorized server projections.

## Transfers and response compatibility

Human audit columns in Zone, Headquarter, Storage Location, Vendor,
Designation, Courier, Product Category, Allergen, Sales Target, Opening Balance,
MR, Doctor and Patient exports use confirmed business evidence, with both update
cells blank otherwise. Existing headings, column order, formats, formula
protection and import contracts remain intact. Import audit cells are
informational and are not restored as new record history.

Product and Language name/business-only transfer formats remain unchanged.
Staff CSV excludes audit references already. Sales-order transfers use their
existing business allowlists. Raw technical snapshot fields remain present;
the additive business projection distinguishes their meaning rather than
breaking old backups. Receipt/PO history and encrypted retry payloads are read,
not rewritten, when projecting current evidence.

Product normalization is read-only and is removed before sealing a newly saved
product payload. Procurement document dirty comparisons ignore `recordUpdate`
because evidence presentation is not a document edit.

Python response declarations, the OpenAPI document and the affected TypeScript
response declarations were changed narrowly by hand. No generator was invoked.
The portal uses its existing direct transports; role normalization now retains
the additive projection. Existing standalone generated Zod operation validators
were not regenerated or relaxed.

## Query and authorization boundary

Evidence reads are restricted to IDs already selected by authorized services.
Ordinary master projections share transaction-local evidence across loaded
peers. Snapshot and order results use batched ID reads, with audit ID batches of
500; current typed revision lookups select current versions rather than loading
each record's entire history. Actor lookup loads public account identifiers, not
passwords or contact addresses. There is no new endpoint, permission grant,
database schema or migration.

## Verification limits

Only source searches and diff inspection were performed. No tests, regression or
release checks, builds, typechecks, browser/API probes, previews, service/workflow
actions, migrations, deployments, activation or post-merge automation were run.
Runtime behavior, query performance, rendered layout and generated-contract
parity remain unverified. Runtime checks require separate authorization.
