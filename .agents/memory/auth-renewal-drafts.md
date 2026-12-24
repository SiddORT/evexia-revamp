---
name: Auth renewal and drafts
description: Preserve unsaved local editor state during blocking same-route session verification.
---

Initial or denied authorization must never mount protected content. For an
already-verified same-route workspace, hide and disable interaction during
renewal or recoverable verification failure without unmounting its editor.
For an already-mounted staff editor, a later permission denial or revoked session
must also preserve the hidden, non-interactive draft. Genuine permission denial
retains its separate recovery flow. Ended Admin/staff sessions instead show only
“Session ended. Please log in again.” and “Go to login”; the explicit action opens
the existing Admin login page, bypassing inaccessible retained-editor prompts.
Do not promise restoration after leaving. Never restore a known revoked bearer
through a newer shared cookie. Drop the retained editor on identity change or
explicit navigation away.

**Why:** The user requires retention until explicit navigation, but superseded
inline reauthentication for ended sessions with a message and login action.
Local editor drafts live in React state. Conditional loading/error
screens that replace the protected subtree discard edits even when automatic
renewal succeeds; dirty-navigation confirmations do not see that unmount.

**How to apply:** Distinguish initial authorization from same-route renewal.
Verify draft and DOM-node preservation through success and transient-error retry,
while confirming hidden content is non-interactive and never grants authority.
Initial denied routes must not mount; retained drafts require fresh authorization
before they can become visible again. Keep transport checks tied to the real
current session, not the retained editor's previous identity.
Audit child session subscriptions too: keeping the boundary mounted cannot
preserve an editor that its parent closes merely because the user is temporarily
null. Distinguish owner changes from loss of current authorization; fetched
directories and one-time credentials can be cleared without closing the draft.

Recovery guidance must describe a retained workspace, not assume every protected
page contains an unsaved draft.

**Why:** A mounted listing page and an editor share the same recovery boundary;
mounting alone is not evidence that there is unsaved work.

**How to apply:** Explain same-account authorization and tab-only retention
without promising that a particular page has recoverable edits.

Private cross-user reporting is not an editor draft: discard fetched history
when authorization is temporarily unavailable and reload it after verification,
while retaining already-mounted browser-local editors elsewhere.

**Why:** Keeping editor input prevents data loss; keeping fetched administrative
history across an identity or authorization boundary risks disclosing another
account's private records. These two kinds of state need different lifetimes.

**How to apply:** Do not reuse editor-preservation behavior as a private-data
cache policy. Requests must guard both completion and response-body decoding
against logout/login generation changes.

Renewal must preserve the verified owner and distinguish a login lifetime from
credential renewal within that lifetime. Old unauthorized responses cannot
invalidate a newer verified credential. Only explicitly safe directory reads
may retry once; imports, writes and downloads need an explicit user retry.

**Why:** Immediate logout on every unauthorized response mistakes ordinary access
expiry for session loss, while a single login-generation guard does not identify
stale responses arriving after same-owner renewal. A shared cookie may also
belong to a different owner by the time renewal completes.

**How to apply:** Retain owner checks through decoding, compare the dispatched
credential revision before acting on denial, and require verified owner equality
before publishing renewed access. Known invalid/replaced bearers are terminal;
do not recover them through a newer shared cookie. An unproven UAT report needs
sanitized operation/status/request-ID evidence, not credentials or raw HAR files.

Keep authentication identity queries independent of optional, staged profile
content that is not authentication evidence. Omit that content explicitly with
fail-on-access loading, not a fabricated default or weakened identity checks.

**Why:** A newly mapped optional Doctor website field made refresh query a
column absent on the otherwise supported consent/results schema, producing a
server error before credential rotation.

**How to apply:** Establish the actual database exception with bounded read-only
identity loading before changing behavior. Preserve all ownership, active-state,
email correspondence, origin, expiry, reuse and revocation checks. Successful
identity loading is not proof of end-to-end browser refresh.
Scheduled renewal of a still-valid access token must stay invisible: no
`renewing` state, loader or publish for an unchanged identity. Blocking renewal
is only for an expired or rejected token and route verification.

**Why:** The user saw each expiry as a screen flash or freeze and asked for
renewal that does not interrupt work.

**How to apply:** Keep the old-bearer revocation check before using the shared
refresh cookie. The isolated authenticated preview harness honours
`ACCESS_TOKEN_MINUTES=1` for real-backend verification.
