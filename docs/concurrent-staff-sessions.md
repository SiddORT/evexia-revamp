# Concurrent Admin and staff sessions

## Policy

The protected Super Admin and validated, linked staff accounts may sign in on
independent browsers/devices without ending their other valid sessions. Staff
still require enabled workspace login and an active profile; a role named
“Super Admin” is not a protected system identity. Requested portal values cannot
grant this policy to MR or Doctor accounts.

MR and Doctor accounts keep their existing single-session replacement behavior,
including credential-bound replacement notices and immutable historical reasons.
Older revoked sessions are never restored.

## Security and browser boundaries

- Access and absolute session lifetimes, Remember me and permissions are unchanged.
- Each login has its own session and refresh family. Renewal does not extend expiry.
- Logout and refresh replay terminate only the owning session and its credentials.
- Password changes and account/identity invalidation still invalidate all affected
  account sessions. Protected Super Admin identity/activation fields remain immutable.
- Expired predecessors are recorded as expired, not replaced. Version-invalid
  predecessors are revoked even for accounts eligible for independent sessions.
- Reports list each session independently and identify the bearer’s current session;
  active-user counts remain distinct-user counts.
- Tabs in a single browser context share cookies, refresh locks and sign-out/identity
  broadcasts. They are not independent accounts or devices. Keep these controls and
  hidden/inert draft recovery intact.

## Disposable verification

Run from the workspace root:

```sh
sh scripts/test-api-foundation.sh tests/test_concurrent_staff_sessions.py tests/test_sessions.py tests/test_reporting.py
sh scripts/run-authenticated-previews.sh artifacts/evexia-portal/tests/concurrent-staff-sessions.preview.spec.mjs
```

The first command creates private socket-only PostgreSQL data. The concurrent
login/renewal case uses independent committed connections in a separate temporary
schema, not savepoints pretending to be independent transactions. Other cases
exercise authenticated endpoints, Master access, independent logout, expiry,
replay, password/version/profile/access changes, reporting and Doctor replacement.
The existing session suite retains explicit sequential/concurrent MR replacement.

The browser fixture starts fresh API and frontend listeners against disposable
data. It checks independent Super Admin/staff contexts through login, renewal,
Zone Master navigation, isolated logout and same-cookie tab sign-out. The updated
Admin authentication spec also checks retained Patient draft content after another
browser login and renewal. Synthetic Staff creation uses automatic Employee Codes
and an explicitly chosen test password, not invitation-required generated credentials.

No production/UAT deployment, live account changes or managed database writes
are part of these commands or this policy change.

## Verification outcome

- 17 new backend policy/lifecycle cases passed, including real concurrent login
  and independent renewal for both eligible account kinds.
- 83 existing session/reporting cases passed, retaining MR replacement coverage.
- 13 focused client session/renewal/logout/reporting checks passed.
- The three focused Chromium browser cases passed: independent Super Admin
  devices, independent staff devices, and retained Admin Patient draft.
- Five preview bootstrap/isolation guards passed. The preview retains the
  application’s approved schema pin rather than activating staged successors.

The broader existing client suite returned 34 passes and four failures outside
this policy: two Role URL/domain error paths reference an undefined variable,
and two Role/Staff permission assertions expect denials inconsistent with current
Admin access. The production client module is unchanged here. Cross-engine
browser coverage remains separate; this evidence is Chromium only.

A pre-existing Staff creation variable-shadowing error prevented disposable
account setup. Its narrow correction retains the original input and uses a
separate numbered copy for the automatically generated Employee Code; the new
tests create and authenticate actual Staff accounts through the normal API.

## Project-wide release-check boundary

The session, reporting and policy tests are now also a named required local
stage, `api-concurrent-staff-sessions`, and remain in the full CI release script.
The registration audit includes that stage and the previously missing Staff
numbering stage. The named session stage passed all 100 backend cases together;
the registration audit passed for all 22 required non-browser checks.

The disposable cache now verifies each harness's exact intended target:
repository head for backend migration tests, and the approved application pin
for authenticated browser previews. It still refuses identities or history in
snapshots and never connects to the configured application database. Twelve
cache-contract tests passed.

This is not a full-project release approval. Once cache setup was repaired,
`api-staff` ran to completion with 21 passes and 33 failures, including obsolete
fixtures that manually supply Employee Codes rejected by the current automatic
numbering policy. Separately, production fresh-install/release validation still
expects earlier reviewed metadata while later migration branches are staged.
No release-review manifest, migration classification, live schema or deployment
approval was changed to make those broader checks pass.
