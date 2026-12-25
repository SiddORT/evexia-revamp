---
name: Doctor episode policy
description: Doctor-only current-assignment clinical recording and separate Symptoms master scope
---

Episodes are Doctor-only recording/viewing for their own currently assigned
saved patients. Admin access here means Symptoms master maintenance, not
clinical episode access. MRs and other Doctors have no episode access.
Historical relationships and patient reassignment are not authorized access paths.

**Why:** The user confirmed Doctor-only episodes and restricted Admin scope to
the Symptoms master.

**How to apply:** Keep every clinical endpoint and photo read separately
Doctor-authorized and current-assignment scoped. Do not reuse Admin master
permissions, MR relationships, testimonial consent or generic file grants.

Optional IT references must be actual saved suborders from Delivered orders
for the selected Patient. Delivery is not administration evidence; no automatic
linking, clinical inference, dosage tracking or treatment recommendations.
Master wording changes and deactivation must not rewrite saved episode meaning;
custom symptoms reach the master only through Admin approval, one decision per
name, without showing who entered it. Unapproved and declined names stay private
to the entering Doctor. (This replaces the earlier never-add-to-master rule.)

**Why:** The user explicitly approved Delivered-only eligibility and immutable
saved wording, while excluding clinical interpretation and further workflows.

**How to apply:** Preserve exact saved order/SUB identifiers and symptom
snapshots. Treat no eligible order as a normal optional-link empty state.
