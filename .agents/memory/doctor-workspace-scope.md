---
name: Doctor workspace scope
description: Approved live Doctor destinations and current-assignment privacy boundary
---

The Doctor workspace is approved for Dashboard, Patient Master, Allergy Test
Scheduling, Episodes and Doctor-only Settings. Episodes follow the separate
[Doctor episode policy](doctor-episode-policy.md). Scheduling explicitly extends the former two-destination limit:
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

Doctor Settings explicitly permits shared browser display choices and placeholder-only
story template previews. The read-only saved self-profile belongs in a separate
Doctor-only Profile destination through the avatar dropdown, not in Settings.
Its patient count must
NOT include other patients belonging to the associated MR. Website absence is
honest missing data, not permission to infer a company site or introduce editing.
Story authoring, real patient/photo integration within Settings, publishing and
account sync remain outside this Settings approval. Separately approved private
Customer Spotlight testimonials do not expand template access; see
[Doctor Spotlight policy](doctor-spotlight-policy.md).

**Why:** The user approved these Settings areas, then explicitly requested a
separate Profile destination, and distinguished Doctor-assigned patients from the
associated MR's wider patient population. Profile editing remains unapproved.

**How to apply:** Keep future Settings extensions separately approved; a template
preview is not authorization to create patient success records or clinical claims.

Doctor Add Patient explanatory help belongs in adjacent info disclosures.
This presentation is approved for Doctor creation only, not shared Admin/MR
forms. Operational status, blocking errors and recovery/selection actions
must stay visible; geography attribution and postal-only retention remain available.

**Why:** The user requested less always-visible explanation without changing
Patient creation or the presentation used by other roles.

**How to apply:** Keep shared-control help consolidation explicitly opt-in
for Doctor creation; do not infer permission for a portal-wide help redesign.
