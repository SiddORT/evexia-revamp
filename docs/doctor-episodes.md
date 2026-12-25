# Doctor Episodes — prepared source, not activated

## Loading repair and saved listing handoff

Bounded read-only catalog observations in the accessible **task development
database** found revision `0136_allergy_consent_merge` and no `symptoms`,
`doctor_episodes` or `doctor_episode_images` tables in any schema. This confirms
a readiness blocker in that environment: Patient and Symptoms lookups both call
`actor_scope` and therefore the Episode-specific persistence probe. The original
signed-in preview was not accessible here; its actual request/status/log cause
is **not independently confirmed**. No service was started to manufacture that
evidence, and no clinical rows, account credentials or keys were read.

Source also confirmed that the shared choices hook replaced all transport
errors with generic text. The repair adds an optional, Episode-only error
formatter; existing Spotlight callers retain their original behavior. Missing
tables now produce `episode_activation_pending`; missing columns/constraints/
retention guards and database errors remain fail-closed `episode_storage`.
The UI distinguishes pending activation, incomplete persistence, temporary
service/connection failures, assignment/session issues and bounded lookup
limits from empty results. It provides explicit retries without resetting the
draft or automatically retrying writes. Neither readiness nor authorization
was bypassed. No sign-in/renewal logic was reworked.

`/doctor/episodes` now opens a dedicated 25-row saved listing with an optional
current-Patient selector, count, page controls and explicit loading/empty/retry
states. Rows show current Patient name/code, episode date, saved severity and
saved symptom wording using the shared date formatter. **New episode** opens
`/doctor/episodes/new`. Back/breadcrumb/main-navigation links retain the existing
unsaved and uncertain-save guards. A matched confirmed save releases the draft
guard and returns to freshly loaded saved results (the final chronological page
when within the supported paging range). Unconfirmed responses never navigate.
Per-Patient history, immutable saved details and authenticated private photos
remain available both from the listing and alongside entry.

New `GET /api/v1/doctor/episodes` accepts only bounded `limit`/`offset` and an
optional `patientId`; it has no owner selector. Before window counts, ordering
or paging, its join intersects the authenticated creating account, saved Doctor
identity, current Patient assignment and nondeleted Patients. Relationship locks
retain current-assignment authority. Ordering is deterministic, oldest saved
timestamp then episode UUID, matching existing history. Only the page's Patient
identity and episode summary fields are returned; notes, photos, request IDs
and encrypted envelopes are not part of this cross-Patient response. Clinical
payloads still use the existing encrypted operation scope. No new migration,
grant, search index, export, clinical edit/delete or Admin/MR access was added.
The FastAPI schema, scoped OpenAPI document, fetch client, types, validators and
handwritten Doctor transport were synchronized without unrelated contract drift.

### Pending runtime prerequisite — separate approval required

The observed predecessor needs the already prepared, exact additive
`0140_doctor_episodes` branch, **not** `upgrade heads`. Approval is required before
executing it. First reconfirm the original target's identity/revision and source
compatibility, preserve recovery of database/private bytes/existing Directory
keys, and review ancestry and the three tables' guards. A different branch or
revision needs its own reviewed compatibility/merge plan. Do not activate
parallel staged branches, modify active startup/schema targets, replace keys,
or infer production/UAT approval from this source work. Valid existing Directory
configuration and Doctor/current-Patient identities remain required; attached
photos additionally require the existing private storage and clean scanner.
No synthetic choices or symptoms are seeded to conceal unavailable persistence.

For this repair, only source/diff inspection, the bounded read-only development
catalog/revision observations above, and direct offline scoped contract/client
generation/formatting were performed. **No tests, suites, builds, typechecks,
regression/release checks, completion-validation commands, workflow/startup
commands, restarts, migrations, activation, clinical writes/uploads, original
preview requests, screenshots or production/UAT/deployment actions ran.**
The signed-in UI, successful live lookup/search/retry, actual listing/count
responses, saves/reconciliation/navigation, permission denials and photo reads
remain runtime-unverified. Earlier sections below describe the original source
delivery; they are not evidence of additional checks for this repair.

## Delivery boundary

This implementation is source-only. No regression/release suites, tests, builds,
typechecks, completion-validation wrappers, browser/API probes, screenshots,
managed workflow actions, service starts/restarts, migrations, activation,
clinical writes/uploads, production/UAT changes or deployments were run.
An existing preview-only API process was observed during handoff with lifespan
workers disabled and without source reload. This task did not start, restart or
probe it. No running release-check or migration process was observed at handoff;
this is not evidence about execution outside this task.

