# Private background Immunotherapy box labels

## Current preview and Generate behaviour (2026-12-22)

This supersedes the dated observations below. With `EVEXIA_PREVIEW_ONLY=1` the
development API skips schema synchronization and runs only the Immunotherapy
document worker (all four document kinds); notification, expiry and low-stock
workers stay disabled. An authorized Generate or Retry also runs that one
order's one document immediately. A retry never replaces a readable saved PDF.

## Activation and verification boundary

### IT-000005 current preview status (2026-12-21)

The exact routed development preview was checked again at 07:24 UTC using the
configured inspection account. Its authenticated `GET` for the reviewed
IT-000005 identity `5b075ba6-6aa7-4027-b535-1bbdcd68cb27` returned HTTP **200**:

```json
{
  "state": "pending",
  "message": "Box labels are queued; no active preparation lease is recorded. Choose Generate box labels to run one bounded attempt for this order.",
  "revision": "35cb9410-5129-44e6-b84d-8f1e6402ce15",
  "preparationAction": "retry"
}
```

The authenticated identity was Super Admin, and the protected print-status
route accepted the request. This is the current source's exact due-job recovery
response, not the earlier generic pending response. The dialog maps this
authorized `retry` action to **Generate box labels**; its print-permission gate
remains in place.

The running API is the managed `artifacts/api-server: API Server` process
(Uvicorn PID 437, started at 07:23 UTC) and serves the current source: the
box-label service file predates process start, and the authenticated response
matches its current recovery branch. It runs with `APP_ENV=development`,
`EVEXIA_MANAGED_PREVIEW=1` and `EVEXIA_PREVIEW_ONLY=1`; its command uses
`--lifespan off`. Thus startup schema synchronization and all lifespan workers,
including the continuous box-label worker, are disabled. A user-approved
one-order Generate action can still invoke the existing bounded recovery path;
refreshes alone will not process this pending job.

No Generate/retry action or PDF request was made, so this check does not claim a
retained PDF exists or that PDF opening was verified. The dialog's visible
button was not browser-interacted with; the authenticated action response and
the existing dialog mapping establish that it is eligible to render. No order
approval or business field was changed.

The reported missing action does not reproduce in this development preview, so
the requested production comparison was attempted before drawing a cross-
environment conclusion. This Repl has no active published deployment, and its
configured `DATABASE_URL` matches managed development only; the read-only
production database query path reports that this project has no production
database. No production API request or data/service change was made. Production
behavior remains unverified. The user explicitly limited this task to
development, so no production comparison is required for this task.

At inspection, 21 preconfigured release-check workflows were already running;
they were stopped without starting or restarting the API or portal. Their
pre-stop execution is not claimed as absent or successful. No tests, builds,
typechecks, regression checks, release checks, migration, service restart,
document generation or PDF retrieval was performed for this recheck.

### Earlier IT-000005 preview mismatch (2026-12-21)

An earlier authenticated current development preview resolved **IT-000005** to
the exact saved identity `5b075ba6-6aa7-4027-b535-1bbdcd68cb27`, still **In
process**, version **4**. Its current box-label revision
`35cb9410-5129-44e6-b84d-8f1e6402ce15` was **pending**, due at
`2026-12-21T05:59:17.609036Z`, with **zero attempts**, no lease, no active
object and no error. Its only document-object row is an old `delete` tombstone;
there is no retained active PDF. The shared database is at
`0155_allergy_appointment_rejection`.

The authenticated status response was HTTP **200**, `state: "pending"`, with
the earlier message “Box labels are queued; no active preparation lease is
recorded. Refresh status to check progress.” It omitted `preparationAction`, so
the modal could not show the existing authorized one-order retry action. One
explicit retry POST returned HTTP **200** but left the order and queue unchanged:
the fresh status and read-only database check still showed zero attempts, no
lease and no active PDF. No PDF request followed because the status was not
ready. No approval or order edit was made.

The configured API workflow starts with `EVEXIA_PREVIEW_ONLY=1`. Its startup
log says schema synchronization and background workers are disabled; its
Uvicorn process runs with lifespan off. Therefore the continuous label worker
does not run in this preview. The explicit retry also did not claim the job,
and the running process was not restarted, so its exact retry implementation
cannot be aligned with the current source here. A source change now exposes
`retry` for an authorized actor when a shared-schema box job is due without a
live lease; live leases and backoff still do not offer retry. The normal
lifespan worker remains the automatic processor after approval.

