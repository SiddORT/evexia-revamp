---
name: Immunotherapy order document policy
description: Approved box-label trigger, cardinality, Invoice Details authority and narrow order-owned storage scope.
---

Generate box labels after explicit approval moves the saved order into In
process, not on Confirmed placement. Each saved suborder produces one card,
with its own saved composition and dosage meaning, in saved order. Do not
regroup history, infer physical bottle/box counts or universally label doses DD.

**Why:** The user explicitly clarified the approval trigger and supplied a
three-suborder/three-card A4 reference.

Use saved Invoice Details for the company name, address, customer-care number
and email on the box labels.

**Why:** The user explicitly added this requirement; template company details
are not the live authority.

Consolidated private document folders are approved for new Immunotherapy orders
and IT-0003 only, beneath one immutable order-UUID namespace with separate
prescriptions, box-labels and reserved invoices categories. New prescriptions
must be order-owned, with creator-private pre-order staging, not permanent
patient-owned/shared sources. Other historical objects remain untouched.
IT-0003 receives independent verified copies retaining its historical sources.

**Why:** The user rejected the patient/shared-file recommendation and limited
historical consolidation to IT-0003. This supersedes the older proposed
MR/patient directory layout, not the private local-provider preference.

**How to apply:** Preserve scanner/checksum/provenance, save/draft privacy and
authorization. Never approve/edit an order just to generate its labels or
expand this scope to other document families or existing orders.
