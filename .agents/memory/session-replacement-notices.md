---
name: Session replacement notices
description: Privacy and renewal boundaries for explaining a second login.
---

Replacement explanations must come from persisted new-login revocation evidence
bound to the presented credential's owner, with current security versions. Never
infer replacement from generic denial, arbitrary response text, or a URL.
Keep the evidence in memory rather than browser storage or redirect parameters.
The ended Admin/staff recovery screen now uses the generic short session-ended
message, not the signed-in-elsewhere explanation; the existing login-page notice
and other portals are outside that presentation change.

**Why:** A fresh login page must not reveal account or session history. A known
replaced bearer must also not silently regain access through a newer shared
refresh cookie. The explanation is not permission to reactivate credentials.

**How to apply:** Treat verified replacement as terminal, keep retained protected
content hidden/inert until explicit login navigation, and require fresh sign-in.
Preserve existing replay revocation and
cookie clearing. Ordinary access-token expiry still uses renewal, and transient
renewal failures still preserve hidden, non-interactive local drafts.
