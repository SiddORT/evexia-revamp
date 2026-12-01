---
name: Preview ingress evidence
description: Distinguish routed browser evidence from direct frontend-port fallbacks during compatibility recovery.
---

Do not treat an HTML API response from a direct frontend listener as proof that
the routed development preview is misconfigured. Compare the actual browser
origin's candidate and API responses with the operator verifier's hostname
before changing routing or restarting services.

**Why:** A reported persistent compatibility block was not reproducible in a
fork: the routed HTTPS and local preview both returned matching JSON and rendered
the portal, despite earlier direct-frontend-port HTML evidence. A candidate pass
and an API-only pass also cannot establish what a particular browser received.

**How to apply:** Record endpoint status, response type, identity/readiness and
rendered access on the same origin. State when the original user's tab or host
embedding is unavailable; do not claim a guessed routing cause was repaired.

Private Replit development ingress may require an existing platform access
cookie even when the application compatibility endpoints are anonymous.
Server-side requests succeeding cannot rule out this browser-only difference.

**Why:** Replit documents development URLs as private and authenticated; omitting
cookies from a browser probe can reject platform access before it reaches Vite.
The user confirmed that preserving same-origin credentials restored their
previously blocked preview; server-side probes alone had not reproduced it.

**How to apply:** Preserve same-origin platform credentials for compatibility
probes, never cross-origin credentials. Keep redirect rejection, identity
matching and fail-closed readiness checks; do not treat the platform cookie as
an authenticated application session.

Compare the user's actual request origin with the task container's development
origin before touching service owners. A task fork can serve current source at
a suffixed hostname while the user's original preview serves older behavior.

**Why:** An authorized original-preview status response used a pending message
absent from the current source's matching branch, while the task-origin route
was independently reachable. Restarting the task's services would not establish
a repair at the original origin.

**How to apply:** Keep user-supplied authorized response evidence separate from
fork process/log evidence. Require an origin-specific service-owner handoff;
do not infer that a fork's healthy response proves the original preview fixed.
