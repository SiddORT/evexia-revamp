# Shared Sales Target Master

## Scope and identity boundary

Sales Target Master uses authenticated FastAPI/PostgreSQL records, not the
browser-local Sales Target/MR/Zone demonstration stores. Nothing automatically
migrates, seeds, mirrors or rewrites those old stores. Their IDs cannot identify
shared targets. Explicit seven-column CSV backups can be reviewed and imported
only when Employee Code resolves to a saved server MR.

The protected system Super Admin and staff with existing `sales_target` grants
may use their authorized actions. `admin.access` alone is insufficient.
Reading uses the existing Sales Target read policy; changing quarterly history
requires `sales_target.edit`. This feature adds no permissions or MR master access.

The later MR-self achievement extension is explicitly approved and read-only:
see [MR sales achievement](mr-sales-achievement.md). It does not grant MR access
to any Admin target CRUD/transfer endpoint or broaden staff permissions.

## Quarterly achievement history

Each saved row offers **Add History**, then **View/Edit History** after a save
(or read-only **View History** without edit authority). The editor loads current
shared values first, identifies the saved MR/FY and shows Sales, Returns and
signed net for Q1 April–June, Q2 July–September, Q3 October–December and Q4
January–March of the end year. Annual totals are sums of those quarters exactly
once. **Enter only business not already represented by portal orders.**

Achievement = eligible saved-order achievement + historical Sales − historical
Returns. These are additive actuals, not replacement quarterly totals or budgets.
Returns can exceed Sales. Blank quarters send two nulls and contribute nothing;
explicit zero is a saved value. A partially filled quarter must supply the other
amount (zero if appropriate). Both amounts use exact nonnegative decimal strings,
at most 12 integer/two fractional digits; excess precision, nonfinite values,
negative inputs, floats and oversized amounts fail without rounding.

- `GET /api/v1/admin/sales-targets/{target_id}/history`: one bounded MR/FY
  snapshot with its version, four pairs, last actor and timestamp.
- `POST` to the same path: `{mrId,startYear,expected_version,request_id,quarters}`.
  `expected_version=0` means never saved. An authoritative snapshot replaces the
  previous current values; corrections do not add another contribution. A repeated
  request ID with the identical normalized body returns the original receipt.
  Reusing it for another body or submitting a stale version fails with 409.
- Failed saves keep the mounted draft. Unknown outcomes lock that exact request
  for identical retry; a missing read is never treated as proof a delayed write
  cannot commit. Conflicts show current values and require explicit discard/reload.

Storage is an append-only correction journal keyed by MR, financial start year
and version, with exact unconstrained NUMERIC checks, actor/timestamp and unique
request evidence. The latest indexed version alone contributes. There is no
target foreign key and no cascade: deactivation, deletion, recreation or
insert-only target import cannot erase history. A target with any saved history,
even cleared amounts, cannot change MR/FY. Create a separate target instead.
The service explains the conflict, and a database trigger also protects direct
budget updates. Target quarterly amounts, status changes and annual budgets
remain independent.

Migration successors preserve the existing non-staged and optional staged
ancestries separately. Readiness requires history storage and every inherited
capability. Fresh-catalog observations and regression migrations were made only
in disposable PostgreSQL; they are not production deployment or activation evidence.

## Financial-period and monetary contract

- One live target per server MR and financial start year, including inactive
  targets. A partial unique PostgreSQL index enforces this atomically.
- `startYear`: integer 1–9998; `endYear`: integer exactly `startYear + 1`.
  Default is the current April–March financial year. These are the only period
  fields/filters; there are no creation/update-date filters or target dates.
- `q1`–`q4`: exact decimal **strings**, each 0–999,999,999,999.99 inclusive,
  with at most two fractional digits. Float JSON values, exponents, negative
  values and excess precision are rejected rather than rounded.
- Amounts are stored as unconstrained PostgreSQL `NUMERIC` with explicit
  nonnegative, maximum and `amount = trunc(amount, 2)` checks. Fixed-scale
  `NUMERIC(p,2)` would round excess input before the check could reject it.
  Server sums use Decimal/SQL numeric arithmetic; browser previews use BigInt
  cents. Annual totals can exceed the per-quarter maximum without float loss.
