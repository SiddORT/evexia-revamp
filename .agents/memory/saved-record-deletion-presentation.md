---
name: Saved-record deletion presentation
description: Portal-wide presentation-only deletion restriction and preserved behaviors.
---

Hide saved-record Delete actions throughout EVEXIA Portal for every role,
including Super Admin, and include saved configuration removals captioned Remove.
This supersedes earlier Patient Delete discoverability work.

**Why:** The user requested presentation-only hiding, not data deletion or a
permission change.

**How to apply:** Keep backend deletion endpoints, authorization rules, stored
Delete permission grants and historical deletion evidence intact. Do not replace
this with CSS-only hiding or global Trash/Remove suppression. Preserve create,
edit, view, activate/deactivate, cancellation, financial reversal, session
revocation, disposal, filter clearing and unsaved draft-row/file/suborder editing.
