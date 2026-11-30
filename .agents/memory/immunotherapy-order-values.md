---
name: Immunotherapy order-specific values
description: Configured MRP and clinical quantities are defaults, not immutable order requirements.
---

Permitted Immunotherapy creators/editors, including the owning MR, may override
total SUB MRP and independent child Extract/Dilution ml, including explicit zero.
Configured sources remain separate from effective order values and server-issued
change provenance. Ordinary saves must not reapply current standards.

**Why:** The user explicitly approved order-local overrides, superseding older
Admin-only quantity corrections and configured-price equality restrictions.
This does not authorize editing global rules, unlocking approved/closed orders,
cross-MR access, historical backfills or retroactive stock corrections.

**How to apply:** Use saved effective MRP for finances and saved effective
Extract plus summed Dilution for approval consumption. The shared order editor
must not offer standards replacement: warn at Save/Confirm and preserve entered
MRP and Extract/Dilution quantities instead. This restriction does not remove
the API refresh capability for other consumers or change already-attempted
retry payloads. Complete manual values may replace absent defaults;
unreadable configuration/storage failures are never an absent default or zero.
Preserve historical evidence and server-issued SUB identities on adoption.
