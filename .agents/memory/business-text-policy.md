---
name: Portal business-text policy
description: Scope and exceptions for symbol-only rejection without banning mixed text.
---

Reject submitted ordinary business content only when nonblank and lacking any
Unicode letter or number. Mixed values such as `aa#%s`, `A&B`, `O'Neil` and
`Flat #4` remain acceptable subject to independent domain rules. Preserve
existing stricter personal-name rules, authored multiline text and optional
blank semantics. Apply across existing Admin, MR and Doctor entry surfaces.

**Why:** The user explicitly clarified that symbol-only values are the problem,
not every value containing punctuation. A Zone screenshot did not narrow the
requested portal-wide scope or establish how a historical record was created.

**How to apply:** Validate explicit business-content writes, not historical reads
or unrelated operational actions. Keep typed references, technical notation,
credentials/auth/recovery, searches, files and technical template/source editors
under their own contracts. Do not clean up old records or infer permission for
runtime checks or activation from a source-only validation change.
