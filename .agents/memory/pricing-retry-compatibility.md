---
name: Pricing retry compatibility
description: Preserve older immutable request bodies when extending pricing input schemas.
---

New optional pricing inputs must not change the canonical representation of older exact-member submissions.

**Why:** Pydantic includes newly defaulted nullable fields in serialized nested edits. Immutable saved retry bodies predate those fields, so unchanged retries can otherwise be rejected as different requests.

**How to apply:** Omit unused extension fields from the canonical request, including nested edits, while retaining explicit category-rule keys. Never rewrite stored retry outcomes.
