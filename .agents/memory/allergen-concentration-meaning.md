---
name: Allergen concentration meaning
description: Clinical interpretation boundary for catalogue concentration display.
---

Plain positive numeric concentrations (both standard choices `0.2`, `0.5`, `1`–`10`
and diluted decimal results like `2.5` or `0.25`) and `mg/mL` / `mg/ml` casing
variants display consistently as `<value> mg/mL` across all portal views, dropdown
labels, dialogs, and previews (including Allergen Master, Stock Status, Move Stocks,
In-house Stock, Finished Floor, Purchase Orders, and Immunotherapy Orders).
Underlying stored values, submitted form/API values, dilution calculations, and
CSV export columns remain unchanged. Non-numeric historical concentration text and
values that already include another unit (such as `%` or `w/v`) remain preserved
as saved without appending `mg/mL`.

**Why:** Standardizing `<value> mg/mL` display across every portal screen eliminates
bare-number ambiguity while keeping stored values, API contracts, and legacy units
intact.

**How to apply:** Route all UI concentration display and dropdown labels through the
shared concentration formatter while keeping option values raw for submission.
Keep canonical normalization (`0.2`, `0.5`, `1`–`10`) scoped to allowed entry choices.

For Purchase Orders, the requested `1` default applies only to newly entered
product lines. It does not authorize changing catalogue defaults or assigning a
concentration to historical PO lines.

**Why:** The user explicitly scoped this default to PO entry and prohibited
historical backfills and dilution interpretation.

**How to apply:** Keep historical absence distinct from the new-line default;
do not extend PO concentration metadata into receipt or inventory operations.
