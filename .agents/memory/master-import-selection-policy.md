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

## Guidance presentation

Keep initial master-import guidance concise: sample instructions, accepted types,
actual limits and the review/explicit-confirmation boundary. Keep necessary field
and backup reference guidance optional; do not hide operational feedback.

**Why:** The user asked to reduce pre-upload technical clutter without redesigning
imports or changing their behavior.

**How to apply:** Preserve preview-only and Opening Stock meanings rather than
applying generic create-only claims to every importer. Keep optional prices
optional and mandatory HSN/threshold guidance discoverable.
