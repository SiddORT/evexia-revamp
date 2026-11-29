---
name: Rate rounding scope
description: User-confirmed business scope for two-decimal half-up rates, distinct from other numeric contracts.
---

Rates/prices and discounts must round half-up in saved values and transfers,
not merely look rounded on screen. Presentation and decimal-string exports use
exactly two fractional digits. This is not a blanket policy for every number.

The later approved business-quantity policy in
[business-quantity-policy.md](business-quantity-policy.md) supersedes the quantity
and threshold exclusions below for its explicitly listed operational areas.
Historical financial facts, existing exact money contracts and clinical values
still retain their separate boundaries.

**Why:** The user confirmed that category prices, Allergen selling prices/GST,
discounts and new procurement snapshots follow the same two-decimal policy,
while quantities, thresholds, balances and historical financial records retain
their existing semantics.

**How to apply:** Preserve original source validation and percentage bounds
before rounding, exact decimal/workbook arithmetic, and post-round overflow
checks. Keep historical snapshots/audits immutable and local/shared datasets
separate. Never turn a load or render into a persisted normalization operation.
For Stock Status alerts, reuse the existing optional allergen threshold and its
backup transfer contract; do not introduce a second threshold or round it as a rate.

**Why:** The user explicitly requested preserving existing saved threshold values
and allergen backup compatibility when introducing Low stock alert filtering.

Two-place money fields with a rejection contract still reject extra precision;
display formatting does not expand those input contracts. Split tax rates may
need more internal digits than their two-place presentation.

Purchase Order unit prices and GST are PO-specific agreements, with catalogue
rates only as initial suggestions. A missing catalogue price does not prohibit
an authorized user from entering an agreed purchase price.

**Why:** The user requires historical purchases to retain their agreed rates
despite inflation or later Allergen Master changes, using existing PO snapshots
and archived revisions rather than another rate store.

**How to apply:** Keep saved rates authoritative on reopen; apply half-up
normalization only to newly entered or deliberately changed rates, without
rewriting unchanged historical rates, other POs or master prices.

Manual Add opening stock treats a blank or whitespace-only Unit rate as zero
cost, not an unknown cost or an inferred catalogue price.

**Why:** The user explicitly selected zero cost for a blank manual opening rate.

**How to apply:** Keep this choice scoped to manual opening entry; do not extend
it to imports, other cost forms or historical records.

Pricing Rules Details displays saved MRP as the base and adds the current
confirmed shared GST to show a separate GST amount and Total Rate.

**Why:** The user explicitly chose “Add GST to MRP” for these table columns.

**How to apply:** Keep this display-only and per combination. Use exact
two-decimal half-up tax calculations; unavailable/unconfirmed GST must not
produce a numeric total. Do not change saved rules, invoices or historical tax.

The saved Admin Immunotherapy order view may likewise add current GST for
display-only suborder and order totals. This does not create saved tax evidence.

**Why:** When told IT orders have no saved GST amount, the user explicitly chose
“Use current GST for display.”

**How to apply:** Label the current-GST display basis concisely. Preserve saved
MRPs and clinical assignments; do not reprice orders or invoices. Add the
rounded suborder tax amounts for a consistent displayed order tax total.
