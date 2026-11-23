# Database table usage audit

This is investigation tooling only. It does not start an application, execute
migrations, or change the schema. The report is at
`docs/audits/EVEXIA_Database_Table_Usage_Audit.md`.

## Reproduce

Use the existing Python environment (`sqlalchemy`, `psycopg`, `openpyxl`).
No running preview is required.

1. `python -B scripts/table_usage_audit/collect.py`
2. `python -B scripts/table_usage_audit/render.py`

The first command requires authorization to inspect the **configured development
database**. It refuses a non-development `APP_ENV`, a missing/mismatched endpoint,
or a mismatched recorded physical fingerprint. It never falls back to another
database. It uses `DATABASE_URL` internally, never prints it, never accesses
business rows, and never starts application services. Only metadata, aggregate
statistics and the Alembic control revision are collected. Connection and
transaction settings enforce read-only mode with bounded timeouts.

Outputs go into the already ignored
`generated-artifacts/table-usage-audit/` directory. `metadata.json` contains the
frozen catalog observation, source-reference index, registered models and parsed
migration graph, without connection strings or business values.

When only report descriptions or static indexing change, run
`python -B scripts/table_usage_audit/collect.py --reuse-catalog` to reuse the
existing database snapshot instead of making another connection. The database
observation timestamp remains unchanged. The renderer performs no database
operations and checks the current backend hash and Git source revision.

The renderer rejects unexplained objects, missing descriptions, inconsistent
ancestry or changed source. If a later database differs, review those differences
and update the descriptions/report rather than forcing it through. This
report-specific generator intentionally does not replace or repair the older
schema dictionary generator. The report is a dated observation, not a live
catalogue, runtime trace, cleanup authorization, or production claim.

`validation.json` records count reconciliation, keyed coverage, workbook
round-trip checks, source evidence validation and output hashes. The workbook
uses filterable sheets and no formulas, macros or external connections.
