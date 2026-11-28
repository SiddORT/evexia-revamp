---
name: Immunotherapy tariff meaning
description: User-confirmed distinction between total suborder prices and separate per-allergen quantities.
---

The user confirmed that a category/count tariff is the **total suborder MRP**,
not a per-ml charge. Extract and Dilution are separate per-allergen quantities,
not whole-suborder totals; dosage and independent ranked pairs remain required.

**Why:** The user explicitly clarified these meanings; the former material-price
formula and a repeated/redistributed pair would produce different financial
or clinical outcomes even if the displayed master looked similar.

**How to apply:** Keep money revisions independent of quantity settings. A price
change alone never authorizes reapplying current clinical quantities to saved
orders, inventing count multipliers or adding a Dilution charge.

Pricing Rules must be an MRP-only workspace; Extract & Dilution belong in the
existing Settings editor. This supersedes the combined pricing/quantity
presentation, not the clinical configuration or calculation policy.

**Why:** The user explicitly requested separate workflows without deleting
clinical settings or changing their persistence.

**How to apply:** MRP loading, editing and navigation guards must not depend on
quantity services. Keep legacy INR/ml evidence read-only and distinct from MRP.

All Categories pricing means one-time bulk configuration of combinations
**within each category**, never cross-category mixtures or a global fallback.
Future categories/allergens are not automatically covered.

**Why:** The user approved this interpretation and explicitly withheld approval
to activate these records in current order quotation or reprice saved orders.

**How to apply:** Keep saved identities category-specific and require another
explicit configuration save for new catalogue members. Do not infer quotation
activation from approval of the bulk-entry workflow.

Category-scope **Individual / 1 allergen** base pricing covers both Mix and
No Mix saved eligible allergens for the explicitly selected dosages/effective date. Base
means an explicitly saved common singleton price, not a global fallback.
Pair/triple prices remain independent explicit totals for category-local Mix
members only.

**Why:** The user requested a common individual base followed by separately
configured two- and three-allergen prices, without automatic future coverage,
additive formulas or order-consumer activation.

**How to apply:** Never derive combination totals from individual prices or
expand a singleton save to other dosages, future records or saved orders.

Individual entry also supports an explicit **Both / Mix / No Mix** save target.
The user chose a target selector and separate saves, not two rates in one form.
Both remains the default common singleton rate; the filtered choices target the
same exact-member dated identities, never a new fallback or price precedence.

**Why:** The user requested independent Mix and No Mix singleton configuration
without changing Allergen Master flags or the existing exact-member price model.

**How to apply:** Preserve fixed-member editing and Mix-only pairs/triples.
Search/paging must not narrow the complete save, and a changed target must
invalidate prior authority and incompatible selections. Pricing work remains
source/diff review and narrowly scoped offline contract generation only unless
the user explicitly lifts the prohibition on execution checks.

Pricing entry may select several explicit categories and dosages in one atomic
common-MRP save. Select all captures current choices across the entire eligible
category directory, never only the displayed page or search matches.

**Why:** The user requested real multi-scope saving, not cosmetic dropdowns or
automatic coverage of future catalogue records.

**How to apply:** Preserve exact fixed-scope editing and single-scope subset and
individual-price entry. Never interpret a saved multi-selection as a wildcard.

The user subsequently approved **using new combination pricing for order
placement** while removing the old pricing APIs and database structure.
This supersedes the earlier configuration-only activation restriction above.

**Why:** On being told that removing the old structure would otherwise break
order placement, the user explicitly selected “Use new combination pricing.”

**How to apply:** The initial activation required an active exact combination.
The subsequent individual-sum approval below supersedes its no-singleton-fallback
restriction. Preserve historical financial/quantity snapshots and retry protection.

The user subsequently approved summing each exact member's own active,
order-date-applicable individual MRP when a pair/triple lacks an applicable
exact combination price, for PD, DD and B1–B8. Exact applicable combinations
retain priority; explicitly inactive combinations remain blocked.

**Why:** The user explicitly approved the additive fallback, superseding the
earlier no-singleton-fallback policy. Equal example rates do not authorize
multiplying one member's rate when actual individual amounts differ.

**How to apply:** Require every exact category/member/dosage individual rate,
including explicit zero. Do not substitute partial combinations, other dosages,
catalogue/count/per-ml prices, or unreadable/storage-failed evidence. Preserve
real per-member revision/status/date provenance and existing clinical quantities.
Only new quotes or an already-authorized explicit refresh apply this rule;
never reprice history or rewrite live pricing configuration as part of it.
