---
name: Admin dashboard reporting policy
description: Confirmed current-Zone attribution and separation of global Admin reporting from MR-self access.
---

Super Admin dashboard Zone filtering means each order's saved MR owner's
**current saved Zone assignments**, not historical order-time geography.
Moving an MR therefore changes historical Zone reporting. Preserve legacy
multi-Zone and unreviewed assignments as saved facts without inferring coverage
or rewriting them. Missing current attribution remains in All Zones only.

**Why:** The user explicitly confirmed current-territory attribution when
connecting the existing Admin dashboard to saved data; reconstructing historical
geography was not authorized.

**How to apply:** Explain this attribution in report/UI scope. Do not use Doctor
location, today's headquarters or order snapshot display names as substitutes.
This reporting rule never grants territory access.

Exclude saved orders linked to deleted MRs, Doctors or Patients from the Admin
dashboard's operational and financial reporting. This is a reporting exclusion,
not permission to erase orders, change payments or alter ledger history.
For multi-patient orders, exclude the whole order when any linked master
Patient is deleted rather than invent a partial invoice allocation.

**Why:** The user explicitly chose “Deleted MRs, Doctors and Patients” when
asked which deleted entries should stop contributing to dashboard totals.
Saved multi-patient invoices have no approved per-patient allocation.

**How to apply:** Keep counts, status breakdowns, dosage counts, monetary
summaries, charts and outstanding MR amounts on the same exclusion scope.
Do not carry this global-dashboard rule into MR-self or ledger reporting.

Global dashboard reporting must use a dedicated active-protected-Super-Admin
read path, not MR impersonation or broader access to MR-self reporting.
The approved mixed-date financial definitions remain those in
`mr-shared-financial-policy.md`; achievement and ledger balance are distinct
from that configured sales/Due subtotal.

**Why:** The user approved connecting saved facts, not broadening MR/Doctor/staff
access or introducing new financial definitions.

**How to apply:** Keep server-level global denial independent of dashboard
visibility. The later four-order reporting approval configures IT/Lupin as
well; unavailable saved components remain explicitly unavailable, not zero.
