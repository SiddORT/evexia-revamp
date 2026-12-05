# Allergen Category tags — prepared, not activated

## Scope

Add/Edit Allergen Category now has optional draft tags. Choose a saved
suggestion or deliberately use **Add tag**; removing a chip changes only the
draft's assignments. A pending search must be added or cleared before saving.
No vocabulary entry is created by searching, selecting, or abandoning a form.

The authorized category API shares a vocabulary across users, returns saved
assignments, and filters bounded suggestions on the server. Tag writes share
the existing category transaction, permission checks, version lock and audit.
Omitted edit tags preserve assignments; `[]` clears them. Status-only and
deletion requests do not touch assignments or vocabulary.

Limits are 20 tags per category and 80 Unicode characters per normalized tag
(320 raw characters before normalization). Tags must contain a letter or
number. Whitespace is trimmed/collapsed, and Python Unicode casefold keys
enforce uniqueness through a database unique constraint. Sorted conflict-safe
inserts retain the first committed spelling, including concurrent category
saves. Similar words are not fuzzy-matched or merged.

The browser handles loading, no matches, failure/retry, request cancellation,
stale responses and session changes. Enter in the search selects only the
active saved suggestion and never submits the form. Tab reaches the explicit
Add button and each selected chip's remove button; buttons support native
Enter/Space activation. Escape closes suggestions without clearing the draft.
Current-server reconciliation includes saved tags while retaining the draft.

## Unapplied migration

`0133_product_category_tags` follows the source graph's
`0132_stellergo_library` revision. It adds only the shared vocabulary and
category-assignment tables. Existing categories start with zero assignments;
there is no category or price backfill.

**This migration was not executed.** Its ancestry includes separately staged
features; migration application and startup/readiness activation require
separate approval and review. No migration allowlists, activation targets,
startup scripts or deployment settings were changed. The new persistence
requires these tables and must not be considered runtime-ready before that
separate activation work.

## Compatibility and source review

- Category edits preserve the existing expected-version and audit path.
- Hidden prices remain omitted by the form and preserved by older callers.
- CSV/Excel layouts, headers, exports and create-only imports are unchanged.
  Imports construct tag-omitting category bodies and receive no assignments.
- Tag suggestion requests use the existing authenticated category adapter.
  The route is read-only and uses the existing category authorization policy.
- The static OpenAPI contract and existing category TypeScript/Zod declarations
  were updated narrowly in source. Generated edit parsers keep tags optional
  without an empty-list default, preserving omission-versus-clear semantics.
  No generator was run, because the standard wrapper chains prohibited checks.
- Reviewed the source/diff for normalization, unique-key races, transaction
  rollback, authorization, stale responses, field omission and keyboard
  events. This is not evidence of runtime behavior.

**Runtime behavior is unverified.** No tests, regression/release checks,
builds, typechecks, completion validation commands, workflow starts/restarts,
migrations, browser sessions or deployments were run for this task.
