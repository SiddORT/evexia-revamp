---
name: Territory responsibility policy
description: Clarified MR scope, exact Doctor location and historical adoption boundary.
---

MR has exactly one Zone after an explicit territory change, with an optional single
HQ and optional multiple Areas within it. Empty HQs/Areas deliberately cover the entire
Zone; selected HQs without any Areas cover those entire HQs; once any Areas are
selected, responsibility is only those Areas, never additional whole-HQ coverage.
Doctor has exactly one Zone, HQ and Area and chooses one active eligible MR.
Offer every covering MR without priority or automatic selection.

**Why:** The user explicitly superseded multiple-HQ MR entry with a searchable
single-HQ control, without making HQ mandatory or authorizing historical conversion.
This also retains the earlier single-location Doctor and optional MR Area policy.

**How to apply:** Keep absent scope unreviewed rather than treating it as
deliberate breadth. Do not collapse historical multi-Zone MRs or infer Doctor
Areas. Preserve historical multiple-HQ assignments exactly on unrelated edits;
deliberate territory changes require at most one HQ, including imports and server
writes. Show old assignments as neutral saved facts, never the first-HQ selection.
Changed assignments must be explicit. Coverage changes alone never
reassign existing Doctors or grant visibility; MR Doctor access stays owner-only.

MR Add and Edit use the normal Zone/HQ/Areas editor, without a separate legacy
territory panel, adoption/revert actions or legacy territory warning. Unrelated
edits preserve the saved null scope and assignments. Multiple saved Zones require
a deliberate single-Zone choice before territory changes; use neutral saved-fact
descriptions rather than claiming entire-Zone or entire-HQ responsibility.

**Why:** The user requested removal of the legacy territory experience, not
historical assignment conversion or broader responsibility. Reporting-manager
compatibility and unrelated warnings remain outside this simplification.

**How to apply:** Separate editor presentation from persisted scope, and save
intentional territory changes through the normal form save.

MR entry files use plain saved Zone/HQ names and semicolon-separated Area names
or business codes. Keep backup/export layouts separate and unchanged: simplifying
entry never authorizes flattening historical multiple-Zone/HQ assignments.
Separator-bearing Area names require an unambiguous existing business code,
not delimiter guessing.

**Why:** The user explicitly requested ordinary business inputs while retaining
historical backup compatibility and current territory/reporting validation.

**How to apply:** Scope labels by their explicit parents, reject ambiguity and
duplicates, and preserve the independent legacy-backup parser rules.
