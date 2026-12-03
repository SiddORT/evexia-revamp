---
name: Business update evidence
description: Separate user-facing record edits from insertion and technical concurrency metadata.
---

Creation must not appear as a subsequent record update. Keep required technical
updater fields, timestamps and versions intact, but display an updater/date pair
only when authoritative saved business-change evidence binds them to the record.
Never infer an edit from creator identity, differing clocks or a universal
version threshold.

**Why:** The user explicitly required this distinction across masters, staff,
roles, orders, procurement and audit-bearing exports. Existing migrations can
increment versions without a business edit, and legacy audit transaction clocks
can differ from saved mutation clocks.

**How to apply:** Use resource-specific evidence, preserve both genuine
same-creator edits and unknown legacy provenance, and keep human exports aligned
with display semantics without breaking technical backup contracts. See
`docs/record-update-evidence.md` for the coverage and source-only delivery limits.