The focused lifecycle test file passed **9 tests**, covering approval
synchronization enqueueing, saved SUB card membership, due-job recovery status,
live-lease/backoff status, worker claim and completion, print authorization,
and retained-PDF integrity retrieval. These tests do not prove that the
current preview loaded the revised source or that its worker is running.

At that earlier observation, loading the changed API required an approved
service restart or service-owner handoff. The current preview recheck above
supersedes that runtime blocker for status/action alignment. Automatic
background generation remains disabled, and ready-PDF opening remains
unverified until an authorized user chooses Generate box labels and then opens
the resulting ready PDF.

At task start, 21 preconfigured release-check workflows were already running
and were stopped. A captured `release-api-role-urls` log showed an isolated
`evexia_api_test` fixture initialization and migration had begun before the
stop; its checks are not claimed as passed. No task-run migration touched the
configured application database.

### Missing generation action investigation (2026-12-01)

This investigation did **not** restore or verify the user's authenticated
preview. The latest narrow read-only observation of the configured development
database found the exact reviewed ID `60aef5ec-04b1-46c7-a724-5f926e47eeaf`,
number **IT-000003**, still **In process**, on
`0124_it_order_documents`. Neither document table has a `kind` column.
The possible idle **shared-schema** recovery gap therefore does **not** apply
to this observed record; shared-schema recovery was not expanded.

The current job is pending at revision
`1e2b248a-460f-48e4-9f09-770a416a7b47`, with zero attempts, no lease, a past
due time, no active object and no document-object rows. Saved approval,
order-owned verified prescription copies, company/label inputs and exact
saved-number namespace prerequisites passed the application's read-only
eligibility calculations. The queued fingerprint matches current inputs.
No snapshot, names, prescription contents or private PDF bytes were exported.

The current source's status projection for that row, **assuming an already
authorized recovery actor**, returns `pending` with `preparationAction: "retry"`
and the explicit box-only queue explanation. This is a source calculation in
a read-only transaction, **not** an authenticated HTTP response or permission
grant. The existing dialog maps that action to **Generate box labels**, using
the existing authenticated helper and single-order worker claim. No second
button, automatic preparation or permissive client fallback was added.
The earlier user-supplied authorized HTTP response's generic pending message
and null action cannot come from this source's box-only pending branch.

The dialog now recognizes only that known legacy generic box-pending response:
it stops passive polling and explains that neither an explicit generation
action nor active-attempt evidence was supplied. It offers the existing
manual status refresh and directs an administrator to align the preview
service if the mismatch persists. Specific lease, backoff and prerequisite
messages remain authoritative. Bottle labels, duplicate-click protection,
unknown-outcome reconciliation and private saved-PDF opening are unchanged.

At first process inspection, release runners and an Alembic child were
**already running**. Their process trees were stopped immediately after
discovery. Existing API/Vite services were not targeted or restarted.
Consequently this investigation cannot claim that no checks or startup hooks
ran in the environment, nor certify effects of their earlier execution.
No checks, migrations, service starts/restarts or preview tools were invoked
by this investigation. The two database inspections used explicit read-only
transactions and were rolled back; no generation or PDF request was made.

**Remaining runtime blocker:** the original-preview service owner must load
the reviewed source without the normal automatic migration/release hooks or
unrelated background work, then obtain the owning MR/protected administrator's
exact-order status response. No existing authenticated browser session or
credential was borrowed, and the original origin's loaded code was not
established. A matching source file or running fork process is not proof of
that origin's response. If the observed pending queue remains current, the
expected action after alignment is **Generate box labels**, not Open saved PDF.
Only an explicit authorized generation click may attempt it; Open saved PDF
is appropriate only after a fresh authorized ready response. Historical ready
retrievals below are not proof of a retained PDF in this observation.

Verification was limited to source/diff and process inspection plus these
read-only saved-record calculations. No tests, builds, typechecks, release
checks, migration bundles, managed preview restoration, schema activation,
document rendering, storage writes or business-data changes were performed
by this investigation.

### Approved exact-order layout replacement (2026-12-01)

After reviewing the fictional sample, the user chose **Apply to this order
only**. The scoped host operation was then run once:

```sh
python3 -B scripts/prepare-it0003-box-labels.py --order IT-000003 --rebuild-ready
```

The operation required the reviewed immutable identity, an existing ready
private PDF, the supported box-only lifecycle, unchanged canonical/encrypted
label inputs, saved approval and already verified prescription copies. It did
not run historical prescription preparation, enable a continuous worker or
sweep other orders. It requested a new revision using the shared explicit
rebuild path and ran one worker claim scoped to that order and box labels.

