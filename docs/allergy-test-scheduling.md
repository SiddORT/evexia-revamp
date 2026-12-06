# Allergy results extension

The staged, original-participant report/result workflow and its separate
activation boundary are documented in [Allergy Test Results](allergy-test-results.md).

# Allergy Test Scheduling — source-only handoff

For the subsequent layout and coordinated read-state improvements, see
[Doctor scheduling UI](doctor-scheduling-ui.md). That handoff is source-only
and does not restore or verify backend availability.

For the subsequently observed development capability blocker, narrow 503 repair,
complete staged ancestry and explicit activation boundary, see
`doctor-scheduling-failure-repair.md`. Scheduling remains unavailable until
separately authorized activation; clearer errors are not restored availability.

## Delivery boundary

This is a prepared implementation, not an activated or runtime-verified service.
No tests, builds, typechecks, release/regression commands, completion-validation
wrappers, browser/API/runtime probes, service starts/restarts, migrations, live
emails, staged-schema activation or deployment were performed for this work.
Only source reading/editing and diff inspection were used.

The prepared migration is `0128_allergy_scheduling`, following
`0127_order_cancellation`. Historical ancestry is unchanged. This successor
inherits staged predecessors; **this task does not authorize applying them**.
`development-contract.json`, the generated active schema revision and operator
approval/catalog manifests remain at their existing targets. The explicit
account-readiness successor inherits all predecessor probes and adds scheduling
tables, guards and event-assignment capability probes. Model registration flows
through `app.db.models`, including Alembic's existing metadata registration.
Fresh-install declarations account for all seven required email records from
frozen migration sources, without relaxing pristine-content/version checking.
These declarations were not executed and do not constitute catalog evidence.

Separate operational authorization is required to review intervening staged
ancestry, produce actual catalog/recovery evidence, coordinate schema/API/UI
activation, configure/review default SMTP and verify behavior. Do not run a
generic upgrade-to-head or restart a migration-capable preview as a shortcut.

## Scope and persistence

- Doctor navigation adds **Schedule Allergy Test** at `/doctor/allergy-tests`.
  Dashboard, Patient Master including fresh creation, profile and session shell
  stay intact. No legacy Doctor demo store is mounted.
- MR navigation adds **Allergy Tests Schedules** at `/mr/allergy-tests`. Scheduling
  does not use the existing MR demonstration workspace records.
- Only authenticated, freshly revalidated Doctor/MR identities consume the new
  `/api/v1/allergy-tests` contract. No Admin, staff, Patient, manager, caller-chosen
  actor or global directory scope exists.
- Options offer active, non-deleted Patients currently assigned to the signed-in
  Doctor, with active underlying Patient identities, and the Doctor's one current
  active linked MR with an active MR account/profile. The MR must be visibly
  selected even when only one is offered. Patient choices are explicitly paged;
  missing Patients, linked MR or saved address produce setup guidance.
- Booking uses the shared policy/assignment-graph interlocks, fresh account
  validation and locked Doctor, MR account/profile/directory and Patient rows.
  Assignment, eligibility, reviewed MR identity, future time and saved venue are
  rechecked inside the transaction. No alternative venue or global MR selector.
- Required date/time represent a whole minute at `+05:30`, Asia/Kolkata (IST).
  Server time is authoritative. An elapsed pending appointment cannot be newly
  confirmed, including at the database transition guard.
- Saved evidence contains only participant names, original recipient addresses,
  Doctor address and original Doctor/request association. Personal evidence is
  ciphertext using the existing Directory keyring with an appointment-specific
  authenticated-encryption namespace. Retain all historical decryption keys;
  do not treat directory-key rotation as permission to rewrite this evidence.
- Operational participant/account/request UUIDs, timestamps, status and actor
  audit remain queryable metadata. Names, venues and original recipients have
  no plaintext search index. Audit events do not contain appointment bodies.
- Address evidence uses available saved address lines, landmark, city, State,
  PIN/postal code and country. No external address lookup/default is fabricated.
  The response and emails use this saved snapshot, not later directory edits.
- Later Patient remapping or Doctor–MR changes do not transfer old requests.
  Original Doctor/account and intended MR/account retain only their own
  scheduling facts; this does not grant access to the current Patient directory.
  Original email recipients are not silently replaced by later contact changes.

## API and browser contract

| Method/path | Input | Result |
|---|---|---|
| GET `/allergy-tests` | `month=YYYY-MM`, limit 1–100, offset 0–1,000,000 | Actor-scoped IST month, ordered by scheduled timestamp/UUID, exact same-statement count and bounded page |
| GET `/allergy-tests/options` | Doctor only; limit 1–100, offset 0–1,000,000 | Minimal own Patient choices, one eligible linked MR, saved venue and guidance |
| POST `/allergy-tests` | Doctor only: `request_id`, `patient_id`, `mr_id`, `scheduled_at` | Committed pending appointment |
| GET `/allergy-tests/requests/{request_id}` | Doctor only; actor-bound UUID | `committed` with saved record, or observational `absent` |
| POST `/allergy-tests/{id}/confirm` | Requested MR only; `expected_version` | Locked one-time pending → confirmed transition, or already-confirmed record |