- Status is `active` or `inactive`. Zone and headquarter are derived from the
  saved server MR, never accepted as editable target input.
- Add/edit requires a live MR with live zone/headquarter references. Reference
  status may be inactive; deleted/missing references cannot create new targets.
  Already-saved target history remains readable if a linked reference is later
  soft-deleted. Derived reference labels reflect the current saved directory.
- Create/update actor labels and timestamps are server-owned. Version starts
  at one; edits/status/delete require the expected version. Soft deletion retains
  target fields, actor/session audit events and deletion evidence, but removes
  the target from normal lists, summaries and exports.

## API

Migration `0026_designation_target` follows `0025_vendor_phone` and adds
`sales_targets.annual_target`: PostgreSQL stored generated, unconstrained
`NUMERIC NOT NULL`, expression `q1 + q2 + q3 + q4`. Every existing/new row,
including inactive and soft-deleted history, gets the exact sum. Direct SQL
quarter changes regenerate it; explicit annual writes are rejected by PostgreSQL.
ORM business inputs/import candidates exclude it. Saved `annualTotal` responses
read this column and retain two-decimal strings immediately after create/edit/import.
Draft previews and all-match summaries remain unchanged. Four maximum quarters
sum to **3999999999999.96**, with no float arithmetic, rounding or quarterly cap
applied to the annual sum. Sales Target CSV/XLSX schemas do not change.

This migration also permanently removes seven designation columns. A verified
backup and coordinated database/API/frontend rollout with stopped writes are
required, only after separate operator approval. Downgrade refuses a populated
designation catalogue before DDL; it cannot recover removed values. Empty-only
downgrade can remove the generated sum (recomputed on re-upgrade), but is not a
general recovery plan. Prefer a reviewed forward fix or coordinated verified restore.
Readiness requires the new column; no migration or deployment is performed here.

All routes are under `/api/v1/admin/sales-targets`:

| Method/route | Contract |
| --- | --- |
| `GET /` | `query` (literal MR name, ≤100 chars), `status`, `zoneId`, `mrId`, financial `startYear`, financial `endYear`; `limit` 1–100 and nonnegative `offset` |
| `GET /choices` | Bounded live MR/zone choices: MR `query`, optional `zoneId`, `limit`, `offset`; separate `zoneQuery`, `zoneOffset`. Saved historical and rolling default financial years are included. |
| `GET /{id}` | Current target detail with derived references, version and server audit |
| `POST /` | `mrId`, consecutive integer years, four decimal strings and status |
| `POST /{id}/edit` | Full editable fields plus `expected_version` |
| `POST /{id}/status` | `status`, `expected_version` |
| `POST /{id}/delete` | `expected_version`; confirmed client action, soft deletion |
| `GET /sample?format=csv\|xlsx` | Authenticated downloadable template |
| `POST /import/review?filename=...` | Bounded raw file bytes or one multipart `file`; review writes no targets |
| `POST /import/commit?filename=...&digest=...&confirm=true` | Explicit create-only, fully revalidated, atomic batch |
| `GET /export?format=csv\|xlsx` | Same filters as listing, all matches, maximum 5,000 targets |

Listing returns `items`, `total` (all live records), `filtered`, `limit`,
`offset` and `totals` with exact `q1`–`q4` and `total` decimal strings covering
**all matches**, not just the page. Zero matches return zero totals. MR/zone
choices are independently searched/paged; the form never downloads an entire
directory. Year controls merge server historical years with the saved/draft
period so labels are retained.

The browser uses explicit Apply/Reset for status/zone/MR/year filters and
live debounced MR-name search; changes reset pagination. Changing the draft zone
clears the selected MR. Aborted/obsolete results cannot replace newer filters.
Mutation buttons have pending guards. A stale editor preserves its draft and
requires an explicit discard/reload before adopting newer server values; it
never silently rebases old fields onto a new version.

## Transfers and download evidence

Current template order:

```text
Employee Code,Start Year,End Year,Q1,Q2,Q3,Q4,Status
```

Current exports append:

```text
Created By,Created At,Updated By,Updated At
```

