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

Global dashboard reporting must use a dedicated active-protected-Super-Admin
read path, not MR impersonation or broader access to MR-self reporting.
The approved mixed-date financial definitions remain those in
`mr-shared-financial-policy.md`; achievement and ledger balance are distinct
from that configured sales/Due subtotal.

**Why:** The user approved connecting saved facts, not broadening MR/Doctor/staff
access or introducing new financial definitions.

**How to apply:** Keep server-level global denial independent of dashboard
visibility, and keep unconfigured Immunotherapy/Lupin financial contributions
explicit rather than representing them as zero.
