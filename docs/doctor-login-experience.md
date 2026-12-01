# Doctor sign-in and password recovery — source only

The live `/doctor` route uses the MR authentication presentation through a
shared, presentation-only layout. It retains the approved Doctor photograph,
IMMUNO PORTAL identity, Doctor-specific email validation and invitation-only
first-time setup. The sign-in form is outside the Doctor workspace shell so
the workspace's font size and appearance do not override the entry page.
Admin and MR keep their existing forms, wording and authentication services.
The obsolete shared Doctor mock-login branch is not used.

Remember me passes the selected boolean to the existing Doctor session service.
It changes neither session durations nor cookie ownership. The existing bounded
HTTP-only cookie behavior remains authoritative. Passwords stay in form memory
and are cleared after submission; no credential storage is added.

## Recovery boundary

- Forgot password opens `/forgot-password?portal=doctor`. Requests use the
  existing recovery endpoint with `identity_kind: doctor`.
- Only an existing active Doctor account with completed invitation setup is
  eligible. The linked Doctor must remain active, non-deleted and bound to the
  account's current email. Public recovery cannot provision, promote, attach or
  complete setup for an account.
- Doctor recovery emails use the existing saved-SMTP/template/delivery-log flow.
  The link adds `?portal=doctor` before the token fragment, retaining the Doctor
  photo and return navigation for errors, invalid links and success.
- Portal query parameters are presentation hints only. Signed claims and the
  server's persisted identity remain authoritative; successful reset navigation
  uses the validated response identity.
- Recovery and invitation signing purposes/audiences remain separate. Both retain
  expiry, recipient/Doctor/account/version binding and one-use enforcement.
  Invitation issuance explicitly selects invitation eligibility; first-time
  Doctors still need that invitation, not a recovery link.
- Recovery consumption rechecks setup completion under the existing User lock.
  Password hashing, version increment, session revocation and audit persistence
  remain one atomic transaction. There is no automatic sign-in after reset.
- Generic discovery protection, rate limits, password policy and Super Admin
  exclusion are unchanged. Staff/MR eligibility and links are unchanged.
- No clinical, ordering, financial or other Doctor services are enabled.

## Verification and operational limits

Only source/data-flow inspection, syntax parsing and offline scoped OpenAPI/client
generation were performed. Generated recovery enums were retained narrowly to
avoid unrelated client/validator changes.

No regression suites, release checks, root/package builds, typechecks,
completion-validation commands, authenticated/browser test runners, managed
workflows, service startup/restart, screenshots, runtime/API probes, database
access or migrations, account mutations, SMTP configuration changes, real emails,
deployment or production activation were performed.

Rendered appearance, browser/session behavior, actual recovery delivery,
concurrency and end-to-end reset behavior remain runtime-unverified.

## Investigation: sign-in rejected after reported invitation completion

### Finding and limits

Source inspection does **not** establish a defect preventing an eligible,
invitation-complete Doctor from signing in. No authentication behavior was
changed. The reported successful setup and screenshot are not runtime evidence
of which request failed, which source revision is running, or the current saved
account/directory state. Neither an incorrect password nor session expiry has
been established.

The live form in `src/doctor/Entry.jsx` sends the trimmed email and exact
password through `loginDoctor`; `src/auth/adminSession.js` explicitly sends
`identity_kind: "doctor"`. It is not using the old mock login or an Admin-scoped
request. All auth-request 401 responses use the same public text:
“Invalid credentials or expired session.”

### Source trace

Backend paths below are relative to `artifacts/api-server/backend/`.

1. **Provisioning and invitation.**
   `app/services/doctor_accounts.py::provision` requires the saved active,
   non-deleted, version-matched Doctor and a valid email. An explicit immutable
   `DoctorAccount` link owns a Doctor-only User; there is no email-based account
   adoption or role conversion. Namespace conflicts fail closed except for the
   separately confirmed, guarded former-Staff release flow.
   `app/services/invitations.py::invite` uses
   `_load_identity(..., allow_password_setup=True)` and invitation-purpose
   eligibility. This exception permits setting a first password, not signing in.

2. **Successful setup persistence.**
   `app/api/v1/auth.py::set_invited_password` passes
   `purpose="account_invitation"` to `app/services/password_recovery.py::reset`.
   Consumption checks signature, issuer/audience, purpose, expiry, account and
   identity versions, active identity, Doctor ownership claim and current
   recipient binding under the User lock. It hashes the exact submitted password,
   clears `password_setup_required`, increments `token_version`, revokes old
   sessions and commits the password/setup/audit changes atomically before
   returning success. It neither signs in nor issues a login bearer.
   `src/services/passwordRecovery.js` submits the password without trimming;
   `src/pages/PasswordRecoveryPage.jsx` displays success only after a successful,
   structurally valid response and clears local authentication.

3. **Encrypted lookup and identity eligibility.**
   `app/schemas/auth.py::LoginRequest` trims/lowercases only the identifier.
   `app/services/auth.py::login` uses
   `app/services/account_crypto.py::lookup` against the encrypted account's
   equality indexes. `app/db/account_fields.py` encrypts account identifiers and
   derives the corresponding indexes; property reads authenticate/decrypt them.
   `app/db/directory_fields.py` similarly decrypts Doctor properties on access;
   no missing explicit plaintext-hydration step was found. Lookup ambiguity with
   Staff aliases is deliberately rejected, not arbitrarily resolved.
   Password verification uses the same Argon2 primitive as setup hashing.
   `_load_identity` requires an active account, completed setup, Doctor role,
   immutable linked Doctor, active/non-deleted directory entry, no username and
   matching current account/directory emails. Portal selection constrains the
   verified identity; it grants no access.

