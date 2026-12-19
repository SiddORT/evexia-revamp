---
name: MR Immunotherapy grouping policy
description: Scope and historical boundary of the user's category/Mix composition rule.
---

New MR Immunotherapy placement and MR edits of Confirmed suborder-MRP orders
group same-category Mix allergens into SUBs of at most three; every No Mix
allergen is alone. Stable category identity, not category display name,
determines eligibility. Incomplete drafts are not placed orders and must not
consume real SUB identities.

**Why:** The user approved category/Mix batch-of-three grouping on new MR
placement and later approved unrestricted allergen entry on MR Edit of Confirmed
orders with server-side regrouping into valid SUBs.

**How to apply:** Preserve saved category/Mix evidence on retained occurrences.
Master changes and reads cannot regroup saved orders. On MR Edit of Confirmed
suborder-MRP orders, regroup submitted allergens server-side, retain existing
server-issued SUB IDs where applicable, issue new sequential SUB IDs for newly
formed suborders without recycling prior numbers, and refresh pricing and
clinical defaults. Admin edits, historical orders, explicit conversion and
unrelated Admin-created compositions keep their existing policy.

Suborder IDs and visual suborder separation are Admin-only. MR Immunotherapy
entry, edit and saved details present allergens without suborder headings.

**Why:** The user explicitly asked not to show suborder ID separation to MR.

**How to apply:** Flatten presentation only. Keep server grouping, saved
membership, identifiers, pricing and validation unchanged.
