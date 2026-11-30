---
name: Scoped contract generation
description: Preserve existing manually refined contracts when adding an unrelated endpoint.
---

For a narrow API addition, inspect regeneration drift outside the new endpoint
and preserve existing unrelated contract refinements.

**Why:** Full FastAPI export and Orval regeneration can change existing manually
refined Pricing Rules validators, optional/default semantics and repeated-array
query serialization, even when the task changes none of that backend behavior.
Generated output is not necessarily an innocuous formatting-only change.

Generation can also relocate hand-maintained exports or emit helpers for
pre-existing unrelated contracts that had not previously been generated.
Keep those additions out of a narrow feature unless separately requested.

Format freshly generated output before retaining unrelated declarations, not
after. The retained baseline may intentionally differ in formatting as well as
behavior; formatting it again reintroduces widespread unrelated source changes.

**Why:** Even a schema-scoped export can regenerate a much larger set of clients
than it changes, because committed generated clients can lag the committed
OpenAPI input. A clean regeneration is not proof that every resulting change
belongs to the current request.

**How to apply:** Keep the new endpoint's exported schemas and generated helpers,
but compare unrelated output against the prior source and retain its behavior.
Do not run the package codegen wrapper when checks are prohibited: it chains a
library typecheck. Use the direct generator and its constant-hoisting step only.

Keep a JSON-formatted OpenAPI document in JSON syntax even when its filename
ends in `.yaml`; format generated TypeScript separately, not with a YAML formatter.

**Why:** A formatter selected by the filename converted JSON to YAML flow syntax
with trailing commas and changed the whole document. The scoped exporter reads
JSON and could no longer consume that output. Regenerating from the original
JSON base preserves unrelated contracts and avoids this formatting-only failure.

When selectively retaining generated TypeScript declarations, distinguish the
declaration kind as well as its name.

**Why:** A generated enum can legally have a type alias and a value constant
with the same name. A name-only merge replaces one with the other.

**How to apply:** Preserve both TypeScript namespaces, and retain unrelated
reviewed declarations when full generation would omit or relocate them.

**How to apply:** Pass the original JSON base to the scoped offline exporter
when recovering; do not include the OpenAPI file in a broad Prettier glob.

Preserve historical pricing request canonicalization when adding opt-in bulk
contracts, including the old omission/default rules.

**Why:** An unresolved save may be retried after the new code is installed.
Adding default fields to its canonical body would turn an identical retry into
a request conflict, preventing recovery of its original atomic outcome.

**How to apply:** Keep new bulk contracts distinct from historical single-scope
requests, and avoid moving unrelated dedicated generated exports into the main
generated module during regeneration.
