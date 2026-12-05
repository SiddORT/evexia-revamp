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

## Category form refinement and reported save rejection

Add/Edit field order is now name and Status, then full-width Description,
then Tags immediately above the unchanged action footer. Category-scoped
two-column styling stacks at a form-container width of 560px or less,
independently of the browser viewport. Static page, form and tag guidance
uses the existing accessible info disclosure, retaining the original wording.
Tag progress, lookup retry, validation and uncertain-save feedback remain
visible. Input descriptions reference only mounted feedback/error elements;
the disclosure button owns the conditional tooltip description.

### Source trace

1. `ProductCategoryFormPage.jsx` submits exactly `name`, `description`,
   `status` and `tags` for both Add and Edit. No hidden `unit_price` is read
   into form state or submitted.
2. `serverProductCategories.js` preserves that payload; Edit adds only
   `expected_version` from the current saved snapshot. Its price helper
   leaves an omitted price omitted.
3. `adminSession.js` sends the body as JSON to
   `POST /api/v1/admin/product-categories` or
   `POST /api/v1/admin/product-categories/{id}/edit`, with existing session,
   permission and no-write-replay protection.
4. The corresponding routes accept `ProductCategoryFields` and
   `ProductCategoryEdit`. The former declares all four form keys; the latter
   also inherits `expected_version`. Both retain `extra="forbid"`.
5. The FastAPI request-validation handler calls `master_field_errors`.
   Pydantic `extra_forbidden` becomes the constant message
   `Remove unsupported fields from the request.` Unknown property paths are
   deliberately redacted to `body`; submitted keys/values are not echoed.
6. `attachMasterValidation` renders that body-level field as
   `Allergen category: Remove unsupported fields from the request.`
   The form displays the failure and retains the draft, including tags.
   It navigates to the saved list only after the save promise resolves.

**Finding:** the displayed error identifies strict request-schema rejection,
not the rejected field. Every key emitted by the current form is supported by
the current route schema. No source payload defect explaining this exact
error was established, so the request adapter, strict schema and save path
were not changed. Tags were not stripped, and a rejected save is not treated
as success. Optional edit tags still preserve assignments when omitted and
clear them only with `[]`; omitted prices still preserve saved prices.

### Runtime boundary and separate approval

There is no captured failing network request, running API schema or
running-process source revision in this investigation. A running-service /
frontend revision mismatch remains a hypothesis, not a proven cause or proof
that `tags` was rejected. A missing database table alone does not produce
Pydantic `extra_forbidden`: request validation happens before the category
service's SQL; SQL failures instead use the existing unavailable/rollback
path.

The existing unapplied-migration notice above remains relevant.
`docs/staged-feature-source-join.md` additionally records a prepared join
after the tag and Spotlight branches and a development target still at
`0124_it_order_documents`. These are source/handoff evidence, not an observed
database revision or the loaded API revision.

Before any operational correction, seek separate approval to obtain the
actual failing request's **field names only**, safe structured validation
response, loaded API contract and running revision. Do not capture bearer
headers or business values. If revision alignment is needed, obtain approval
for that specific service change. Tag persistence additionally requires
reviewed activation of `0133_product_category_tags` and its staged ancestry
(including the source join where applicable), the vocabulary/assignment
tables, and compatible readiness/startup support. Approval for this layout
change does not authorize any of those operations or unrelated features.

This refinement was reviewed in source/diff only. **Runtime saving and
rendered layout remain unverified.** No checks, tests, builds, typechecks,
completion validation commands, startup/setup wrappers, service
starts/restarts, migrations, deployments or preview screenshots were run.
