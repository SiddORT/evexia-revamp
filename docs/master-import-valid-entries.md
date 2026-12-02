# Create-only master imports: valid-entry confirmation

## Delivery boundary

This change was inspected in source and diffs only. No tests, regression/release
checks, builds, typechecks, completion-validation wrappers, browser/API/runtime
probes, previews, workflow starts/restarts, migrations, deployment, activation,
startup or post-merge automation were run. Offline Orval declaration generation
and scoped reconciliation were used to keep committed contracts aligned; this
does not verify application behavior.

Runtime behavior remains **unverified**. The original CSV/XLSX behind the Zone
screenshots was not supplied; its exact header mismatch remains **unverified**.
Execution and investigation of the original file require separate authorization
and, for that mismatch, the original spreadsheet.

## Reachable workflow inventory

`App.jsx` routes the shared import selector through `MasterExcelImportPage`.
The Product and Opening Stock routes use dedicated pages; the alternate Patient
route uses the same `PatientImportPage`. The Doctor page is also used in the MR
workspace with its existing ownership rules.

| Workflow | Service | Review/confirmation unit |
| --- | --- | --- |
| Pricing Rules | `pricing_transfer` | One exact rule; existing durable request journal |
| Product Category | `product_category_transfer` | One new category |
| Allergen | `allergen_transfer` | One new allergen with resolved references |
| Opening Stock | `opening_stock_transfer` / `opening_stock` | Validated source/row commands and inventory review token |
| Designation | `designation_transfer` | One new designation |
| Storage Location | `location_transfer` | One new location |
| Zone | `zone_transfer` | One new zone |
| Courier Partner | `courier_transfer` | One new courier |
| MR | `mr_transfer` | MR/account/assignments together, including valid same-file manager dependencies |
| Doctor | `doctor_transfer` | One new Doctor with authorized resolved assignments |
| Product | `product_transfer` | Whole recipe, including every source member; existing durable request journal |
| Language | `language_transfer` | One new language |
| Headquarter | `headquarter_transfer` | Whole HQ with every area |
| Patient | `patient_transfer` | One new Patient and authorized saved Doctor relationship |
| Vendor | `vendor_transfer` | One new vendor |
| Sales Target | `sales_target_transfer` | One new MR/financial-year target |
| Opening Balance | `opening_balance_transfer` | One new Doctor/financial-year balance; consumed server review |

Unreachable browser-local import dialogs, preview-only mock persistence and
sales/order transfer systems were not converted or activated.

## Selection and confirmation

- `valid` now means at least one complete importable entry remains. A single
  entry can be confirmed; zero cannot. Review never creates master records.
- Existing entry validators, duplicate ordering, relationship rules, exact-money
  contracts and file-safety limits remain in force. Invalid rows are skipped
  rather than inserted or used to update existing records.
- A signed review binding includes the fresh eligibility/errors and normalized
  entry content in addition to the existing file/session/reference evidence.
  Changed membership or selected content requires another review before writes.
- Headquarter areas and Product recipes are indivisible. MR entries depending
  on an invalid same-file manager are ineligible transitively.
- Accepted writes share the existing transaction. Unexpected infrastructure
  errors abort the transaction; they are not converted into skippable row errors.
  Existing durable retry journals and consumed-review recovery are retained.
- Completion includes saved/skipped counts and skipped source-row reasons.
  The screen retains those reasons after clearing its consumed review.
- Opening Stock separately retains untouched/zero rows, invalid rows and
  already-imported rows. Only validated commands enter inventory review and its
  summary/token. Mixed recorded dates invalidate the affected new entries, not
  their inventory authority. Completion uses the actual saved stock outcome and
  retains the file review's skipped details in the current tab. A recovered
  outcome without that in-memory review explicitly says those details are no
  longer available; it does not invent them or replay the import.
- Invalid calendar cells under a recognized export date-format context become
  row errors for MR, Doctor, Patient and Opening Stock. Unsupported context or
  time-zone headers remain blocking file errors.

## Zone compatibility and diagnostics

Both UTF-8 CSV and genuine inert single-sheet XLSX retain these exact layouts:

1. `Zone Name, Status`
2. `Zone Name, Status, Created By, Created At, Updated By, Updated At`

Existing explicit export audit-time-zone presentation is normalized before
schema comparison. Imported audit identities/timestamps are never restored.
CSV and XLSX samples now share their header and example source, removing their
previous independently maintained example-row discrepancy.

Unsupported headers fail as file structure errors, separately from row errors.
The message states expected headers and identifies wrong count, repeated names
or the first incorrect position. Received header text is capped to six headers
and 80 characters each, with escaped control characters; data rows are not
echoed. Oversized/malformed files and unsafe workbooks remain blocked.

## Source generation

`lib/api-spec/master-import.orval.config.ts` and
`scripts/generate-master-import-results.mjs` generate and reconcile only the
changed import outcomes/review declarations. The reconciliation deliberately
starts from committed generated targets, preserving unrelated curated clients
and validators. Use only with clean generated targets or preserve unrelated
uncommitted changes first. It does not import or start the application and does
not invoke the package codegen wrapper's typecheck.
