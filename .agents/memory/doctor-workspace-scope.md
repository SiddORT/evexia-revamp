---
name: Doctor workspace scope
description: Approved live Doctor destinations and current-assignment privacy boundary
---

The Doctor workspace is approved for Dashboard and read-only Patients only.
Dashboard stays empty for now. Do not restore the fictional Doctor clinical or
financial modules while extending this workspace.

Patients means saved non-deleted records currently assigned to the signed-in
Doctor, including active and inactive records with honest status. Unassigned
records and historical relationships grant no Doctor read access.

**Why:** The user explicitly requested a narrow live workspace without broadening
the Admin/MR directory permissions or exposing the legacy fictional modules.

**How to apply:** New Doctor reads need explicit identity-derived server scope
and minimal response contracts, not client filtering of existing master APIs.
