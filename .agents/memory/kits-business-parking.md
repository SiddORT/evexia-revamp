---
name: Kits Business Parking meaning
description: Independent invoice-neutral Parking with explicitly approved saved contribution formulas.
---

Business Parking on Kits & Consumables orders is independently entered and is
never an invoice charge/deduction or inferred from taxable/payable totals. The
user subsequently approved a separate contribution policy: for Parking P and
percentage d, sales = P − P×d/100 and achievement = P − P×2d/100; for fixed INR D,
sales = P − D and achievement = P − 2D. Both deductions use original P. Do not
convert fixed rupees to a percentage, compound reductions or cap negative results.

**Why:** The original screenshot was only a field/layout reference; these
formulas are a later explicit user instruction, not an inference from it.

**How to apply:** Preserve invoice-neutrality and missing-versus-zero meaning.
Save contribution facts only on financial changes; preserve historical facts.
Later MR reporting approval uses saved Parking directly for KIT achievement
and shared Total Sales, not these discount-derived snapshots. Preserve those
historical encrypted facts without recomputing or backfilling them. See
[shared financial policy](mr-shared-financial-policy.md) for the approved card
definitions. Approval, saved owner/date and exclusion of returned/rejected
orders remain separate sales/achievement requirements.

Admin KIT views and editors must omit the obsolete deduction breakdown entirely,
not just its notes. Admin KIT saved-order views must also hide Review history;
stored review evidence and approval actions stay intact. MR presentation and
other order families are outside this presentation change.

**Why:** The user superseded the earlier retained-row presentation because
current KIT MR reporting uses saved Parking directly.

**How to apply:** Keep this a presentation boundary, not permission to erase
historical contribution snapshots, change invoice math or alter reporting policy.