Result: **ready**, private current revision
`de9cc701-e4d1-49ed-94f5-0b8742a5544a`, **199,456 bytes** retrieved through the
shared current-revision/checksum path. All saved order business columns matched
their pre-operation values. Private PDF bytes were not exported to the workspace
or presented as a public asset. Other retained labels were not invalidated by a
global renderer/fingerprint change. No service start/restart, migration,
regression/release check, test, build or typecheck was run.

This is host-operation/private-retrieval evidence, not a claim that the user's
browser has opened the replacement revision. The user's screenshot established
the earlier private-viewer path. Existing PDF tabs keep their old blob; close
them and use Box labels → Refresh status → Open saved PDF to fetch the replacement.

### User-requested card arrangement (2026-12-01)

The user confirmed that box labels are now generated and supplied a screenshot
of the private PDF viewer. They requested a better arrangement inside each
bordered card, with no regression or release checks.

The renderer now uses the full card width: a balanced urgent/logo/arrows
header, a full-width dosage strip, aligned details and allergen columns, and
a wider two-column company/handling footer. SUB identity and Box No. share a
consistent baseline. Measured paragraph heights govern all sections; long
content retains the existing growth/continuation path. Card width, saved
membership, wording, clinical values and private-document handling are unchanged.

`docs/previews/box-label-layout-sample.pdf` is an offline fictional three-card
layout sample created by `scripts/render-box-label-layout-sample.py` using the
actual renderer. Its page was rasterized and visually inspected for spacing.
This is sample-asset creation, not an automated test or live order regeneration.
No regression/release checks, builds, typechecks, service actions, database
queries, queue processing or private-document requests were performed for this
layout update.

At the sample-review stage, no retained PDF had been replaced and no fingerprint
was changed to force invalidation on a status read. The subsequently authorized
exact-order replacement is recorded above; the sample itself remains fictional.

### User-confirmed original-preview response (2026-12-01)

The user supplied the exact authorized status request for IT-000003. It
returned HTTP **200** with:

```json
{
  "state": "pending",
  "message": "Box labels are being prepared in the background.",
  "revision": "1e2b248a-460f-48e4-9f09-770a416a7b47",
  "preparationAction": null
}
```

The supplied request uses the original development hostname. This task's
`REPLIT_DEV_DOMAIN` is a different, suffixed hostname. Consequently, the task
container's process ownership and its unauthenticated 401 response cannot
establish the runtime loaded at the user's original origin.

The current source's Box-label pending branch always reports a live lease,
backoff, or a queue without an active lease; it cannot produce the supplied
generic pending message through that branch. This is direct evidence of a
served-behavior mismatch with the current source at the user's origin. It does
not identify that origin's process owner or prove whether the mismatch comes
from an older checkout, a previously loaded process, or routing to another
backend. Restarting the task-container API would not establish a repair there.

The original reported fetch failure is not present in this supplied response:
the user's authorized status read succeeded. The returned pending status is
not evidence that the worker is active, nor that the earlier operator-retrieved
PDF is retained in this origin's current database. No preparation or PDF
retrieval was requested by this task.

Remaining blocker: obtain an original-preview service-owner handoff to load
the reviewed source with migrations/background work disabled, then repeat
only the authorized exact-order status read. Do not regenerate a document
merely to make that status ready. If it is genuinely pending after runtime
alignment, report that separate saved-document condition and obtain explicit
authorization before any preparation work. Actual ready-status/private-PDF
opening remains unverified.

### Current routed request evidence (2026-12-01)

After the user approved a temporary service-only session, the required
pre-start ownership check found that services had already started independently:

- API Uvicorn PID 1069 owned port 8080; its parent was the normal development
  startup script. Portal Vite PID 970 owned port 25965. Both process trees
  belonged to this workspace's existing artifact services.
- Managed status reported both services running, with the portal ready and
  listening on its registered port. All listed release workflows were failed,
  not running. No service was started, stopped, restarted or reconfigured by
  this task. The approved replacement session was not begun because its
  precondition—unoccupied app ports—was no longer true.
- Exactly one unauthenticated GET to the reviewed order's `/box-labels` path
  through the current HTTPS development preview returned **401**,
  **application/json**, **authentication_required**, without following
  redirects or sending an application bearer.

This establishes current routed access to a protected API response, not the
user's authorized document status. No `/pdf` request was made without an
authorized ready status. The earlier duplicate-start logs remain historical
evidence and are not the current loading blocker. The original screenshot's
transport cause is still unconfirmed; there is no basis to change routing,
origins, queues or PDF content.

