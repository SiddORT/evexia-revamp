---
name: Allergy scheduling policy
description: Explicit shared scheduling approval and original participant/recipient boundaries
---

Doctors may schedule an eligible currently assigned Patient only with their one
currently linked eligible MR, at their saved Doctor address. There is no global
MR chooser, many-MR mapping, alternative venue, availability/duration inference,
clinical module or general staff/Admin calendar.

**Why:** The user explicitly approved this narrow shared scheduling extension;
the previous limited Doctor workspace did not authorize fictional clinical
features or broader directory access.

The Doctor booking form must use that saved linked MR automatically, not require
a selection from a one-option dropdown. Its name may be shown read-only.

**Why:** The user explicitly said the MR is already mapped to the Doctor and
there is no need for the dropdown.

**How to apply:** Use the currently verified mapping for a new submission, retain
the original MR in an unresolved frozen request, and keep server-side mapping
and eligibility revalidation. Do not infer an MR when the mapping is unavailable.

Saved requests retain their original participants, venue and email recipients
after later mappings/contact changes. Scheduling facts do not confer current
Patient-directory access. Booking emails go only to the requested MR;
confirmation emails go only to the requesting Doctor.

**Why:** The user required original recipient ownership, minimal appointment
details and no silent rerouting, Patient/manager/staff copies or historical replay.

**How to apply:** Future extensions must keep current-directory eligibility for
new requests separate from saved scheduling evidence, and need explicit approval
for rescheduling/cancellation, reminders, new recipients or broader visibility.

Scheduling UI improvements and operational capability restoration are separate
approval scopes. Do not treat clearer outage presentation as restored service
or historical catalog findings as current runtime evidence.

**Why:** The user explicitly separated the scheduling page redesign from the
approved but separately managed development activation and its later read-only
confirmation.

**How to apply:** Keep UI handoffs explicit about what was inspected and what
remains unavailable or unverified; never start migration-capable previews merely
to obtain UI evidence when service restoration or checks are prohibited.

Calendar hover/focus details are read-only views of already authorized, loaded
saved appointments for both MR and Doctor. They do not authorize new directory
lookups, broader Patient visibility or any implicit appointment action.

**Why:** The user explicitly requested saved calendar details while retaining
click/touch access and existing explicit booking/confirmation behavior.

**How to apply:** Preserve original saved participants/venue and stale/partial
warnings; never infer current directory facts or mutate on hover or focus.
