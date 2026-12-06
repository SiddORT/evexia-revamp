---
name: Dilution master policy
description: Clarified Mix and low-stock policy for the bound inventory/pricing Dilution material.
---

Dilution is always Mix and may have an explicitly entered low-stock threshold
in ml, including zero. Blank retains disabled-alert meaning; never invent a
threshold. This supersedes the earlier No Mix and blank-threshold restrictions.

**Why:** The user explicitly clarified these two setup requirements; they do not
authorize stock mixing or clinical formulation changes.

**How to apply:** Require Mix on new explicit setup and explicit bound-material
edits. Preserve original unchanged committed setup replays, including older
No Mix payloads, without backfills or digest rewrites. Binding is by stable
identity, never inferred from the name. Mix does not make Dilution a clinical
allergen or bottle-group member.

Exclude the reserved category from allergen/Allergen Category dropdown sources
using normalized exact-name equality. Exclude the clinical material by its
bound identity even after a display-name change. Do not exclude an otherwise
legitimate category merely because it contains that material.

**Why:** The user distinguishes inventory Dilution from clinical allergen
choices, while requiring original saved references and dedicated inventory
setup, stock, costing and dilution operations to remain available.

**How to apply:** Apply category eligibility before paging, counts and bulk
selection. Keep historical labels readable without adding them back as options;
reject stale new clinical/testimonial selections but retain committed retries.
