# Product allergen choices — source repair and verification limits

## Changes

The existing Add/Edit Product member rows still use ReferenceSelect and
SearchableSelect. Explicit loading/error presentation is now enabled; retrying
reference reads does not reset the form. The Product member transport uses
sanitized Product/allergen wording, not Purchase Order errors, and validates
successful page envelopes rather than interpreting malformed data as empty.
Other resources' failure wording is unchanged.

The endpoint previously loaded the entire active, nondeleted catalogue through
the inventory 2,000-record bounded scan before filtering and paginating. It now
counts, searches and pages in SQL with deterministic name/ID ordering and literal
wildcard escaping. Product permissions, inventory transaction locking, quantity
readiness and encrypted-storage checks remain mandatory. No recipe, assembly,
stock, price or migration behavior was changed.

## Evidence and affected-runtime limit

Read-only inspection of the configured development copy found revision
`0124_it_order_documents`, 10 eligible allergens and the expected precision
boundary policy. A read-only prerequisite probe passed receipt/inventory key
validation, inventory lock/precision readiness and the mapped allergen projection.
No values, keys or catalogue records were printed.

This does not identify or reproduce the runtime shown in the original screenshot.
In particular, the observed ten-record copy does not trigger the catalogue-wide
scan limit. Do not claim the screenshot's underlying failure was proved to be
catalogue size or that its affected runtime has been restored. Any further
affected-target diagnosis or operational repair requires separate authorization.
No live business writes, schema advancement or deployment was performed.

## Verification performed before the user stopped checks

- Product transport regression passed.
- Four focused disposable PostgreSQL/API regressions passed: more than 2,000
  references, eligibility/search/pagination, granted/denied access, explicit
  readiness/SQL failures, recipe validation, retry identity and Edit retention.
- The existing Product CRUD baseline stopped in its older Allergen fixture
  because a new allergen omitted the required threshold; it did not reach Product
  assertions.
- `pnpm run typecheck` failed on existing duplicate declarations in the generated
  Admin Dashboard contract and a duplicate Patient assignment-history export.
- `pnpm run validate:release` stopped at development-sync contract tests:
  one failure and two errors involving source heads, migration classification
  and protected migration-path expectations. The Product stage was not reached.
- The Admin session suite showed existing failing assertions and did not exit;
  it was stopped. No passing suite result is claimed.
- The isolated authenticated browser fixture started. Its new spec first needed
  an updated Admin label and the fixture's actual bootstrap identity. The
  continued pass reached Add Product and the 50-option list, but stalled clicking
  the external Load more button beneath the open menu. The spec now closes the
  menu before paging and reopens it afterward; that final test adjustment was
  **not rerun**. The full Add/Edit/browser regression has not passed.

## Release wiring retained

`test:product-references` runs the focused transport and backend checks and is
included in `validate-template-preferences.sh`, which remains on the existing
release workflow path. The authored Product browser spec is in the default
authenticated-preview selection, with its own private catalogue fixture on both
the combined and partitioned release paths. The existing preview initializer
recognizes the current staged source head but still migrates only the declared
application pin; this does not authorize staged feature activation.

The user subsequently instructed: **do not run regression or release checks;
close the task**. No additional checks or operational actions were run after
that instruction. Work is closed at the user's request with the above
unverified behavior and unrelated blockers explicitly retained.
