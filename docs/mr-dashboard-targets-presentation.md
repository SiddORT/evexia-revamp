# MR Dashboard and Targets presentation

## Prepared changes

- Dashboard actions are ordered Doctors, Targets, Accounts, Refresh, Filters,
  New order, below the greeting. Refresh remains adjacent to Filters.
- Both pages use a named, keyboard-focusable local scroll region with visible
  horizontal-scroll guidance. Controls retain full labels, ordinary Tab
  navigation, focus outlines and a 44px minimum height. Focus reveal adjusts
  only the action region's horizontal offset; it does not scroll the page.
  This is not an ARIA toolbar with an invented arrow-key navigation model.
  Dashboard view tabs retain their separate existing arrow/Home/End behavior.
- Overview grids cap at four financial, three core-count and three status
  columns (two status rows). Minimum track sizes reduce columns as available
  content width decreases. There are no fixed card heights or truncated values.
- Performance quarters have at most two columns below the full-width annual
  panel. Definition-list cells and breakdown amounts have explicit minimum-width
  and long-value wrapping protection, larger labels and semantic theme colors.
- Targets retains its collapsed filters, page selection, explanations, exact
  decimal formatting, signed history values and unavailable/incomplete messages.
  Contribution cells retain headers and explicit table roles when CSS lays
  records out vertically; very narrow records stack each label above its value.

No shared Head behavior, Admin selectors, data hooks, request contracts, reporting
formulas, permissions, refresh timing or saved data were changed.

## API recommendations only — separate approval required

Source review is not a performance measurement. No API defect or production
bottleneck is claimed, and none of these suggestions was implemented.

1. **Assess Targets' full-period work before optimizing pagination.**
   `backend/app/services/mr_sales.py` assembles period contributions and totals
   before slicing the requested page. Measure this with disposable synthetic
   small/large histories, including encrypted snapshots, unavailable evidence
   and negative quarterly history. If warranted, propose bounded iteration or
   separate detail retrieval while preserving exact all-period aggregates and
   coherent authorization/snapshot behavior. Do not calculate totals from only
   the visible page or aggregate ciphertext as if it were plaintext money.
2. **Assess Dashboard read cost before changing refresh or endpoints.**
   `backend/app/services/mr_dashboard.py` reads selected-period counts/recent
   orders and full-year achievement, plus shared financial evidence, within
   one repeatable-read snapshot. Profile these parts independently using
   disposable fixtures before proposing query changes. Splitting endpoints,
   caching results or changing polling must not be assumed safe: preserve
   same-snapshot consistency, MR ownership, encrypted-data boundaries, independent
   completeness and the different KIT/SPT date bases. Any implementation,
   index, cache, schema or API-contract change needs separate approval.

Paths above are relative to `artifacts/api-server/`.

## Verification limits

Reviewed source and diffs only, including unchanged destinations, handlers,
filter state, hidden panels, tab semantics, currency formatting and reporting
boundaries. No tests, builds, typechecks, automated checks, regression/release
checks, completion-validation commands, browser/runtime probes, screenshots,
service starts/restarts, migrations, deployments, live writes or production
load testing were performed.

Visual layout, computed theme contrast, horizontal overflow, focus reveal,
screen-reader behavior and runtime integration remain **unverified**. Older
layout inspection reports concern other scopes/revisions and are not evidence
for this change.
