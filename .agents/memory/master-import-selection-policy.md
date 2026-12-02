---
name: Master import selection policy
description: Explicit create-only partial acceptance and indivisible master entries.
---

Master uploads should allow explicit confirmation when at least one valid new
entry remains, importing valid entries and skipping invalid entries. Existing
records must never be overwritten. Review alone must not save records.

**Why:** The user wants valid Zone entries to remain importable when another
entry conflicts with an existing name, without manually removing the conflict.

**How to apply:** Preserve whole Product recipes, HQ/area groups and MR/account
relationships. A changed eligible selection or aggregate requires fresh review,
not a silently reduced commit. Keep Opening Stock's untouched, already-imported
and invalid outcomes separate, with its existing inventory authority intact.
File-structure and security failures remain blocking, unlike business-entry
errors. Always report actual saved/skipped outcomes and retain skipped reasons.
