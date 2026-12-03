---
name: Staff concurrent-login policy
description: Approved identity scope and security boundaries for independent browser sessions.
---

The protected Super Admin and validated linked staff may remain signed in on
multiple browsers/devices. MR and Doctor accounts retain single-session replacement.
Eligibility comes from the server-validated identity, never a portal selector or
custom role name.

**Why:** The user explicitly approved concurrent login for Admin and staff only,
to avoid interrupting work on Master pages. This supersedes universal
single-session assumptions in older testing notes.

**How to apply:** Preserve existing durations, Remember me, refresh rotation,
replay detection, account-wide security invalidation and terminal revoked history.
Logout affects only the cookie's persisted session. Same-browser tabs still share
cookies and safe identity-change/sign-out handling; this is not per-tab isolation.
