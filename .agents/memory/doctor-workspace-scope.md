---
name: Doctor workspace scope
description: Approved live Doctor destinations and current-assignment privacy boundary
---

The Doctor workspace is approved for Dashboard and Patient Master only.
Fresh shared-directory Patient creation is explicitly approved, superseding the
former read-only limit. Doctor editing, deletion, remapping and bulk transfers
remain outside scope; the assigned Doctor is always the authenticated Doctor
and MR ownership follows existing eligibility without a caller-selected owner.
Dashboard stays empty for now. Do not restore the fictional Doctor clinical or
financial modules while extending this workspace.

Patients means saved non-deleted records currently assigned to the signed-in
Doctor, including active and inactive records with honest status. Unassigned
records and historical relationships grant no Doctor read access.

**Why:** The user explicitly extended the narrow Doctor workspace to fresh
Patient creation only, without broadening Admin/MR permissions or enabling
legacy fictional modules.

**How to apply:** New Doctor reads need explicit identity-derived server scope
and minimal response contracts, not client filtering of existing master APIs.
