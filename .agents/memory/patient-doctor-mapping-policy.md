---
name: Patient Doctor mapping policy
description: Retained MR access on unmapping and strict new-order eligibility.
---

Unmapping a Patient preserves the Patient identity and the previous MR's
existing Patient/document read access. Remapping follows the destination
Doctor's MR. There is at most one current Doctor; no independent MR assignment
control is authorized.

**Why:** The user explicitly chose to keep the previous MR's access when a
Patient is unmapped, rather than clearing ownership or sharing access.

**How to apply:** Separate saved Patient ownership/read scopes from
Doctor-dependent new-order eligibility. Unmapped Patients cannot enter new
Doctor-dependent orders or move with their former Doctor's subsequent transfer.
Preserve saved orders, financial ownership, documents and historical snapshots.
Show access consequences before saving; do not silently accept a changed
destination MR after review.

Normal current Doctor headings and selectable Doctor filters must use existing
new-assignment eligibility: live active Doctor and usable active MR/Zone.
Saved unavailable assignments remain separate from genuinely unmapped Patients.

**Why:** The user explicitly rejected treating historical retention as current
eligibility, name-based sample detection, automatic cleanup or a new verification
requirement.

**How to apply:** Keep saved labels and authorized repair/history access without
clearing references or changing ownership. Apply eligibility before choice
counts, pagination and encrypted bounded scans, not as page-local hiding.

Existing relationships start with current-state evidence and unknown original
dates/reasons, never inferred historical assignments.

**Why:** The user required honest baseline evidence without rewriting older
Doctor–MR mapping history.

**How to apply:** Preserve immutable original-key archives and record real
future link/owner changes atomically across every supported Patient writer.
