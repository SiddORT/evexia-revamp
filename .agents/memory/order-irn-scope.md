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
clearing, bulk transfer or wider staff/MR permissions from IRN saving.

All four families may correct a saved IRN, only while the approved order has
never shipped, under the same permission as adding it. Returned or reprocessed
previously shipped orders do not regain correction rights. Missing or
contradictory lifecycle evidence cannot authorize a correction. Clearing,
provider verification and invoice issuance remain outside this.

**Why:** The user confirmed correction for all four order types until first
shipment, superseding the earlier record-once rule for Kits, SPT and Lupin.

**How to apply:** Treat this as saved-metadata correction only, not permission to
change financial or fulfillment facts or expand MR visibility.
