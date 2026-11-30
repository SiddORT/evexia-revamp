---
name: IT batch life preference
description: User-approved longer-life selection and the limits on inventory consumption changes.
---

For saved IT Admin approval, prefer usable stock expiring strictly more than
six calendar months after the current Asia/Kolkata business date. Use calendar
months with month-end clamping, not a fixed day count; expiry exactly on the
cutoff is fallback. FEFO applies within preferred stock and then within usable
fallback stock. Insufficient preferred stock warns but does not block; total
usable-stock insufficiency still blocks.

**Why:** The user explicitly confirmed that this preference must change actual
batch deduction, not merely provide advice, while preserving the ability to
approve using shorter-life usable stock.

**How to apply:** Keep preapproval projections and actual selection consistent.
Changed allocation, warning or business-date evidence needs a fresh Admin
review before deduction. Do not infer recipes for historical/manual compositions,
reallocate approved orders, broaden MR inventory access or change other
families, placement, shipping or global stock usability. This request explicitly
requires source/diff-only delivery and prohibits execution checks and service
activation unless the user separately authorizes them.
