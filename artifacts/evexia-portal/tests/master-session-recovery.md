# Master session interruption repair

## Confirmed source defects

- Staff and Role transports treated every resource 401 as terminal logout,
  disabled restoration, and cleared the session, even when `/refresh` and `/me`
  could verify the same active owner.
- Master reads forced another cookie rotation for a delayed old 401 even after
  another request had renewed access. Reporting detected some of these races
  using bearer equality but could still clear a freshly verified session after
  its bounded read retry. Notification requests also cleared on any 401.
- Renewal did not require the new `/me` identity to match the previous verified
  owner before publishing it. Login-generation guards alone cannot distinguish
  credential renewal within the same login lifetime.
- An expired local token bypassed `/me`, and a temporary verification failure
  discarded that bearer evidence. Both paths could miss evidence that the old
  session had been revoked before trying a newer shared refresh cookie.

## Repair and security boundaries

The affected shared transports now compare a credential revision separately
from the login generation, wait for in-tab verification, recheck ownership and
permissions, and retry only an explicitly safe read, at most once. Stale 401s
cannot clear newer verified access. Persistent read rejection remains an
explicit error; it does not override a successful verification of the current
credential. Writes, imports, body-based searches, invitations, download
initiations and exports are not automatically replayed.

The API differentiates `expired`, `invalid` and the existing `replaced` access
rejection reasons. Even an expired signed token's saved owner, security versions
and session are checked before labeling the rejection ordinary access expiry.
Inspecting expired claims never authorizes a request: expired access is always
rejected with 401. Invalid/replaced access evidence is terminal and never
recovered through a newer cookie. Audit rejection behavior remains in place.

Verification retains the old bearer in module memory across temporary failure
as evidence only, including when it is locally expired. All transports still
require authenticated state. Renewal verifies the same owner before publishing
access; different-owner and login-generation changes invalidate old responses
through body decoding. No credentials or session data are added to storage.

AdminBoundary's existing hidden/inert retained workspace, ended-session
“Go to login” action, staff permission recovery, and Courier's bounded directory
reload/inaccessible-data clearing are retained. There are no duration, Remember
me, concurrent-login, replay-detection, cookie, permission or schema changes.

## Isolated verification

Run the focused checks without configured accounts or databases:

```sh
pnpm --filter @workspace/evexia-portal run test:master-session-recovery
PYTHONPATH=artifacts/api-server/backend python3 -B -m unittest discover \
  -s artifacts/api-server/backend/tests -p test_access_recovery_reasons.py -v
node scripts/run-master-session-recovery-preview.mjs
```

- 23 synthetic session-module regressions passed: Admin/staff route checks and
  concurrent reads, local/server access expiry, delayed old terminal 401s,
  transient failure and retry, actual refresh rejection, revoked/replaced
  credentials, permission changes, different-owner renewal, same-user relogin
  during body decoding, bounded persistent rejection, and non-replayed actions.
- Six API tests passed with real signed synthetic JWTs, stubbed repositories,
  and no database/settings discovery: expired access, forged expired access,
  revoked sessions (including expired JWTs), replacement and security versions.
- 34 existing session tests passed with four confirmed predecessor failures
  excluded. Those four also failed against unchanged HEAD source: two Role URL
  error tests encounter the pre-existing undefined `resource` reference; two
  older permission tests expect Super Admin without legacy management strings
  to be denied, contrary to the current capability policy. They are not repaired
  or represented as passing here.
- The frontend-only browser fixture mocks every API request and denies
  unrecognized operations. It cannot prove backend authorization, real
  refresh-cookie rotation, UAT routing/configuration or cross-browser behavior.
  It starts/stops its own loopback listener, not a managed service.
- Browser execution initially stopped at an unstubbed portal resolver. After
  that fixture correction, the staff navigation scenario passed; all requested
  UI assertions also passed for Admin navigation and Courier draft recovery.
  Those latter two scenarios failed only their final unexpected-request guard
  on the shell's notification read. The fixture now returns the exact empty
  notification envelope; that handler correction was checked without repeating
  the browser journeys. This is not an unqualified three-scenario passing run.
- The portal production build passed; its existing large-chunk warning remains.

Full release/regression workflows, managed restarts, database migrations, live
account attempts and UAT configuration changes were intentionally not run.

## Screenshot and remaining UAT uncertainty

The supplied screenshot shows the default “Sign in again” card with inline
credentials. Current ended-session presentation has only “Session ended. Please
log in again.” and “Go to login”; the separate current permission-denial form has
an “Access is not available” heading. The screenshot therefore does not match
the current default ended-session branch. This suggests a revision/cache
difference but does **not** establish which frontend/API revision UAT served or
which request failed. The confirmed source defects above are isolated evidence,
not proof of the exact deployed cause.

If the affected environment still behaves differently, a separately approved
operator should record only:

1. Timestamp/timezone, affected Master name and operation category (`me`,
   `refresh`, directory read, or reporting), HTTP status and server request ID.
2. The allowlisted `X-Session-Reason` value, if present: `expired`, `invalid` or
   `replaced`. Do not copy arbitrary headers or payloads.
3. Matched frontend/API build fingerprints or release identifiers, collected
   from the operator's release evidence, not entire configuration responses.
4. Whether the visible recovery is inline credentials, temporary verification
   retry, or the explicit ended-session login action.

Correlate those fields with sanitized logs from the **same** runtime. Never
collect identifiers, credentials, cookies, bearer tokens, request/response
bodies, full URLs with queries/fragments, or raw HAR exports. Any synthetic
login in UAT needs separate approval because it creates session/audit records
and consumes rate-limit budget. This task does not activate or test UAT.
