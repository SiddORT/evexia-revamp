---
name: Immunotherapy order-specific values
description: Configured MRP and clinical quantities are defaults, not immutable order requirements.
---

Permitted Admin Immunotherapy creators/editors may override total SUB MRP and
independent child Extract/Dilution ml, including explicit zero. MRs may not view
or override Extract, Dilution, MRP, order Value, suborder breakdowns, or
material pricing/consumption details; the server computes and retains standard
values for Admin and redacts them from MR responses.
Configured sources remain separate from effective order values and server-issued
change provenance. Ordinary Admin saves must not reapply current standards.

**Why:** Admin-only Immunotherapy pricing and clinical quantities supersede the
earlier MR override permission. MRs place orders with clinical/shipping details
and track status only, while Admin reviews and manages Extract, Dilution, and
MRP. This does not authorize editing global rules, unlocking approved/closed
orders, cross-MR access, historical backfills or retroactive stock corrections.

**How to apply:** Use saved effective MRP for finances and saved effective
Extract plus summed Dilution for approval consumption. The shared order editor
must not offer standards replacement: warn at Save/Confirm and preserve entered
MRP and Extract/Dilution quantities instead. This restriction does not remove
the API refresh capability for other consumers or change already-attempted
retry payloads. Complete manual values may replace absent defaults;
unreadable configuration/storage failures are never an absent default or zero.
Preserve historical evidence and server-issued SUB identities on adoption.
