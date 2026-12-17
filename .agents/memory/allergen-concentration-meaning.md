---
name: Allergen concentration meaning
description: Clinical interpretation boundary for catalogue concentration display.
---

Allergen concentration strings have no approved display unit outside Allergen Master.
In Allergen Master (table, mobile cards, Edit form and Excel/CSV import), allowed
canonical concentrations (`0.2`, `0.5`, `1`–`10`) map `mg/mL` / `mg/ml` variants to
their bare canonical value and display as `<value> mg/mL` (including Dilution
materials, which store optional remarks separately from concentration).
Non-standard historical concentration text remains preserved without being rewritten
or given a `mg/mL` suffix.

**Why:** Existing Allergen Master records saved as `1 mg/mL` conflicted with newly
added/imported bare `1` records, and Dilution later separated optional remarks from
its real Concentration field; canonical `mg/mL` display applies across Allergen
Master while other surfaces remain unchanged.

**How to apply:** In Allergen Master, normalize `mg/mL` variants of allowed values
and format canonical values with `mg/mL`. Outside Allergen Master
(e.g. Immunotherapy snapshots, Purchase Orders, In-House Stock), keep saved values
without inventing units.

For Purchase Orders, the requested `1` default applies only to newly entered
product lines. It does not authorize changing catalogue defaults or assigning a
concentration to historical PO lines.

**Why:** The user explicitly scoped this default to PO entry and prohibited
historical backfills, invented units and dilution interpretation.

**How to apply:** Keep historical absence distinct from the new-line default;
do not extend PO concentration metadata into receipt or inventory operations.
