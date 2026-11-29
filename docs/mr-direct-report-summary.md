# Reporting MR dashboard summary

Current formulas follow [Unified order financial reporting](order-financial-reporting.md),
superseding older KIT/SPT-only and invoice-based achievement descriptions below.
The direct-link authorization and minimal aggregate-only disclosure remain unchanged.

The **MR** tab at `/mr/home` appears only after the server confirms at least one
nondeleted, saved direct MR reporting link. Inactive direct reports remain
listed. No link is inferred from designation, staff management, Zone, geography
or browser data. No hierarchy, rollup, workspace link or record-level access is
introduced.

## Read-only boundary

- `GET /api/v1/mr/sales-achievement/direct-reports/availability` returns the
  authenticated MR ID and a boolean.
- `GET /api/v1/mr/sales-achievement/direct-reports` accepts only FY/quarter and
  bounded pagination. Page size defaults to five and cannot exceed five.
- Both enter the existing repeatable-read snapshot before authentication queries,
  revalidate the active MR identity, and use the existing policy, financial and
  MR graph locks. Each call derives report IDs from current saved
  `reportingManagerId` links in that snapshot. There is no caller-supplied
  subordinate selector, impersonation, recursive traversal or authorization
  context mutation. Existing self endpoints remain self-only.
- Responses use `no-store`. Only saved name, MR account ID, active/inactive state
  and aggregate performance leave the server. Contact details, order rows,
  receipts, drafts, financial restrictions and decrypted snapshots are excluded.

Targets and latest quarterly history are batched for the selected page. Portal
evidence is streamed across the page with a combined 20,000-row cap. The existing
bounded SPT manifest, allocation and history primitives are reused for each of
the at-most-five MRs; the whole page shares a 15-second application budget and
database statement/lock timeouts. Bound failures do not publish truncated totals.

## Formula preservation

**Sales** is the existing configured KIT + SPT Total Sales subtotal: approved KIT
saved-order-date Business Parking plus approved SPT saved-payment-date verified
allocations. The latter retains strict linked-order ownership, manifest,
receipt/credit-history consistency and payment-position checks. Unreadable
configured evidence makes Sales unavailable, never a complete partial subtotal.
Immunotherapy and Lupin remain unconfigured.

**Achievement** uses the shared dashboard aggregate projection and existing
per-family saved contribution primitive: approved saved ownership/order dates,
free-KIT exclusion, KIT Parking and other-family saved invoice totals, plus
quarterly historical Sales minus Returns. History never creates monthly amounts
or portal orders. Negative history net/combined achievement remains signed.
Targets retain missing, inactive, deleted and explicit-zero states; incomplete
achievement shows the known amount but no definitive percentage or remaining
amount. No forecast or financial-policy change is introduced.

## Client behavior

Existing dashboard FY/quarter, Refresh and periodic freshness apply. Availability
refresh retains an established tab during the same-session loading interval,
but performance rows are immediately cleared on refresh, period/page or session
changes. Requests are aborted and late/superseded results are discarded. Removing
the selected tab falls back to Overview and restores lost focus. Arrow keys,
Home and End use the current tab list. Empty pages after relationship changes
retain Previous navigation. Page ranges count MRs, not team financial totals.

## Inspection evidence and limitations

Inspected the actual dashboard, reporting hooks, response adapter and row
components in an offline synthetic frontend fixture. All non-file network
requests were denied; no backend calls or API writes were possible. No service
was started/restarted and no regression/release suite or completion wrapper ran.

- Chromium: 320px phone, 768px tablet, 1440px desktop, and 768px with actual
  computed text sizes doubled. The fixture uses the existing MR shell/main
  classes, not the Admin sidebar grid.
- Long saved names/account IDs, 30-digit INR amounts, signed negative history,
  inactive reports, missing/inactive/deleted/zero targets and incomplete metrics
  were displayed with labels; all four tabs stayed reachable.
- Page width matched the viewport and metric content did not overflow its
  cells. Enlarged-text metric tracks collapse according to text-relative width.
- Keyboard wrap/End navigation, MR selection surviving Refresh, page reset on
  quarter change, next-page deleted-target display and fallback after removal of
  the last reporting link were exercised without browser errors.
- Python edits were syntax-parsed and new contracts generated directly, without
  invoking the package codegen wrapper (which chains checks). Existing parsed
  paths/schemas were compared and remained unchanged outside the new contracts.

The routed live preview returned HTTP 502. Live server authorization, data
aggregation and real-account session behavior were therefore **source-reviewed,
not executed**. Source review covered direct-only predicates, missing/deleted/
inactive records, arbitrary-ID denial, self-endpoint separation, snapshot
authorization, completeness and exact-money handling. Browser fixture evidence
does not establish these server properties.
