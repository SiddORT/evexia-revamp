---
name: Settlement and MR money read cost
description: What can be narrowed without decrypting orders, and why some MR cards cannot get much faster
---

Settlement listing filters on type, dates, status, Doctor, MR, Patient, verification and payment date are answered from saved plain columns, so only the shown page is decrypted. Search, payment status and payable filters still open every narrowed order.

**Why:** order totals and saved names exist only inside the encrypted order. MR Doctor payments and the financial summary need every order's exact total, so further large gains need a stored derived value, which requires the user's approval first. Caching decrypted data across requests is ruled out.

**How to apply:** a new order writer must keep the plain Doctor/MR/Patient columns and membership rows identical to the saved snapshot, or filters and filter lists will drop orders. A damaged order off the shown page no longer makes the settlement list unavailable; MR home money cards still fail closed.
