# Deleted Staff email conflicts — source-only handoff

The invitation flow now has a **separate explicit release confirmation** for an
email owned exclusively by one deleted ordinary Staff identity. The first
request returns `release_required`, not an email attempt. Super Admin sees the
saved Doctor name/email and former employee code, enters a reason (10–500
characters), checks an explicit confirmation, then chooses **Release email and
send invitation**. Closing/reopening, expired consent (five minutes), a changed
Doctor/version, changed former ownership or changed actor/session cannot release
anything. A consumed confirmation cannot become a resend.

This is not a Staff conversion or restoration. It creates a separate Doctor-only
User and leaves the historical Staff profile, User UUID/account label, employee
code and its ownership, contact history, assignments, roles and activity intact.
Only the confirmed email's current reservation and login alias are transferred/
detached. The reservation is encrypted again with the new User's owner-bound AAD.
Immutable protected evidence retains its exact previous ciphertext, digest,
field and owner together with Staff contact/deletion/version evidence, the new
Doctor/User, actor, time and encrypted reason.

The former User stays disabled, loses its current email (if present), and has
identity/token versions incremented and all persistent sessions revoked. Old
passwords, session/refresh credentials and setup/recovery links cannot grant
access. The original employee-code alias/reservation stays with that disabled
User. Database guards prohibit restoration/re-enablement and re-creation of the
released email alias. An exact archived release is required to exempt the
retained contact from this Doctor's later explicit invitation requests.

All other conflicts stay fail-closed: nondeleted Staff (even inactive),
employee-code matches, protected identities, MR/other ownership, missing or
inconsistent reservation/alias evidence, additional MR/Doctor links and ambiguous
Staff matches. No unrelated retained email is released. Existing Doctor status,
verification, assignments and business permissions are unchanged; live clinical,
ordering and financial services remain unavailable.

Lock order is administrative policy → actor/session → directory graph →
existing linked Doctor User/Doctor row → namespace → former User/Staff row →
reservation/session rows. Staff writes take the same policy lock before their
User/profile/namespace locks. No ownership mutation occurs on review. On
confirmation, fresh eligibility, exact snapshot and recipient pending-send/
15-minute throttle checks precede transfer. The new identity/link, archive,
release audit and ordinary pending invitation attempt commit together before
SMTP. Any failed precondition rolls back provisioning/release. SMTP failure
leaves the committed release and directory record intact; normal explicit resend
is then available. Accepted/failed/unknown messages retain Email Logs guidance,
and a lost response must never trigger automatic replay.

## Prepared activation changes

- **Unapplied**: `0120_doctor_email_release`, following
  `0118_patient_doctor_mapping`; no existing email is released by migration.
- **Unapplied optional join**: `0121_doctor_release_merge`, joining `0120` with
  `0119_patient_mapping_merge`; not permission to activate staged branches.
- Both new revisions are `operator_only`; development contract/source schema
  targets `0120`. The operational schema review manifest remains unchanged and
  is not evidence of reviewed/applied activation.
  The version-two migration policy loader now honors explicit `operator_only`
  entries while keeping its automatic default for all other revisions. No
  migration planner, loader or wrapper was executed.
- Account readiness, system readiness and final-schema maintenance explicitly
  recognize these successors and continue through all predecessor probes.
  Immutable release archives use a separate AAD and are authenticated/countable
  without changing historical migration inventories. Retain original directory/
  account and Staff keys; the embedded historical envelopes are not rekeyed.
- OpenAPI, request/response models and the dedicated Doctor client/validator
  sources were aligned by source edits only. Existing template-test result and
  unrelated generated contracts remain unchanged. No generation command ran;
  a separately authorized later pass should regenerate the scoped contract.

## Verification deliberately not performed

Only source and diff inspection was performed for this change. **No tests,
regression or release checks, builds, typechecks, completion-validation commands,
browser/runtime/API probes, screenshots, workflow starts/restarts, application
imports, migrations, real email tests, invitation sends or deployments ran.**
Actual migration compatibility/constraints, encrypted round trips, concurrency/
rollback, stale confirmations, login/link invalidation, SMTP outcomes and
desktop/mobile accessibility remain **runtime-unverified**, not passing.

Before activation, obtain separate operator authorization to review/apply the
appropriate migration ancestry and refresh the operational manifest, and separate
permission for any disposable-data verification or controlled email exercise.
Do not start services, post-merge setup, schema automation or release/completion
wrappers as a substitute for that approval. No actual invitation for the reported
Doctor was sent during implementation.

---

# Doctor invitations and sessions — prepared source only

The following describes the earlier Doctor-onboarding baseline. Its migration
pin and generation evidence are historical; the current release-conflict
activation boundary and source-only evidence are specified above.