Source inspection and narrow offline OpenAPI/client generation/formatting were
performed. Generation loads the FastAPI route/schema definitions with synthetic
configuration and without application lifespan or database connections; it is
not runtime verification. The first generation attempt exposed a syntax error
which was corrected before generation succeeded.

The signed-in UI, persistence, authorization/concurrency, scanner/storage
operation and migration execution remain **unverified**.

## Approved interfaces

- Doctor main navigation: `/doctor/episodes`.
- Admin masters: `/admin/masters/symptoms`, also linked from All masters.
- `symptom.view`, `symptom.add`, `symptom.edit` are the only new assignable
  actions. Existing saved roles receive no new grants. Admins maintain names
  and Active/Inactive status; neither these grants nor Super Admin status grant
  episode reads, writes, IT choices or photo reads.
- Episodes are append-only: no saved edit/delete, transfer, export/import,
  clinical interpretation, notifications, consent or administration tracking.

Doctor endpoints live under `/api/v1/doctor/episodes`:

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/patients` | Current-assignment patient names/codes only |
| GET | `/symptoms` | Active master choices only |
| GET | empty path | Creating-account/current-assignment saved summaries across Patients, optional `patientId` filter |
| GET | `/patients/{patient_id}` | Bounded saved history, oldest server timestamp first |
| GET | `/patients/{patient_id}/it-suborders` | Exact saved SUB and order identifiers from Delivered orders |
| POST | empty path | Create one episode, with an actor-bound retry identity |
| GET | `/requests/{request_id}` | Recover the original save without creating another episode |
| POST | `/patients/{patient_id}/images` | Bounded raw JPEG/PNG/WebP verification/upload |
| GET | `/{episode_id}/images/{image_id}` | Authenticated read of a verified attached photo |

Master endpoints are `GET/POST /api/v1/admin/symptoms` and
`POST /api/v1/admin/symptoms/{record_id}/edit`. Edits carry `expectedVersion`;
status changes use that same version-checked edit contract. Creation has a
durable actor/request identity and retained initial catalogue-only request.
Duplicate normalized names, including inactive names, are rejected.

## Custody and saved meaning

Every clinical operation resolves the fresh authenticated Doctor identity.
The shared policy/identity/relationship locks and a locked, nondeleted Patient
row establish current assignment before clinical reads or writes. Saved
episodes additionally belong to their creating account and Doctor. A new
assignment never grants another Doctor the former Doctor's episodes, and a
former assignment does not retain access. Client-supplied owner IDs are absent.

`doctor_episodes` contains operational creator/Doctor/Patient/request UUIDs,
a database-generated timezone-aware timestamp, and an encrypted envelope.
The envelope uses the configured Directory keyring with separate
`evexia:doctor-episodes:v1` AAD. It retains the canonical original request,
the actual saved symptom wording and optional exact saved order/SUB reference.
Episode date, severity, notes, symptom selections and saved IT reference labels
are encrypted, not plaintext search indexes. No clinical content is logged to
the Admin catalogue audit. Existing historical encryption inventories are
unchanged; retain every referenced Directory decryption key in backups.

The symptom master is nonclinical catalogue data, not generated from episodes.
Only active master choices can be newly saved. Edits/deactivation never rewrite
an episode's symptom snapshot.

A doctor's custom symptom is saved to that doctor's own list and waits for Admin
approval on Symptom Master (`symptom.add` approves, `symptom.edit` declines).
Names differing only in case or spacing are one decision, stored in
`custom_symptom_decisions`; a name without a decision is waiting. Approval adds
an Active master entry unless one already exists (an Inactive match blocks
approval until activated). A declined name stays in the entering doctor's list
and is not listed again. No doctor, patient or episode identity is shown, and
saved episodes never change.

IT lookup scopes database rows to the current Patient and literal `Delivered`
status before decrypting saved snapshots. It emits only `orderId`,
`orderNumber`, `suborderId`, preserving actual saved values. Group-header SUBs
and historical item-level SUBs are read according to their saved pricing
representation; missing identifiers are omitted, never reconstructed.
Save rechecks the chosen order under a row lock and rechecks exact membership.
No delivery event is interpreted as dose administration. Absent eligible orders
are an ordinary empty list and IT remains optional. Historical episode links
stay snapshots even if an order later changes.

The episode request limit is 32 KiB; up to 30 distinct symptoms and six photos
are supported. Choice/history pages are at most 25. Patient encrypted-name
search refuses a current-Doctor directory exceeding 10,000 candidates; IT
lookup refuses over 1,000 Delivered orders or 10,000 matching saved SUBs rather
than silently truncating. Searchable choices use explicit continuation.

### Photos

Photos have independent `doctor_episode_images` custody, never testimonial,
generic Patient-file, marketing or public grants. Each image has a private
`episodes/{doctor UUID}/images/{image UUID}.{extension}` object key, operational
scope/binding metadata, media type, byte count, digest and scan state.
Bytes use the existing configured private storage provider/root. There is no
provider migration, new public directory, signed public URL or database blob.
The current project-local/S3-compatible storage choice remains unchanged.

JPEG/PNG/WebP bytes pass the existing isolated image parser and real configured
malware scanner with a 5 MiB maximum. Request-size middleware and streamed
spooling share that bound. Custody is committed before slow verification/I/O;
failed, quarantined, interrupted or abandoned reservations are unattached and
have no read route. Successful storage must match verified size/digest/media.
The Doctor's current assignment is rechecked when publishing verification.

Create locks all supplied images and requires same-account/Doctor/Patient,
verified-clean, nonempty, unattached custody. Binding is atomic with episode
creation. Reads require an actual bound episode, fresh current assignment and
verified-clean custody, verify private bytes/digest, then reauthorize after
storage I/O. Responses are authenticated, private/no-store, nosniff, and sandboxed.
The browser uses transient object URLs, revokes them and never stores clinical
content in local/session storage. Changing Patient immediately drops selected
IT/photos; late prior-Patient uploads cannot reattach.

## Retry and history behavior

An advisory lock plus the `(creator_id, request_id)` unique guard serializes
the original creation, identical retry and recovery. Identical retries return
the original snapshot without rechecking today's master/IT eligibility; they
still require current ownership/assignment. A changed request body conflicts.
No creation overwrites a prior observation.

The UI freezes the exact request after an uncertain save and never
automatically retries. Once uncertain, later assignment/session/validation
errors cannot thaw it. An absent recovery response is nonterminal because a
delayed original may still arrive. Only confirmed matching success or explicit
discard releases the frozen request. Draft navigation uses the existing
confirmation guard; transient Doctor session renewal keeps the mounted draft.
Success displays the actual server timestamp and reloads the last history page.
Saved history is read-only and uses the shared subscribed date/time formatters.

## Migration and readiness prerequisites — no execution approval

Prepared additive revision **`0140_doctor_episodes`** is an independent successor
of **`0136_allergy_consent_merge`**, not a child of the independently staged
website, Admin-reporting or Spotlight editing/download branches. It creates
the three empty tables, indexes/constraints, immutable episode/attached-photo
retention triggers, and expands the role constraint without altering saved
role arrays. It seeds no symptoms or clinical data. Downgrade refuses to erase
retained clinical history.

The coordinated schema revision, development review target, operator approval
manifest, startup hooks and active schema snapshot were deliberately **not
advanced**. Do not run `upgrade heads`: multiple independent prepared branches
exist. Do not treat this task as approval to activate unrelated predecessor or
parallel features. An operator must first establish the original environment's
actual revision and compatible installed source, review the precise ancestry,
obtain scoped activation approval and preserve database/private bytes/key
recovery. A database already on another branch needs a separately reviewed
merge plan, not a downgrade or an improvised multi-head activation.

The exact new successor is prepared as compatible with the existing coordinated
readiness target. Its own tables, validated structural constraints and retention
triggers are probed before inheriting **all** consent, Allergy Results and
earlier readiness probes. Account readiness inherits the same chain.
Independent Spotlight-revision and Admin-reporting absence policies recognize
this exact sibling without activating either feature. Predecessor readiness
does not require the new tables; Episodes fail explicitly until their schema
exists. Unknown future heads remain unaccepted.

Runtime needs the existing valid Directory keyring/staging configuration,
enabled Doctor accounts/current assignments, private storage and a clean
scanner. Source-model readiness is not evidence those dependencies work.
The feature's offline generator is `lib/api-spec/doctor-episodes.orval.config.ts`;
the scoped export and permission-surface generator preserve unrelated reviewed
contracts. In particular, this work synchronizes only the three new symptom
grants, not unrelated pre-existing generated-role catalogue drift.

After separately authorized activation, verify real Doctor-only recording and
history, direct-request role/assignment denials, Delivered SUB eligibility,
private photo custody/readback, replay deduplication and responsive/keyboard
behavior. None of those runtime outcomes is claimed by this source handoff.
