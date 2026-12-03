---
name: Password minimum scope
description: Manual password length approval does not authorize changes to generators or account security policy.
---

Newly chosen MR, Doctor and Admin/staff passwords have an eight-character minimum,
not an exact eight-character length. Preserve the 128-character maximum and all
existing generated-password lengths and composition.

**Why:** The user explicitly distinguished manual minimum length from generator
length and prohibited forced resets, new password screens, expanded recovery
eligibility and unrelated security changes.

**How to apply:** Keep credential generation and existing-login compatibility
separate from new-password validation. This delivery was source-only; runtime
verification, release checks and activation require separate authorization.