The remaining step requires the user's own authenticated preview: IT-000003 →
Box labels → Refresh status, then Open saved PDF only if ready. No credentials
may be borrowed and no preparation/rebuild is authorized. No automated tests,
builds, typechecks, release checks, completion wrappers, screenshots, migrations
or document generation were run. The independently started normal API was
left untouched; this task cannot certify its startup's side effects.

### Earlier stopped-container inspection and source changes (2026-12-01)

This source update does **not** establish that the user's preview has been
restored. The original screenshot's underlying transport cause remains
unconfirmed.

- The retained-document helper previously let fetch rejection and response
  parsing errors reach the dialog without classification. It now distinguishes
  connection/time-out, redirect, unreadable response, HTTP authentication/access
  and server-reported document failures. Same-origin credentials, identity
  guards, print permissions and private blob opening remain in place.
- Requests have a bounded time-out and do not follow redirects. Failed reads
  require explicit Refresh status; no automatic write retry was added. Lost
  preparation responses report an unknown outcome and require a status read
  before another preparation decision.
- A connection or parsing failure no longer offers Rebuild saved PDF.
  That action requires the PDF endpoint's explicit `imm_label_storage` error.
  A failed preparation response clears the old action/status rather than
  presenting stale preparation instructions.
- Saved portal startup logs report port **25965** already occupied. The later
  saved API startup log reports bind failure on **8080** after application
  startup. These are historical duplicate-start evidence, not proof that
  either process currently serves the user's routed preview.
- Current task-container process inspection found no Vite or Uvicorn process,
  and no listeners on those two ports. Therefore there is no loaded app runtime
  here to compare with the edited source. The original browser's authenticated
  request and the current retained PDF were not accessed or borrowed.
- No HTTP preview request was issued from this stopped environment: restoring
  managed preview access can start the Project release workflows. The API
  startup script also runs automatic schema synchronization, and a direct API
  startup would launch background workers. Safe service loading needs separate
  authorization and a plan avoiding those side effects.

Only source/diff inspection, existing-log reads and process/listener inspection
were performed. No automated tests, builds, typechecks, release checks,
validation/completion wrappers, screenshots, workflow starts/restarts,
migrations, queue recovery or PDF generation were run. Authorized status and
Open saved PDF through the user's routed preview remain **unverified**, so this
task remains blocked rather than complete. The records below describe earlier
work and must not be treated as current preview proof.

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

## Original-preview service-only session — 2026-12-01

The user approved a ten-minute API-only maintenance window for restoring the
preview label service. The workspace ID and development hostname matched the
original preview. Its old API launcher and child API were identified before
graceful shutdown; the launcher also stopped its owned upload scanner.

The existing API artifact's development command was temporarily replaced through
the validated artifact configuration operation. Its port and routing were
unchanged. The replacement runs Uvicorn with `--lifespan off`, directly, under a
600-second timeout; it does not invoke the schema-sync startup script or launch
notification, expiry, low-stock or document workers. Production configuration
was not changed.

The original public preview's exact IT-000003 box-label status route returned
HTTP 401 JSON `authentication_required` without credentials. This establishes
protected routed access, not the authenticated saved status or PDF outcome.
No generation, PDF retrieval, migration or regression/release suite was run.
The user's existing signed-in dialog must supply the remaining status and
private-PDF evidence.

At the end of the approved window, stop the temporary API and restore the
original development command without restarting it. Normal startup and its
database/background processing are not authorized by this maintenance window.

### User-confirmed outcome and session closure

In the original signed-in preview the user first confirmed that **Generate box
labels** was shown. After being instructed to select it once and open the
retained output, the user confirmed **PDF opens successfully**. This is
user-observed authenticated product-flow evidence, not an automated browser
test or an agent-inspected PDF. The agent did not borrow a browser credential
or directly invoke a generation endpoint.

The temporary API was then stopped and the original artifact development
command, `sh ../../scripts/start-development-api.sh`, restored through the
validated configuration operation without restarting it. The early-closure
timer was cancelled. Normal API operation was left paused pending a separate
decision to run its schema synchronization, scanner and background workers. No
regression/release checks or migration commands were run in that maintenance
session.

The user subsequently approved **Resume normal API startup**. Only the existing
API workflow was restarted with its restored normal command. Startup completed
successfully with the scanner signature databases reported up to date. This
authorized normal startup includes its configured schema synchronization and
lifespan workers; it is separate from the preceding worker-disabled session.
All release workflows remained not started. No additional label generation or
PDF request was issued during this resumption.
