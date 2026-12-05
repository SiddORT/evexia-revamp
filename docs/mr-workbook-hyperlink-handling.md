# MR workbook hyperlink handling

## Evidence and verification boundary

Only the supplied screenshot was available. It shows “Formulas and external links
are not supported.” No failing workbook was supplied, reproduced or inspected.
The identified false positive is based on source inspection: MR XLSX parsing calls
the shared workbook reader, whose external-relationship guard also rejected normal
Excel email/web hyperlink metadata.

This change was inspected through source and call-site diffs only. No tests,
builds, typechecks, previews, startup runners or release checks were invoked to
verify it. Runtime behavior, actual Excel-produced files and the user's original
workbook remain unverified.

At workspace entry, release-check processes and managed preview/API services were
already running. They were stopped before editing; the release-coverage workflow
was already finished. Their prior execution and effects were not verified and are
not validation evidence for this change. No workflows were started or restarted.

## Expected MR-only behavior

- A standard worksheet hyperlink relationship with an absolute `mailto:`, `http:`
  or `https:` target is accepted only when its relationship ID is unique and
  referenced by a bounded hyperlink cell/range in its source worksheet.
- Only literal cell values enter the existing MR business-validation path.
  Targets and display metadata are not imported as values, returned to the UI,
  fetched, executed or converted into active content.
- The reader remains read-only with formulas exposed for rejection
  (`data_only=False`) and external workbook loading disabled (`keep_links=False`).
  Cached formula results are never substituted.
- A literal email cell with Excel's ordinary `mailto:` metadata should therefore
  reach MR row review, subject to all existing field, catalogue and duplicate
  validation. A `HYPERLINK()` formula still fails.

## Retained blocking boundaries

Formula cells, external workbook references, macros, embedded objects and
unsupported external relationships produce separate, value-free guidance.
Hyperlink types outside the exact standard relationship namespace, non-worksheet
contexts, missing/duplicate IDs, missing source references, unsafe schemes,
credentials in web URLs, malformed ports, control characters and out-of-bounds
hyperlink coordinates do not qualify for the exception.

Existing archive-entry, compressed-file, expanded-size, per-member, XML-text,
cell-count, worksheet-count and cell/row-coordinate guards remain in place.
Other master import callers do not opt in and continue rejecting external
hyperlinks. Their accepted workbook policy is not relaxed.

## Unchanged MR workflow

Entry and historical backup header lists, exact Payment Limit XML/Decimal
handling, file limits and business-field validation are unchanged. The existing
frontend displays errors as text and review rows as escaped text, not link markup.
Review returns before credential preparation and MR insertion. Confirmation
still binds the reviewed bytes, actor, session, assignments and eligible rows;
it rechecks conflicts and creates eligible new MR/account records without
overwriting existing records.