## Authorized scope

Only the protected Super Admin may explicitly invite an existing, active,
non-deleted Doctor through Doctor Master → Actions → **Invite to portal**.
The shared confirmation names the saved Doctor, saved email and Doctor portal,
and explains that directory verification, status, numbering, MR/location
assignments and business permissions do not change. Desktop and mobile use
the same action. Staff and MR invitation privileges are unchanged.

The Doctor portal is now an authenticated **identity-only shell**. All former
fictional clinical, ordering, payment, MR, reporting and feedback modules are
unavailable, including by deep link. Their source remains separate and unmounted;
their in-memory state is reset on actor changes/logout, never migrated into
real records. No live patient/order/clinical/financial endpoint is authorized.
There is no public Doctor registration, demo entry, self-service session report
or activity-report destination. The later, source-only
[Doctor sign-in and recovery change](doctor-login-experience.md) permits public
recovery for existing Doctors only after invitation setup is complete.

## Identity and concurrency

`doctor_accounts` has a Doctor primary-key foreign key and a unique User
foreign key. Invitation alone provisions an encrypted `users.system_role=doctor`
identity, with email login, no username, no MR/staff profile, no permissions, an
unguessable Argon2id-hashed initial credential and password setup required.
The existing account identifier reservation namespace includes current and
retained Staff/MR/Admin/Doctor identifiers. A conflict is rejected, never attached
by email/name and never converted. No migration, directory create/import, page
load or reference read provisions accounts. Invitation/account creation and the
durable email attempt commit together before SMTP.

The existing directory graph lock serializes ordinary saved directory writes
and invitation preparation. Invitation checks the exact saved version and
eligibility, locks an existing linked account, and uses the existing global
account namespace lock. Unique constraints remain the final conflict boundary.
The existing pending-send guard, five-attempt/15-minute cap and no-replay
client apply. Lock/conflict failures never automatically retry delivery.
An interrupted response is not evidence that nothing committed: inspect Email
Logs before another explicit send.

The forward migration adds a Doctor directory trigger. A changed email
ciphertext, status or deletion timestamp increments the linked account's token
and identity versions, revokes its sessions/refresh credentials, and records
the existing `identity_change` end reason. Email rewrites also require password
setup again. Ordinary Edit Doctor preserves an unchanged email envelope, so
changing a name or assignment does not force password setup. A deliberate
offline re-encryption of Doctor email also invalidates credentials; a separately
authorized key-rotation run must account for this operational consequence.
The directory's business fields/history are not rewritten by invitation.

Linked ownership cannot be reassigned/deleted/truncated and linked User roles
cannot be converted. A changed recipient is adopted only on another explicit
invitation; old identifier reservations remain retained. A disabled linked User
requires operator review, not silent activation. Directory reactivation cannot
revive old links or sessions because the version changes are permanent.

Sensitive acceptance/activity holds the existing User lock. Doctor eligibility
is read without a conflicting Doctor row lock: directory invalidation must
acquire that same User lock before a directory change can commit. This preserves
the serial acceptance/invalidation boundary without a User→Doctor versus
Doctor→User lock inversion.

## Invitation credentials, delivery and setup

Doctor invitations use the existing `account_invitation` delivery/token purpose
and a distinct required `doctor_invitation` event:
`e7e80000-0000-4000-8000-000000000005`. It is an editable, protected assignment;
the library bound is now 104. The migration inserts this new default only,
choosing a non-colliding seed name and preserving all earlier authored content,
versions, assignments and attempt history. Preview and saved-template test
samples identify a fictional Doctor; preview remains inert and offline.

Only the saved default Email SMTP configuration in Settings → Communication
is used, with verified TLS and no environment/provider/template fallback.
`PASSWORD_RECOVERY_URL` must independently be an approved HTTPS URL ending in
`/reset-password`; Communication settings cannot authorize a link origin.
Existing cookie-origin and rate-limiting settings must include the separately
approved application origin. This change adds no new secret/configuration key.
Retain the existing account/directory and communication encryption keys.

The link is `.../reset-password?invitation=1&portal=doctor#token=...`.
Its 15-minute fragment credential is bound to invitation purpose, Doctor portal,
exact linked Doctor UUID, account UUID, current recipient and current credential/
identity versions. The public setup page removes the fragment on initialization,
keeps it only in component memory and has password/confirmation visibility
controls. It submits to the existing set-password endpoint. URL query hints
cannot grant authority or choose the post-success portal: the server's validated
identity determines the Doctor sign-in destination.

