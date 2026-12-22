---
name: Immunotherapy document approval
description: User-controlled template stage and separation from reference-only bulk labels.
---

Immunotherapy Settings samples and live row document actions require separate
approval. The user supplied references for Instructions, Abroad letter, Shipping
address and Immunotherapy order invoice, but authorized Settings-only setup.
Do not invent clinical instructions, letter wording, additional dilution regimens
or production invoice rules. Box labels and bottle labels remain separate document
types; letters and invoices are not label formats. Existing bulk-print reference
layouts are not approved production templates.

**Why:** The user explicitly separated reference-based Settings configuration from
live generation, printing, payments, exports and changes to orders.

**How to apply:** Settings samples do not activate row actions or Bulk Print.
Keep live not-configured messages until live integration is separately approved.
Apply that boundary per document; a separately approved current workflow does
not activate its unapproved siblings, and this Settings-only scope is not a ban
on later separately approved integrations.
Use fictional variable values, visibly unsigned authorization and nonfunctional
payment placeholders. The user required source-inspection-only implementation for
this template setup, with no tests, builds, restarts, migrations or runtime checks;
do not describe it as runtime-verified.

**Later approval:** the user approved the Settings Instructions (double dilution
only) and Immunotherapy invoice templates for live use. Invoice HSN and tax
split are not saved on orders, so never fill them from the sample.