Every appointment response exposes only id, Patient/Doctor/MR names, scheduled
timestamp, venue, status and version. Both reads and counts apply actor scope
before month filtering/pagination. Responses are no-store. Writes require the
existing same-origin policy and never accept arbitrary event/recipient input.
Request/response source schemas live in `app/schemas/allergy_schedules.py`;
the portal uses its existing hand-written session-guarded JavaScript transport,
not generated anonymous/shared-actor hooks. No codegen/typecheck wrapper was
run. Offline OpenAPI/generated-client refresh and compilation remain unverified
and must be separately authorized; no generated-client runtime success is claimed.

Calendar and list are shared across roles, with Previous/Next/Today, month
labels, scheduled times/status, keyboard day navigation, saved details and
responsive agenda. Each page is bounded to 100 appointments and explicitly
reports loaded versus total with Load more. Changing/duplicated pages require
a refresh rather than quietly skipping records. Calendar markers are explicitly
partial until all pages load; failures are not described as empty schedules.
Refresh reads server state. No duration, availability, clashes or external
calendar behavior is inferred.

The Doctor form remains mounted but hidden/inert during transient session
verification. State is memory-only, keyed by account/role/directory identity
and session epoch, never browser storage. Mutation transport never retries
automatically. A synchronous submit guard freezes one body/request UUID before
sending. An uncertain result must be reconciled; `absent` is not durable
cancellation and **never** releases the frozen request for a new key. Only
an explicit identical-body/key retry is offered. A first definite rejection
allows editing. Closing/reloading the tab loses the unresolved in-memory
reference; navigation warns explicitly and browser reload/close uses its native
unsaved-work warning. Avoid leaving it and inspect saved schedules before any
new booking.
MR confirmation retries reuse the saved appointment and cannot insert another
event or email. Both portals refresh to read changes from the other party.

## Transactional email

The appointment mutation commits its state, unique event intent and encrypted
Email Logs attempt together. It does not call the older attempt helper that
commits internally. A post-commit background action resolves exactly the
selected saved default Email SMTP via the established verified TLS transport.
There is no environment fallback and no need for a password-reset URL.

Protected editable assignments:

- **Allergy test scheduled · MR** (`allergy_test_scheduled`): selected original MR only.
- **Allergy test confirmed · Doctor** (`allergy_test_confirmed`): requesting original Doctor only.

Supported literal placeholders, in backend validation and the Admin editor:

`recipient_name`, `company_name`, `patient_name`, `doctor_name`, `mr_name`,
`appointment_date`, `appointment_time`, `venue`, `appointment_status`.

HTML and plain text must retain Patient/Doctor/MR names, date, time, venue and
status placeholders. Values are escaped, substituted once and cannot become
action links or template expressions. Preview remains offline/inert. Modern
layout is draft-only. Template test inputs choose a recipient and saved version
only; their purpose is always `template_test` with fixed fictional samples,
never the production appointment dispatcher or live appointment mutations.

The migration inserts only two new defaults, refusing conflicts rather than
overwriting administrator-authored records. Required records cannot be deleted,
reassigned or replaced by user templates. Future notification intents pin the
current saved template/version. Later template edits block an older pending
intent, never silently replace it or trigger a replay.

Email Logs use `allergy_schedule` and the normal pending/sending/failed/unknown/
smtp_accepted conventions. Missing recipient, invalid template or unusable
saved SMTP is a blocked/failed attempt with a fixed failure category, not a
failed appointment. Definite SMTP refusal is failed; uncertain network handoff
is unknown. SMTP acceptance is not confirmed inbox delivery.

The post-commit dispatcher is best-effort, with no recurring worker, polling
replay or manual production resend endpoint. Process interruption may leave
pending/sending, reported as unknown by the existing stale-attempt log rule.
Neither configuration changes, template edits, repeated save/confirm calls nor
startup sweep old intents. An uncertain outcome is never automatically resent.
No Patient, general staff, reporting manager, other MR or Admin receives these
appointment messages. No results, diagnoses, contact directory dumps or
unrelated clinical/order information is included.

## Unverified behavior and separate acceptance

Source review covered role-derived predicates, relationship/account locks,
actor-bound retry ownership, status/event/attempt transaction boundaries,
single-purpose dispatch, minimal encrypted snapshots, both route menus and
fixed IST presentation. This is not a test result or security certification.

Still unverified: Python/JS compilation and generated contracts; applying and
recovering the additive schema; fresh-install catalog parity; readiness against
actual PostgreSQL; locks/concurrent relationship changes and retries; persistence
and cross-session refresh; real Doctor/MR authorization responses; dense-month
pagination; calendar focus, narrow-screen and screen-reader behavior; temporary
session-renewal drafts; default SMTP credentials/TLS; event email acceptance,
unknown/definite-failure logs and observed inbox delivery. None should be marked
passed without separately authorized operations.

Rescheduling, rejection, cancellation, deletion, reminders, recurrence,
availability planning, results, orders, payments, inventory, wider directory
access and external calendar integration remain outside this implementation.