Acceptance revalidates the active linked account and active/non-deleted Doctor
and recipient. Password hashing, setup completion, credential-version increment,
prior-session revocation and metadata-only setup audit commit atomically.
Concurrent/replayed/expired/obsolete links fail; accepting one invalidates other
links with the old version. Acceptance never signs in automatically and never
emails a password. Explicit resend alone does not revoke a still-valid link.
Doctor password recovery now also permits existing accounts after invitation
setup is complete, without changing Admin/staff/MR recovery policy. See
[Doctor sign-in and recovery](doctor-login-experience.md) for its separate scope
and verification limitations.

## Sessions, activity and reporting

Doctor sign-in requires the explicit Doctor portal selection, the actual linked
active account and Doctor, matching current email, completed setup and the
existing login/origin/rate-limit rules. It reuses single-session replacement,
access/refresh expiry, cookie rotation and revocation, not a parallel cookie.
The shared in-memory client verifies `/me`, follows the Doctor identity on
refresh and clears access across tabs and actor changes.

The profile dropdown shows the saved Doctor name, Doctor number and email.
**Log out** confirms leaving, flushes only bounded originating-session activity,
uses the existing server logout/cookie-clear flow and returns to Doctor sign-in.
Unconfirmed server logout is reported with an explicit retry action rather than
represented as successful revocation.

An exact method/path allowlist in the common bearer dependency limits Doctors to
self identity/current-session reads and minimal activity ingestion. No legacy
endpoint relying only on a generic authenticated identity admits Doctors to
business services. Other current-identity calls require separately authorized
future design, even if a legacy handler lacks its own permission check.

Admin's existing profile-dropdown **Sessions & Activity Logs** remains the only
global session/activity report. It includes Doctor-labeled account records after
disablement/soft deletion and an explicit **Account type → Doctors** filter for
sessions, events and their bounded CSV exports. Existing start/refresh/expiry/
revocation facts and recorded reasons remain unchanged. Setup audits have no
invented signed-in session; login/logout/server actions remain server-recorded.
Doctor browser reports accept only `page_view / doctor_portal`, bound to the
authenticated actor and originating session. They never contain paths, IDs,
query strings, credentials, form content or fictional record mutation claims.
CSV exports retain their narrower existing privacy projection.

Email Logs remains protected Super Admin-only, showing encrypted historical
recipient, purpose/Doctor portal, template/version, requesting actor, creation/
update timestamps, and accepted/failed/unknown outcomes. Its existing POST filter
body now supports portal filtering. SMTP acceptance is not inbox delivery.
Stale pending/sending attempts project unknown; no worker replays them.

## Prepared files and activation boundary

- `0118_doctor_invitations` is the new main-path migration, following
  `0116_achievement_history`. It creates no Doctor accounts.
- `0119_doctor_staged_merge` is a DDL-free join with the existing optional staged
  ancestry, not permission to activate other staged features.
- The original source schema pin and development contract targeted `0118`; account,
  readiness and directory-maintenance compatibility explicitly name `0118/0119`
  and inherit predecessor probes/inventories. No new encrypted field/AAD is
  introduced. Historical encryption migration inventories remain untouched.
- `scripts/development-schema-review.json` has deliberately not been refreshed
  or represented as an operationally reviewed/applied plan. Do not start the
  managed API, post-merge setup or release runner as a way to obtain evidence:
  those can invoke schema automation. Obtain separate authorization first.
- OpenAPI changes were merged only for the affected auth, invitation, template,
  email-log and activity/session-report contracts. Dedicated offline generation
  writes `doctor-access-generated` clients/validators, exported as
  `DoctorAccessApi`, `DoctorAccessTypes` and `DoctorAccessValidators`, leaving
  unrelated refined generated contracts untouched. Existing legacy generated
  auth clients are not the expanded Doctor integration surface.

## Evidence and unverified behavior

The earlier onboarding handoff recorded source/diff inspection and these offline
generation commands. **None were executed for the deleted-Staff release change.**

```text
python3 -B scripts/export-api-contract.py --scope doctor-invitations
pnpm --filter @workspace/api-spec exec orval --config ./doctor-access.orval.config.ts
node scripts/hoist-generated-zod-constants.mjs lib/api-zod/src/doctor-access-generated/access.ts
```

No tests, builds, typechecks, regression/release/completion-validation commands,
runtime/API/browser probes, preview screenshots, managed service starts/restarts,
migrations, real emails, production operations or deployments were run.
The migrations are **unapplied**. Runtime/schema compatibility, concurrency,
actual SMTP behavior, login/refresh/logout persistence, browser behavior and
accessibility remain **unverified**, not passing.

A separately authorized operator must review the prepared migration graph and
configuration, apply only the approved ancestry, and separately authorize any
disposable-data/runtime/security/accessibility verification and controlled email
exercise before activation. This document authorizes none of those operations.
