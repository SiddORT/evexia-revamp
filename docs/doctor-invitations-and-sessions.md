# Doctor invitations and sessions — prepared source only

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
There is no public Doctor registration, demo entry, public Doctor recovery,
self-service session report or activity-report destination.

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
Broad password recovery remains limited to its existing Admin/staff/MR scope.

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
- The source schema pin and development contract target `0118`; account,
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

Performed: source/diff inspection and these offline generation commands only:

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
