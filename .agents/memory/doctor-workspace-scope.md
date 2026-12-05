---
name: Doctor workspace scope
description: Approved live Doctor destinations and current-assignment privacy boundary
---

The Doctor workspace is approved for Dashboard, Patient Master and Allergy Test
Scheduling only. Scheduling explicitly extends the former two-destination limit:
the Doctor books a currently assigned eligible Patient with the Doctor's one
linked eligible MR, at the saved Doctor address; only that requested MR confirms.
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
Patient creation and then shared allergy-test scheduling, without broadening
directory permissions or enabling legacy fictional clinical modules.

**How to apply:** New Doctor reads need explicit identity-derived server scope
and minimal response contracts, not client filtering of existing master APIs.

Doctor Add Patient explanatory help belongs in adjacent info disclosures.
This presentation is approved for Doctor creation only, not shared Admin/MR
forms. Operational status, blocking errors and recovery/selection actions
must stay visible; geography attribution and postal-only retention remain available.

**Why:** The user requested less always-visible explanation without changing
Patient creation or the presentation used by other roles.

**How to apply:** Keep shared-control help consolidation explicitly opt-in
for Doctor creation; do not infer permission for a portal-wide help redesign.