4. **Session issuance.**
   After password verification, `login` locks/reloads the User, compares password
   and version snapshots, and rechecks eligibility before replacing prior
   sessions and committing a version-bound persistent session and refresh
   credential. `token_response` signs the same User versions and session ID.
   `app/api/v1/auth.py::login` sets the existing HTTP-only refresh cookie.
   Invitation setup's version increment is therefore used by the new login;
   the code does not intentionally reuse pre-setup token versions.

5. **Immediate authenticated verification.**
   The client `accept` does **not** trust the login response's identity alone.
   It first calls `GET /api/v1/auth/me` with the newly returned bearer, then
   `safeDoctor` validates the Doctor-only response shape, linked ID, email/name/
   number, absent username/MR ID and empty permissions. Backend
   `app/api/deps.py::current_identity` explicitly allows Doctor `/me` and invokes
   `identity_from_token`: signature/expiry, User versions, active owner-matched
   session and current Doctor eligibility must all pass. `Identity.public` and
   `CurrentUser` supply the fields required by `safeDoctor`. No Doctor response
   shape inconsistency was found. Only then does the client publish
   `authenticated` and navigate to Doctor home.

### Which failure produced the message?

| Boundary | Source behavior | What the screenshot establishes |
| --- | --- | --- |
| `POST /api/v1/auth/login` returns 401 | Generic rejection for failed lookup/password/eligibility/portal checks, or a detected identity change; throttling instead returns 429. | Possible, not proven. A login 401 alone cannot identify the underlying account condition. |
| Login returns 200, then `GET /api/v1/auth/me` returns 401 | The same shared error text propagates from `accept` through `loginDoctor` to the form/session message. The client never becomes authenticated. | Also possible. A valid login followed by failed bearer/session verification is not distinguishable from the screenshot. |
| `/me` succeeds but `safeDoctor` rejects its shape | A different Doctor-access 403 message is thrown locally. | Not the shown message under this source. |
| Later route restoration/renewal | `DoctorPortal` verifies on route changes; `verifySession` uses `/me` for a fresh bearer or serialized `/refresh` followed by `/me`. Ordinary 401/403 clears access, with expiry/denial wording for a previously verified identity. | Cannot infer session expiry from the screenshot. An initial mount's missing refresh cookie is not proof that the subsequent submitted login failed. |

Immediate `/me` uses the returned bearer, **not** the refresh cookie as its
authentication credential. Cookie storage/path/SameSite problems alone therefore
do not explain an immediate bearer verification failure. They can affect later
restoration/refresh; those are separate boundaries. Origin rejection is 403,
rate limiting 429, connectivity failure and invalid JSON have different client
messages. Encryption/schema readiness failures are not evidence of a wrong
password; no running configuration or schema was inspected.

Doctor email/status/deletion changes intentionally invalidate credentials through
the guards in `alembic/versions/0118_doctor_invitations.py`. An email change also
requires setup again; immutable ownership and current-email binding must not be
relaxed to resolve an unexplained rejection. These are possible state changes,
not findings about the affected Doctor.

### Minimal evidence for a separately authorized diagnosis

No additional access is authorized by this document. If investigation continues:

- First obtain only the ordered **method, pathname and HTTP status** for the
  submitted login and its immediate `/me` request, distinguished from the initial
  page-load `/refresh`. Do not collect a HAR, request/response bodies, headers,
  cookies, tokens, query strings, invitation links, passwords or identifiers.
- Establish which frontend/backend revisions handled those requests and whether
  they agree with the reviewed source. Do not assume staged code is deployed.
- If login was 200 and `/me` was 401, a separately authorized operator can
  correlate existing fixed-category security outcomes (token validation,
  version rejection, invalid session or identity) privately. Report only a
  sanitized category; do not export account/session IDs or raw logs. A missing
  event is not proof a particular check passed.
- If login itself was 401, existing generic failure events cannot distinguish
  password mismatch from eligibility. Any account-specific, read-only review
  needs separate permission and should return only whether setup completion,
  active account/directory, immutable ownership, current-email binding and
  namespace consistency hold. Do not retrieve or report stored password hashes,
  personal values or credential material, or call an untested password “wrong.”
  A controlled reproduction, if later approved, should use disposable synthetic
  data, not the affected person's credentials.

Public responses must stay non-enumerating. No reset, resend, relinking, role
conversion, email edit, activation or session-policy change is justified by the
available evidence.

### Source-only handoff

Reviewed the shared Admin/MR/Doctor login, setup, lookup, identity and session
paths and the existing invitation/Doctor test sources; no tests were executed
and their contents are not passing evidence for this incident. Admin/MR
behavior and all Doctor safeguards remain unchanged.

This investigation performed source/search/diff inspection and documentation
editing only. No syntax/runtime execution, tests, regression/release/completion
validation commands, builds, typechecks, generation, service starts/restarts,
screenshots, browser/API probes, database inspection/migrations, secret access,
credential-bearing logs, real-credential attempts, account/password/invitation
changes, emails, SMTP changes, deployment or operational activation occurred.
The reported failure remains unresolved at runtime; the completed deliverable
is the bounded source investigation, not a verified sign-in fix.
