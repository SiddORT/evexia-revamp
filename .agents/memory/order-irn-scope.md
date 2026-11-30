---
name: Order IRN scope
description: User-approved sales IRN phase and explicit deferred invoice boundary.
---

IRNs cover Kits & Consumables, SPT, Lupin and Immunotherapy, but only as manually
saved external metadata on approved orders under existing approval permissions.
They are separate from server-owned invoice references.

**Why:** The user confirmed all four sales families and explicitly chose
“Save IRNs only for now.”

**How to apply:** Do not infer approval for live invoice generation, viewing,
printing, download, issuance, IRNs on issued invoices, provider verification,
correction/clearing, bulk transfer or wider staff/MR permissions from IRN saving.

Immunotherapy has an explicitly approved exception: authorized staff may
correct a saved IRN only while the approved order has never shipped. Returned
or reprocessed previously shipped orders do not regain correction rights.
Missing or contradictory lifecycle evidence cannot authorize a correction.
Kits, SPT and Lupin remain record-once; clearing, provider verification and
invoice issuance remain outside this exception.

**Why:** The user expressly authorized correction on the Admin Immunotherapy
screen, not wider order editing or correction for the other families.

**How to apply:** Treat this as a narrow saved-metadata exception under existing
approval/edit authority, not permission to change financial or fulfillment
facts or expand MR visibility.