These exact eight-/twelve-column schemas round-trip through CSV and genuine
`.xlsx`. The previous exact seven-column schema (without Status) is explicitly
accepted with status defaulting to `active`. Imported audit text is ignored;
it never becomes authoritative actor history. Template Employee Code is a
placeholder that must be replaced with an existing server MR code.

Imports are limited to 2 MiB and 1,000 rows. UTF-8 CSV and a single inert
worksheet are supported; malformed/oversized archives, encryption, macros,
formulas, external links and unsupported workbook features fail closed.
Workbook monetary cells are validated against raw XML numeric lexemes, not
parser floats. Human-visible row errors identify missing/deleted MR references,
invalid years/amounts/status and duplicate MR/financial-year pairs, including
duplicates within a file and inactive server targets.

Review is digest-bound to the exact file bytes, filename and authenticated
identity/session. Commit rechecks references and live uniqueness within one
transaction; no upsert, partial import or implicit confirmation exists. File
replacement or any failed/conflicting commit consumes the previous review.
Late review/identity responses are ignored. Safe same-route session verification
keeps selected-file/editor drafts; a new login requires fresh review.

Both samples and exports require durable download acceptance under
`sales_target`/`template` or `sales_target`/`export` before bytes are handed off.
CSV is UTF-8 with BOM and escaped text; XLSX cells preserve exact decimal text.
The UI records browser handoff evidence separately and does not claim a file
was saved to disk. Export data opens a keyboard-accessible CSV/Excel menu, with
Escape/outside dismissal and trigger focus return; there is no separate format
selector.

The prepared import route is `/admin/masters/import/sales-target`, with back
navigation, master tabs, sample/upload cards and a row report. It is backend-owned
navigation metadata, not a mock template. Other import routes retain their
permission boundaries.

## Explicit rollout

`0023_sales_targets` follows `0022_allergen_catalogue` and creates an **empty**
table, constraints and indexes. It does not alter or provision identities, staff
permissions, existing master data or local browser records. Downgrade refuses
to drop the table when any target/audit-bearing target history remains.

**No managed migration or production deployment is authorized by this change.**
The operator must first approve the environment, backup/recovery procedure and
the complete prerequisite migration chain, then apply the usual reviewed
Alembic upgrade procedure. Startup never creates tables. Existing protected
account/bootstrap and shared MR/zone/headquarter prerequisites must be ready.
After the approved rollout, separately verify `/api/v1/health/readiness`, protected
login, empty/new Sales Target listing and the authenticated transfer routes.
Until the schema and identity prerequisites are ready, managed readiness is
**BLOCKED**, not proof of production readiness. Reverting frontend code alone
must never drop retained target/audit history.

## Isolated verification

These commands use disposable PostgreSQL/API/browser fixtures, not configured
managed account credentials or databases:

```sh
sh scripts/test-api-foundation.sh tests/test_sales_targets.py tests/test_migration_sales_targets.py tests/test_vendors.py tests/test_migration_vendors.py
node --test artifacts/evexia-portal/src/services/serverSalesTargets.test.js artifacts/evexia-portal/src/services/salesTargets.test.js
sh scripts/run-authenticated-previews.sh artifacts/evexia-portal/tests/sales-targets-backend.preview.spec.mjs artifacts/evexia-portal/tests/vendors-backend.preview.spec.mjs artifacts/evexia-portal/tests/zones-backend.preview.spec.mjs
python3 scripts/export-api-contract.py
pnpm --filter @workspace/api-spec run codegen
sh scripts/check-api-contract.sh
pnpm --filter @workspace/evexia-portal run build
```

Backend tests exercise database constraints, concurrent duplicate creates,
version races and concurrent atomic imports; authorization denial; exact money;
reference changes/deletion; aggregate/export agreement; transfer bounds;
legacy/current CSV/XLSX and raw monetary workbook precision. Browser tests cover
authenticated persistence, searchable historical years, quarter drafts, stale
edits, status/delete confirmations, all-match pagination/summary/exports, prepared
import review/commit and file/session ownership in desktop/light and mobile/dark.
The release scripts include these suites alongside existing master regressions.
