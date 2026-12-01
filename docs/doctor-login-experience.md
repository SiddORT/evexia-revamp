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
