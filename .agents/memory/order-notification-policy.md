---
name: Order notification policy
description: Who each notification event may reach, Doctor/Patient/Vendor privacy limits and the no-replay boundary.
---
Recipients are an explicit per-event list. MR copies go to the placing MR, or the
order's MR when staff placed it. A later request widened delivery to named events
for Doctors, Patients, Vendors and account owners; never add reporting managers,
ordinary staff or hierarchy recipients. Doctor, Patient and Vendor messages carry
no clinical details, quantities or amounts, and no message carries an IRN value.
New messages ship switched off; only the Super Admin activates them.

**Why:** The user chose every gap from a notification audit but excluded
hierarchy/general-staff notifications, activation and replay.

**How to apply:** Do not widen a recipient or placeholder list without a request.

MR-placed Immunotherapy placement is an explicit exception: external delivery
is Super Admin email only; preserve the placing MR's existing bell. Its SMS and
WABA copies remain authoring-only even with provider configuration/metadata.
Only this Super Admin alert/email may include the saved patient name and
Asia/Kolkata placement date; do not expand this to other events or MR feeds.

**Why:** The user authorized this narrowly scoped placement notification, not
broader clinical/contact disclosure or additional channel activation.

Saved allergen names and group occurrences are authorized in the Super Admin
Immunotherapy placement email only, not bell feeds, MR responses, SMS or WABA.
The order link must use a server-owned admitted portal origin and conveys no
additional permission; historical missing facts must not be reconstructed.

**Why:** The user explicitly limited the allergen disclosure and required the
existing authenticated order-details page rather than public or tokenized access.

**How to apply:** Keep other order types and lifecycle recipient rules unchanged;
do not infer new send authority from template edits or recipient-account edits.

**How to apply:** Preserve immutable creation-time identity through reassignment
and retention. Notification links are not new order permissions.

Configuration changes activate future eligible events, never historical blocked
messages; uncertain provider handoffs must not automatically resend.

**Why:** A provider setup must not cause a backlog burst, and an unobserved
acceptance cannot safely be treated as a failed send.

**How to apply:** Distinguish blocked, definite failure, unknown and provider
acceptance without claiming confirmed recipient delivery.

Changing the Admin email does not authorize new notification rules or enabling
additional sends.

**Why:** The user said they will specify which notifications to send step by step.

**How to apply:** Keep recipient-account maintenance separate from notification
template, event and delivery activation changes.
