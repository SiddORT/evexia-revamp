# EVEXIA Database Table Usage Audit


## Executive answer


**The inspected development database has 127 tables: 125 application tables and 2 infrastructure tables.** The infrastructure tables are `alembic_version` and `directory_crypto_stage`. The source defines **132 ORM tables**, plus the migration-only encryption registry; including Alembic gives a **134-table source/observed union**. Seven low-stock tables are source-only and were not activated in this database. No views, materialized views, partition parents/children or foreign tables were observed.


**No complete table was established as unused, and none is declared safe to drop.** Maintained business/security/background consumers or retained historical purposes were found for every observed table. 119 tables had zero recorded scans, but that is not evidence of non-use: the reset window is unknown, and live-row statistics conflict with planner estimates. One write-maintained projection merits a separate purpose review; historical archives and staged tables must not be mistaken for unused data.


**This is development evidence only, not a production inventory or proof that all source features are running.**


## Scope, timestamp and reconciled counts

| Measure | Finding |
| --- | --- |
| Document | EVEXIA Database Table Usage Audit — read-only development observation and current-source investigation |
| Observed at (UTC) | 2026-11-23 06:05:26.350870+00:00 |
| Environment | Configured development database, matched approved endpoint and physical fingerprint; no production access |
| Source revision | c946527addef60436640c644dad2ffd7b5a2884b |
| Backend source SHA-256 | d821091f507a478ecd1717243824aa23fbddbeeb30655654bc0c27a6e4d89460 |
| Observed migration revision | 0114_free_kit_limits |
| Source graph head | 0115_free_kit_staged_merge |
| Source migration revisions | 128 |
| Observed application tables | 125 |
| Observed framework/migration tables | 1 |
| Observed other non-system infrastructure tables | 1 |
| Observed total tables | 127 |
| Literal ORM table declarations / fully loaded metadata | 132 |
| Alembic aggregator registered ORM tables | 123 |
| Source migration application + non-framework infrastructure tables | 133 |
| Source-only tables (not additional observed tables) | 7 |
| Inventory union rows (unique) | 134 |
| Observed views / materialized views / partition parents / children / foreign tables | 0 / 0 / 0 / 0 / 0 |
| Observed extension-owned tables | 0 |
| Observed non-system sequences (not tables) | 23 |
| Observed foreign-key constraints | 279 |
| Observed non-internal triggers | 105 |
| Observed total relation bytes (tables + their indexes/TOAST) | 14524416 |
| Tables with zero recorded scans | 119 |
| Statistics reset timestamp | NULL — observation window unknown |
| Candidate unused tables | 0 |
| Safe-to-drop declarations | 0 |


### Count reconciliation

- Observed: **125 application + 1 Alembic + 1 encryption infrastructure = 127**.

- Source: **132 ORM declarations + 1 migration-only registry + 1 Alembic = 134**.

- Difference: **134 source/observed union − 7 source-only low-stock tables = 127 observed**.

- Full source migration graph: **133 non-framework tables** at the staged merge head; the applied development ancestry predicts **126**, plus Alembic's version table gives **127**. The seven missing source tables belong to revisions `0091_low_stock_alerts` and `0092_low_stock_cron`, neither of which is an ancestor of the observed `0114_free_kit_limits`. Source head `0115_free_kit_staged_merge` joins the staged branch but was not applied.

- Non-system schemas were enumerated through `pg_class`, not a hard-coded list of table names. All 127 observed objects were ordinary tables in `public`; no observed-only unknown relation remained.

- Retired historical table names are listed separately below and do **not** add to any current inventory count. A rename is one current table, not two.


## Method and evidence standard

The collector imported declarative model modules only, never `app.main`, Alembic `env.py`, bootstrap or a service startup path. Migration revision/dependency literals and upgrade table-create/drop/rename operations were parsed with Python AST, not executed. Raw SQL DDL locations were reviewed separately: the only raw `ALTER TABLE` strings rename constraints on the retained pricing request table; no raw table/view/partition creation was found. Current source reference indexing covers Python app modules and operator/test scripts, including imported model aliases and SQL table literals. The collector then connected directly with explicit read-only settings, verified the existing development fingerprint, and selected only catalog/statistics metadata plus the migration marker. The workbook Evidence sheet contains the complete indexed locations and enclosing functions; table details below distinguish ordinary from background/operator consumers.


### Classification rules

- **Active runtime use:** a present table has a concrete maintained business consumer; includes write-only projections.

- **Active background / infrastructure use:** security, retry journals, numbering, schema/encryption checks or scheduled delivery state.

- **Retained historical / audit use:** immutable transition evidence whose infrequent writes or reads do not make it disposable.

- **Staged / not activated:** source schema/consumers exist but the table is absent in this inspected environment.

- **Candidate unused:** would require no maintained business/background/operator dependency found plus explicit unresolved external/rare-use questions. No table met that standard.

- **Unverified:** insufficient evidence; never silently counted as unused. Current inventory has no unexplained object, but actual execution/production remain unverified.

| Usage status | Tables in inventory union |
| --- | --- |
| Active background / infrastructure use | 37 |
| Active runtime use | 87 |
| Retained historical / audit use | 3 |
| Staged / not activated in inspected database | 7 |


## Important findings

1. **Historical exports are not the current inventory.** `exports/README.md` and the saved workbook predate many features. `scripts/schema_dictionary/purposes.py` covers 31 current objects, while its generator asserts total coverage and assumes single-parent traversal. The 128-revision current graph includes merges and a table rename. This audit did not run or modify that old generator.

2. **Alembic metadata registration is incomplete.** `app.db.models` registers 123 ORM tables, whereas explicitly importing all declaration modules registers 132. The nine omitted declarations are: `email_attempts`, `inventory_lots`, `inventory_balances`, `inventory_receipt_states`, `inventory_movements`, `inventory_postings`, `inventory_requests`, `inventory_adjustments`, `inventory_adjustment_requests`. See `artifacts/api-server/backend/alembic/env.py:7-15` and `app/db/models.py:185-222`. Those nine tables exist in the observed database, so this is a source metadata coverage risk, not evidence of missing live tables.

3. **Low-stock is staged, not abandoned data.** All seven low-stock objects are absent. The sender checks both source/applied revision and an exact allowlist (`app/services/low_stock_worker.py:52-58`, `low_stock_schedule.py:6-8`); simply seeing its lifespan registration is not proof of execution. Legacy `low_stock_deliveries` preserves weekly delivery history, while new occurrences use `low_stock_occurrence_deliveries`; the aliased class name in the worker must not be mistaken for a write to the legacy table.

4. **Current code consumes combination pricing.** New/refresh quotations call exact member/dosage pricing through `immunotherapy.py:345-351` → `immunotherapy_material_pricing.py:98-104` → `immunotherapy_count_pricing.py:12-16` → `combination_order_pricing.py:18-37`. Older prose claiming configuration-only use is not current source authority. Runtime workflow success was not tested.

5. **`immunotherapy_items` is written but has no independent business SELECT reader located.** `immunotherapy.py:370-374` deletes/rebuilds the child projection on save. This is an active write dependency with Patient/order/Allergen constraints, not a table with proven absence of use. Its necessity and external/reporting consumers merit separate review.

6. **`quantity_precision_thresholds` is retained archive evidence, not normal master CRUD.** `quantity_precision_transition.py:365-366` inserts the transition archive; readiness checks its structure and rotation retains it. No ordinary business SELECT reader was found, but preservation of original threshold/residual facts is an explicit historical purpose.

7. **Statistics are unsuitable for deletion decisions.** All live-row counters are zero, but 96 planner estimates are positive. Eight tables show recorded scans; 119 show none. The available counters neither establish exact emptiness nor show the business-cycle coverage needed to infer inactivity.


## Candidate-unused assessment

| Object / group | Evidence and confidence | Dependencies and unresolved questions | Conclusion |
| --- | --- | --- | --- |
| All 127 observed tables | Direct source business/background use or retained historical purpose; high source confidence, execution frequency unverified | FKs/triggers and complete consumer evidence below; external/rare recovery and retention still unresolved | 0 substantiated candidate-unused tables; no deletion recommendation |
| immunotherapy_items | Write-only projection in located ordinary business code, high confidence | Order/Allergen FKs; save path deletes/reinserts; external reporting/invariant purpose not established | Review utility separately; actively written, not unused |
| quantity_precision_thresholds | Transition-only business writer and readiness/rotation references, high confidence | Allergen FK and immutable transition/key-custody retention; rare recovery use unobserved | Retained historical evidence, not candidate unused |
| low_stock_deliveries | Legacy delivery schema retained in staged branch; current worker aliases occurrence deliveries, high confidence | Weekly FK and recurrence non-replay history; external weekly reporting/retention needs review if activated | Source-only retained compatibility, not a live cleanup candidate |


## Prioritized recommendations

| Priority | Recommendation | Rationale / next authorized check |
| --- | --- | --- |
| P1 | Repair current schema-dictionary coverage before relying on future exports | The historical purpose map covers only 30 current application tables plus the encryption registry; its single-parent replay also predates merge/rename support. Keep historical exports labelled historical. A future dictionary change should reconcile all current models and both branch targets without running migrations. |
| P1 | Close the ORM metadata-registration gap | Importing app.db.models as Alembic env.py does registers 123 tables; loading all declaration modules registers 132. Eight inventory tables and email_attempts are omitted by the aggregator. Validate complete registration in a separate source-only test/fix before relying on autogeneration; do not create missing live objects here. |
| P2 | Keep low-stock activation separate from this inventory | Seven tables are absent because the applied target excludes the low-stock branch. The sender allowlist also excludes the current target. If future activation is requested, review the complete branch ancestry, exact worker gates, non-replay history and readiness together; do not simply upgrade to the staged merge head. |
| P2 | Establish an authorized observation window before judging inactivity | A later authorized read-only metadata comparison over an agreed business/financial cycle can add evidence. Include reconciliation, fiscal-year rollover, rare imports, recovery/key rotation and background workers. Existing stats_reset=NULL and zero row/scan counters cannot justify deletion. |
| P2 | Review the write-maintained Immunotherapy child projection | immunotherapy_items is deleted/rebuilt during saves but no independent business SELECT reader was found. It is used, not unused. Separately confirm its intended invariant, reporting/external consumers and retention/dependency requirements before considering any simplification. |
| P3 | Document retention authority before any cleanup proposal | Precision archives, revoked sessions, retry/cancellation journals, immutable finance/stock/history and legacy low-stock delivery evidence are not disposable merely because ordinary UI reads are sparse. Obtain business/security/legal retention and backup/key custody decisions first. |


## Limitations and blocked conclusions

| Area | Limitation |
| --- | --- |
| Environment | Only the fingerprint-verified configured development database was inspected. No production, VPS or alternate database was accessed. Source presence does not prove deployment or activation. |
| Read-only safety | Direct SQLAlchemy/Psycopg connection, no app startup imports. Connection default_transaction_read_only=on; explicit REPEATABLE READ READ ONLY; 15-second statement and 1-second lock timeouts; 10-second connect timeout. No business-row SELECT, full-table COUNT, DML, migration, statistics reset, logging/extension activation, service start/restart, synthetic activity or email send. |
| Permitted control data | Only alembic_version.version_num was read as a control-table value. Catalog identities, FK definitions, trigger names and aggregate statistics are schema/operational metadata, not exported business records. |
| Usage statistics | pg_stat_database.stats_reset was NULL, so the observation window/reset age is unknown. Cumulative statistics can reset on restore/restart or be disabled; table counters cannot identify callers, roles, requests, exact recency or read intent. The auditor's revision SELECT can increment alembic_version scans after the captured statistics snapshot. |
| Row estimates | All pg_stat_all_tables.n_live_tup values were zero despite 96 tables having positive pg_class.reltuples planner estimates. This is a concrete reason not to infer emptiness from these counters. reltuples can be stale or -1 (unknown). No exact counts or sampled records were collected. |
| Meaning of active | Active runtime/background statuses mean a direct maintained code consumer exists and the table is present in the inspected schema; they do not certify the running binary, enabled feature flags, configured providers, traffic or successful workflow operation. Positive scans are supporting observations only. |
| Static analysis | Python classes, imported class aliases, string SQL references and enclosing functions were indexed. References are not a perfect call graph or SQL execution trace. Generic model arguments, generated SQL, comments, external tools, user SQL and dynamic module dispatch require review; absence from this index is not proof of no use. |
| Read/write evidence | Read/write descriptions identify the owning feature and retained/retry semantics. The complete Evidence sheet indexes concrete source references by function, not a claim that every reference executes both a read and a write. Imports/model definitions, tests and readiness-only references are not business-usage proof. |
| Operator consumers | Encryption staging/rotation, recovery, account conversion, quantity transition, initialization and fresh-install utilities are source-inspected only. They were not invoked. Their rare-use and retention dependencies remain relevant even without normal CRUD. |
| Background activation | main.py declares order-notification, expiry and low-stock workers in lifespan. This audit neither ran lifespan nor checked process health. Low-stock explicitly requires an exact revision in its allowlist; the inspected revision is not allowed and all seven low-stock tables are absent. |
| Dependencies | Observed FK, non-internal trigger/function names, sequence names and view dependencies were collected. Privileges, full function bodies, arbitrary dynamic SQL, external schedulers, replication consumers, publications, backups and retention contracts were not comprehensively audited; a separate destructive-change review is mandatory. |
| Schema scope | All visible non-system schemas were searched through pg_class. pg_catalog, information_schema, pg_toast and pg_* temporary/internal objects are excluded. Ordinary tables, partition parents, partition children, foreign tables, views and materialized views are separately categorized; indexes and sequences are not counted as tables. |
| Snapshot consistency | Catalog and statistics were observed in one read-only transaction. PostgreSQL activity statistics are asynchronous and need not be transactionally frozen with catalog data. Source revision/hash describes files inspected, not the identity of a currently running API. |


## Full inventory

Each table appears once in the following inventory index and once in its corresponding detail entry. These are two presentations of the same keyed inventory, not additive counts. Sizes include indexes/TOAST. Estimates and scan counts are observations, never exact row counts.

| Table | Scope | Owning feature | Usage status | Planner rows | Total bytes |
| --- | --- | --- | --- | --- | --- |
| public.account_crypto_state | Observed connected database | Identity, authentication and security history | Active background / infrastructure use | 1.0 | 24576 |
| public.account_identifier_reservations | Observed connected database | MR Master and identity namespace | Active background / infrastructure use | 22.0 | 32768 |
| public.alembic_version | Observed connected database | Alembic schema management | Active background / infrastructure use | 1.0 | 57344 |
| public.allergen_products | Observed connected database | Allergen catalogue and Dilution binding | Active runtime use | 19.0 | 114688 |
| public.audit_events | Observed connected database | Identity, authentication and security history | Active runtime use | 4826.0 | 5963776 |
| public.auth_sessions | Observed connected database | Identity, authentication and security history | Active background / infrastructure use | 180.0 | 270336 |
| public.combo_product_members | Observed connected database | Composite Product Master and stock assembly | Active runtime use | 0.0 | 16384 |
| public.combo_product_revisions | Observed connected database | Composite Product Master and stock assembly | Active runtime use | 0.0 | 40960 |
| public.combo_products | Observed connected database | Composite Product Master and stock assembly | Active runtime use | 0.0 | 24576 |
| public.communication_channels | Observed connected database | Communication provider Settings | Active runtime use | 3.0 | 24576 |
| public.communication_configurations | Observed connected database | Communication provider Settings | Active runtime use | 1.0 | 49152 |
| public.courier_partners | Observed connected database | Courier Partner Master | Active runtime use | 4.0 | 40960 |
| public.custom_roles | Observed connected database | Custom role permission management | Active runtime use | 2.0 | 49152 |
| public.designations | Observed connected database | Designation Master | Active runtime use | 3.0 | 40960 |
| public.directory_crypto_stage | Observed connected database | Encryption phase/recovery infrastructure | Active background / infrastructure use | 1.0 | 24576 |
| public.doctor_assignment_events | Observed connected database | Doctor Master and MR mapping | Active runtime use | 7.0 | 49152 |
| public.doctor_directory | Observed connected database | Doctor Master and MR mapping | Active runtime use | 4.0 | 180224 |
| public.domain_policies | Observed connected database | Portal hostname admission | Active runtime use | 0.0 | 24576 |
| public.download_grants | Observed connected database | Private files and download authorization | Active background / infrastructure use | 0.0 | 16384 |
| public.download_logs | Observed connected database | Download initiation reporting | Active runtime use | 11.0 | 90112 |
| public.email_attempts | Observed connected database | Transactional email delivery | Active background / infrastructure use | 13.0 | 65536 |
| public.email_templates | Observed connected database | Transactional email templates | Active runtime use | 4.0 | 98304 |
| public.files | Observed connected database | Private files and download authorization | Active runtime use | 19.0 | 147456 |
| public.free_kit_policy | Observed connected database | Free KIT eligibility and retained quota | Active runtime use | 0.0 | 24576 |
| public.free_kit_use | Observed connected database | Free KIT eligibility and retained quota | Active runtime use | 0.0 | 24576 |
| public.gst_policy_revisions | Observed connected database | Applicable GST policy | Active runtime use | 1.0 | 49152 |
| public.gst_settings | Observed connected database | Applicable GST policy | Active runtime use | 1.0 | 32768 |
| public.headquarter_areas | Observed connected database | Headquarter and Area Master | Active runtime use | 3.0 | 73728 |
| public.headquarters | Observed connected database | Headquarter and Area Master | Active runtime use | 5.0 | 40960 |
| public.hsn_changes | Observed connected database | HSN Master | Active runtime use | 0.0 | 16384 |
| public.hsn_mappings | Observed connected database | HSN Master | Active runtime use | 0.0 | 32768 |
| public.immunotherapy_attachments | Observed connected database | Immunotherapy orders | Active runtime use | 2.0 | 40960 |
| public.immunotherapy_batch_counters | Observed connected database | Immunotherapy orders | Active background / infrastructure use | 0.0 | 16384 |
| public.immunotherapy_dilution_material | Observed connected database | Allergen catalogue and Dilution binding | Active runtime use | 1.0 | 57344 |
| public.immunotherapy_extract_settings | Observed connected database | Immunotherapy extract/dilution Settings | Active runtime use | 3.0 | 32768 |
| public.immunotherapy_items | Observed connected database | Immunotherapy orders | Active runtime use | 2.0 | 24576 |
| public.immunotherapy_orders | Observed connected database | Immunotherapy orders | Active runtime use | 2.0 | 196608 |
| public.immunotherapy_requests | Observed connected database | Immunotherapy orders | Active background / infrastructure use | 6.0 | 90112 |
| public.in_house_postings | Observed connected database | In-house concentrate reserve | Active runtime use | 2.0 | 98304 |
| public.in_house_stock | Observed connected database | In-house concentrate reserve | Active runtime use | 1.0 | 65536 |
| public.in_house_stock_requests | Observed connected database | In-house concentrate reserve | Active background / infrastructure use | 1.0 | 32768 |
| public.inventory_adjustment_requests | Observed connected database | Physical stock ledger and movements | Active background / infrastructure use | 0.0 | 16384 |
| public.inventory_adjustments | Observed connected database | Physical stock ledger and movements | Active runtime use | 0.0 | 32768 |
| public.inventory_balances | Observed connected database | Physical stock ledger and movements | Active runtime use | 22.0 | 49152 |
| public.inventory_batch_costs | Observed connected database | Allergen expiry and disposal | Active runtime use | 0.0 | 32768 |
| public.inventory_expiry_digests | Observed connected database | Allergen expiry and disposal | Active background / infrastructure use | 16.0 | 24576 |
| public.inventory_expiry_disposals | Observed connected database | Allergen expiry and disposal | Active runtime use | 0.0 | 40960 |
| public.inventory_expiry_requests | Observed connected database | Allergen expiry and disposal | Active background / infrastructure use | 0.0 | 16384 |
| public.inventory_expiry_scans | Observed connected database | Allergen expiry and disposal | Active background / infrastructure use | 2.0 | 57344 |
| public.inventory_expiry_separations | Observed connected database | Allergen expiry and disposal | Active background / infrastructure use | 0.0 | 8192 |
| public.inventory_expiry_templates | Observed connected database | Allergen expiry and disposal | Active runtime use | 1.0 | 32768 |
| public.inventory_lots | Observed connected database | Physical stock ledger and movements | Active runtime use | 21.0 | 221184 |
| public.inventory_movements | Observed connected database | Physical stock ledger and movements | Active runtime use | 2.0 | 98304 |
| public.inventory_postings | Observed connected database | Physical stock ledger and movements | Active runtime use | 32.0 | 90112 |
| public.inventory_receipt_states | Observed connected database | Physical stock ledger and movements | Active background / infrastructure use | 3.0 | 24576 |
| public.inventory_requests | Observed connected database | Physical stock ledger and movements | Active background / infrastructure use | 2.0 | 49152 |
| public.invoice_settings_requests | Observed connected database | Invoice Details Settings | Active background / infrastructure use | 0.0 | 24576 |
| public.invoice_settings_revisions | Observed connected database | Invoice Details Settings | Active runtime use | 0.0 | 16384 |
| public.it_combination_requests | Observed connected database | Exact-combination Pricing Rules and order quotation | Active background / infrastructure use | 0.0 | 81920 |
| public.it_combination_rule_status | Observed connected database | Exact-combination Pricing Rules and order quotation | Active runtime use | 10.0 | 40960 |
| public.it_combination_tariffs | Observed connected database | Exact-combination Pricing Rules and order quotation | Active runtime use | 10.0 | 65536 |
| public.kits_attachments | Observed connected database | Kits & Consumables orders | Active runtime use | 3.0 | 40960 |
| public.kits_orders | Observed connected database | Kits & Consumables orders | Active runtime use | 3.0 | 253952 |
| public.kits_requests | Observed connected database | Kits & Consumables orders | Active background / infrastructure use | 12.0 | 139264 |
| public.language_changes | Observed connected database | Language Master | Active runtime use | 3.0 | 73728 |
| public.languages | Observed connected database | Language Master | Active runtime use | 3.0 | 40960 |
| public.login_attempts | Observed connected database | Identity, authentication and security history | Active background / infrastructure use | 81.0 | 81920 |
| public.low_stock_deliveries | Source only | Recurring low-stock alerts (staged branch) | Staged / not activated in inspected database | Not observed | Not observed |
| public.low_stock_occurrence_deliveries | Source only | Recurring low-stock alerts (staged branch) | Staged / not activated in inspected database | Not observed | Not observed |
| public.low_stock_occurrences | Source only | Recurring low-stock alerts (staged branch) | Staged / not activated in inspected database | Not observed | Not observed |
| public.low_stock_schedule | Source only | Recurring low-stock alerts (staged branch) | Staged / not activated in inspected database | Not observed | Not observed |
| public.low_stock_settings | Source only | Recurring low-stock alerts (staged branch) | Staged / not activated in inspected database | Not observed | Not observed |
| public.low_stock_settings_requests | Source only | Recurring low-stock alerts (staged branch) | Staged / not activated in inspected database | Not observed | Not observed |
| public.low_stock_weeks | Source only | Recurring low-stock alerts (staged branch) | Staged / not activated in inspected database | Not observed | Not observed |
| public.lupin_attachments | Observed connected database | Lupin orders | Active runtime use | 1.0 | 40960 |
| public.lupin_order_patients | Observed connected database | Lupin orders | Active runtime use | 0.0 | 24576 |
| public.lupin_orders | Observed connected database | Lupin orders | Active runtime use | 1.0 | 131072 |
| public.lupin_requests | Observed connected database | Lupin orders | Active background / infrastructure use | 3.0 | 49152 |
| public.mr_directory | Observed connected database | MR Master and identity namespace | Active runtime use | 5.0 | 172032 |
| public.mr_profiles | Observed connected database | Identity, authentication and security history | Active runtime use | 5.0 | 57344 |
| public.mr_zone_assignments | Observed connected database | MR Master and identity namespace | Active runtime use | 5.0 | 57344 |
| public.opening_balance_import_reviews | Observed connected database | Doctor financial opening balances | Active runtime use | 0.0 | 8192 |
| public.opening_balances | Observed connected database | Doctor financial opening balances | Active runtime use | 3.0 | 73728 |
| public.opening_stock | Observed connected database | Physical opening stock | Active runtime use | 7.0 | 114688 |
| public.opening_stock_requests | Observed connected database | Physical opening stock | Active background / infrastructure use | 11.0 | 155648 |
| public.opening_stock_revisions | Observed connected database | Physical opening stock | Active runtime use | 8.0 | 147456 |
| public.order_draft_attachments | Observed connected database | Creator-private incomplete orders | Active runtime use | 5.0 | 40960 |
| public.order_draft_requests | Observed connected database | Creator-private incomplete orders | Active background / infrastructure use | 7.0 | 114688 |
| public.order_drafts | Observed connected database | Creator-private incomplete orders | Active runtime use | 5.0 | 98304 |
| public.order_event_templates | Observed connected database | Order notifications and bell inbox | Active runtime use | 26.0 | 98304 |
| public.order_notification_alerts | Observed connected database | Order notifications and bell inbox | Active runtime use | 26.0 | 73728 |
| public.order_notification_deliveries | Observed connected database | Order notifications and bell inbox | Active background / infrastructure use | 78.0 | 114688 |
| public.order_notification_events | Observed connected database | Order notifications and bell inbox | Active background / infrastructure use | 13.0 | 65536 |
| public.order_notification_origins | Observed connected database | Order notifications and bell inbox | Active background / infrastructure use | 6.0 | 49152 |
| public.patient_directory | Observed connected database | Patient Master | Active runtime use | 7.0 | 122880 |
| public.patients | Observed connected database | Identity, authentication and security history | Active runtime use | 7.0 | 40960 |
| public.pr_batch_allocations | Observed connected database | Purchase Received batch numbering | Active background / infrastructure use | 0.0 | 16384 |
| public.pr_batch_counters | Observed connected database | Purchase Received batch numbering | Active background / infrastructure use | 0.0 | 8192 |
| public.pr_batch_settings | Observed connected database | Purchase Received batch numbering | Active runtime use | 1.0 | 32768 |
| public.procurement_documents | Observed connected database | Saved PO/PR document revisions | Active runtime use | 5.0 | 147456 |
| public.product_assemblies | Observed connected database | Composite Product Master and stock assembly | Active runtime use | 0.0 | 32768 |
| public.product_categories | Observed connected database | Product Category Master | Active runtime use | 7.0 | 49152 |
| public.product_requests | Observed connected database | Composite Product Master and stock assembly | Active background / infrastructure use | 0.0 | 16384 |
| public.purchase_order_audit | Observed connected database | Purchase Orders | Active runtime use | 3.0 | 49152 |
| public.purchase_order_lines | Observed connected database | Purchase Orders | Active runtime use | 4.0 | 65536 |
| public.purchase_order_requests | Observed connected database | Purchase Orders | Active background / infrastructure use | 3.0 | 32768 |
| public.purchase_orders | Observed connected database | Purchase Orders | Active runtime use | 3.0 | 98304 |
| public.purchase_receipt_history | Observed connected database | Purchase Received | Active runtime use | 4.0 | 98304 |
| public.purchase_receipt_requests | Observed connected database | Purchase Received | Active background / infrastructure use | 4.0 | 49152 |
| public.purchase_receipt_sources | Observed connected database | Purchase Received | Active runtime use | 4.0 | 24576 |
| public.purchase_receipts | Observed connected database | Purchase Received | Active runtime use | 3.0 | 81920 |
| public.quantity_precision_boundary | Observed connected database | Two-decimal quantity transition and historical interpretation | Active background / infrastructure use | 1.0 | 90112 |
| public.quantity_precision_locations | Observed connected database | Two-decimal quantity transition and historical interpretation | Retained historical / audit use | 14.0 | 49152 |
| public.quantity_precision_snapshots | Observed connected database | Two-decimal quantity transition and historical interpretation | Retained historical / audit use | 10.0 | 81920 |
| public.quantity_precision_thresholds | Observed connected database | Two-decimal quantity transition and historical interpretation | Retained historical / audit use | 12.0 | 32768 |
| public.refresh_sessions | Observed connected database | Identity, authentication and security history | Active background / infrastructure use | 705.0 | 499712 |
| public.role_hostnames | Observed connected database | Role hostname Settings | Active runtime use | 0.0 | 16384 |
| public.sales_targets | Observed connected database | MR Sales Targets and reporting | Active runtime use | 5.0 | 65536 |
| public.settlement_batches | Observed connected database | Owning-MR cash Accounts and verification | Active runtime use | 4.0 | 49152 |
| public.settlement_credit_notes | Observed connected database | Settlement non-cash credits | Active runtime use | 0.0 | 49152 |
| public.settlement_credit_requests | Observed connected database | Settlement non-cash credits | Active background / infrastructure use | 0.0 | 16384 |
| public.settlement_credit_reversals | Observed connected database | Settlement non-cash credits | Active runtime use | 0.0 | 24576 |
| public.settlement_entries | Observed connected database | Owning-MR cash Accounts and verification | Active runtime use | 5.0 | 81920 |
| public.settlement_rejections | Observed connected database | Owning-MR cash Accounts and verification | Active runtime use | 0.0 | 16384 |
| public.spt_order_patients | Observed connected database | SPT orders and registrations | Active runtime use | 1.0 | 90112 |
| public.spt_orders | Observed connected database | SPT orders and registrations | Active runtime use | 1.0 | 147456 |
| public.spt_patients | Observed connected database | SPT orders and registrations | Active runtime use | 0.0 | 32768 |
| public.spt_requests | Observed connected database | SPT orders and registrations | Active background / infrastructure use | 2.0 | 49152 |
| public.staff_login_identifiers | Observed connected database | Staff Management and explicit sign-in provisioning | Active background / infrastructure use | 2.0 | 40960 |
| public.staff_profiles | Observed connected database | Staff Management and explicit sign-in provisioning | Active runtime use | 1.0 | 98304 |
| public.storage_locations | Observed connected database | Storage Location Master | Active runtime use | 5.0 | 49152 |
| public.users | Observed connected database | Identity, authentication and security history | Active runtime use | 7.0 | 114688 |
| public.vendors | Observed connected database | Vendor Master | Active runtime use | 3.0 | 81920 |
| public.zones | Observed connected database | Zone Master | Active runtime use | 9.0 | 40960 |


## Table-by-table purpose and consumer evidence

Paths are workspace-relative with source line numbers. Consumer references identify functions, not an assertion that each reference performs both a read and a write. Shared generic encryption/recovery mechanisms may have additional indirect consumers.


### `public.account_crypto_state`

| Field | Finding |
| --- | --- |
| Purpose | Singleton keyed configuration evidence used to verify account encryption and the protected administrator identity; not encryption keys. |
| Owning feature | Identity, authentication and security history |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | account_crypto.ready validates the keyed singleton during readiness. |
| Write consumers | Fresh-install/account migration operators initialize or replace configuration evidence; no ordinary CRUD. |
| Runtime source evidence | artifacts/api-server/backend/app/services/account_crypto.py:256 (ready) |
| Background and operator consumers | artifacts/api-server/backend/app/fresh_install.py:271 (finalize) |
| Outgoing relationships | No outgoing FK declared. |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Keyed equality indexes disclose matching/frequency |
| Model evidence | artifacts/api-server/backend/app/db/models.py:63 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0035_account_identifiers.py:77 |
| Creation revision | 0035_account_identifiers |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.account_identifier_reservations`

| Field | Finding |
| --- | --- |
| Purpose | Reserves historical login identifiers for their original account, including renamed or deleted MR accounts, to prevent identifier reuse. |
| Owning feature | MR Master and identity namespace |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/mrs.py:421 (available_username); artifacts/api-server/backend/app/services/mrs.py:507 (identifiers_available); artifacts/api-server/backend/app/services/staff_employee_numbers.py:16 (allocate); artifacts/api-server/backend/app/services/staff_identifiers.py:57 (resolve); artifacts/api-server/backend/app/services/staff_identifiers.py:32 (save_identifiers) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/staff_identifiers.py:41 (save_identifiers) |
| Runtime source evidence | artifacts/api-server/backend/app/services/mrs.py:421 (available_username); artifacts/api-server/backend/app/services/mrs.py:507 (identifiers_available); artifacts/api-server/backend/app/services/staff_employee_numbers.py:16 (allocate); artifacts/api-server/backend/app/services/staff_identifiers.py:57 (resolve); artifacts/api-server/backend/app/services/staff_identifiers.py:32,41 (save_identifiers) |
| Background and operator consumers | artifacts/api-server/backend/app/services/account_migration.py:35 (inventory); artifacts/api-server/backend/app/services/account_migration.py:122 (prepare); artifacts/api-server/backend/app/services/staff_account_numbers.py:15 (assert_available); scripts/seed-master-data.py:314 (main) |
| Outgoing relationships | public.users: FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Authentication/security identifiers or credential digests; never export row values; Account/employee/representative linkage and attribution; Keyed equality indexes disclose matching/frequency |
| Model evidence | artifacts/api-server/backend/app/db/mr_models.py:79 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0018_mr_directory.py:25 |
| Creation revision | 0018_mr_directory |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.alembic_version`

| Field | Finding |
| --- | --- |
| Purpose | Applied Alembic migration revision marker; operational schema coordination, not a business directory. |
| Owning feature | Alembic schema management |
| Inventory scope | Observed connected database |
| Category | Infrastructure |
| Usage status | Active background / infrastructure use |
| Confidence | High (catalog and direct source) |
| Classification evidence | Explicit migration/readiness/recovery dependency; not an unused business table. |
| Read consumers | Readiness and coordinated operator/worker revision gates read applied revisions. |
| Write consumers | Alembic maintains the revision marker during separately authorized migrations; audit did not invoke Alembic. |
| Runtime source evidence | artifacts/api-server/backend/app/services/account_crypto.py:96 (ready); artifacts/api-server/backend/app/services/development_preflight.py:72 (report); artifacts/api-server/backend/app/services/low_stock_settings.py:46 (view); artifacts/api-server/backend/app/services/release_authorization.py:285 (authorize_fresh); artifacts/api-server/backend/app/services/staff_rotation.py:69 (_inventory) |
| Background and operator consumers | artifacts/api-server/backend/app/fresh_install.py:258,271,286 (finalize); artifacts/api-server/backend/app/fresh_install.py:332 (migration_owned_tables); artifacts/api-server/backend/app/fresh_install.py:249 (prepare); artifacts/api-server/backend/app/services/account_migration.py:139 (prepare); artifacts/api-server/backend/app/services/directory_rotation.py:393,419 (_inventory); artifacts/api-server/backend/app/services/directory_rotation.py:116 (_lock); +24 additional function groups in Evidence |
| Outgoing relationships | No outgoing FK declared. |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Business/technical metadata; identifiers and history may still be sensitive |
| Model evidence | artifacts/api-server/backend/alembic/env.py:15 |
| Migration evidence | Alembic-maintained version table |
| Creation revision | Alembic-managed |
| Alembic model aggregator | Not an ORM table |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.allergen_products`

| Field | Finding |
| --- | --- |
| Purpose | Shared allergen catalogue, category, HSN/GST, concentration labels, Mix eligibility and stock alert threshold; not on-hand stock. Hidden historical prices are retained, not current financial authority. |
| Owning feature | Allergen catalogue and Dilution binding |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/allergen_transfer.py:256,291 (work); artifacts/api-server/backend/app/services/allergens.py:248 (find); artifacts/api-server/backend/app/services/allergens.py:116,227 (work); artifacts/api-server/backend/app/services/combination_pricing.py:121 (all_category_scope); artifacts/api-server/backend/app/services/combination_pricing.py:55 (eligible); artifacts/api-server/backend/app/services/immunotherapy_count_pricing.py:27,57 (quote); +13 additional function groups in Evidence |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/allergens.py:193 (insert) |
| Runtime source evidence | artifacts/api-server/backend/app/services/allergen_transfer.py:256,257,291,292 (work); artifacts/api-server/backend/app/services/allergens.py:248 (find); artifacts/api-server/backend/app/services/allergens.py:193 (insert); artifacts/api-server/backend/app/services/allergens.py:86,90,91,92,93,94,96,98,100,102,104,106 (predicates); artifacts/api-server/backend/app/services/allergens.py:113,115,116,117,227 (work); artifacts/api-server/backend/app/services/combination_pricing.py:121,122,123,124,125 (all_category_scope); +23 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/services/quantity_precision_transition.py:370 (apply); artifacts/api-server/backend/app/services/quantity_precision_transition.py:76,329 (prepare); artifacts/api-server/backend/app/services/reference_privacy_migration.py:68,77 (backfill); artifacts/api-server/backend/app/services/reference_privacy_migration.py:19,51 (prepare); scripts/activate-development-0044.py:78 (data_inventory); scripts/seed-master-data.py:314 (main); +2 additional function groups in Evidence |
| Outgoing relationships | public.product_categories: FOREIGN KEY (category_id) REFERENCES product_categories(id); public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.users: FOREIGN KEY (deleted_by) REFERENCES users(id); public.storage_locations: FOREIGN KEY (storage_location_id) REFERENCES storage_locations(id); public.users: FOREIGN KEY (updated_by) REFERENCES users(id) |
| Incoming dependencies | public.combo_product_members (combo_product_members_allergen_id_fkey); public.immunotherapy_dilution_material (immunotherapy_dilution_material_product_id_fkey); public.immunotherapy_items (immunotherapy_items_allergen_id_fkey); public.inventory_adjustments (inventory_adjustments_product_id_fkey); public.inventory_lots (inventory_lots_product_id_fkey); public.purchase_order_lines (purchase_order_lines_product_id_fkey); public.purchase_receipt_sources (purchase_receipt_sources_product_id_fkey); public.quantity_precision_thresholds (quantity_precision_thresholds_allergen_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/allergen_models.py:14 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0022_allergen_catalogue.py:12 |
| Creation revision | 0022_allergen_catalogue |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.audit_events`

| Field | Finding |
| --- | --- |
| Purpose | Metadata-only activity and security history, including authenticated server operations and separately identified browser-reported actions. |
| Owning feature | Identity, authentication and security history |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | reporting.events and session/revocation/order-history readers query safe activity metadata. |
| Write consumers | Feature-specific audit/event functions append server events; activity.record_activity separately identifies browser-reported events. |
| Runtime source evidence | artifacts/api-server/backend/app/api/v1/role_urls.py:160 (audit_domain); artifacts/api-server/backend/app/api/v1/role_urls.py:210,211,212,213 (domain_action); artifacts/api-server/backend/app/api/v1/role_urls.py:116 (mutate); artifacts/api-server/backend/app/repositories/reporting.py:206,207,209,216,217,221,225,227,228,229,231,233,236,237 (event_candidates); artifacts/api-server/backend/app/repositories/reporting.py:174,175,176,177,178,179,180,181,182,184 (event_text_fields); artifacts/api-server/backend/app/repositories/reporting.py:243,244,245,246,247,253,256 (events); +64 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/bootstrap.py:94 (_audit); artifacts/api-server/backend/app/fresh_install.py:299 (finalize); artifacts/api-server/backend/app/initialize_database.py:56,58 (empty_retirement); artifacts/api-server/backend/app/operator.py:81 (main); artifacts/api-server/backend/app/services/account_migration.py:122 (prepare); artifacts/api-server/backend/app/services/organization_retirement.py:183,190,195,203,216 (catalog); +11 additional function groups in Evidence |
| Outgoing relationships | public.auth_sessions: FOREIGN KEY (session_id) REFERENCES auth_sessions(id) |
| Incoming dependencies | public.combo_product_revisions (combo_product_revisions_event_id_fkey); public.in_house_stock (in_house_stock_event_id_fkey); public.inventory_adjustments (inventory_adjustments_event_id_fkey); public.inventory_expiry_disposals (inventory_expiry_disposals_event_id_fkey); public.inventory_movements (inventory_movements_event_id_fkey); public.language_changes (language_changes_event_id_fkey); public.opening_stock (opening_stock_event_id_fkey); public.opening_stock_revisions (opening_stock_revisions_event_id_fkey); public.procurement_documents (procurement_documents_event_id_fkey); public.product_assemblies (product_assemblies_event_id_fkey); public.purchase_order_audit (purchase_order_audit_event_id_fkey); public.purchase_receipt_history (purchase_receipt_history_event_id_fkey) |
| Logical relationships | resource/source/purpose identifiers include logical correlations not fully represented by FKs |
| Triggers | None observed |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/models.py:146 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0001_identity_foundation.py:68 |
| Creation revision | 0001_identity |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.auth_sessions`

| Field | Finding |
| --- | --- |
| Purpose | Stable login-session lifecycle, ownership, expiry and revocation evidence; rotating refresh credentials refer to these sessions. |
| Owning feature | Identity, authentication and security history |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/repositories/reporting.py:69,70,72 (session_query); artifacts/api-server/backend/app/repositories/reporting.py:95 (summary); artifacts/api-server/backend/app/repositories/sessions.py:41 (get_session); artifacts/api-server/backend/app/repositories/sessions.py:181 (replace_active_sessions); artifacts/api-server/backend/app/repositories/sessions.py:168 (revoke_user_sessions); artifacts/api-server/backend/app/repositories/sessions.py:70 (sessions_for_user) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/repositories/sessions.py:129 (revoke_session); artifacts/api-server/backend/app/services/auth.py:283 (login) |
| Runtime source evidence | artifacts/api-server/backend/app/repositories/reporting.py:81,82 (effective_state); artifacts/api-server/backend/app/repositories/reporting.py:69,70,72,76 (session_query); artifacts/api-server/backend/app/repositories/reporting.py:129,130,134,135 (sessions); artifacts/api-server/backend/app/repositories/reporting.py:95,96,97,100 (summary); artifacts/api-server/backend/app/repositories/reporting.py:34,35,36 (valid_session); artifacts/api-server/backend/app/repositories/sessions.py:40,41 (get_session); +9 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/services/account_migration.py:122 (prepare); artifacts/api-server/backend/app/services/organization_retirement.py:64 (lock); artifacts/api-server/backend/app/services/organization_retirement.py:317 (preflight); scripts/profile_download_search.py:78,101 (seed) |
| Outgoing relationships | public.users: FOREIGN KEY (user_id) REFERENCES users(id) |
| Incoming dependencies | public.audit_events (fk_audit_events_session_id_auth_sessions); public.download_logs (download_logs_session_id_fkey); public.opening_balance_import_reviews (opening_balance_import_reviews_session_id_fkey); public.refresh_sessions (fk_refresh_sessions_session_owner) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Authentication/security identifiers or credential digests; never export row values; Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/models.py:75 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0006_auth_sessions.py:34 |
| Creation revision | 0006_auth_sessions |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.combo_product_members`

| Field | Finding |
| --- | --- |
| Purpose | Allergen membership and quantities for each saved composite-product recipe revision. |
| Owning feature | Composite Product Master and stock assembly |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Owning feature resolves linked members/files and enforces saved membership/ownership. Business query/lookup evidence: artifacts/api-server/backend/app/services/products.py:155 (work) |
| Write consumers | Owning feature creates/replaces the association rows during authorized parent saves; retained recipe membership is revision-specific. |
| Runtime source evidence | artifacts/api-server/backend/app/services/products.py:155 (work) |
| Background and operator consumers | artifacts/api-server/backend/app/services/quantity_precision_transition.py:74 (prepare) |
| Outgoing relationships | public.allergen_products: FOREIGN KEY (allergen_id) REFERENCES allergen_products(id); public.combo_product_revisions: FOREIGN KEY (revision_id) REFERENCES combo_product_revisions(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | combo_product_members_immutable -> inventory_immutable [enabled=O]; combo_product_members_no_truncate -> inventory_immutable [enabled=O]; quantity_hundredths -> guard_quantity_hundredths [enabled=O] |
| Sensitive categories | Business/technical metadata; identifiers and history may still be sensitive |
| Model evidence | artifacts/api-server/backend/app/db/product_models.py:38 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0047_stock_products.py:39 |
| Creation revision | 0047_stock_products |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.combo_product_revisions`

| Field | Finding |
| --- | --- |
| Purpose | Immutable encrypted recipe revisions preserving the component definition used by assemblies. |
| Owning feature | Composite Product Master and stock assembly |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | History/current-revision readers and related business consumers: Business query/lookup evidence: artifacts/api-server/backend/app/services/products.py:344 (work) |
| Write consumers | Owning feature appends attributed revisions/events during authorized saves; original evidence is retained. |
| Runtime source evidence | artifacts/api-server/backend/app/services/products.py:150,239,344 (work) |
| Background and operator consumers | artifacts/api-server/backend/app/services/quantity_precision_transition.py:74 (prepare) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id); public.audit_events: FOREIGN KEY (event_id) REFERENCES audit_events(id); public.combo_products: FOREIGN KEY (product_id) REFERENCES combo_products(id) |
| Incoming dependencies | public.combo_product_members (combo_product_members_revision_id_fkey); public.product_assemblies (product_assemblies_revision_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | combo_product_revisions_immutable -> inventory_immutable [enabled=O]; combo_product_revisions_no_truncate -> inventory_immutable [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/product_models.py:26 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0047_stock_products.py:29 |
| Creation revision | 0047_stock_products |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.combo_products`

| Field | Finding |
| --- | --- |
| Purpose | Versioned composite-product catalogue identities and encrypted current descriptions; catalogue saves do not assemble stock. |
| Owning feature | Composite Product Master and stock assembly |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/inventory.py:609 (review_move); artifacts/api-server/backend/app/services/opening_stock.py:47 (catalogue); artifacts/api-server/backend/app/services/products.py:26 (current_row); artifacts/api-server/backend/app/services/products.py:192 (matching_products) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/products.py:119 (work) |
| Runtime source evidence | artifacts/api-server/backend/app/services/inventory.py:609 (review_move); artifacts/api-server/backend/app/services/inventory.py:372 (work); artifacts/api-server/backend/app/services/opening_stock.py:47,48 (catalogue); artifacts/api-server/backend/app/services/opening_stock.py:109 (review_row); artifacts/api-server/backend/app/services/products.py:26 (current_row); artifacts/api-server/backend/app/services/products.py:192,193 (matching_products); +2 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/services/quantity_precision_transition.py:74,97 (prepare) |
| Outgoing relationships | public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.users: FOREIGN KEY (deleted_by) REFERENCES users(id); public.users: FOREIGN KEY (updated_by) REFERENCES users(id) |
| Incoming dependencies | public.combo_product_revisions (combo_product_revisions_product_id_fkey); public.inventory_lots (inventory_lots_combo_id_fkey); public.product_assemblies (product_assemblies_product_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/product_models.py:11 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0047_stock_products.py:12 |
| Creation revision | 0047_stock_products |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.communication_channels`

| Field | Finding |
| --- | --- |
| Purpose | Per-channel saved default-configuration selection and concurrency version for Email, SMS and WABA. |
| Owning feature | Communication provider Settings |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/schemas/communication.py:98 (<module>); artifacts/api-server/backend/app/services/communication.py:26 (locked_channels) |
| Write consumers | Owning feature mutates loaded rows or uses a shared writer; concrete function references: artifacts/api-server/backend/app/schemas/communication.py:98 (<module>); artifacts/api-server/backend/app/services/communication.py:26 (locked_channels) |
| Runtime source evidence | artifacts/api-server/backend/app/schemas/communication.py:98 (<module>); artifacts/api-server/backend/app/services/communication.py:26 (locked_channels) |
| Background and operator consumers | artifacts/api-server/backend/app/fresh_install.py:311 (communication_channels); artifacts/api-server/backend/app/fresh_install.py:319,321 (migration_owned_tables) |
| Outgoing relationships | No outgoing FK declared. |
| Incoming dependencies | public.communication_configurations (communication_configurations_channel_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Business/technical metadata; identifiers and history may still be sensitive |
| Model evidence | artifacts/api-server/backend/app/db/communication_models.py:9 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0039_communication.py:12 |
| Creation revision | 0039_communication |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.communication_configurations`

| Field | Finding |
| --- | --- |
| Purpose | Encrypted provider/server settings and separately encrypted credentials; saving or choosing a default does not send a message. |
| Owning feature | Communication provider Settings |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/communication.py:69,99 (operation); artifacts/api-server/backend/app/services/order_notification_transport.py:32 (configuration); artifacts/api-server/backend/app/services/template_test_mail.py:56 (resolve) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/communication.py:93 (operation) |
| Runtime source evidence | artifacts/api-server/backend/app/services/communication.py:69,93,99,100 (operation); artifacts/api-server/backend/app/services/communication.py:35 (snapshot); artifacts/api-server/backend/app/services/order_notification_transport.py:32,33 (configuration); artifacts/api-server/backend/app/services/template_test_mail.py:56,57,58 (resolve) |
| Background and operator consumers | No direct scheduled/operator reference found; shared backup/restore and migration tooling may still depend on it. |
| Outgoing relationships | public.communication_channels: FOREIGN KEY (channel) REFERENCES communication_channels(channel); public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.users: FOREIGN KEY (updated_by) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution; Encrypted provider credentials |
| Model evidence | artifacts/api-server/backend/app/db/communication_models.py:19 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0039_communication.py:18 |
| Creation revision | 0039_communication |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.courier_partners`

| Field | Finding |
| --- | --- |
| Purpose | Shared courier partner names and availability, with versioned edits and retained soft-deletion history. |
| Owning feature | Courier Partner Master |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/courier_transfer.py:96,123 (work); artifacts/api-server/backend/app/services/couriers.py:95 (find); artifacts/api-server/backend/app/services/couriers.py:60 (work); artifacts/api-server/backend/app/services/shipments.py:165,218 (work) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/couriers.py:77 (insert) |
| Runtime source evidence | artifacts/api-server/backend/app/services/courier_transfer.py:96,97,123,124 (work); artifacts/api-server/backend/app/services/couriers.py:95 (find); artifacts/api-server/backend/app/services/couriers.py:77 (insert); artifacts/api-server/backend/app/services/couriers.py:44,48,50 (predicates); artifacts/api-server/backend/app/services/couriers.py:57,59,60,61 (work); artifacts/api-server/backend/app/services/shipments.py:160,163,164,165,166,218,219,220 (work) |
| Background and operator consumers | No direct scheduled/operator reference found; shared backup/restore and migration tooling may still depend on it. |
| Outgoing relationships | public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.users: FOREIGN KEY (deleted_by) REFERENCES users(id); public.users: FOREIGN KEY (updated_by) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/courier_models.py:11 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0011_courier_partners.py:12 |
| Creation revision | 0011_courier_partners |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.custom_roles`

| Field | Finding |
| --- | --- |
| Purpose | Saved custom roles and explicit allowlisted action grants; neither role names nor designations alone confer authority. |
| Owning feature | Custom role permission management |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/repositories/reporting.py:21 (eligible); artifacts/api-server/backend/app/services/auth.py:189 (_load_identity); artifacts/api-server/backend/app/services/auth.py:119 (public); artifacts/api-server/backend/app/services/roles.py:73,92 (work); artifacts/api-server/backend/app/services/staff.py:83 (access_directory_base); artifacts/api-server/backend/app/services/staff.py:204 (assign_role); +2 additional function groups in Evidence |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/roles.py:87 (work) |
| Runtime source evidence | artifacts/api-server/backend/app/repositories/reporting.py:21,22 (eligible); artifacts/api-server/backend/app/services/auth.py:189 (_load_identity); artifacts/api-server/backend/app/services/auth.py:119 (public); artifacts/api-server/backend/app/services/roles.py:58,60,73,87,92 (work); artifacts/api-server/backend/app/services/staff.py:83,85 (access_directory_base); artifacts/api-server/backend/app/services/staff.py:204 (assign_role); +3 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/services/organization_retirement.py:64 (lock); artifacts/api-server/backend/app/services/organization_retirement.py:297 (preflight); artifacts/api-server/backend/app/services/role_attribution.py:50 (reconcile) |
| Outgoing relationships | public.users: FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT; public.users: FOREIGN KEY (deleted_by) REFERENCES users(id) ON DELETE RESTRICT; public.users: FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE RESTRICT |
| Incoming dependencies | public.staff_profiles (fk_staff_custom_role) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/role_models.py:15 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0010_custom_roles.py:13 |
| Creation revision | 0010_custom_roles |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.designations`

| Field | Finding |
| --- | --- |
| Purpose | Shared business designation names, short names and status. Not payroll transactions or authorization. |
| Owning feature | Designation Master |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/api/v1/staff.py:52 (filter_designations); artifacts/api-server/backend/app/services/auth.py:118 (public); artifacts/api-server/backend/app/services/designation_transfer.py:100,150 (work); artifacts/api-server/backend/app/services/designations.py:98 (find); artifacts/api-server/backend/app/services/designations.py:63 (work); artifacts/api-server/backend/app/services/mr_transfer.py:188 (resolve_designation); +6 additional function groups in Evidence |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/designations.py:80 (insert) |
| Runtime source evidence | artifacts/api-server/backend/app/api/v1/staff.py:52 (filter_designations); artifacts/api-server/backend/app/services/auth.py:118 (public); artifacts/api-server/backend/app/services/designation_transfer.py:100,101,150,151 (work); artifacts/api-server/backend/app/services/designations.py:98 (find); artifacts/api-server/backend/app/services/designations.py:80 (insert); artifacts/api-server/backend/app/services/designations.py:46,50,51,53 (predicates); +9 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/main.py:275 (validation_error); scripts/master_demo_data.py:22 (catalogue); scripts/seed-master-data.py:65 (<module>); scripts/seed-master-data.py:314 (main); scripts/seed-master-data.py:195 (run); scripts/seed-staff-search-preview.py:34,35,36,38 (<module>) |
| Outgoing relationships | public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.users: FOREIGN KEY (deleted_by) REFERENCES users(id); public.users: FOREIGN KEY (updated_by) REFERENCES users(id) |
| Incoming dependencies | public.mr_directory (fk_mr_directory_designation); public.staff_profiles (fk_staff_designation) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/designation_models.py:11 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0016_designations.py:14 |
| Creation revision | 0016_designations |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.directory_crypto_stage`

| Field | Finding |
| --- | --- |
| Purpose | Migration-managed encryption phase and reviewed operator recovery/configuration evidence; not a directory, organization archive or identity grant. |
| Owning feature | Encryption phase/recovery infrastructure |
| Inventory scope | Observed connected database |
| Category | Infrastructure |
| Usage status | Active background / infrastructure use |
| Confidence | High (catalog and direct source) |
| Classification evidence | Explicit migration/readiness/recovery dependency; not an unused business table. |
| Read consumers | directory_runtime/directory_rotation and recovery tooling verify the encryption phase. |
| Write consumers | Encryption staging/retirement and reviewed recovery operators maintain the registry; no ordinary master CRUD. |
| Runtime source evidence | artifacts/api-server/backend/app/services/directory_runtime.py:53 (ready) |
| Background and operator consumers | artifacts/api-server/backend/app/fresh_install.py:271 (finalize); artifacts/api-server/backend/app/services/account_migration.py:139 (prepare); artifacts/api-server/backend/app/services/directory_rotation.py:114 (_lock); artifacts/api-server/backend/app/services/directory_rotation.py:283 (_state); artifacts/api-server/backend/app/services/directory_rotation.py:664 (prepare); artifacts/api-server/backend/app/services/directory_rotation.py:740 (verify); +6 additional function groups in Evidence |
| Outgoing relationships | No outgoing FK declared. |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Business/technical metadata; identifiers and history may still be sensitive |
| Model evidence | artifacts/api-server/backend/alembic/versions/0029_directory_crypto_additive.py:18 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0029_directory_crypto_additive.py:18 |
| Creation revision | 0029_directory_crypto_additive |
| Alembic model aggregator | Not an ORM table |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.doctor_assignment_events`

| Field | Finding |
| --- | --- |
| Purpose | Encrypted prospective Doctor-to-MR assignment/area changes and reviewed baseline evidence; transfers preserve linked Patients and saved orders. |
| Owning feature | Doctor Master and MR mapping |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | History/current-revision readers and related business consumers: Business query/lookup evidence: artifacts/api-server/backend/app/services/doctor_mapping.py:15,17 (ready); artifacts/api-server/backend/app/services/doctor_mapping.py:159 (work) |
| Write consumers | Owning feature appends attributed revisions/events during authorized saves; original evidence is retained. |
| Runtime source evidence | artifacts/api-server/backend/app/services/doctor_mapping.py:85 (append); artifacts/api-server/backend/app/services/doctor_mapping.py:15,17 (ready); artifacts/api-server/backend/app/services/doctor_mapping.py:157,158,159,160 (work) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:399,413,418 (_inventory); artifacts/api-server/backend/app/services/directory_rotation.py:137 (_lock) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id); public.doctor_directory: FOREIGN KEY (doctor_id) REFERENCES doctor_directory(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | doctor_assignment_immutable -> inventory_immutable [enabled=O]; doctor_assignment_no_truncate -> inventory_immutable [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/doctor_models.py:53 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0108_doctor_mr_mapping.py:33 |
| Creation revision | 0108_doctor_mr_mapping |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.doctor_directory`

| Field | Finding |
| --- | --- |
| Purpose | Shared doctor contact, clinic, billing-policy and assigned-MR directory. Doctors are not login identities in this schema. |
| Owning feature | Doctor Master and MR mapping |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/doctor_mapping.py:14 (ready); artifacts/api-server/backend/app/services/doctor_mapping.py:155,187 (work); artifacts/api-server/backend/app/services/doctors.py:204 (find); artifacts/api-server/backend/app/services/doctors.py:289 (unique); artifacts/api-server/backend/app/services/doctors.py:264,281,282 (work); artifacts/api-server/backend/app/services/immunotherapy.py:555 (choice); +19 additional function groups in Evidence |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/doctors.py:308 (insert) |
| Runtime source evidence | artifacts/api-server/backend/app/services/doctor_mapping.py:14 (ready); artifacts/api-server/backend/app/services/doctor_mapping.py:155,175,177,179,182,185,186,187,188,199,203 (work); artifacts/api-server/backend/app/services/doctor_transfer.py:275,278 (work); artifacts/api-server/backend/app/services/doctors.py:204 (find); artifacts/api-server/backend/app/services/doctors.py:308 (insert); artifacts/api-server/backend/app/services/doctors.py:40 (owned_clauses); +25 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_inventory.py:3,32,34,38 (<module>); artifacts/api-server/backend/app/services/directory_rotation.py:114 (_lock); artifacts/api-server/backend/app/services/directory_staging.py:102 (_indexes); artifacts/api-server/backend/app/services/directory_staging.py:41 (_lock); artifacts/api-server/backend/app/services/directory_staging.py:74 (_operator); scripts/seed-master-data.py:67 (<module>); +3 additional function groups in Evidence |
| Outgoing relationships | public.headquarter_areas: FOREIGN KEY ("areaId") REFERENCES headquarter_areas(id); public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.headquarters: FOREIGN KEY ("hqId") REFERENCES headquarters(id); public.mr_directory: FOREIGN KEY ("mrId") REFERENCES mr_directory(id); public.users: FOREIGN KEY (updated_by) REFERENCES users(id); public.zones: FOREIGN KEY ("zoneId") REFERENCES zones(id); public.users: FOREIGN KEY (deleted_by) REFERENCES users(id) |
| Incoming dependencies | public.doctor_assignment_events (doctor_assignment_events_doctor_id_fkey); public.free_kit_use (free_kit_use_doctor_id_fkey); public.immunotherapy_orders (immunotherapy_orders_doctor_id_fkey); public.kits_orders (kits_orders_doctor_id_fkey); public.lupin_orders (lupin_orders_doctor_id_fkey); public.opening_balances (opening_balances_doctorId_fkey); public.patient_directory (patient_directory_doctorId_fkey); public.spt_orders (spt_orders_doctor_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | directory_crypto_write_guard -> directory_crypto_write_guard [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution; Keyed equality indexes disclose matching/frequency |
| Model evidence | artifacts/api-server/backend/app/db/doctor_models.py:11 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0019_doctor_directory.py:12 |
| Creation revision | 0019_doctor_directory |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.domain_policies`

| Field | Finding |
| --- | --- |
| Purpose | Versioned portal admission/hostname policy used to resolve and restrict portal access. |
| Owning feature | Portal hostname admission |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/api/v1/role_urls.py:216,249 (domain_action); artifacts/api-server/backend/app/api/v1/role_urls.py:101,109,121 (mutate); artifacts/api-server/backend/app/api/v1/role_urls.py:173,179 (primary); artifacts/api-server/backend/app/api/v1/role_urls.py:50,62 (resolve); artifacts/api-server/backend/app/services/domain_policy.py:15 (admitted); artifacts/api-server/backend/app/services/immunotherapy_placement_notification.py:51 (order_url) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/api/v1/role_urls.py:221 (domain_action); artifacts/api-server/backend/app/api/v1/role_urls.py:187 (primary) |
| Runtime source evidence | artifacts/api-server/backend/app/api/v1/role_urls.py:216,221,249 (domain_action); artifacts/api-server/backend/app/api/v1/role_urls.py:78 (listing); artifacts/api-server/backend/app/api/v1/role_urls.py:101,109,121 (mutate); artifacts/api-server/backend/app/api/v1/role_urls.py:173,179,187 (primary); artifacts/api-server/backend/app/api/v1/role_urls.py:50,62 (resolve); artifacts/api-server/backend/app/services/domain_policy.py:15 (admitted); +1 additional function groups in Evidence |
| Background and operator consumers | No direct scheduled/operator reference found; shared backup/restore and migration tooling may still depend on it. |
| Outgoing relationships | public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.users: FOREIGN KEY (updated_by) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/domain_models.py:12 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0037_domain_admission.py:12 |
| Creation revision | 0037_domain_admission |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.download_grants`

| Field | Finding |
| --- | --- |
| Purpose | Short-lived, hashed redemption grants for private files, bound to a user and identity version. |
| Owning feature | Private files and download authorization |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/files.py:360 (redeem_grant) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/files.py:337 (issue_url) |
| Runtime source evidence | artifacts/api-server/backend/app/services/files.py:337 (issue_url); artifacts/api-server/backend/app/services/files.py:360 (redeem_grant) |
| Background and operator consumers | No direct scheduled/operator reference found; shared backup/restore and migration tooling may still depend on it. |
| Outgoing relationships | public.files: FOREIGN KEY (file_id) REFERENCES files(id); public.users: FOREIGN KEY (user_id) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Authentication/security identifiers or credential digests; never export row values; Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/file_models.py:62 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0004_private_files.py:54 |
| Creation revision | 0004_private_files |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.download_logs`

| Field | Finding |
| --- | --- |
| Purpose | Append-only metadata evidence of download initiation or capability issuance; does not prove successful delivery or contain file contents. |
| Owning feature | Download initiation reporting |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | downloads.listing reads initiation metadata for protected reporting. |
| Write consumers | downloads.record appends deduplicated initiation evidence; no successful-disk-delivery claim. |
| Runtime source evidence | artifacts/api-server/backend/app/repositories/downloads.py:33,35,37,39,41,45,46,47,48,49,50 (listing); artifacts/api-server/backend/app/services/downloads.py:139,140,147,148,152 (record) |
| Background and operator consumers | scripts/profile_download_search.py:38,39,40,42,43,44,49,51 (baseline); scripts/profile_download_search.py:157,193,194 (main); scripts/profile_download_search.py:90,101 (seed) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id); public.auth_sessions: FOREIGN KEY (session_id) REFERENCES auth_sessions(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | resource/source/purpose identifiers include logical correlations not fully represented by FKs |
| Triggers | download_append_only -> evexia_download_append_only [enabled=O] |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/download_models.py:11 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0013_download_logs.py:12 |
| Creation revision | 0013_download_logs |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.email_attempts`

| Field | Finding |
| --- | --- |
| Purpose | Transactional recovery/invitation/test email attempt states, failure categories and encrypted recipient evidence; SMTP acceptance is not inbox delivery. |
| Owning feature | Transactional email delivery |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/email_delivery.py:71 (dispatch); artifacts/api-server/backend/app/services/email_delivery.py:43 (outcome); artifacts/api-server/backend/app/services/email_delivery.py:57 (preparation_interrupted); artifacts/api-server/backend/app/services/email_delivery.py:153,155 (report); artifacts/api-server/backend/app/services/email_template_tests.py:38 (send_test); artifacts/api-server/backend/app/services/invitations.py:38,56 (invite) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/email_delivery.py:30 (record) |
| Runtime source evidence | artifacts/api-server/backend/app/services/email_delivery.py:71 (dispatch); artifacts/api-server/backend/app/services/email_delivery.py:43 (outcome); artifacts/api-server/backend/app/services/email_delivery.py:57 (preparation_interrupted); artifacts/api-server/backend/app/services/email_delivery.py:30 (record); artifacts/api-server/backend/app/services/email_delivery.py:140,141,142,144,145,146,150,153,155,156 (report); artifacts/api-server/backend/app/services/email_template_tests.py:38 (send_test); +1 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/fresh_install.py:328 (migration_owned_tables) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id); public.users: FOREIGN KEY (user_id) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution; Keyed equality indexes disclose matching/frequency |
| Model evidence | artifacts/api-server/backend/app/db/email_delivery_models.py:10 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0053_email_invitations.py:72 |
| Creation revision | 0053_email_invitations |
| Alembic model aggregator | Not registered by aggregator; loaded separately |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.email_templates`

| Field | Finding |
| --- | --- |
| Purpose | Shared versioned transactional email templates and assignment metadata for recovery, invitation and explicit testing. |
| Owning feature | Transactional email templates |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/email_template_tests.py:20 (send_test); artifacts/api-server/backend/app/services/email_templates.py:61,79,81 (operation); artifacts/api-server/backend/app/services/email_templates.py:36 (resolve_event); artifacts/api-server/backend/app/services/email_templates.py:45 (resolve_recovery); artifacts/api-server/backend/app/services/order_notifications.py:98 (emit) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/email_templates.py:83 (operation) |
| Runtime source evidence | artifacts/api-server/backend/app/services/email_template_tests.py:20 (send_test); artifacts/api-server/backend/app/services/email_templates.py:61,79,81,83,101 (operation); artifacts/api-server/backend/app/services/email_templates.py:36 (resolve_event); artifacts/api-server/backend/app/services/email_templates.py:45,46 (resolve_recovery); artifacts/api-server/backend/app/services/order_notifications.py:98 (emit) |
| Background and operator consumers | artifacts/api-server/backend/app/fresh_install.py:322,338,350 (migration_owned_tables); artifacts/api-server/backend/app/services/order_notification_worker.py:81 (process_one); scripts/activate-development-0044.py:23 (<module>); scripts/activate-development-0044.py:103,118,124,125,126 (postconditions) |
| Outgoing relationships | public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.users: FOREIGN KEY (updated_by) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | protect_email_identity_update -> protect_recovery_email_template [enabled=O]; protect_recovery_email_delete -> protect_recovery_email_template [enabled=O]; protect_recovery_email_truncate -> protect_recovery_email_template [enabled=O] |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/email_template_models.py:22 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0043_email_templates.py:33 |
| Creation revision | 0043_email_templates |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.files`

| Field | Finding |
| --- | --- |
| Purpose | Private file metadata, owner links, logical storage keys, scan state and encrypted order filenames; binary files live outside PostgreSQL. |
| Owning feature | Private files and download authorization |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/file_policy.py:100 (authorize); artifacts/api-server/backend/app/services/file_policy.py:30 (staff_order_file); artifacts/api-server/backend/app/services/files.py:164,178 (complete_upload); artifacts/api-server/backend/app/services/files.py:257 (delete_file); artifacts/api-server/backend/app/services/files.py:44,50 (get_record); artifacts/api-server/backend/app/services/files.py:126 (interrupted); +6 additional function groups in Evidence |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/files.py:104 (reserve) |
| Runtime source evidence | artifacts/api-server/backend/app/services/export_presentation.py:74 (normalized_import_dates); artifacts/api-server/backend/app/services/file_policy.py:100,142 (authorize); artifacts/api-server/backend/app/services/file_policy.py:30 (staff_order_file); artifacts/api-server/backend/app/services/files.py:164,178 (complete_upload); artifacts/api-server/backend/app/services/files.py:257 (delete_file); artifacts/api-server/backend/app/services/files.py:44,50 (get_record); +9 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/main.py:486 (openapi); artifacts/api-server/backend/app/main.py:168,169,196 (request_context); artifacts/api-server/backend/app/services/directory_rotation.py:251 (_lock); artifacts/api-server/backend/app/services/directory_rotation.py:534,536,537,561 (_order_payloads); artifacts/api-server/backend/app/services/organization_retirement.py:1 (<module>); scripts/export-api-contract.py:72,73,74,75,76,77,78,79 (<module>); +4 additional function groups in Evidence |
| Outgoing relationships | public.users: FOREIGN KEY (kits_owner_id) REFERENCES users(id); public.users: FOREIGN KEY (lupin_owner_id) REFERENCES users(id); public.mr_profiles: FOREIGN KEY (mr_id) REFERENCES mr_profiles(id); public.patients: FOREIGN KEY (patient_id) REFERENCES patients(id); public.files: FOREIGN KEY (replaces_id) REFERENCES files(id); public.users: FOREIGN KEY (uploader_id) REFERENCES users(id) |
| Incoming dependencies | public.download_grants (download_grants_file_id_fkey); public.files (files_replaces_id_fkey); public.immunotherapy_attachments (immunotherapy_attachments_file_id_fkey); public.kits_attachments (kits_attachments_file_id_fkey); public.lupin_attachments (lupin_attachments_file_id_fkey); public.order_draft_attachments (order_draft_attachments_file_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | trg_imm_file_guard -> evexia_imm_file_guard [enabled=O]; trg_kits_file_guard -> evexia_kits_file_guard [enabled=O]; trg_lupin_file_guard -> evexia_lupin_file_guard [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Patient/clinical association metadata; Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/file_models.py:13 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0004_private_files.py:13 |
| Creation revision | 0004_private_files |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.free_kit_policy`

| Field | Finding |
| --- | --- |
| Purpose | Versioned protected free-KIT eligibility policy and independent MR/Doctor count-period limits. |
| Owning feature | Free KIT eligibility and retained quota |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/free_kits.py:64 (policy); artifacts/api-server/backend/app/services/free_kits.py:51 (ready); artifacts/api-server/backend/app/services/free_kits.py:84 (work) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/free_kits.py:93 (work) |
| Runtime source evidence | artifacts/api-server/backend/app/services/free_kits.py:64 (policy); artifacts/api-server/backend/app/services/free_kits.py:51 (ready); artifacts/api-server/backend/app/services/free_kits.py:84,93 (work) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:120 (_lock) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id) |
| Incoming dependencies | public.free_kit_use (free_kit_use_policy_version_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | free_kit_policy_actor -> guard_credit_actor [enabled=O]; free_kit_policy_immutable -> inventory_immutable [enabled=O]; free_kit_policy_no_truncate -> inventory_immutable [enabled=O] |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/free_kit_models.py:11 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0114_free_kit_limits.py:16 |
| Creation revision | 0114_free_kit_limits |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.free_kit_use`

| Field | Finding |
| --- | --- |
| Purpose | Permanent saved free-KIT classification and MR/Doctor period-consumption evidence; not a payment or refundable quota. |
| Owning feature | Free KIT eligibility and retained quota |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/doctor_overview.py:85 (summaries); artifacts/api-server/backend/app/services/free_kits.py:17 (chargeable_clause); artifacts/api-server/backend/app/services/free_kits.py:149 (eligibility); artifacts/api-server/backend/app/services/free_kits.py:52 (ready) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/free_kits.py:191 (write) |
| Runtime source evidence | artifacts/api-server/backend/app/services/doctor_overview.py:85 (summaries); artifacts/api-server/backend/app/services/free_kits.py:17 (chargeable_clause); artifacts/api-server/backend/app/services/free_kits.py:149 (eligibility); artifacts/api-server/backend/app/services/free_kits.py:52 (ready); artifacts/api-server/backend/app/services/free_kits.py:121,122 (usage); artifacts/api-server/backend/app/services/free_kits.py:191 (write) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:120 (_lock) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id); public.doctor_directory: FOREIGN KEY (doctor_id) REFERENCES doctor_directory(id); public.mr_directory: FOREIGN KEY (mr_id) REFERENCES mr_directory(id); public.kits_orders: FOREIGN KEY (order_id) REFERENCES kits_orders(id); public.free_kit_policy: FOREIGN KEY (policy_version) REFERENCES free_kit_policy(version) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | free_kit_use_actor -> guard_credit_actor [enabled=O]; free_kit_use_immutable -> inventory_immutable [enabled=O]; free_kit_use_no_truncate -> inventory_immutable [enabled=O] |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/free_kit_models.py:28 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0114_free_kit_limits.py:29 |
| Creation revision | 0114_free_kit_limits |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.gst_policy_revisions`

| Field | Finding |
| --- | --- |
| Purpose | Append-only effective-date GST policy revisions, encrypted evidence and attribution for new Kits pricing. |
| Owning feature | Applicable GST policy |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | History/current-revision readers and related business consumers: Business query/lookup evidence: artifacts/api-server/backend/app/services/gst_settings.py:81 (history); artifacts/api-server/backend/app/services/gst_settings.py:25,27 (ready); artifacts/api-server/backend/app/services/gst_settings.py:38 (state); artifacts/api-server/backend/app/services/gst_settings.py:101 (transaction) |
| Write consumers | Owning feature appends attributed revisions/events during authorized saves; original evidence is retained. |
| Runtime source evidence | artifacts/api-server/backend/app/services/gst_settings.py:81,83,84 (history); artifacts/api-server/backend/app/services/gst_settings.py:25,27 (ready); artifacts/api-server/backend/app/services/gst_settings.py:38 (state); artifacts/api-server/backend/app/services/gst_settings.py:101,126 (transaction) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:158 (_lock) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | gst_policy_immutable -> inventory_immutable [enabled=O]; gst_policy_no_truncate -> inventory_immutable [enabled=O] |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/gst_settings_models.py:31 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0100_applicable_gst.py:12 |
| Creation revision | 0100_applicable_gst |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.gst_settings`

| Field | Finding |
| --- | --- |
| Purpose | Legacy/current singleton GST configuration retained as effective-date policy provenance; never reprices saved invoices automatically. |
| Owning feature | Applicable GST policy |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | gst_settings.state reads the old singleton as retained opening-policy provenance. |
| Write consumers | No current normal writer located; the historical GST migration initializes this singleton. New effective-date changes append gst_policy_revisions instead. |
| Runtime source evidence | artifacts/api-server/backend/app/services/gst_settings.py:41 (state) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:199 (_lock) |
| Outgoing relationships | No outgoing FK declared. |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Business/technical metadata; identifiers and history may still be sensitive |
| Model evidence | artifacts/api-server/backend/app/db/gst_settings_models.py:13 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0088_gst_settings.py:11 |
| Creation revision | 0088_gst_settings |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.headquarter_areas`

| Field | Finding |
| --- | --- |
| Purpose | Ordered, retained area identities and codes under one headquarter; used by explicit MR and Doctor territory assignments. |
| Owning feature | Headquarter and Area Master |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/doctor_mapping.py:43 (area_snapshot); artifacts/api-server/backend/app/services/doctor_mapping.py:117 (change_area); artifacts/api-server/backend/app/services/doctor_mapping.py:55 (validate_area); artifacts/api-server/backend/app/services/doctors.py:91 (projection); artifacts/api-server/backend/app/services/headquarters.py:46 (projection); artifacts/api-server/backend/app/services/headquarters.py:139 (save_areas); +1 additional function groups in Evidence |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/headquarters.py:152 (save_areas) |
| Runtime source evidence | artifacts/api-server/backend/app/services/doctor_mapping.py:43 (area_snapshot); artifacts/api-server/backend/app/services/doctor_mapping.py:117 (change_area); artifacts/api-server/backend/app/services/doctor_mapping.py:55 (validate_area); artifacts/api-server/backend/app/services/doctor_mapping.py:199,211,212 (work); artifacts/api-server/backend/app/services/doctors.py:91 (projection); artifacts/api-server/backend/app/services/headquarters.py:46,47,48 (projection); +8 additional function groups in Evidence |
| Background and operator consumers | No direct scheduled/operator reference found; shared backup/restore and migration tooling may still depend on it. |
| Outgoing relationships | public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.users: FOREIGN KEY (deleted_by) REFERENCES users(id); public.headquarters: FOREIGN KEY (headquarter_id) REFERENCES headquarters(id); public.users: FOREIGN KEY (updated_by) REFERENCES users(id) |
| Incoming dependencies | public.doctor_directory (doctor_directory_areaId_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/headquarter_models.py:38 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0051_headquarter_areas.py:15 |
| Creation revision | 0051_headquarter_areas |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.headquarters`

| Field | Finding |
| --- | --- |
| Purpose | Shared headquarter names, state labels, optional zone assignment and area-number allocation state; not organizational tenants. |
| Owning feature | Headquarter and Area Master |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/doctor_mapping.py:46 (area_snapshot); artifacts/api-server/backend/app/services/doctor_mapping.py:118 (change_area); artifacts/api-server/backend/app/services/doctor_mapping.py:56 (validate_area); artifacts/api-server/backend/app/services/doctor_mapping.py:212,226 (work); artifacts/api-server/backend/app/services/doctors.py:90,97 (projection); artifacts/api-server/backend/app/services/doctors.py:275 (work); +8 additional function groups in Evidence |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/headquarters.py:196 (insert) |
| Runtime source evidence | artifacts/api-server/backend/app/services/doctor_mapping.py:46 (area_snapshot); artifacts/api-server/backend/app/services/doctor_mapping.py:118 (change_area); artifacts/api-server/backend/app/services/doctor_mapping.py:56 (validate_area); artifacts/api-server/backend/app/services/doctor_mapping.py:179,180,199,212,213,226 (work); artifacts/api-server/backend/app/services/doctors.py:90,97 (projection); artifacts/api-server/backend/app/services/doctors.py:176,177,275 (work); +18 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/main.py:275 (validation_error); artifacts/api-server/backend/app/services/reference_privacy_migration.py:73 (backfill); artifacts/api-server/backend/app/services/reference_privacy_migration.py:19 (prepare); scripts/master_demo_data.py:21 (catalogue); scripts/seed-master-data.py:64 (<module>); scripts/seed-master-data.py:314,344 (main); +1 additional function groups in Evidence |
| Outgoing relationships | public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.users: FOREIGN KEY (deleted_by) REFERENCES users(id); public.users: FOREIGN KEY (updated_by) REFERENCES users(id); public.zones: FOREIGN KEY (zone_id) REFERENCES zones(id) |
| Incoming dependencies | public.doctor_directory (doctor_directory_hqId_fkey); public.headquarter_areas (headquarter_areas_headquarter_id_fkey); public.mr_directory (mr_directory_hq_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/headquarter_models.py:11 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0017_headquarters.py:12 |
| Creation revision | 0017_headquarters |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.hsn_changes`

| Field | Finding |
| --- | --- |
| Purpose | Retained HSN code/GST/status before-and-after change history and actor attribution. |
| Owning feature | HSN Master |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | History/current-revision readers and related business consumers: Business query/lookup evidence: artifacts/api-server/backend/app/services/hsn.py:98 (work) |
| Write consumers | Owning feature appends attributed revisions/events during authorized saves; original evidence is retained. |
| Runtime source evidence | artifacts/api-server/backend/app/services/hsn.py:98 (work) |
| Background and operator consumers | No direct scheduled/operator reference found; shared backup/restore and migration tooling may still depend on it. |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id); public.hsn_mappings: FOREIGN KEY (mapping_id) REFERENCES hsn_mappings(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/hsn_models.py:29 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0096_hsn_master.py:28 |
| Creation revision | 0096_hsn_master |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.hsn_mappings`

| Field | Finding |
| --- | --- |
| Purpose | Versioned HSN catalogue with one code per normalized GST rate; not a tax ledger. |
| Owning feature | HSN Master |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/allergen_transfer.py:218 (resolve); artifacts/api-server/backend/app/services/allergens.py:179 (validate_hsn); artifacts/api-server/backend/app/services/hsn.py:82 (work) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/hsn.py:94 (work) |
| Runtime source evidence | artifacts/api-server/backend/app/services/allergen_transfer.py:218,219,220 (resolve); artifacts/api-server/backend/app/services/allergens.py:179 (validate_hsn); artifacts/api-server/backend/app/services/hsn.py:46,47,49,51,54,62,64,68,69,82,94 (work) |
| Background and operator consumers | No direct scheduled/operator reference found; shared backup/restore and migration tooling may still depend on it. |
| Outgoing relationships | public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.users: FOREIGN KEY (updated_by) REFERENCES users(id) |
| Incoming dependencies | public.hsn_changes (hsn_changes_mapping_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/hsn_models.py:12 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0096_hsn_master.py:12 |
| Creation revision | 0096_hsn_master |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.immunotherapy_attachments`

| Field | Finding |
| --- | --- |
| Purpose | Order-to-private-file association for verified Immunotherapy prescription/attachment access. |
| Owning feature | Immunotherapy orders |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Owning feature resolves linked members/files and enforces saved membership/ownership. Business query/lookup evidence: artifacts/api-server/backend/app/services/file_policy.py:137,147 (authorize); artifacts/api-server/backend/app/services/file_policy.py:26 (staff_order_file); artifacts/api-server/backend/app/services/files.py:62 (get_record); artifacts/api-server/backend/app/services/immunotherapy.py:371,376 (apply); artifacts/api-server/backend/app/services/order_drafts.py:161 (references_and_files) |
| Write consumers | Owning feature creates/replaces the association rows during authorized parent saves; retained recipe membership is revision-specific. |
| Runtime source evidence | artifacts/api-server/backend/app/services/file_policy.py:137,147 (authorize); artifacts/api-server/backend/app/services/file_policy.py:26 (staff_order_file); artifacts/api-server/backend/app/services/files.py:62 (get_record); artifacts/api-server/backend/app/services/immunotherapy.py:371,376 (apply); artifacts/api-server/backend/app/services/order_drafts.py:161 (references_and_files) |
| Background and operator consumers | No direct scheduled/operator reference found; shared backup/restore and migration tooling may still depend on it. |
| Outgoing relationships | public.files: FOREIGN KEY (file_id) REFERENCES files(id); public.immunotherapy_orders: FOREIGN KEY (order_id) REFERENCES immunotherapy_orders(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Business/technical metadata; identifiers and history may still be sensitive |
| Model evidence | artifacts/api-server/backend/app/db/immunotherapy_models.py:54 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0061_immunotherapy_orders.py:41 |
| Creation revision | 0061_immunotherapy_orders |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.immunotherapy_batch_counters`

| Field | Finding |
| --- | --- |
| Purpose | Month-scoped ordinal allocator for immutable Immunotherapy order batch labels; independent of order and bottle numbering. |
| Owning feature | Immunotherapy orders |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | immunotherapy_batches.issue locks the saved month counter. |
| Write consumers | immunotherapy_batches.issue inserts/increments the month counter atomically at final order placement; drafts allocate nothing. |
| Runtime source evidence | artifacts/api-server/backend/app/services/immunotherapy_batches.py:15 (issue) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:223 (_lock) |
| Outgoing relationships | No outgoing FK declared. |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Business/technical metadata; identifiers and history may still be sensitive |
| Model evidence | artifacts/api-server/backend/app/db/immunotherapy_models.py:12 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0083_immunotherapy_batches.py:11 |
| Creation revision | 0083_immunotherapy_batches |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.immunotherapy_dilution_material`

| Field | Finding |
| --- | --- |
| Purpose | Explicit binding of the special Dilution material to an allergen catalogue identity, including request identity and creator evidence. |
| Owning feature | Allergen catalogue and Dilution binding |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/allergens.py:61 (projection); artifacts/api-server/backend/app/services/allergens.py:223,277 (work); artifacts/api-server/backend/app/services/combination_pricing.py:124,146 (all_category_scope); artifacts/api-server/backend/app/services/combination_pricing.py:57 (eligible); artifacts/api-server/backend/app/services/combination_pricing.py:106 (scope); artifacts/api-server/backend/app/services/immunotherapy_material_pricing.py:30 (dilution_id); +1 additional function groups in Evidence |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/allergens.py:238 (work) |
| Runtime source evidence | artifacts/api-server/backend/app/services/allergens.py:61 (projection); artifacts/api-server/backend/app/services/allergens.py:223,238,277 (work); artifacts/api-server/backend/app/services/combination_pricing.py:124,146 (all_category_scope); artifacts/api-server/backend/app/services/combination_pricing.py:57 (eligible); artifacts/api-server/backend/app/services/combination_pricing.py:87,106 (scope); artifacts/api-server/backend/app/services/immunotherapy_material_pricing.py:30 (dilution_id); +1 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:190 (_lock) |
| Outgoing relationships | public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.allergen_products: FOREIGN KEY (product_id) REFERENCES allergen_products(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/allergen_models.py:56 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0089_it_material_pricing.py:11 |
| Creation revision | 0089_it_material_pricing |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.immunotherapy_extract_settings`

| Field | Finding |
| --- | --- |
| Purpose | Encrypted category-specific clinical extract/dilution quantity configuration; not tariff MRP or evidence of treatment administration. |
| Owning feature | Immunotherapy extract/dilution Settings |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/immunotherapy_extract.py:39 (configuration); artifacts/api-server/backend/app/services/immunotherapy_extract.py:25 (require_schema); artifacts/api-server/backend/app/services/immunotherapy_extract.py:122 (work) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/immunotherapy_extract.py:124 (work) |
| Runtime source evidence | artifacts/api-server/backend/app/services/immunotherapy_extract.py:39 (configuration); artifacts/api-server/backend/app/services/immunotherapy_extract.py:25 (require_schema); artifacts/api-server/backend/app/services/immunotherapy_extract.py:122,124 (work) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:476 (_inventory); artifacts/api-server/backend/app/services/directory_rotation.py:206 (_lock); artifacts/api-server/backend/app/services/directory_rotation.py:511,512 (_order_payloads); artifacts/api-server/backend/app/services/directory_rotation.py:681 (batch); artifacts/api-server/backend/app/services/directory_rotation.py:764 (main); artifacts/api-server/backend/app/services/quantity_precision_transition.py:75,146 (prepare) |
| Outgoing relationships | public.product_categories: FOREIGN KEY (category_id) REFERENCES product_categories(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose) |
| Model evidence | artifacts/api-server/backend/app/db/immunotherapy_extract_models.py:9 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0086_immunotherapy_extract.py:11 |
| Creation revision | 0086_immunotherapy_extract |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.immunotherapy_items`

| Field | Finding |
| --- | --- |
| Purpose | Ordered materialized child-allergen projection of an Immunotherapy order; synchronized on save for linked item identity, not a second clinical record. |
| Owning feature | Immunotherapy orders |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. Write-maintained child projection; no independent business SELECT consumer was found. |
| Read consumers | Save-time replacement predicate reads order_id; no standalone list/report reader found. |
| Write consumers | immunotherapy.apply deletes the old child projection and inserts the current children on successful save. |
| Runtime source evidence | artifacts/api-server/backend/app/services/immunotherapy.py:370,374 (apply) |
| Background and operator consumers | No direct scheduled/operator reference found; shared backup/restore and migration tooling may still depend on it. |
| Outgoing relationships | public.allergen_products: FOREIGN KEY (allergen_id) REFERENCES allergen_products(id); public.immunotherapy_orders: FOREIGN KEY (order_id) REFERENCES immunotherapy_orders(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Business/technical metadata; identifiers and history may still be sensitive |
| Model evidence | artifacts/api-server/backend/app/db/immunotherapy_models.py:47 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0061_immunotherapy_orders.py:37 |
| Creation revision | 0061_immunotherapy_orders |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.immunotherapy_orders`

| Field | Finding |
| --- | --- |
| Purpose | Versioned Immunotherapy parent orders, ownership, status and encrypted historical clinical/financial snapshots. |
| Owning feature | Immunotherapy orders |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/immunotherapy.py:102 (find); artifacts/api-server/backend/app/services/immunotherapy.py:452 (work) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/immunotherapy.py:357 (apply) |
| Runtime source evidence | artifacts/api-server/backend/app/services/doctor_orders.py:19 (<module>); artifacts/api-server/backend/app/services/doctor_overview.py:25 (<module>); artifacts/api-server/backend/app/services/file_policy.py:137 (authorize); artifacts/api-server/backend/app/services/immunotherapy.py:357 (apply); artifacts/api-server/backend/app/services/immunotherapy.py:102 (find); artifacts/api-server/backend/app/services/immunotherapy.py:452,453,480,483,485,487,489,519,523 (work) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:249 (_lock); artifacts/api-server/backend/app/services/directory_rotation.py:498,500 (_order_payloads); artifacts/api-server/backend/app/services/directory_rotation.py:681 (batch); artifacts/api-server/backend/app/services/directory_rotation.py:764 (main); artifacts/api-server/backend/app/services/quantity_precision_transition.py:75,147 (prepare) |
| Outgoing relationships | public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.doctor_directory: FOREIGN KEY (doctor_id) REFERENCES doctor_directory(id); public.mr_directory: FOREIGN KEY (mr_id) REFERENCES mr_directory(id); public.patient_directory: FOREIGN KEY (patient_id) REFERENCES patient_directory(id); public.users: FOREIGN KEY (updated_by) REFERENCES users(id) |
| Incoming dependencies | public.immunotherapy_attachments (immunotherapy_attachments_order_id_fkey); public.immunotherapy_items (immunotherapy_items_order_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Patient/clinical association metadata; Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/immunotherapy_models.py:23 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0061_immunotherapy_orders.py:21 |
| Creation revision | 0061_immunotherapy_orders |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.immunotherapy_requests`

| Field | Finding |
| --- | --- |
| Purpose | Actor-bound encrypted Immunotherapy save/reconciliation outcomes; retries must not create duplicate orders. |
| Owning feature | Immunotherapy orders |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Owning feature reconciles a saved actor/request key and returns the durable outcome. Business query/lookup evidence: artifacts/api-server/backend/app/services/immunotherapy.py:389 (idempotent) |
| Write consumers | Owning feature inserts encrypted terminal save/cancel outcomes atomically with mutations; see cited request service functions. |
| Runtime source evidence | artifacts/api-server/backend/app/services/immunotherapy.py:389,419,424 (idempotent) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:249 (_lock); artifacts/api-server/backend/app/services/directory_rotation.py:498,501 (_order_payloads); artifacts/api-server/backend/app/services/directory_rotation.py:681 (batch); artifacts/api-server/backend/app/services/directory_rotation.py:764 (main) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/immunotherapy_models.py:60 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0061_immunotherapy_orders.py:45 |
| Creation revision | 0061_immunotherapy_orders |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.in_house_postings`

| Field | Finding |
| --- | --- |
| Purpose | Append-only reserve location deltas and before/after balances, including approved conversion and expiry-disposal provenance. |
| Owning feature | In-house concentrate reserve |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/reserve_movements.py:26 (balances) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/inventory_expiry.py:242 (work); artifacts/api-server/backend/app/services/reserve_movements.py:134,137 (commit_line) |
| Runtime source evidence | artifacts/api-server/backend/app/services/inventory_expiry.py:242 (work); artifacts/api-server/backend/app/services/reserve_movements.py:26,28,29 (balances); artifacts/api-server/backend/app/services/reserve_movements.py:134,137 (commit_line) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:217 (_lock); artifacts/api-server/backend/app/services/quantity_precision_transition.py:73,269 (prepare) |
| Outgoing relationships | public.inventory_expiry_disposals: FOREIGN KEY (disposal_id) REFERENCES inventory_expiry_disposals(id); public.storage_locations: FOREIGN KEY (location_id) REFERENCES storage_locations(id); public.inventory_movements: FOREIGN KEY (movement_id) REFERENCES inventory_movements(id); public.in_house_stock: FOREIGN KEY (reserve_id) REFERENCES in_house_stock(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | in_house_postings_immutable -> inventory_immutable [enabled=O]; in_house_postings_no_truncate -> inventory_immutable [enabled=O]; quantity_hundredths -> guard_quantity_hundredths [enabled=O] |
| Sensitive categories | Business/technical metadata; identifiers and history may still be sensitive |
| Model evidence | artifacts/api-server/backend/app/db/in_house_stock_models.py:31 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0078_reserve_movements.py:11 |
| Creation revision | 0078_reserve_movements |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.in_house_stock`

| Field | Finding |
| --- | --- |
| Purpose | Protected concentrate reserve source events and encrypted manufacturing/location evidence, separate from ordinary usable inventory. |
| Owning feature | In-house concentrate reserve |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/in_house_stock.py:161 (work); artifacts/api-server/backend/app/services/inventory_expiry.py:66 (batch); artifacts/api-server/backend/app/services/reserve_movements.py:131 (commit_line); artifacts/api-server/backend/app/services/reserve_movements.py:101 (review_line) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/in_house_stock.py:104 (work) |
| Runtime source evidence | artifacts/api-server/backend/app/services/in_house_stock.py:104,138,161 (work); artifacts/api-server/backend/app/services/inventory_expiry.py:66 (batch); artifacts/api-server/backend/app/services/inventory_expiry.py:111 (current_rows); artifacts/api-server/backend/app/services/reserve_movements.py:56 (choices); artifacts/api-server/backend/app/services/reserve_movements.py:131 (commit_line); artifacts/api-server/backend/app/services/reserve_movements.py:101 (review_line) |
| Background and operator consumers | artifacts/api-server/backend/app/services/expiry_worker.py:35 (scan); artifacts/api-server/backend/app/services/quantity_precision_transition.py:73,98 (prepare) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id); public.audit_events: FOREIGN KEY (event_id) REFERENCES audit_events(id) |
| Incoming dependencies | public.in_house_postings (in_house_postings_reserve_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | in_house_reserve_immutable -> guard_in_house_reserve [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/in_house_stock_models.py:11 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0076_in_house_stock.py:13 |
| Creation revision | 0076_in_house_stock |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.in_house_stock_requests`

| Field | Finding |
| --- | --- |
| Purpose | Actor-bound retry/cancellation outcomes for reserve creation and approved reserve movements. |
| Owning feature | In-house concentrate reserve |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Owning feature reconciles a saved actor/request key and returns the durable outcome. Business query/lookup evidence: artifacts/api-server/backend/app/services/in_house_stock.py:89,120 (work) |
| Write consumers | Owning feature inserts encrypted terminal save/cancel outcomes atomically with mutations; see cited request service functions. |
| Runtime source evidence | artifacts/api-server/backend/app/services/in_house_stock.py:89,111,120,124 (work) |
| Background and operator consumers | No direct scheduled/operator reference found; shared backup/restore and migration tooling may still depend on it. |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | in_house_request_immutable -> guard_in_house_reserve [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/in_house_stock_models.py:21 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0076_in_house_stock.py:21 |
| Creation revision | 0076_in_house_stock |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.inventory_adjustment_requests`

| Field | Finding |
| --- | --- |
| Purpose | Durable retry/cancellation outcomes for manual stock adjustments. |
| Owning feature | Physical stock ledger and movements |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Owning feature reconciles a saved actor/request key and returns the durable outcome. Business query/lookup evidence: artifacts/api-server/backend/app/services/inventory_adjustments.py:94,141 (work) |
| Write consumers | Owning feature inserts encrypted terminal save/cancel outcomes atomically with mutations; see cited request service functions. |
| Runtime source evidence | artifacts/api-server/backend/app/services/inventory_adjustments.py:94,133,141,145 (work) |
| Background and operator consumers | No direct scheduled/operator reference found; shared backup/restore and migration tooling may still depend on it. |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | inventory_adjustment_requests_immutable -> inventory_immutable [enabled=O]; inventory_adjustment_requests_no_truncate -> inventory_immutable [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/inventory_models.py:107 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0067_inventory_adjustments.py:42 |
| Creation revision | 0067_inventory_adjustments |
| Alembic model aggregator | Not registered by aggregator; loaded separately |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.inventory_adjustments`

| Field | Finding |
| --- | --- |
| Purpose | Protected manual stock adjustment source events, reason and encrypted evidence; never impersonates procurement or opening stock. |
| Owning feature | Physical stock ledger and movements |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/inventory_adjustments.py:58 (review); artifacts/api-server/backend/app/services/inventory_adjustments.py:154 (work); artifacts/api-server/backend/app/services/inventory_ledger.py:198 (work) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/inventory_adjustments.py:112 (work) |
| Runtime source evidence | artifacts/api-server/backend/app/services/inventory_adjustments.py:58 (review); artifacts/api-server/backend/app/services/inventory_adjustments.py:112,154 (work); artifacts/api-server/backend/app/services/inventory_ledger.py:198 (work) |
| Background and operator consumers | artifacts/api-server/backend/app/services/quantity_precision_transition.py:73,105 (prepare) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id); public.inventory_adjustments: FOREIGN KEY (correction_of) REFERENCES inventory_adjustments(id); public.audit_events: FOREIGN KEY (event_id) REFERENCES audit_events(id); public.storage_locations: FOREIGN KEY (location_id) REFERENCES storage_locations(id); public.allergen_products: FOREIGN KEY (product_id) REFERENCES allergen_products(id) |
| Incoming dependencies | public.inventory_adjustments (inventory_adjustments_correction_of_fkey); public.inventory_lots (inventory_lots_adjustment_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | inventory_adjustments_no_truncate -> inventory_immutable [enabled=O]; quantity_hundredths -> guard_quantity_hundredths [enabled=O]; trg_inventory_adjustment_guard -> evexia_adjustment_guard [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/inventory_models.py:89 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0067_inventory_adjustments.py:11 |
| Creation revision | 0067_inventory_adjustments |
| Alembic model aggregator | Not registered by aggregator; loaded separately |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.inventory_balances`

| Field | Finding |
| --- | --- |
| Purpose | Current per-lot/per-location quantities updated atomically with stock postings; not an independent source of historical balances. |
| Owning feature | Physical stock ledger and movements |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/immunotherapy_consumption.py:50 (consume); artifacts/api-server/backend/app/services/inventory.py:147 (balance_at) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/inventory.py:159 (post) |
| Runtime source evidence | artifacts/api-server/backend/app/services/immunotherapy_consumption.py:50,51,52,54 (consume); artifacts/api-server/backend/app/services/inventory.py:147 (balance_at); artifacts/api-server/backend/app/services/inventory.py:159 (post); artifacts/api-server/backend/app/services/inventory.py:343 (receipt_evidence); artifacts/api-server/backend/app/services/inventory.py:114,115 (selected_allergen_advice); artifacts/api-server/backend/app/services/inventory.py:374,547 (work); +1 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/services/quantity_precision_transition.py:362 (apply); artifacts/api-server/backend/app/services/quantity_precision_transition.py:72,82 (prepare) |
| Outgoing relationships | public.storage_locations: FOREIGN KEY (location_id) REFERENCES storage_locations(id); public.inventory_lots: FOREIGN KEY (lot_id) REFERENCES inventory_lots(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Business/technical metadata; identifiers and history may still be sensitive |
| Model evidence | artifacts/api-server/backend/app/db/inventory_models.py:31 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0046_live_inventory.py:23 |
| Creation revision | 0046_live_inventory |
| Alembic model aggregator | Not registered by aggregator; loaded separately |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.inventory_batch_costs`

| Field | Finding |
| --- | --- |
| Purpose | Encrypted actual acquisition/manufacturing cost facts for batch-expiry valuation; never inferred from selling prices. |
| Owning feature | Allergen expiry and disposal |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/inventory_expiry.py:31 (cost) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/inventory_expiry.py:56 (record_cost) |
| Runtime source evidence | artifacts/api-server/backend/app/services/inventory_expiry.py:31 (cost); artifacts/api-server/backend/app/services/inventory_expiry.py:56 (record_cost); artifacts/api-server/backend/app/services/opening_stock_corrections.py:35 (eligible) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:217 (_lock); artifacts/api-server/backend/app/services/quantity_precision_transition.py:76,98 (prepare) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | immutable_expiry_evidence -> protect_expiry_evidence [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/expiry_models.py:10 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0084_allergen_expiry.py:11 |
| Creation revision | 0084_allergen_expiry |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.inventory_expiry_digests`

| Field | Finding |
| --- | --- |
| Purpose | Daily expiry-email claim, lease and terminal outcome evidence; consumed/uncertain messages must not automatically replay. |
| Owning feature | Allergen expiry and disposal |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | expiry_worker checks daily claims/leases; inventory_expiry exposes protected outcome information. |
| Write consumers | expiry_worker claims and finalizes daily digest outcomes, including interrupted/unknown sends; not an automatic resend queue. |
| Runtime source evidence | artifacts/api-server/backend/app/services/inventory_expiry.py:155 (work) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:217 (_lock); artifacts/api-server/backend/app/services/expiry_worker.py:60,61,62,66,71 (claim); artifacts/api-server/backend/app/services/expiry_worker.py:78 (finish); artifacts/api-server/backend/app/services/expiry_worker.py:147 (process_digest) |
| Outgoing relationships | No outgoing FK declared. |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Business/technical metadata; identifiers and history may still be sensitive |
| Model evidence | artifacts/api-server/backend/app/db/expiry_models.py:55 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0084_allergen_expiry.py:41 |
| Creation revision | 0084_allergen_expiry |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.inventory_expiry_disposals`

| Field | Finding |
| --- | --- |
| Purpose | Immutable reasoned expiry-disposal events with original loss/cost evidence and posting links. |
| Owning feature | Allergen expiry and disposal |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/inventory_ledger.py:229 (work) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/inventory_expiry.py:234 (work) |
| Runtime source evidence | artifacts/api-server/backend/app/services/inventory.py:222 (reconcile_receipt); artifacts/api-server/backend/app/services/inventory_expiry.py:150,234 (work); artifacts/api-server/backend/app/services/inventory_ledger.py:229 (work); artifacts/api-server/backend/app/services/opening_stock_corrections.py:34 (eligible) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:217 (_lock); artifacts/api-server/backend/app/services/quantity_precision_transition.py:76,106 (prepare) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id); public.audit_events: FOREIGN KEY (event_id) REFERENCES audit_events(id) |
| Incoming dependencies | public.in_house_postings (in_house_postings_disposal_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | immutable_expiry_evidence -> protect_expiry_evidence [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/expiry_models.py:22 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0084_allergen_expiry.py:20 |
| Creation revision | 0084_allergen_expiry |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.inventory_expiry_requests`

| Field | Finding |
| --- | --- |
| Purpose | Actor-bound expiry disposal/reconciliation request outcomes, preventing duplicate deductions. |
| Owning feature | Allergen expiry and disposal |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Owning feature reconciles a saved actor/request key and returns the durable outcome. Business query/lookup evidence: artifacts/api-server/backend/app/services/inventory_expiry.py:191 (retry); artifacts/api-server/backend/app/services/inventory_expiry.py:251 (work) |
| Write consumers | Owning feature inserts encrypted terminal save/cancel outcomes atomically with mutations; see cited request service functions. |
| Runtime source evidence | artifacts/api-server/backend/app/services/inventory_expiry.py:200 (remember); artifacts/api-server/backend/app/services/inventory_expiry.py:191 (retry); artifacts/api-server/backend/app/services/inventory_expiry.py:251,255 (work) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:217 (_lock) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/expiry_models.py:33 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0084_allergen_expiry.py:28 |
| Creation revision | 0084_allergen_expiry |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.inventory_expiry_scans`

| Field | Finding |
| --- | --- |
| Purpose | Bounded background expiry-scan cursor and timestamp per inventory source family. |
| Owning feature | Allergen expiry and disposal |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | expiry_worker scans a bounded source page from its saved cursor. |
| Write consumers | expiry_worker inserts/advances cursor checkpoints while detecting expired lots/reserves. |
| Runtime source evidence | No ordinary business source consumer; see background/operator and migration evidence. |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:217 (_lock); artifacts/api-server/backend/app/services/expiry_worker.py:36,38 (scan) |
| Outgoing relationships | No outgoing FK declared. |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Business/technical metadata; identifiers and history may still be sensitive |
| Model evidence | artifacts/api-server/backend/app/db/expiry_models.py:41 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0084_allergen_expiry.py:33 |
| Creation revision | 0084_allergen_expiry |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.inventory_expiry_separations`

| Field | Finding |
| --- | --- |
| Purpose | Detected expired batch/source markers used to exclude unusable stock without rewriting original facts. |
| Owning feature | Allergen expiry and disposal |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Inventory availability/expiry and opening correction eligibility inspect detected-expiry markers. |
| Write consumers | expiry_worker inserts source-kind/batch markers during bounded scans; original lot evidence remains unchanged. |
| Runtime source evidence | artifacts/api-server/backend/app/services/inventory.py:223 (reconcile_receipt); artifacts/api-server/backend/app/services/opening_stock_corrections.py:33 (eligible) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:217 (_lock); artifacts/api-server/backend/app/services/expiry_worker.py:48,49 (scan) |
| Outgoing relationships | No outgoing FK declared. |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | immutable_expiry_evidence -> protect_expiry_evidence [enabled=O] |
| Sensitive categories | Business/technical metadata; identifiers and history may still be sensitive |
| Model evidence | artifacts/api-server/backend/app/db/expiry_models.py:48 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0084_allergen_expiry.py:37 |
| Creation revision | 0084_allergen_expiry |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.inventory_expiry_templates`

| Field | Finding |
| --- | --- |
| Purpose | Saved subject/introduction configuration for the expiry digest; contains authored communication content. |
| Owning feature | Allergen expiry and disposal |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | expiry_worker.prepare reads the daily_admin subject/introduction. |
| Write consumers | Historical expiry migration seeds the template; no ordinary template editor/writer found in current source. |
| Runtime source evidence | No ordinary business source consumer; see background/operator and migration evidence. |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:217 (_lock); artifacts/api-server/backend/app/services/expiry_worker.py:104 (prepare) |
| Outgoing relationships | No outgoing FK declared. |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Business/technical metadata; identifiers and history may still be sensitive |
| Model evidence | artifacts/api-server/backend/app/db/expiry_models.py:66 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0084_allergen_expiry.py:49 |
| Creation revision | 0084_allergen_expiry |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.inventory_lots`

| Field | Finding |
| --- | --- |
| Purpose | Stock lots with receipt, opening, assembly, reserve-conversion or adjustment provenance and encrypted source details. |
| Owning feature | Physical stock ledger and movements |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/inventory.py:605 (review_move); artifacts/api-server/backend/app/services/inventory.py:114 (selected_allergen_advice); artifacts/api-server/backend/app/services/inventory.py:550,673 (work); artifacts/api-server/backend/app/services/products.py:298 (review_assembly); artifacts/api-server/backend/app/services/products.py:365 (work) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/inventory.py:195 (reconcile_receipt); artifacts/api-server/backend/app/services/opening_stock.py:194 (work); artifacts/api-server/backend/app/services/products.py:359 (work) |
| Runtime source evidence | artifacts/api-server/backend/app/services/immunotherapy_consumption.py:50,52,54 (consume); artifacts/api-server/backend/app/services/inventory.py:339 (receipt_evidence); artifacts/api-server/backend/app/services/inventory.py:179,195 (reconcile_receipt); artifacts/api-server/backend/app/services/inventory.py:605 (review_move); artifacts/api-server/backend/app/services/inventory.py:114,115 (selected_allergen_advice); artifacts/api-server/backend/app/services/inventory.py:373,482,550,673 (work); +4 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/services/quantity_precision_transition.py:72,81 (prepare) |
| Outgoing relationships | public.inventory_adjustments: FOREIGN KEY (adjustment_id) REFERENCES inventory_adjustments(id); public.product_assemblies: FOREIGN KEY (assembly_id) REFERENCES product_assemblies(id); public.combo_products: FOREIGN KEY (combo_id) REFERENCES combo_products(id); public.purchase_order_lines: FOREIGN KEY (line_id) REFERENCES purchase_order_lines(id); public.opening_stock: FOREIGN KEY (opening_id) REFERENCES opening_stock(id); public.storage_locations: FOREIGN KEY (origin_id) REFERENCES storage_locations(id); public.allergen_products: FOREIGN KEY (product_id) REFERENCES allergen_products(id); public.purchase_receipts: FOREIGN KEY (receipt_id) REFERENCES purchase_receipts(id); public.inventory_movements: FOREIGN KEY (reserve_movement_id) REFERENCES inventory_movements(id) |
| Incoming dependencies | public.inventory_balances (inventory_balances_lot_id_fkey); public.inventory_postings (inventory_postings_lot_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | inventory_adjustment_lot_immutable -> adjustment_lot_immutable [enabled=O]; inventory_combo_immutable -> inventory_retained_lot [enabled=O]; inventory_opening_immutable -> opening_lot_immutable [enabled=O]; inventory_reserve_lot_immutable -> reserve_lot_immutable [enabled=O]; quantity_hundredths -> guard_quantity_hundredths [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose) |
| Model evidence | artifacts/api-server/backend/app/db/inventory_models.py:11 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0046_live_inventory.py:12 |
| Creation revision | 0046_live_inventory |
| Alembic model aggregator | Not registered by aggregator; loaded separately |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.inventory_movements`

| Field | Finding |
| --- | --- |
| Purpose | Append-only stock transfer/movement headers with actor, event and encrypted immutable details. |
| Owning feature | Physical stock ledger and movements |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/inventory.py:729 (work) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/inventory.py:664 (work) |
| Runtime source evidence | artifacts/api-server/backend/app/services/inventory.py:520,664,729,731,732 (work) |
| Background and operator consumers | artifacts/api-server/backend/app/services/quantity_precision_transition.py:73,85 (prepare) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id); public.storage_locations: FOREIGN KEY (destination_id) REFERENCES storage_locations(id); public.audit_events: FOREIGN KEY (event_id) REFERENCES audit_events(id); public.storage_locations: FOREIGN KEY (source_id) REFERENCES storage_locations(id) |
| Incoming dependencies | public.in_house_postings (in_house_postings_movement_id_fkey); public.inventory_lots (inventory_lots_reserve_movement_id_fkey); public.inventory_postings (inventory_postings_movement_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | inventory_movements_immutable -> inventory_immutable [enabled=O]; inventory_movements_no_truncate -> inventory_immutable [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/inventory_models.py:47 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0046_live_inventory.py:32 |
| Creation revision | 0046_live_inventory |
| Alembic model aggregator | Not registered by aggregator; loaded separately |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.inventory_postings`

| Field | Finding |
| --- | --- |
| Purpose | Append-only stock location quantity deltas and saved before/after balances, including consumption and source provenance. |
| Owning feature | Physical stock ledger and movements |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/inventory.py:482 (work) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/inventory.py:167 (post) |
| Runtime source evidence | artifacts/api-server/backend/app/services/immunotherapy_consumption.py:28 (consume); artifacts/api-server/backend/app/services/inventory.py:167 (post); artifacts/api-server/backend/app/services/inventory.py:344 (receipt_evidence); artifacts/api-server/backend/app/services/inventory.py:210,211,212,213 (reconcile_receipt); artifacts/api-server/backend/app/services/inventory.py:482,484,486,487 (work) |
| Background and operator consumers | artifacts/api-server/backend/app/services/quantity_precision_transition.py:72,83 (prepare) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id); public.storage_locations: FOREIGN KEY (location_id) REFERENCES storage_locations(id); public.inventory_lots: FOREIGN KEY (lot_id) REFERENCES inventory_lots(id); public.inventory_movements: FOREIGN KEY (movement_id) REFERENCES inventory_movements(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | inventory_postings_immutable -> inventory_immutable [enabled=O]; inventory_postings_no_truncate -> inventory_immutable [enabled=O]; quantity_hundredths -> guard_quantity_hundredths [enabled=O] |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/inventory_models.py:59 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0046_live_inventory.py:42 |
| Creation revision | 0046_live_inventory |
| Alembic model aggregator | Not registered by aggregator; loaded separately |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.inventory_receipt_states`

| Field | Finding |
| --- | --- |
| Purpose | Receipt version and initialization checkpoint preventing the same accepted receipt from creating stock twice. |
| Owning feature | Physical stock ledger and movements |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/inventory.py:178 (reconcile_receipt); artifacts/api-server/backend/app/services/inventory.py:269,295 (work) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/inventory.py:240 (reconcile_receipt) |
| Runtime source evidence | artifacts/api-server/backend/app/services/inventory.py:248,249 (coverage); artifacts/api-server/backend/app/services/inventory.py:178,240 (reconcile_receipt); artifacts/api-server/backend/app/services/inventory.py:269,295 (work) |
| Background and operator consumers | artifacts/api-server/backend/app/services/quantity_precision_transition.py:72,113 (prepare); scripts/initialize-inventory.py:149,184 (main) |
| Outgoing relationships | public.purchase_receipts: FOREIGN KEY (receipt_id) REFERENCES purchase_receipts(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Business/technical metadata; identifiers and history may still be sensitive |
| Model evidence | artifacts/api-server/backend/app/db/inventory_models.py:40 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0046_live_inventory.py:28 |
| Creation revision | 0046_live_inventory |
| Alembic model aggregator | Not registered by aggregator; loaded separately |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.inventory_requests`

| Field | Finding |
| --- | --- |
| Purpose | Durable actor-bound stock initialization/movement request outcomes and cancellation evidence. |
| Owning feature | Physical stock ledger and movements |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Owning feature reconciles a saved actor/request key and returns the durable outcome. Business query/lookup evidence: artifacts/api-server/backend/app/services/inventory.py:640,698 (work) |
| Write consumers | Owning feature inserts encrypted terminal save/cancel outcomes atomically with mutations; see cited request service functions. |
| Runtime source evidence | artifacts/api-server/backend/app/services/inventory.py:640,676,698,702 (work) |
| Background and operator consumers | No direct scheduled/operator reference found; shared backup/restore and migration tooling may still depend on it. |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | inventory_requests_immutable -> inventory_immutable [enabled=O]; inventory_requests_no_truncate -> inventory_immutable [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/inventory_models.py:80 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0046_live_inventory.py:56 |
| Creation revision | 0046_live_inventory |
| Alembic model aggregator | Not registered by aggregator; loaded separately |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.invoice_settings_requests`

| Field | Finding |
| --- | --- |
| Purpose | Actor-bound encrypted retry/cancellation outcomes for invoice Settings saves. |
| Owning feature | Invoice Details Settings |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Owning feature reconciles a saved actor/request key and returns the durable outcome. Business query/lookup evidence: artifacts/api-server/backend/app/services/invoice_settings.py:119 (owned_request); artifacts/api-server/backend/app/services/invoice_settings.py:40 (ready); artifacts/api-server/backend/app/services/invoice_settings.py:167 (reclaim_expired) |
| Write consumers | Owning feature inserts encrypted terminal save/cancel outcomes atomically with mutations; see cited request service functions. |
| Runtime source evidence | artifacts/api-server/backend/app/services/invoice_settings.py:119 (owned_request); artifacts/api-server/backend/app/services/invoice_settings.py:40 (ready); artifacts/api-server/backend/app/services/invoice_settings.py:167,168,169,170 (reclaim_expired); artifacts/api-server/backend/app/services/invoice_settings.py:269 (reconcile); artifacts/api-server/backend/app/services/invoice_settings.py:142 (reserve) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:196 (_lock) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id); public.invoice_settings_revisions: FOREIGN KEY (version) REFERENCES invoice_settings_revisions(version) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/invoice_settings_models.py:21 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0089_invoice_settings.py:19 |
| Creation revision | 0089_invoice_settings |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.invoice_settings_revisions`

| Field | Finding |
| --- | --- |
| Purpose | Append-only encrypted issuer, banking/payment and legal invoice Settings snapshots; does not activate invoice issuance. |
| Owning feature | Invoice Details Settings |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | History/current-revision readers and related business consumers: Business query/lookup evidence: artifacts/api-server/backend/app/services/invoice_settings.py:286 (history); artifacts/api-server/backend/app/services/invoice_settings.py:51 (latest); artifacts/api-server/backend/app/services/invoice_settings.py:301 (qr_image); artifacts/api-server/backend/app/services/invoice_settings.py:39,41 (ready); artifacts/api-server/backend/app/services/invoice_settings.py:195 (write) |
| Write consumers | Owning feature appends attributed revisions/events during authorized saves; original evidence is retained. |
| Runtime source evidence | artifacts/api-server/backend/app/services/invoice_settings.py:286,288,289 (history); artifacts/api-server/backend/app/services/invoice_settings.py:51 (latest); artifacts/api-server/backend/app/services/invoice_settings.py:301 (qr_image); artifacts/api-server/backend/app/services/invoice_settings.py:39,41 (ready); artifacts/api-server/backend/app/services/invoice_settings.py:195,244 (write) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:196 (_lock) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id) |
| Incoming dependencies | public.invoice_settings_requests (invoice_settings_requests_version_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | invoice_settings_history_immutable -> protect_invoice_settings_history [enabled=O]; invoice_settings_history_no_truncate -> protect_invoice_settings_history [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution; Encrypted issuer banking/payment/legal details |
| Model evidence | artifacts/api-server/backend/app/db/invoice_settings_models.py:10 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0089_invoice_settings.py:11 |
| Creation revision | 0089_invoice_settings |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.it_combination_requests`

| Field | Finding |
| --- | --- |
| Purpose | Durable encrypted combination-pricing save outcomes, renamed from the legacy pricing request journal without discarding historical responses. |
| Owning feature | Exact-combination Pricing Rules and order quotation |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Owning feature reconciles a saved actor/request key and returns the durable outcome. Business query/lookup evidence: artifacts/api-server/backend/app/services/combination_order_pricing.py:11 (ready); artifacts/api-server/backend/app/services/combination_pricing.py:230 (work); artifacts/api-server/backend/app/services/combination_rules.py:221 (work) |
| Write consumers | Owning feature inserts encrypted terminal save/cancel outcomes atomically with mutations; see cited request service functions. |
| Runtime source evidence | artifacts/api-server/backend/app/services/combination_order_pricing.py:11 (ready); artifacts/api-server/backend/app/services/combination_pricing.py:240 (outcome); artifacts/api-server/backend/app/services/combination_pricing.py:230 (work); artifacts/api-server/backend/app/services/combination_rules.py:231 (outcome); artifacts/api-server/backend/app/services/combination_rules.py:221 (work) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:132 (_lock) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/pricing_rule_models.py:13 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0086_it_pricing_rules.py:31 |
| Creation revision | 0086_it_pricing_rules |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.it_combination_rule_status`

| Field | Finding |
| --- | --- |
| Purpose | Independent append-only Active/Inactive evidence for exact combination keys, linked to the priced revision. |
| Owning feature | Exact-combination Pricing Rules and order quotation |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | History/current-revision readers and related business consumers: Business query/lookup evidence: artifacts/api-server/backend/app/services/combination_order_pricing.py:23 (applicable); artifacts/api-server/backend/app/services/combination_rules.py:14,16,23 (ready); artifacts/api-server/backend/app/services/combination_rules.py:210 (work) |
| Write consumers | Owning feature appends attributed revisions/events during authorized saves; original evidence is retained. |
| Runtime source evidence | artifacts/api-server/backend/app/services/combination_order_pricing.py:23,24 (applicable); artifacts/api-server/backend/app/services/combination_pricing.py:292 (work); artifacts/api-server/backend/app/services/combination_rules.py:67,68,69 (directory); artifacts/api-server/backend/app/services/combination_rules.py:14,16,23 (ready); artifacts/api-server/backend/app/services/combination_rules.py:45 (status_row); artifacts/api-server/backend/app/services/combination_rules.py:167,168,169,210,211,256 (work) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:143 (_lock) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id); public.product_categories: FOREIGN KEY (category_id) REFERENCES product_categories(id); public.it_combination_tariffs: FOREIGN KEY (revision_id) REFERENCES it_combination_tariffs(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | member_key embeds sorted allergen identities; no member-row FK |
| Triggers | it_combination_status_immutable -> inventory_immutable [enabled=O]; it_combination_status_no_truncate -> inventory_immutable [enabled=O] |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/pricing_rule_models.py:45 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0106_combination_rule_status.py:12 |
| Creation revision | 0106_combination_rule_status |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.it_combination_tariffs`

| Field | Finding |
| --- | --- |
| Purpose | Append-only effective-date total-suborder MRP for exact category/dosage/allergen combinations; current quote source, not INR/ml. |
| Owning feature | Exact-combination Pricing Rules and order quotation |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | History/current-revision readers and related business consumers: Business query/lookup evidence: artifacts/api-server/backend/app/services/combination_order_pricing.py:29 (applicable); artifacts/api-server/backend/app/services/combination_pricing.py:158 (latest_rows); artifacts/api-server/backend/app/services/combination_pricing.py:22,24,35 (ready); artifacts/api-server/backend/app/services/combination_pricing.py:63,211,259 (work); artifacts/api-server/backend/app/services/combination_rules.py:38 (latest); artifacts/api-server/backend/app/services/combination_rules.py:122 (work) |
| Write consumers | Owning feature appends attributed revisions/events during authorized saves; original evidence is retained. |
| Runtime source evidence | artifacts/api-server/backend/app/services/combination_order_pricing.py:29,30,31 (applicable); artifacts/api-server/backend/app/services/combination_pricing.py:158,159,160,161 (latest_rows); artifacts/api-server/backend/app/services/combination_pricing.py:22,24,35 (ready); artifacts/api-server/backend/app/services/combination_pricing.py:63,211,213,214,259,260,262,274 (work); artifacts/api-server/backend/app/services/combination_rules.py:65,66,69 (directory); artifacts/api-server/backend/app/services/combination_rules.py:38,41 (latest); +1 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:150 (_lock) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id); public.product_categories: FOREIGN KEY (category_id) REFERENCES product_categories(id) |
| Incoming dependencies | public.it_combination_rule_status (it_combination_rule_status_revision_id_fkey) |
| Logical relationships | member_key embeds sorted allergen identities; no member-row FK |
| Triggers | it_combination_immutable -> inventory_immutable [enabled=O]; it_combination_no_truncate -> inventory_immutable [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/pricing_rule_models.py:24 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0104_combination_pricing.py:12 |
| Creation revision | 0104_combination_pricing |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.kits_attachments`

| Field | Finding |
| --- | --- |
| Purpose | Kits order-to-private-file association; not binary file contents. |
| Owning feature | Kits & Consumables orders |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Owning feature resolves linked members/files and enforces saved membership/ownership. Business query/lookup evidence: artifacts/api-server/backend/app/services/file_policy.py:137,147 (authorize); artifacts/api-server/backend/app/services/file_policy.py:26 (staff_order_file); artifacts/api-server/backend/app/services/files.py:59 (get_record); artifacts/api-server/backend/app/services/kits.py:320 (apply); artifacts/api-server/backend/app/services/kits.py:270 (resolved); artifacts/api-server/backend/app/services/order_drafts.py:161 (references_and_files) |
| Write consumers | Owning feature creates/replaces the association rows during authorized parent saves; retained recipe membership is revision-specific. |
| Runtime source evidence | artifacts/api-server/backend/app/services/file_policy.py:137,147 (authorize); artifacts/api-server/backend/app/services/file_policy.py:26 (staff_order_file); artifacts/api-server/backend/app/services/files.py:59 (get_record); artifacts/api-server/backend/app/services/kits.py:320 (apply); artifacts/api-server/backend/app/services/kits.py:270 (resolved); artifacts/api-server/backend/app/services/order_drafts.py:161 (references_and_files) |
| Background and operator consumers | No direct scheduled/operator reference found; shared backup/restore and migration tooling may still depend on it. |
| Outgoing relationships | public.files: FOREIGN KEY (file_id) REFERENCES files(id); public.kits_orders: FOREIGN KEY (order_id) REFERENCES kits_orders(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Business/technical metadata; identifiers and history may still be sensitive |
| Model evidence | artifacts/api-server/backend/app/db/kits_models.py:35 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0062_kits_orders.py:52 |
| Creation revision | 0062_kits_orders |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.kits_orders`

| Field | Finding |
| --- | --- |
| Purpose | Saved Kits & Consumables orders, owner, decisions and encrypted financial/supply snapshots, including independent Business Parking and IRN metadata. |
| Owning feature | Kits & Consumables orders |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/kits.py:199 (find) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/kits.py:306 (apply) |
| Runtime source evidence | artifacts/api-server/backend/app/services/doctor_orders.py:20 (<module>); artifacts/api-server/backend/app/services/doctor_overview.py:27 (<module>); artifacts/api-server/backend/app/services/file_policy.py:137 (authorize); artifacts/api-server/backend/app/services/kits.py:306 (apply); artifacts/api-server/backend/app/services/kits.py:199 (find); artifacts/api-server/backend/app/services/kits.py:384,389,390,392,394,396,437,444 (work); +1 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:251 (_lock); artifacts/api-server/backend/app/services/directory_rotation.py:534,539 (_order_payloads); artifacts/api-server/backend/app/services/directory_rotation.py:681 (batch); artifacts/api-server/backend/app/services/directory_rotation.py:764 (main) |
| Outgoing relationships | public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.doctor_directory: FOREIGN KEY (doctor_id) REFERENCES doctor_directory(id); public.mr_directory: FOREIGN KEY (mr_id) REFERENCES mr_directory(id); public.patient_directory: FOREIGN KEY (patient_id) REFERENCES patient_directory(id); public.users: FOREIGN KEY (updated_by) REFERENCES users(id) |
| Incoming dependencies | public.free_kit_use (free_kit_use_order_id_fkey); public.kits_attachments (kits_attachments_order_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | kits_free_identity -> guard_free_kit_identity [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Patient/clinical association metadata; Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/kits_models.py:10 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0062_kits_orders.py:12 |
| Creation revision | 0062_kits_orders |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.kits_requests`

| Field | Finding |
| --- | --- |
| Purpose | Actor-bound durable encrypted Kits mutation outcomes for duplicate-safe retries and reconciliation. |
| Owning feature | Kits & Consumables orders |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Owning feature reconciles a saved actor/request key and returns the durable outcome. Business query/lookup evidence: artifacts/api-server/backend/app/services/kits.py:332 (idempotent) |
| Write consumers | Owning feature inserts encrypted terminal save/cancel outcomes atomically with mutations; see cited request service functions. |
| Runtime source evidence | artifacts/api-server/backend/app/services/kits.py:332,343 (idempotent) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:251 (_lock); artifacts/api-server/backend/app/services/directory_rotation.py:534,540 (_order_payloads); artifacts/api-server/backend/app/services/directory_rotation.py:681 (batch); artifacts/api-server/backend/app/services/directory_rotation.py:764 (main) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/kits_models.py:41 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0062_kits_orders.py:34 |
| Creation revision | 0062_kits_orders |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.language_changes`

| Field | Finding |
| --- | --- |
| Purpose | Retained Language name/status change events, before/after values and attribution. |
| Owning feature | Language Master |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | History/current-revision readers and related business consumers: Business query/lookup evidence: artifacts/api-server/backend/app/services/languages.py:154,156 (work) |
| Write consumers | Owning feature appends attributed revisions/events during authorized saves; original evidence is retained. |
| Runtime source evidence | artifacts/api-server/backend/app/services/languages.py:90 (record_change); artifacts/api-server/backend/app/services/languages.py:153,154,155,156,158 (work) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:178 (_lock) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id); public.audit_events: FOREIGN KEY (event_id) REFERENCES audit_events(id) ON DELETE RESTRICT; public.languages: FOREIGN KEY (language_id) REFERENCES languages(id) ON DELETE RESTRICT |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | language_history_append_only -> reject_language_history_mutation [enabled=O]; language_history_no_truncate -> reject_language_history_mutation [enabled=O] |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/language_models.py:36 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0047_languages.py:29 |
| Creation revision | 0047_languages |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.languages`

| Field | Finding |
| --- | --- |
| Purpose | Shared instruction-language catalogue with status, soft deletion and immutable change evidence; saved patient/order text remains independent. |
| Owning feature | Language Master |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/api/v1/immunotherapy.py:89 (patient_languages); artifacts/api-server/backend/app/services/language_transfer.py:94,150 (work); artifacts/api-server/backend/app/services/languages.py:51 (find); artifacts/api-server/backend/app/services/patients.py:256 (validate_language); artifacts/api-server/backend/app/services/patients.py:215 (work) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/languages.py:110 (insert) |
| Runtime source evidence | artifacts/api-server/backend/app/api/v1/immunotherapy.py:89 (patient_languages); artifacts/api-server/backend/app/services/language_transfer.py:94,95,146,149,150,151 (work); artifacts/api-server/backend/app/services/languages.py:48,50,51 (find); artifacts/api-server/backend/app/services/languages.py:110 (insert); artifacts/api-server/backend/app/services/languages.py:60,61,64,65,66 (work); artifacts/api-server/backend/app/services/patients.py:256,257 (validate_language); +1 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/main.py:285 (validation_error); artifacts/api-server/backend/app/services/directory_rotation.py:178 (_lock); scripts/export-api-contract.py:148,196,197,303 (main) |
| Outgoing relationships | public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.users: FOREIGN KEY (deleted_by) REFERENCES users(id); public.users: FOREIGN KEY (updated_by) REFERENCES users(id) |
| Incoming dependencies | public.language_changes (language_changes_language_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/language_models.py:13 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0047_languages.py:12 |
| Creation revision | 0047_languages |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.login_attempts`

| Field | Finding |
| --- | --- |
| Purpose | Hashed login-identifier attempt timestamps used for authentication throttling; no plaintext login identifier. |
| Owning feature | Identity, authentication and security history |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/auth.py:156,157 (limit_state); artifacts/api-server/backend/app/services/auth.py:296 (login); artifacts/api-server/backend/app/services/auth.py:164 (record_attempt) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/auth.py:296 (login); artifacts/api-server/backend/app/services/auth.py:164 (record_attempt) |
| Runtime source evidence | artifacts/api-server/backend/app/services/auth.py:156,157 (limit_state); artifacts/api-server/backend/app/services/auth.py:296 (login); artifacts/api-server/backend/app/services/auth.py:164 (record_attempt) |
| Background and operator consumers | No direct scheduled/operator reference found; shared backup/restore and migration tooling may still depend on it. |
| Outgoing relationships | No outgoing FK declared. |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Authentication/security identifiers or credential digests; never export row values |
| Model evidence | artifacts/api-server/backend/app/db/models.py:139 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0001_identity_foundation.py:61 |
| Creation revision | 0001_identity |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.low_stock_deliveries`

| Field | Finding |
| --- | --- |
| Purpose | Legacy per-week/per-recipient low-stock terminal delivery evidence retained by recurrence migration; current sender uses occurrence deliveries instead. |
| Owning feature | Recurring low-stock alerts (staged branch) |
| Inventory scope | Source only |
| Category | Application |
| Usage status | Staged / not activated in inspected database |
| Confidence | High (catalog absence and branch ancestry) |
| Classification evidence | Source-defined low-stock branch is outside applied 0114 ancestry; worker also checks an explicit compatible-revision allowlist. |
| Read consumers | Prepared only in this environment; source consumers: low_stock_settings.ready checks legacy structure; directory rotation retains/locks historical evidence. |
| Write consumers | No possible write to this absent table in the inspected catalog; prepared source paths only. No current sender writes this legacy table; historical weekly writer replaced by occurrence-based sender. |
| Runtime source evidence | artifacts/api-server/backend/app/services/low_stock_settings.py:23 (ready) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:186 (_lock) |
| Outgoing relationships | week -> low_stock_weeks.week |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | Source-only; no live trigger on absent table |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Keyed equality indexes disclose matching/frequency |
| Model evidence | artifacts/api-server/backend/app/db/low_stock_models.py:35 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0091_low_stock_alerts.py:26 |
| Creation revision | 0091_low_stock_alerts |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.low_stock_occurrence_deliveries`

| Field | Finding |
| --- | --- |
| Purpose | Per-occurrence/per-recipient low-stock lease, encrypted preparation and terminal delivery states. |
| Owning feature | Recurring low-stock alerts (staged branch) |
| Inventory scope | Source only |
| Category | Application |
| Usage status | Staged / not activated in inspected database |
| Confidence | High (catalog absence and branch ancestry) |
| Classification evidence | Source-defined low-stock branch is outside applied 0114 ancestry; worker also checks an explicit compatible-revision allowlist. |
| Read consumers | Prepared only in this environment; source consumers: Business query/lookup evidence: artifacts/api-server/backend/app/services/low_stock_settings.py:30 (ready) |
| Write consumers | No possible write to this absent table in the inspected catalog; prepared source paths only. Owning feature mutates loaded rows or uses a shared writer; concrete function references: artifacts/api-server/backend/app/services/low_stock_settings.py:30 (ready) |
| Runtime source evidence | artifacts/api-server/backend/app/services/low_stock_settings.py:30 (ready) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:182 (_lock); artifacts/api-server/backend/app/services/low_stock_worker.py:65,66,67,109 (claim); artifacts/api-server/backend/app/services/low_stock_worker.py:164 (finish); artifacts/api-server/backend/app/services/low_stock_worker.py:203 (process_digest) |
| Outgoing relationships | scheduled_at -> low_stock_occurrences.scheduled_at |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | Source-only; no live trigger on absent table |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Keyed equality indexes disclose matching/frequency |
| Model evidence | artifacts/api-server/backend/app/db/low_stock_models.py:63 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0092_low_stock_cron.py:18 |
| Creation revision | 0092_low_stock_cron |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.low_stock_occurrences`

| Field | Finding |
| --- | --- |
| Purpose | Consumed recurring execution instants protecting low-stock schedules from duplicate or retroactive sends. |
| Owning feature | Recurring low-stock alerts (staged branch) |
| Inventory scope | Source only |
| Category | Application |
| Usage status | Staged / not activated in inspected database |
| Confidence | High (catalog absence and branch ancestry) |
| Classification evidence | Source-defined low-stock branch is outside applied 0114 ancestry; worker also checks an explicit compatible-revision allowlist. |
| Read consumers | Prepared only in this environment; source consumers: Business query/lookup evidence: artifacts/api-server/backend/app/services/low_stock_settings.py:29 (ready) |
| Write consumers | No possible write to this absent table in the inspected catalog; prepared source paths only. Owning feature mutates loaded rows or uses a shared writer; concrete function references: artifacts/api-server/backend/app/services/low_stock_settings.py:29 (ready) |
| Runtime source evidence | artifacts/api-server/backend/app/services/low_stock_settings.py:29 (ready) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:182 (_lock); artifacts/api-server/backend/app/services/low_stock_worker.py:101,104 (claim) |
| Outgoing relationships | No outgoing FK declared. |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | Source-only; no live trigger on absent table |
| Sensitive categories | Business/technical metadata; identifiers and history may still be sensitive |
| Model evidence | artifacts/api-server/backend/app/db/low_stock_models.py:57 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0092_low_stock_cron.py:15 |
| Creation revision | 0092_low_stock_cron |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.low_stock_schedule`

| Field | Finding |
| --- | --- |
| Purpose | Singleton next eligible recurring low-stock execution instant; scheduler cursor, not a business transaction. |
| Owning feature | Recurring low-stock alerts (staged branch) |
| Inventory scope | Source only |
| Category | Application |
| Usage status | Staged / not activated in inspected database |
| Confidence | High (catalog absence and branch ancestry) |
| Classification evidence | Source-defined low-stock branch is outside applied 0114 ancestry; worker also checks an explicit compatible-revision allowlist. |
| Read consumers | Prepared only in this environment; source consumers: Business query/lookup evidence: artifacts/api-server/backend/app/services/low_stock_settings.py:102 (operation); artifacts/api-server/backend/app/services/low_stock_settings.py:28 (ready) |
| Write consumers | No possible write to this absent table in the inspected catalog; prepared source paths only. Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/low_stock_settings.py:104 (operation) |
| Runtime source evidence | artifacts/api-server/backend/app/services/low_stock_settings.py:102,104 (operation); artifacts/api-server/backend/app/services/low_stock_settings.py:28 (ready) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:182 (_lock); artifacts/api-server/backend/app/services/low_stock_worker.py:76,78 (claim) |
| Outgoing relationships | No outgoing FK declared. |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | Source-only; no live trigger on absent table |
| Sensitive categories | Business/technical metadata; identifiers and history may still be sensitive |
| Model evidence | artifacts/api-server/backend/app/db/low_stock_models.py:50 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0092_low_stock_cron.py:11 |
| Creation revision | 0092_low_stock_cron |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.low_stock_settings`

| Field | Finding |
| --- | --- |
| Purpose | Encrypted shared recurring low-stock schedule and recipient configuration, with versioned saves. |
| Owning feature | Recurring low-stock alerts (staged branch) |
| Inventory scope | Source only |
| Category | Application |
| Usage status | Staged / not activated in inspected database |
| Confidence | High (catalog absence and branch ancestry) |
| Classification evidence | Source-defined low-stock branch is outside applied 0114 ancestry; worker also checks an explicit compatible-revision allowlist. |
| Read consumers | Prepared only in this environment; source consumers: Business query/lookup evidence: artifacts/api-server/backend/app/services/low_stock_settings.py:36 (current); artifacts/api-server/backend/app/services/low_stock_settings.py:97 (operation); artifacts/api-server/backend/app/services/low_stock_settings.py:20 (ready) |
| Write consumers | No possible write to this absent table in the inspected catalog; prepared source paths only. Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/low_stock_settings.py:99 (operation) |
| Runtime source evidence | artifacts/api-server/backend/app/services/low_stock_settings.py:36 (current); artifacts/api-server/backend/app/services/low_stock_settings.py:97,99 (operation); artifacts/api-server/backend/app/services/low_stock_settings.py:20 (ready) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:186 (_lock) |
| Outgoing relationships | No outgoing FK declared. |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | Source-only; no live trigger on absent table |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose) |
| Model evidence | artifacts/api-server/backend/app/db/low_stock_models.py:10 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0091_low_stock_alerts.py:11 |
| Creation revision | 0091_low_stock_alerts |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.low_stock_settings_requests`

| Field | Finding |
| --- | --- |
| Purpose | Actor-bound terminal save/cancellation journal for low-stock Settings. |
| Owning feature | Recurring low-stock alerts (staged branch) |
| Inventory scope | Source only |
| Category | Application |
| Usage status | Staged / not activated in inspected database |
| Confidence | High (catalog absence and branch ancestry) |
| Classification evidence | Source-defined low-stock branch is outside applied 0114 ancestry; worker also checks an explicit compatible-revision allowlist. |
| Read consumers | Prepared only in this environment; source consumers: Owning feature reconciles a saved actor/request key and returns the durable outcome. Business query/lookup evidence: artifacts/api-server/backend/app/services/low_stock_settings.py:74 (operation); artifacts/api-server/backend/app/services/low_stock_settings.py:21 (ready) |
| Write consumers | No possible write to this absent table in the inspected catalog; prepared source paths only. Owning feature inserts encrypted terminal save/cancel outcomes atomically with mutations; see cited request service functions. |
| Runtime source evidence | artifacts/api-server/backend/app/services/low_stock_settings.py:74,91,108,116 (operation); artifacts/api-server/backend/app/services/low_stock_settings.py:21 (ready) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:186 (_lock) |
| Outgoing relationships | actor_id -> users.id |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | Source-only; no live trigger on absent table |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/low_stock_models.py:18 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0091_low_stock_alerts.py:16 |
| Creation revision | 0091_low_stock_alerts |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.low_stock_weeks`

| Field | Finding |
| --- | --- |
| Purpose | Legacy consumed-week markers consulted to prevent recurrence migration or configuration changes from replaying old weekly alerts. |
| Owning feature | Recurring low-stock alerts (staged branch) |
| Inventory scope | Source only |
| Category | Application |
| Usage status | Staged / not activated in inspected database |
| Confidence | High (catalog absence and branch ancestry) |
| Classification evidence | Source-defined low-stock branch is outside applied 0114 ancestry; worker also checks an explicit compatible-revision allowlist. |
| Read consumers | Prepared only in this environment; source consumers: Business query/lookup evidence: artifacts/api-server/backend/app/services/low_stock_settings.py:22 (ready); artifacts/api-server/backend/app/services/low_stock_settings.py:55 (view) |
| Write consumers | No possible write to this absent table in the inspected catalog; prepared source paths only. Owning feature mutates loaded rows or uses a shared writer; concrete function references: artifacts/api-server/backend/app/services/low_stock_settings.py:22 (ready); artifacts/api-server/backend/app/services/low_stock_settings.py:55 (view) |
| Runtime source evidence | artifacts/api-server/backend/app/services/low_stock_settings.py:22 (ready); artifacts/api-server/backend/app/services/low_stock_settings.py:55 (view) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:186 (_lock); artifacts/api-server/backend/app/services/low_stock_worker.py:101 (claim) |
| Outgoing relationships | No outgoing FK declared. |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | Source-only; no live trigger on absent table |
| Sensitive categories | Business/technical metadata; identifiers and history may still be sensitive |
| Model evidence | artifacts/api-server/backend/app/db/low_stock_models.py:28 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0091_low_stock_alerts.py:23 |
| Creation revision | 0091_low_stock_alerts |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.lupin_attachments`

| Field | Finding |
| --- | --- |
| Purpose | Lupin order-to-private-file associations for authenticated saved attachment access. |
| Owning feature | Lupin orders |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Owning feature resolves linked members/files and enforces saved membership/ownership. Business query/lookup evidence: artifacts/api-server/backend/app/services/file_policy.py:93 (authorize) |
| Write consumers | Owning feature creates/replaces the association rows during authorized parent saves; retained recipe membership is revision-specific. |
| Runtime source evidence | artifacts/api-server/backend/app/services/file_policy.py:93,94,95,101 (authorize); artifacts/api-server/backend/app/services/file_policy.py:26 (staff_order_file); artifacts/api-server/backend/app/services/files.py:56 (get_record); artifacts/api-server/backend/app/services/lupin.py:197,202 (apply); artifacts/api-server/backend/app/services/lupin.py:145 (resolved); artifacts/api-server/backend/app/services/lupin.py:300 (work); +1 additional function groups in Evidence |
| Background and operator consumers | No direct scheduled/operator reference found; shared backup/restore and migration tooling may still depend on it. |
| Outgoing relationships | public.files: FOREIGN KEY (file_id) REFERENCES files(id); public.lupin_orders: FOREIGN KEY (order_id) REFERENCES lupin_orders(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Business/technical metadata; identifiers and history may still be sensitive |
| Model evidence | artifacts/api-server/backend/app/db/lupin_models.py:43 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0065_lupin_orders.py:56 |
| Creation revision | 0065_lupin_orders |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.lupin_order_patients`

| Field | Finding |
| --- | --- |
| Purpose | Ordered optional links from Lupin orders to existing Patient Master identities; not the manually entered billable patient count. |
| Owning feature | Lupin orders |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Owning feature resolves linked members/files and enforces saved membership/ownership. Business query/lookup evidence: artifacts/api-server/backend/app/services/lupin.py:196,200 (apply); artifacts/api-server/backend/app/services/lupin.py:325 (work) |
| Write consumers | Owning feature creates/replaces the association rows during authorized parent saves; retained recipe membership is revision-specific. |
| Runtime source evidence | artifacts/api-server/backend/app/services/lupin.py:196,200 (apply); artifacts/api-server/backend/app/services/lupin.py:325 (work) |
| Background and operator consumers | No direct scheduled/operator reference found; shared backup/restore and migration tooling may still depend on it. |
| Outgoing relationships | public.lupin_orders: FOREIGN KEY (order_id) REFERENCES lupin_orders(id); public.patient_directory: FOREIGN KEY (patient_id) REFERENCES patient_directory(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Patient/clinical association metadata |
| Model evidence | artifacts/api-server/backend/app/db/lupin_models.py:32 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0065_lupin_orders.py:31 |
| Creation revision | 0065_lupin_orders |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.lupin_orders`

| Field | Finding |
| --- | --- |
| Purpose | Saved Lupin test/supply orders with historical encrypted identities, count-based pricing, decisions and owner. |
| Owning feature | Lupin orders |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/lupin.py:87 (find) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/lupin.py:186 (apply) |
| Runtime source evidence | artifacts/api-server/backend/app/services/doctor_orders.py:22 (<module>); artifacts/api-server/backend/app/services/doctor_overview.py:29 (<module>); artifacts/api-server/backend/app/services/file_policy.py:94,95 (authorize); artifacts/api-server/backend/app/services/lupin.py:186 (apply); artifacts/api-server/backend/app/services/lupin.py:87 (find); artifacts/api-server/backend/app/services/lupin.py:321,325,327,329,331,360,364 (work) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:255 (_lock); artifacts/api-server/backend/app/services/directory_rotation.py:559,564 (_order_payloads); artifacts/api-server/backend/app/services/directory_rotation.py:681 (batch); artifacts/api-server/backend/app/services/directory_rotation.py:764 (main) |
| Outgoing relationships | public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.doctor_directory: FOREIGN KEY (doctor_id) REFERENCES doctor_directory(id); public.mr_directory: FOREIGN KEY (mr_id) REFERENCES mr_directory(id); public.users: FOREIGN KEY (updated_by) REFERENCES users(id) |
| Incoming dependencies | public.lupin_attachments (lupin_attachments_order_id_fkey); public.lupin_order_patients (lupin_order_patients_order_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/lupin_models.py:10 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0065_lupin_orders.py:12 |
| Creation revision | 0065_lupin_orders |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.lupin_requests`

| Field | Finding |
| --- | --- |
| Purpose | Durable actor-bound encrypted Lupin mutation/reconciliation outcomes. |
| Owning feature | Lupin orders |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Owning feature reconciles a saved actor/request key and returns the durable outcome. Business query/lookup evidence: artifacts/api-server/backend/app/services/file_policy.py:107 (authorize); artifacts/api-server/backend/app/services/file_policy.py:51 (staff_order_file); artifacts/api-server/backend/app/services/lupin.py:214 (idempotent); artifacts/api-server/backend/app/services/lupin.py:155 (resolved); artifacts/api-server/backend/app/services/lupin.py:286 (work) |
| Write consumers | Owning feature inserts encrypted terminal save/cancel outcomes atomically with mutations; see cited request service functions. |
| Runtime source evidence | artifacts/api-server/backend/app/services/file_policy.py:107 (authorize); artifacts/api-server/backend/app/services/file_policy.py:51 (staff_order_file); artifacts/api-server/backend/app/services/lupin.py:214,231 (idempotent); artifacts/api-server/backend/app/services/lupin.py:155 (resolved); artifacts/api-server/backend/app/services/lupin.py:286,307 (work) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:255 (_lock); artifacts/api-server/backend/app/services/directory_rotation.py:559,565 (_order_payloads); artifacts/api-server/backend/app/services/directory_rotation.py:681 (batch); artifacts/api-server/backend/app/services/directory_rotation.py:764 (main) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/lupin_models.py:49 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0065_lupin_orders.py:38 |
| Creation revision | 0065_lupin_orders |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.mr_directory`

| Field | Finding |
| --- | --- |
| Purpose | MR contacts, account/business identity, explicit territory breadth, reporting links and independently configured commercial limits. |
| Owning feature | MR Master and identity namespace |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/auth.py:104 (public); artifacts/api-server/backend/app/services/doctor_mapping.py:78 (append); artifacts/api-server/backend/app/services/doctor_mapping.py:64 (mr_snapshot); artifacts/api-server/backend/app/services/doctor_transfer.py:291 (work); artifacts/api-server/backend/app/services/doctors.py:62 (assignment); artifacts/api-server/backend/app/services/doctors.py:131 (predicates); +20 additional function groups in Evidence |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/mrs.py:587 (insert) |
| Runtime source evidence | artifacts/api-server/backend/app/services/auth.py:104,105 (public); artifacts/api-server/backend/app/services/doctor_mapping.py:78 (append); artifacts/api-server/backend/app/services/doctor_mapping.py:64 (mr_snapshot); artifacts/api-server/backend/app/services/doctor_mapping.py:179,180,183,184 (work); artifacts/api-server/backend/app/services/doctor_transfer.py:291 (work); artifacts/api-server/backend/app/services/doctors.py:62 (assignment); +34 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/services/account_migration.py:122 (prepare); artifacts/api-server/backend/app/services/directory_inventory.py:8,18,24,30,32,36,39 (<module>); artifacts/api-server/backend/app/services/directory_rotation.py:114 (_lock); artifacts/api-server/backend/app/services/directory_rotation.py:325 (_normalizations); artifacts/api-server/backend/app/services/directory_rotation.py:335 (_values); artifacts/api-server/backend/app/services/directory_staging.py:106 (_indexes); +10 additional function groups in Evidence |
| Outgoing relationships | public.designations: FOREIGN KEY (designation_id) REFERENCES designations(id) ON DELETE RESTRICT; public.staff_profiles: FOREIGN KEY ("reportingStaffId") REFERENCES staff_profiles(id) ON DELETE RESTRICT; public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.users: FOREIGN KEY (deleted_by) REFERENCES users(id); public.headquarters: FOREIGN KEY (hq) REFERENCES headquarters(id); public.mr_profiles: FOREIGN KEY (id) REFERENCES mr_profiles(id); public.mr_directory: FOREIGN KEY ("reportingManagerId") REFERENCES mr_directory(id); public.users: FOREIGN KEY (updated_by) REFERENCES users(id); public.zones: FOREIGN KEY ("zoneId") REFERENCES zones(id) |
| Incoming dependencies | public.doctor_directory (doctor_directory_mrId_fkey); public.free_kit_use (free_kit_use_mr_id_fkey); public.immunotherapy_orders (immunotherapy_orders_mr_id_fkey); public.kits_orders (kits_orders_mr_id_fkey); public.lupin_orders (lupin_orders_mr_id_fkey); public.mr_directory (mr_directory_reportingManagerId_fkey); public.mr_zone_assignments (mr_zone_assignments_mr_id_fkey); public.order_drafts (order_drafts_mr_scope_fkey); public.sales_targets (sales_targets_mrId_fkey); public.settlement_batches (settlement_batches_mr_id_fkey); public.settlement_credit_notes (settlement_credit_notes_mr_id_fkey); public.settlement_rejections (settlement_rejections_mr_id_fkey); public.spt_orders (spt_orders_mr_id_fkey); public.spt_patients (fk_spt_patient_owner_mr) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | directory_crypto_write_guard -> directory_crypto_write_guard [enabled=O]; trg_mr_directory_identity -> evexia_mr_directory_identity [enabled=O]; trg_mr_zone_parent -> evexia_mr_zone_integrity [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution; Keyed equality indexes disclose matching/frequency |
| Model evidence | artifacts/api-server/backend/app/db/mr_models.py:13 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0018_mr_directory.py:35 |
| Creation revision | 0018_mr_directory |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.mr_profiles`

| Field | Finding |
| --- | --- |
| Purpose | Core medical-representative ownership identity linked one-to-one to a login account. Directory details are a separate optional extension. |
| Owning feature | Identity, authentication and security history |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/repositories/reporting.py:15 (eligible); artifacts/api-server/backend/app/services/auth.py:199 (_load_identity); artifacts/api-server/backend/app/services/doctor_transfer.py:292 (work); artifacts/api-server/backend/app/services/domain.py:100,104 (_lock_mrs); artifacts/api-server/backend/app/services/domain.py:75 (map_existing_user_to_mr); artifacts/api-server/backend/app/services/invitations.py:22 (invite); +6 additional function groups in Evidence |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/domain.py:79 (map_existing_user_to_mr); artifacts/api-server/backend/app/services/domain.py:54 (provision_mr); artifacts/api-server/backend/app/services/mrs.py:575 (insert) |
| Runtime source evidence | artifacts/api-server/backend/app/repositories/reporting.py:15,16 (eligible); artifacts/api-server/backend/app/services/auth.py:63 (<module>); artifacts/api-server/backend/app/services/auth.py:199,200 (_load_identity); artifacts/api-server/backend/app/services/doctor_transfer.py:292 (work); artifacts/api-server/backend/app/services/domain.py:94,100,104,105,106 (_lock_mrs); artifacts/api-server/backend/app/services/domain.py:65,75,79 (map_existing_user_to_mr); +11 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/operator.py:59,63 (main); artifacts/api-server/backend/app/services/account_migration.py:122 (prepare); artifacts/api-server/backend/app/services/organization_retirement.py:64 (lock); artifacts/api-server/backend/app/services/organization_retirement.py:297 (preflight); scripts/seed-master-data.py:314 (main); scripts/seed-master-data.py:202 (run); +3 additional function groups in Evidence |
| Outgoing relationships | public.users: FOREIGN KEY (user_id) REFERENCES users(id) |
| Incoming dependencies | public.files (files_mr_id_fkey); public.mr_directory (mr_directory_id_fkey); public.order_notification_events (order_notification_events_placer_mr_id_fkey); public.order_notification_origins (order_notification_origins_mr_id_fkey); public.patients (patients_assigned_mr_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | trg_mr_profile_identity -> evexia_mr_directory_identity [enabled=O] |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/models.py:169 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0003_system_identity_domain.py:41 |
| Creation revision | 0003_system_domain |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.mr_zone_assignments`

| Field | Finding |
| --- | --- |
| Purpose | Ordered explicit MR-to-Zone membership and saved zone-name evidence; HQ/Area breadth remains separately configured. |
| Owning feature | MR Master and identity namespace |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/doctor_mapping.py:182 (work); artifacts/api-server/backend/app/services/doctors.py:267 (work); artifacts/api-server/backend/app/services/mrs.py:80 (predicates); artifacts/api-server/backend/app/services/mrs.py:95 (zone_members) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/mrs.py:130,133 (write_zones) |
| Runtime source evidence | artifacts/api-server/backend/app/services/doctor_mapping.py:182,183,184 (work); artifacts/api-server/backend/app/services/doctors.py:98,99 (projection); artifacts/api-server/backend/app/services/doctors.py:171,172,267,268 (work); artifacts/api-server/backend/app/services/mrs.py:80 (predicates); artifacts/api-server/backend/app/services/mrs.py:130,133 (write_zones); artifacts/api-server/backend/app/services/mrs.py:95,96,97,101 (zone_members) |
| Background and operator consumers | No direct scheduled/operator reference found; shared backup/restore and migration tooling may still depend on it. |
| Outgoing relationships | public.mr_directory: FOREIGN KEY (mr_id) REFERENCES mr_directory(id) ON DELETE CASCADE; public.zones: FOREIGN KEY (zone_id) REFERENCES zones(id) ON DELETE RESTRICT |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | trg_mr_zone_members -> evexia_mr_zone_integrity [enabled=O] |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/mr_models.py:63 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0051_mr_zones.py:12 |
| Creation revision | 0051_mr_zones |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.opening_balance_import_reviews`

| Field | Finding |
| --- | --- |
| Purpose | One current short-lived, single-use opening-balance import review per authenticated session; only digest, owner and expiry metadata, never uploaded file bytes. |
| Owning feature | Doctor financial opening balances |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/opening_balance_transfer.py:130 (work) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/opening_balance_transfer.py:189 (work) |
| Runtime source evidence | artifacts/api-server/backend/app/services/opening_balance_transfer.py:130,189 (work) |
| Background and operator consumers | No direct scheduled/operator reference found; shared backup/restore and migration tooling may still depend on it. |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id); public.auth_sessions: FOREIGN KEY (session_id) REFERENCES auth_sessions(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/opening_balance_models.py:40 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0024_opening_balances.py:36 |
| Creation revision | 0024_opening_balances |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.opening_balances`

| Field | Finding |
| --- | --- |
| Purpose | Shared doctor financial-year starting-balance register with signed exact amounts and retained soft deletion. Not payment processing, account settlement or a transaction ledger. |
| Owning feature | Doctor financial opening balances |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/opening_balance_transfer.py:159 (work); artifacts/api-server/backend/app/services/opening_balances.py:165 (find); artifacts/api-server/backend/app/services/opening_balances.py:132 (work) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/opening_balances.py:188 (insert) |
| Runtime source evidence | artifacts/api-server/backend/app/services/opening_balance_transfer.py:159,160,205 (work); artifacts/api-server/backend/app/services/opening_balances.py:165 (find); artifacts/api-server/backend/app/services/opening_balances.py:188 (insert); artifacts/api-server/backend/app/services/opening_balances.py:86,89,90,91,96,97,100 (predicates); artifacts/api-server/backend/app/services/opening_balances.py:124,127,131,132,133 (work) |
| Background and operator consumers | scripts/seed-master-data.py:314,348 (main); scripts/seed-master-data.py:267,273 (run); scripts/seed-master-data.py:127 (schema_ready) |
| Outgoing relationships | public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.users: FOREIGN KEY (deleted_by) REFERENCES users(id); public.doctor_directory: FOREIGN KEY ("doctorId") REFERENCES doctor_directory(id); public.users: FOREIGN KEY (updated_by) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/opening_balance_models.py:11 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0024_opening_balances.py:12 |
| Creation revision | 0024_opening_balances |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.opening_stock`

| Field | Finding |
| --- | --- |
| Purpose | Recorded physical opening-stock source events with encrypted batch/expiry/location details; not doctor financial opening balances. |
| Owning feature | Physical opening stock |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/inventory_ledger.py:206 (work); artifacts/api-server/backend/app/services/opening_stock.py:67 (existing); artifacts/api-server/backend/app/services/opening_stock.py:243 (work); artifacts/api-server/backend/app/services/opening_stock_corrections.py:55 (review_data); artifacts/api-server/backend/app/services/opening_stock_corrections.py:93 (work) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/opening_stock.py:183 (work) |
| Runtime source evidence | artifacts/api-server/backend/app/services/inventory_ledger.py:206 (work); artifacts/api-server/backend/app/services/opening_stock.py:67 (existing); artifacts/api-server/backend/app/services/opening_stock.py:226 (matching); artifacts/api-server/backend/app/services/opening_stock.py:183,243 (work); artifacts/api-server/backend/app/services/opening_stock_corrections.py:55 (review_data); artifacts/api-server/backend/app/services/opening_stock_corrections.py:93 (work) |
| Background and operator consumers | artifacts/api-server/backend/app/services/quantity_precision_transition.py:74,97 (prepare) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id); public.audit_events: FOREIGN KEY (event_id) REFERENCES audit_events(id) |
| Incoming dependencies | public.inventory_lots (inventory_lots_opening_id_fkey); public.opening_stock_revisions (opening_stock_revisions_opening_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | opening_stock_immutable -> inventory_immutable [enabled=O]; opening_stock_no_truncate -> inventory_immutable [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/opening_stock_models.py:10 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0050_opening_stock.py:12 |
| Creation revision | 0050_opening_stock |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.opening_stock_requests`

| Field | Finding |
| --- | --- |
| Purpose | Durable actor-bound physical-opening save/correction/cancellation outcomes. |
| Owning feature | Physical opening stock |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Owning feature reconciles a saved actor/request key and returns the durable outcome. Business query/lookup evidence: artifacts/api-server/backend/app/services/opening_stock.py:151,214 (work); artifacts/api-server/backend/app/services/opening_stock_corrections.py:83 (work) |
| Write consumers | Owning feature inserts encrypted terminal save/cancel outcomes atomically with mutations; see cited request service functions. |
| Runtime source evidence | artifacts/api-server/backend/app/services/opening_stock.py:151,203,214,218 (work); artifacts/api-server/backend/app/services/opening_stock_corrections.py:83,132 (work) |
| Background and operator consumers | No direct scheduled/operator reference found; shared backup/restore and migration tooling may still depend on it. |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | opening_stock_requests_immutable -> inventory_immutable [enabled=O]; opening_stock_requests_no_truncate -> inventory_immutable [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/opening_stock_models.py:22 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0050_opening_stock.py:22 |
| Creation revision | 0050_opening_stock |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.opening_stock_revisions`

| Field | Finding |
| --- | --- |
| Purpose | Append-only audited corrections to unused saved opening stock, preserving original source and expiry history. |
| Owning feature | Physical opening stock |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | History/current-revision readers and related business consumers: Business query/lookup evidence: artifacts/api-server/backend/app/services/inventory_ledger.py:213 (work) |
| Write consumers | Owning feature appends attributed revisions/events during authorized saves; original evidence is retained. |
| Runtime source evidence | artifacts/api-server/backend/app/services/inventory_ledger.py:213,214 (work); artifacts/api-server/backend/app/services/opening_stock.py:79 (retained_versions); artifacts/api-server/backend/app/services/opening_stock_corrections.py:110 (work) |
| Background and operator consumers | No direct scheduled/operator reference found; shared backup/restore and migration tooling may still depend on it. |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id); public.audit_events: FOREIGN KEY (event_id) REFERENCES audit_events(id); public.opening_stock: FOREIGN KEY (opening_id) REFERENCES opening_stock(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | opening_stock_revisions_immutable -> inventory_immutable [enabled=O]; opening_stock_revisions_no_truncate -> inventory_immutable [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/opening_stock_models.py:31 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0098_opening_corrections.py:12 |
| Creation revision | 0098_opening_corrections |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.order_draft_attachments`

| Field | Finding |
| --- | --- |
| Purpose | Draft-to-private-file association, retaining upload ownership without granting normal order sharing. |
| Owning feature | Creator-private incomplete orders |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Owning feature resolves linked members/files and enforces saved membership/ownership. Business query/lookup evidence: artifacts/api-server/backend/app/services/order_drafts.py:16 (protect_attachments); artifacts/api-server/backend/app/services/order_drafts.py:164 (references_and_files) |
| Write consumers | Owning feature creates/replaces the association rows during authorized parent saves; retained recipe membership is revision-specific. |
| Runtime source evidence | artifacts/api-server/backend/app/services/files.py:53 (get_record); artifacts/api-server/backend/app/services/lupin.py:303 (work); artifacts/api-server/backend/app/services/order_drafts.py:278 (complete); artifacts/api-server/backend/app/services/order_drafts.py:16,17 (protect_attachments); artifacts/api-server/backend/app/services/order_drafts.py:164 (references_and_files); artifacts/api-server/backend/app/services/order_drafts.py:210,212 (save) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:226 (_lock) |
| Outgoing relationships | public.order_drafts: FOREIGN KEY (draft_id) REFERENCES order_drafts(id); public.files: FOREIGN KEY (file_id) REFERENCES files(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Business/technical metadata; identifiers and history may still be sensitive |
| Model evidence | artifacts/api-server/backend/app/db/order_draft_models.py:32 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0082_order_drafts.py:28 |
| Creation revision | 0082_order_drafts |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.order_draft_requests`

| Field | Finding |
| --- | --- |
| Purpose | Durable actor-bound encrypted draft save, submission and cancellation/reconciliation responses. |
| Owning feature | Creator-private incomplete orders |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Owning feature reconciles a saved actor/request key and returns the durable outcome. Business query/lookup evidence: artifacts/api-server/backend/app/services/order_drafts.py:180 (save) |
| Write consumers | Owning feature inserts encrypted terminal save/cancel outcomes atomically with mutations; see cited request service functions. |
| Runtime source evidence | artifacts/api-server/backend/app/services/order_drafts.py:180,215 (save) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:226 (_lock); artifacts/api-server/backend/app/services/directory_rotation.py:519,527 (_order_payloads); artifacts/api-server/backend/app/services/directory_rotation.py:681 (batch); artifacts/api-server/backend/app/services/directory_rotation.py:764 (main) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id); public.order_drafts: FOREIGN KEY (draft_id) REFERENCES order_drafts(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/order_draft_models.py:38 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0082_order_drafts.py:31 |
| Creation revision | 0082_order_drafts |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.order_drafts`

| Field | Finding |
| --- | --- |
| Purpose | Creator-private encrypted incomplete Immunotherapy/Kits/Lupin documents with version and explicit final-submission linkage. |
| Owning feature | Creator-private incomplete orders |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/order_drafts.py:39 (find); artifacts/api-server/backend/app/services/order_drafts.py:53 (read); artifacts/api-server/backend/app/services/order_drafts.py:179 (save); artifacts/api-server/backend/app/services/unified_order_drafts.py:130,131,158 (listing) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/order_drafts.py:202 (save) |
| Runtime source evidence | artifacts/api-server/backend/app/services/order_drafts.py:39 (find); artifacts/api-server/backend/app/services/order_drafts.py:34,35 (owned); artifacts/api-server/backend/app/services/order_drafts.py:53,55,56 (read); artifacts/api-server/backend/app/services/order_drafts.py:179,202 (save); artifacts/api-server/backend/app/services/unified_order_drafts.py:130,131,132,133,134,158,159,160,161 (listing) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:226 (_lock); artifacts/api-server/backend/app/services/directory_rotation.py:518 (_order_payloads); artifacts/api-server/backend/app/services/directory_rotation.py:681 (batch); artifacts/api-server/backend/app/services/directory_rotation.py:764 (main) |
| Outgoing relationships | public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.mr_directory: FOREIGN KEY (mr_scope) REFERENCES mr_directory(id) |
| Incoming dependencies | public.order_draft_attachments (order_draft_attachments_draft_id_fkey); public.order_draft_requests (order_draft_requests_draft_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/order_draft_models.py:10 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0082_order_drafts.py:11 |
| Creation revision | 0082_order_drafts |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.order_event_templates`

| Field | Finding |
| --- | --- |
| Purpose | Shared Email/SMS/WABA order-event authoring templates and enablement metadata; provider and event gates still apply. |
| Owning feature | Order notifications and bell inbox |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/order_event_templates.py:45 (mutate); artifacts/api-server/backend/app/services/order_notifications.py:102 (emit) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/order_event_templates.py:58 (mutate) |
| Runtime source evidence | artifacts/api-server/backend/app/services/order_event_templates.py:26 (listing); artifacts/api-server/backend/app/services/order_event_templates.py:45,56,58 (mutate); artifacts/api-server/backend/app/services/order_notifications.py:102 (emit) |
| Background and operator consumers | artifacts/api-server/backend/app/services/order_notification_worker.py:83 (process_one) |
| Outgoing relationships | public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.users: FOREIGN KEY (updated_by) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/order_notification_models.py:84 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0079_order_notifications.py:65 |
| Creation revision | 0079_order_notifications |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.order_notification_alerts`

| Field | Finding |
| --- | --- |
| Purpose | Recipient-scoped in-app bell items and read state linked to order notification events. |
| Owning feature | Order notifications and bell inbox |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | order_notifications.feed and alert_row return recipient-scoped bell items. |
| Write consumers | order_notifications.emit inserts recipients' alerts; the scoped mark-read action updates read state. |
| Runtime source evidence | artifacts/api-server/backend/app/services/order_notifications.py:142,143 (alert_row); artifacts/api-server/backend/app/services/order_notifications.py:91 (emit); artifacts/api-server/backend/app/services/order_notifications.py:152,153,154,167 (feed) |
| Background and operator consumers | No direct scheduled/operator reference found; shared backup/restore and migration tooling may still depend on it. |
| Outgoing relationships | public.order_notification_events: FOREIGN KEY (event_id) REFERENCES order_notification_events(id) ON DELETE CASCADE; public.users: FOREIGN KEY (user_id) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | kind/order_id is polymorphic across the four order families, not a single enforced order FK |
| Triggers | None observed |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/order_notification_models.py:42 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0079_order_notifications.py:35 |
| Creation revision | 0079_order_notifications |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.order_notification_deliveries`

| Field | Finding |
| --- | --- |
| Purpose | Recipient/channel-specific notification delivery claims, configuration/template versions, leases and terminal outcomes. |
| Owning feature | Order notifications and bell inbox |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Notification reports, transport preparation and worker claims read recipient/channel delivery state. |
| Write consumers | order_notifications.emit records delivery/blocked decisions; order_notification_worker updates leases and terminal states, without replaying blocked or unknown history. |
| Runtime source evidence | artifacts/api-server/backend/app/services/order_notification_transport.py:184,185,186,187 (prepare); artifacts/api-server/backend/app/services/order_notifications.py:215,216,217 (delivery_report); artifacts/api-server/backend/app/services/order_notifications.py:115 (emit) |
| Background and operator consumers | artifacts/api-server/backend/app/services/order_notification_worker.py:24,25,26,27,28 (claim); artifacts/api-server/backend/app/services/order_notification_worker.py:48 (finish); artifacts/api-server/backend/app/services/order_notification_worker.py:70 (process_one); artifacts/api-server/backend/app/services/order_notification_worker.py:130,131 (prune) |
| Outgoing relationships | public.order_notification_events: FOREIGN KEY (event_id) REFERENCES order_notification_events(id) ON DELETE CASCADE; public.users: FOREIGN KEY (user_id) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | kind/order_id is polymorphic across the four order families, not a single enforced order FK |
| Triggers | None observed |
| Sensitive categories | Account/employee/representative linkage and attribution; Keyed equality indexes disclose matching/frequency |
| Model evidence | artifacts/api-server/backend/app/db/order_notification_models.py:56 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0079_order_notifications.py:44 |
| Creation revision | 0079_order_notifications |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.order_notification_events`

| Field | Finding |
| --- | --- |
| Purpose | Durable order-transition notification events with source-key deduplication and encrypted recipient/placement facts. |
| Owning feature | Order notifications and bell inbox |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | order_notifications feed/target/report and order_notification_worker resolve immutable event facts. |
| Write consumers | order_notifications.emit inserts deduplicated transition events; notifications do not rewrite saved order ownership. |
| Runtime source evidence | artifacts/api-server/backend/app/services/order_notifications.py:215 (delivery_report); artifacts/api-server/backend/app/services/order_notifications.py:49,50,63 (emit); artifacts/api-server/backend/app/services/order_notifications.py:153 (feed); artifacts/api-server/backend/app/services/order_notifications.py:195 (target) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:226 (_lock); artifacts/api-server/backend/app/services/directory_rotation.py:524 (_order_payloads); artifacts/api-server/backend/app/services/directory_rotation.py:681 (batch); artifacts/api-server/backend/app/services/directory_rotation.py:764 (main); artifacts/api-server/backend/app/services/order_notification_worker.py:75 (process_one); artifacts/api-server/backend/app/services/order_notification_worker.py:128,129,130,132,134 (prune) |
| Outgoing relationships | public.mr_profiles: FOREIGN KEY (placer_mr_id) REFERENCES mr_profiles(id); public.users: FOREIGN KEY (placer_user_id) REFERENCES users(id) |
| Incoming dependencies | public.order_notification_alerts (order_notification_alerts_event_id_fkey); public.order_notification_deliveries (order_notification_deliveries_event_id_fkey) |
| Logical relationships | kind/order_id is polymorphic across the four order families, not a single enforced order FK |
| Triggers | order_notification_event_immutable -> order_notification_immutable [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose) |
| Model evidence | artifacts/api-server/backend/app/db/order_notification_models.py:23 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0079_order_notifications.py:21 |
| Creation revision | 0079_order_notifications |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.order_notification_origins`

| Field | Finding |
| --- | --- |
| Purpose | Immutable encrypted placing-actor/recipient origin evidence for a saved order. |
| Owning feature | Order notifications and bell inbox |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | order_notifications.placing_identity reads immutable saved placing-user/MR evidence for recipient ownership. |
| Write consumers | Order creation paths establish the origin row when placing a new order; rotation preserves the encrypted origin. |
| Runtime source evidence | artifacts/api-server/backend/app/services/order_notifications.py:23,34 (placing_identity) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:226 (_lock); artifacts/api-server/backend/app/services/directory_rotation.py:523 (_order_payloads); artifacts/api-server/backend/app/services/directory_rotation.py:681 (batch); artifacts/api-server/backend/app/services/directory_rotation.py:764 (main) |
| Outgoing relationships | public.mr_profiles: FOREIGN KEY (mr_id) REFERENCES mr_profiles(id); public.users: FOREIGN KEY (user_id) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | kind/order_id is polymorphic across the four order families, not a single enforced order FK |
| Triggers | order_notification_origin_immutable -> order_notification_immutable [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/order_notification_models.py:12 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0079_order_notifications.py:13 |
| Creation revision | 0079_order_notifications |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.patient_directory`

| Field | Finding |
| --- | --- |
| Purpose | One-to-one clinical/contact extension of a core patient, including linked doctor, demographics and instruction language. |
| Owning feature | Patient Master |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/domain.py:137 (assign_patient); artifacts/api-server/backend/app/services/patients.py:158 (find); artifacts/api-server/backend/app/services/patients.py:265 (unique); artifacts/api-server/backend/app/services/spt.py:279 (work) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/patients.py:296 (_insert) |
| Runtime source evidence | artifacts/api-server/backend/app/services/domain.py:137 (assign_patient); artifacts/api-server/backend/app/services/immunotherapy.py:26 (<module>); artifacts/api-server/backend/app/services/mr_dashboard.py:70,71 (work); artifacts/api-server/backend/app/services/mr_orders.py:91 (reference_scope); artifacts/api-server/backend/app/services/patient_transfer.py:209,212 (work); artifacts/api-server/backend/app/services/patients.py:296 (_insert); +6 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_inventory.py:12,33,40 (<module>); artifacts/api-server/backend/app/services/directory_rotation.py:392 (_inventory); artifacts/api-server/backend/app/services/directory_rotation.py:114 (_lock); artifacts/api-server/backend/app/services/directory_rotation.py:325,329 (_normalizations); artifacts/api-server/backend/app/services/directory_rotation.py:335 (_values); artifacts/api-server/backend/app/services/directory_staging.py:211 (_inventory); +6 additional function groups in Evidence |
| Outgoing relationships | public.users: FOREIGN KEY (deleted_by) REFERENCES users(id); public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.doctor_directory: FOREIGN KEY ("doctorId") REFERENCES doctor_directory(id); public.patients: FOREIGN KEY (id) REFERENCES patients(id); public.users: FOREIGN KEY (updated_by) REFERENCES users(id) |
| Incoming dependencies | public.immunotherapy_orders (immunotherapy_orders_patient_id_fkey); public.kits_orders (kits_orders_patient_id_fkey); public.lupin_order_patients (lupin_order_patients_patient_id_fkey); public.spt_order_patients (spt_order_patients_master_patient_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | directory_crypto_write_guard -> directory_crypto_write_guard [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution; Keyed equality indexes disclose matching/frequency |
| Model evidence | artifacts/api-server/backend/app/db/patient_models.py:11 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0020_patient_directory.py:12 |
| Creation revision | 0020_patient_directory |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.patients`

| Field | Finding |
| --- | --- |
| Purpose | Core patient ownership, activation and version state, with at most one assigned MR for private-file authorization. |
| Owning feature | Identity, authentication and security history |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/api/v1/immunotherapy.py:167 (next_dosage); artifacts/api-server/backend/app/schemas/master_validation.py:184 (master_field_errors); artifacts/api-server/backend/app/services/domain.py:131,147 (assign_patient); artifacts/api-server/backend/app/services/immunotherapy.py:552 (choice); artifacts/api-server/backend/app/services/immunotherapy.py:180 (eligible); artifacts/api-server/backend/app/services/immunotherapy.py:246 (resolved); +8 additional function groups in Evidence |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/domain.py:118 (create_patient); artifacts/api-server/backend/app/services/patients.py:290 (_insert) |
| Runtime source evidence | artifacts/api-server/backend/app/api/v1/immunotherapy.py:167 (next_dosage); artifacts/api-server/backend/app/schemas/master_validation.py:184 (master_field_errors); artifacts/api-server/backend/app/services/domain.py:128,131,147,148 (assign_patient); artifacts/api-server/backend/app/services/domain.py:114,118 (create_patient); artifacts/api-server/backend/app/services/file_policy.py:167 (authorize); artifacts/api-server/backend/app/services/immunotherapy.py:552 (choice); +12 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/main.py:307 (validation_error); artifacts/api-server/backend/app/services/directory_rotation.py:361 (_inventory); artifacts/api-server/backend/app/services/directory_rotation.py:114 (_lock); artifacts/api-server/backend/app/services/directory_rotation.py:554 (_order_payloads); artifacts/api-server/backend/app/services/directory_staging.py:189,202,207 (_inventory); artifacts/api-server/backend/app/services/directory_staging.py:41 (_lock); +7 additional function groups in Evidence |
| Outgoing relationships | public.mr_profiles: FOREIGN KEY (assigned_mr_id) REFERENCES mr_profiles(id) |
| Incoming dependencies | public.files (files_patient_id_fkey); public.patient_directory (patient_directory_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | directory_crypto_write_guard -> directory_crypto_write_guard [enabled=O] |
| Sensitive categories | Business/technical metadata; identifiers and history may still be sensitive |
| Model evidence | artifacts/api-server/backend/app/db/models.py:177 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0003_system_identity_domain.py:51 |
| Creation revision | 0003_system_domain |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.pr_batch_allocations`

| Field | Finding |
| --- | --- |
| Purpose | Actor-bound durable Purchase Received batch reservations and retry evidence; numbering can legitimately leave gaps. |
| Owning feature | Purchase Received batch numbering |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Owning feature reconciles a saved actor/request key and returns the durable outcome. Business query/lookup evidence: artifacts/api-server/backend/app/services/pr_batches.py:73 (work) |
| Write consumers | Owning feature inserts encrypted terminal save/cancel outcomes atomically with mutations; see cited request service functions. |
| Runtime source evidence | artifacts/api-server/backend/app/services/pr_batches.py:73,114 (work) |
| Background and operator consumers | scripts/activate-development-0045.py:22 (<module>); scripts/prepare-batch-settings-recovery.py:26 (<module>) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/pr_batch_models.py:27 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0045_pr_batch_numbers.py:24 |
| Creation revision | 0045_pr_batch_numbers |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.pr_batch_counters`

| Field | Finding |
| --- | --- |
| Purpose | Scoped batch sequence values used for concurrent, non-reused Purchase Received number allocation. |
| Owning feature | Purchase Received batch numbering |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/pr_batches.py:102 (work) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/pr_batches.py:101 (work) |
| Runtime source evidence | artifacts/api-server/backend/app/services/pr_batches.py:101,102 (work) |
| Background and operator consumers | scripts/activate-development-0045.py:22 (<module>); scripts/prepare-batch-settings-recovery.py:26 (<module>) |
| Outgoing relationships | No outgoing FK declared. |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Business/technical metadata; identifiers and history may still be sensitive |
| Model evidence | artifacts/api-server/backend/app/db/pr_batch_models.py:20 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0045_pr_batch_numbers.py:20 |
| Creation revision | 0045_pr_batch_numbers |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.pr_batch_settings`

| Field | Finding |
| --- | --- |
| Purpose | Encrypted protected batch-number format/manual-versus-automatic policy and version evidence. |
| Owning feature | Purchase Received batch numbering |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | pr_batches.settings_row reads and locks the singleton; callers project policy and allocate numbers. |
| Write consumers | Batch-policy API updates the loaded settings row under lock; migration creates the initial manual-policy singleton. |
| Runtime source evidence | artifacts/api-server/backend/app/services/pr_batches.py:26 (settings_row) |
| Background and operator consumers | artifacts/api-server/backend/app/fresh_install.py:351,353,356 (migration_owned_tables); scripts/activate-development-0045.py:22 (<module>); scripts/activate-development-0045.py:66 (postconditions); scripts/prepare-batch-settings-recovery.py:26 (<module>); scripts/prepare-batch-settings-recovery.py:201 (main) |
| Outgoing relationships | No outgoing FK declared. |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose) |
| Model evidence | artifacts/api-server/backend/app/db/pr_batch_models.py:9 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0045_pr_batch_numbers.py:12 |
| Creation revision | 0045_pr_batch_numbers |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.procurement_documents`

| Field | Finding |
| --- | --- |
| Purpose | Encrypted canonical saved PO/PR document revision models, including template/date presentation snapshots tied to audit events. |
| Owning feature | Saved PO/PR document revisions |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | History/current-revision readers and related business consumers: Business query/lookup evidence: artifacts/api-server/backend/app/services/procurement_documents.py:75 (document_data); artifacts/api-server/backend/app/services/procurement_documents.py:89,110 (history_data) |
| Write consumers | Owning feature appends attributed revisions/events during authorized saves; original evidence is retained. |
| Runtime source evidence | artifacts/api-server/backend/app/services/procurement_documents.py:65 (archive); artifacts/api-server/backend/app/services/procurement_documents.py:74,75 (document_data); artifacts/api-server/backend/app/services/procurement_documents.py:89,90,110,111,112,113 (history_data); artifacts/api-server/backend/app/services/procurement_documents.py:52,53 (latest_row) |
| Background and operator consumers | No direct scheduled/operator reference found; shared backup/restore and migration tooling may still depend on it. |
| Outgoing relationships | public.audit_events: FOREIGN KEY (event_id) REFERENCES audit_events(id); public.purchase_orders: FOREIGN KEY (po_id) REFERENCES purchase_orders(id); public.purchase_receipts: FOREIGN KEY (pr_id) REFERENCES purchase_receipts(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | procurement_document_immutable -> guard_procurement_document [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose) |
| Model evidence | artifacts/api-server/backend/app/db/procurement_document_models.py:9 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0064_procurement_documents.py:12 |
| Creation revision | 0064_procurement_documents |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.product_assemblies`

| Field | Finding |
| --- | --- |
| Purpose | Recorded assembly events and encrypted source-lot/recipe evidence for consuming components and creating composite stock. |
| Owning feature | Composite Product Master and stock assembly |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/inventory_ledger.py:239 (work); artifacts/api-server/backend/app/services/products.py:375 (work) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/products.py:347 (work) |
| Runtime source evidence | artifacts/api-server/backend/app/services/inventory_ledger.py:239 (work); artifacts/api-server/backend/app/services/products.py:170 (summary); artifacts/api-server/backend/app/services/products.py:243,347,375 (work) |
| Background and operator consumers | artifacts/api-server/backend/app/services/quantity_precision_transition.py:75,105 (prepare) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id); public.audit_events: FOREIGN KEY (event_id) REFERENCES audit_events(id); public.storage_locations: FOREIGN KEY (location_id) REFERENCES storage_locations(id); public.combo_products: FOREIGN KEY (product_id) REFERENCES combo_products(id); public.combo_product_revisions: FOREIGN KEY (revision_id) REFERENCES combo_product_revisions(id) |
| Incoming dependencies | public.inventory_lots (inventory_lots_assembly_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | product_assemblies_immutable -> inventory_immutable [enabled=O]; product_assemblies_no_truncate -> inventory_immutable [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/product_models.py:46 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0047_stock_products.py:44 |
| Creation revision | 0047_stock_products |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.product_categories`

| Field | Finding |
| --- | --- |
| Purpose | Shared product-category names, descriptions and retained historical catalogue prices; current configured combination MRP is separate. |
| Owning feature | Product Category Master |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/allergens.py:62 (projection); artifacts/api-server/backend/app/services/combination_pricing.py:116 (all_category_scope); artifacts/api-server/backend/app/services/combination_pricing.py:90 (scope); artifacts/api-server/backend/app/services/combination_pricing.py:62 (work); artifacts/api-server/backend/app/services/immunotherapy_count_pricing.py:61 (quote); artifacts/api-server/backend/app/services/immunotherapy_extract.py:31 (category); +6 additional function groups in Evidence |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/product_categories.py:92 (insert) |
| Runtime source evidence | artifacts/api-server/backend/app/services/allergen_transfer.py:199 (resolve); artifacts/api-server/backend/app/services/allergens.py:16 (<module>); artifacts/api-server/backend/app/services/allergens.py:62 (projection); artifacts/api-server/backend/app/services/allergens.py:145 (validate_references); artifacts/api-server/backend/app/services/combination_pricing.py:116,117,118 (all_category_scope); artifacts/api-server/backend/app/services/combination_pricing.py:87,90 (scope); +12 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/services/reference_privacy_migration.py:68 (backfill); artifacts/api-server/backend/app/services/reference_privacy_migration.py:19 (prepare); scripts/activate-development-0044.py:78,81 (data_inventory); scripts/seed-master-data.py:63 (<module>); scripts/seed-master-data.py:314 (main) |
| Outgoing relationships | public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.users: FOREIGN KEY (deleted_by) REFERENCES users(id); public.users: FOREIGN KEY (updated_by) REFERENCES users(id) |
| Incoming dependencies | public.allergen_products (allergen_products_category_id_fkey); public.immunotherapy_extract_settings (immunotherapy_extract_settings_category_id_fkey); public.it_combination_rule_status (it_combination_rule_status_category_id_fkey); public.it_combination_tariffs (it_combination_tariffs_category_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/product_category_models.py:12 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0018_product_categories.py:12 |
| Creation revision | 0018_product_categories |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.product_requests`

| Field | Finding |
| --- | --- |
| Purpose | Actor-bound durable assembly/catalogue request outcomes, allowing safe retry or cancellation after an uncertain response. |
| Owning feature | Composite Product Master and stock assembly |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Owning feature reconciles a saved actor/request key and returns the durable outcome. Business query/lookup evidence: artifacts/api-server/backend/app/services/products.py:53 (retry_result); artifacts/api-server/backend/app/services/products.py:70 (work) |
| Write consumers | Owning feature inserts encrypted terminal save/cancel outcomes atomically with mutations; see cited request service functions. |
| Runtime source evidence | artifacts/api-server/backend/app/services/products.py:53 (retry_result); artifacts/api-server/backend/app/services/products.py:63 (save_retry); artifacts/api-server/backend/app/services/products.py:70,74 (work) |
| Background and operator consumers | No direct scheduled/operator reference found; shared backup/restore and migration tooling may still depend on it. |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | product_requests_immutable -> inventory_immutable [enabled=O]; product_requests_no_truncate -> inventory_immutable [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/product_models.py:59 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0047_stock_products.py:55 |
| Creation revision | 0047_stock_products |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.purchase_order_audit`

| Field | Finding |
| --- | --- |
| Purpose | Retained encrypted Purchase Order revision/audit events with actor, record version and saved financial history. |
| Owning feature | Purchase Orders |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | History/current-revision readers and related business consumers: Business query/lookup evidence: artifacts/api-server/backend/app/services/purchase_orders.py:351 (work) |
| Write consumers | Owning feature appends attributed revisions/events during authorized saves; original evidence is retained. |
| Runtime source evidence | artifacts/api-server/backend/app/services/procurement_documents.py:87 (history_data); artifacts/api-server/backend/app/services/purchase_orders.py:187 (audit); artifacts/api-server/backend/app/services/purchase_orders.py:345 (overview_data); artifacts/api-server/backend/app/services/purchase_orders.py:351,354,356,365 (work) |
| Background and operator consumers | scripts/activate-purchase-orders-development.py:25 (<module>) |
| Outgoing relationships | public.audit_events: FOREIGN KEY (event_id) REFERENCES audit_events(id); public.purchase_orders: FOREIGN KEY (order_id) REFERENCES purchase_orders(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose) |
| Model evidence | artifacts/api-server/backend/app/db/purchase_order_models.py:48 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0038_purchase_orders.py:43 |
| Creation revision | 0038_purchase_orders |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.purchase_order_lines`

| Field | Finding |
| --- | --- |
| Purpose | Saved procurement line identities, catalogue links and ordered quantities/prices used by receiving and stock provenance. |
| Owning feature | Purchase Orders |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/inventory_ledger.py:34 (procurement); artifacts/api-server/backend/app/services/pr_batches.py:93 (work) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/purchase_orders.py:208 (persist_lines) |
| Runtime source evidence | artifacts/api-server/backend/app/services/inventory_ledger.py:34,35 (procurement); artifacts/api-server/backend/app/services/pr_batches.py:93,94 (work); artifacts/api-server/backend/app/services/purchase_orders.py:344 (overview_data); artifacts/api-server/backend/app/services/purchase_orders.py:194,208 (persist_lines); artifacts/api-server/backend/app/services/purchase_orders.py:63 (projection); artifacts/api-server/backend/app/services/purchase_orders.py:320,329,381 (work) |
| Background and operator consumers | artifacts/api-server/backend/app/services/quantity_precision_transition.py:71,125 (prepare); scripts/activate-purchase-orders-development.py:25 (<module>) |
| Outgoing relationships | public.purchase_orders: FOREIGN KEY (order_id) REFERENCES purchase_orders(id); public.allergen_products: FOREIGN KEY (product_id) REFERENCES allergen_products(id) |
| Incoming dependencies | public.inventory_lots (inventory_lots_line_id_fkey); public.purchase_receipt_sources (purchase_receipt_sources_line_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Business/technical metadata; identifiers and history may still be sensitive |
| Model evidence | artifacts/api-server/backend/app/db/purchase_order_models.py:38 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0038_purchase_orders.py:35 |
| Creation revision | 0038_purchase_orders |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.purchase_order_requests`

| Field | Finding |
| --- | --- |
| Purpose | Durable actor-bound Purchase Order mutation outcomes and request digests for duplicate-safe retries. |
| Owning feature | Purchase Orders |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Owning feature reconciles a saved actor/request key and returns the durable outcome. Business query/lookup evidence: artifacts/api-server/backend/app/services/purchase_orders.py:232 (work) |
| Write consumers | Owning feature inserts encrypted terminal save/cancel outcomes atomically with mutations; see cited request service functions. |
| Runtime source evidence | artifacts/api-server/backend/app/services/purchase_orders.py:232,293 (work) |
| Background and operator consumers | scripts/activate-purchase-orders-development.py:26 (<module>) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/purchase_order_models.py:59 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0038_purchase_orders.py:51 |
| Creation revision | 0038_purchase_orders |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.purchase_orders`

| Field | Finding |
| --- | --- |
| Purpose | Versioned procurement order headers, Vendor, destination, status, saved supply/tax policy and exact financial snapshots. |
| Owning feature | Purchase Orders |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/inventory_ledger.py:39 (procurement); artifacts/api-server/backend/app/services/purchase_orders.py:174 (find); artifacts/api-server/backend/app/services/purchase_orders.py:342 (overview_data); artifacts/api-server/backend/app/services/purchase_orders.py:314,368,379 (work); artifacts/api-server/backend/app/services/purchase_received.py:311 (work) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/purchase_orders.py:259 (work) |
| Runtime source evidence | artifacts/api-server/backend/app/services/inventory_ledger.py:39 (procurement); artifacts/api-server/backend/app/services/purchase_orders.py:174 (find); artifacts/api-server/backend/app/services/purchase_orders.py:342,343,344 (overview_data); artifacts/api-server/backend/app/services/purchase_orders.py:259,314,316,318,320,322,324,327,328,329,330,336,337,368,369,370,379 (work); artifacts/api-server/backend/app/services/purchase_received.py:311,313,314 (work) |
| Background and operator consumers | artifacts/api-server/backend/app/fresh_install.py:136 (catalog); artifacts/api-server/backend/app/services/quantity_precision_transition.py:71 (prepare); scripts/activate-purchase-orders-development.py:25 (<module>) |
| Outgoing relationships | public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.storage_locations: FOREIGN KEY (location_id) REFERENCES storage_locations(id); public.vendors: FOREIGN KEY (vendor_id) REFERENCES vendors(id) |
| Incoming dependencies | public.procurement_documents (procurement_documents_po_id_fkey); public.purchase_order_audit (purchase_order_audit_order_id_fkey); public.purchase_order_lines (purchase_order_lines_order_id_fkey); public.purchase_receipts (purchase_receipts_po_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/purchase_order_models.py:11 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0038_purchase_orders.py:13 |
| Creation revision | 0038_purchase_orders |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.purchase_receipt_history`

| Field | Finding |
| --- | --- |
| Purpose | Immutable encrypted receipt revision evidence and saved post-receipt balance snapshots. |
| Owning feature | Purchase Received |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | History/current-revision readers and related business consumers: Business query/lookup evidence: artifacts/api-server/backend/app/services/inventory_ledger.py:51 (procurement); artifacts/api-server/backend/app/services/inventory_ledger.py:136 (work); artifacts/api-server/backend/app/services/procurement_documents.py:100 (history_data); artifacts/api-server/backend/app/services/purchase_received.py:277 (work) |
| Write consumers | Owning feature appends attributed revisions/events during authorized saves; original evidence is retained. |
| Runtime source evidence | artifacts/api-server/backend/app/services/inventory_ledger.py:51,52 (procurement); artifacts/api-server/backend/app/services/inventory_ledger.py:136,137 (work); artifacts/api-server/backend/app/services/procurement_documents.py:87,100,101 (history_data); artifacts/api-server/backend/app/services/purchase_received.py:215,277,278 (work) |
| Background and operator consumers | scripts/activate-development-0044.py:24 (<module>) |
| Outgoing relationships | public.audit_events: FOREIGN KEY (event_id) REFERENCES audit_events(id); public.purchase_receipts: FOREIGN KEY (receipt_id) REFERENCES purchase_receipts(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose) |
| Model evidence | artifacts/api-server/backend/app/db/purchase_received_models.py:39 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0044_purchase_received.py:33 |
| Creation revision | 0044_purchase_received |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.purchase_receipt_requests`

| Field | Finding |
| --- | --- |
| Purpose | Durable actor-bound encrypted receipt mutation outcomes, including uncertain-save reconciliation. |
| Owning feature | Purchase Received |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Owning feature reconciles a saved actor/request key and returns the durable outcome. Business query/lookup evidence: artifacts/api-server/backend/app/services/purchase_received.py:169,331 (work) |
| Write consumers | Owning feature inserts encrypted terminal save/cancel outcomes atomically with mutations; see cited request service functions. |
| Runtime source evidence | artifacts/api-server/backend/app/services/purchase_received.py:169,219,331,334 (work) |
| Background and operator consumers | scripts/activate-development-0044.py:24 (<module>) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/purchase_received_models.py:46 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0044_purchase_received.py:37 |
| Creation revision | 0044_purchase_received |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.purchase_receipt_sources`

| Field | Finding |
| --- | --- |
| Purpose | Receipt-to-PO-line source links used to reconcile ordered/received quantities and initialize inventory. |
| Owning feature | Purchase Received |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/inventory.py:326 (validate_initialization); artifacts/api-server/backend/app/services/purchase_received.py:207 (work) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/purchase_received.py:208 (work) |
| Runtime source evidence | artifacts/api-server/backend/app/services/inventory.py:326 (validate_initialization); artifacts/api-server/backend/app/services/purchase_received.py:207,208 (work) |
| Background and operator consumers | artifacts/api-server/backend/app/services/quantity_precision_transition.py:71 (prepare); scripts/activate-development-0044.py:23 (<module>) |
| Outgoing relationships | public.purchase_order_lines: FOREIGN KEY (line_id) REFERENCES purchase_order_lines(id); public.allergen_products: FOREIGN KEY (product_id) REFERENCES allergen_products(id); public.purchase_receipts: FOREIGN KEY (receipt_id) REFERENCES purchase_receipts(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Business/technical metadata; identifiers and history may still be sensitive |
| Model evidence | artifacts/api-server/backend/app/db/purchase_received_models.py:32 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0044_purchase_received.py:29 |
| Creation revision | 0044_purchase_received |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.purchase_receipts`

| Field | Finding |
| --- | --- |
| Purpose | Saved Purchase Received headers with encrypted accepted/rejected quantities, batch, expiry and historical source evidence. |
| Owning feature | Purchase Received |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/inventory_ledger.py:48 (procurement); artifacts/api-server/backend/app/services/inventory_ledger.py:252 (work); artifacts/api-server/backend/app/services/purchase_orders.py:64,65 (projection); artifacts/api-server/backend/app/services/purchase_orders.py:242,243 (work); artifacts/api-server/backend/app/services/purchase_received.py:83 (get_row); artifacts/api-server/backend/app/services/purchase_received.py:228 (query_data) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/purchase_received.py:191 (work) |
| Runtime source evidence | artifacts/api-server/backend/app/services/inventory.py:247,248,249 (coverage); artifacts/api-server/backend/app/services/inventory.py:263 (work); artifacts/api-server/backend/app/services/inventory_ledger.py:48,49 (procurement); artifacts/api-server/backend/app/services/inventory_ledger.py:252 (work); artifacts/api-server/backend/app/services/purchase_orders.py:64,65 (projection); artifacts/api-server/backend/app/services/purchase_orders.py:242,243 (work); +4 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/fresh_install.py:140 (catalog); artifacts/api-server/backend/app/services/quantity_precision_transition.py:71,114 (prepare); scripts/activate-development-0044.py:23 (<module>); scripts/initialize-inventory.py:143,175,177 (main) |
| Outgoing relationships | public.storage_locations: FOREIGN KEY (location_id) REFERENCES storage_locations(id); public.purchase_orders: FOREIGN KEY (po_id) REFERENCES purchase_orders(id); public.staff_profiles: FOREIGN KEY (staff_id) REFERENCES staff_profiles(id); public.vendors: FOREIGN KEY (vendor_id) REFERENCES vendors(id) |
| Incoming dependencies | public.inventory_lots (inventory_lots_receipt_id_fkey); public.inventory_receipt_states (inventory_receipt_states_receipt_id_fkey); public.procurement_documents (procurement_documents_pr_id_fkey); public.purchase_receipt_history (purchase_receipt_history_receipt_id_fkey); public.purchase_receipt_sources (purchase_receipt_sources_receipt_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose) |
| Model evidence | artifacts/api-server/backend/app/db/purchase_received_models.py:11 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0044_purchase_received.py:13 |
| Creation revision | 0044_purchase_received |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.quantity_precision_boundary`

| Field | Finding |
| --- | --- |
| Purpose | Singleton append-only two-decimal transition checkpoint and encrypted integrity evidence required by current quantity policy. |
| Owning feature | Two-decimal quantity transition and historical interpretation |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | quantity_precision.ready checks the policy checkpoint before quantity-coupled operations. |
| Write consumers | quantity_precision_transition.apply inserts transition evidence through the migration/operator path. |
| Runtime source evidence | artifacts/api-server/backend/app/services/quantity_precision.py:36 (checkpoints); artifacts/api-server/backend/app/services/quantity_precision.py:27 (ready) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:173 (_lock); artifacts/api-server/backend/app/services/quantity_precision_transition.py:345 (apply) |
| Outgoing relationships | No outgoing FK declared. |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | quantity_precision_immutable -> inventory_immutable [enabled=O]; quantity_precision_no_truncate -> inventory_immutable [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose) |
| Model evidence | artifacts/api-server/backend/app/db/quantity_precision_models.py:11 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0092_quantity_hundredths.py:16 |
| Creation revision | 0092_quantity_hundredths |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.quantity_precision_locations`

| Field | Finding |
| --- | --- |
| Purpose | Original, normalized and residual quantities at the reviewed source/location precision boundary; not live stock balances. |
| Owning feature | Two-decimal quantity transition and historical interpretation |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Retained historical / audit use |
| Confidence | High (transition writer and retained consumers) |
| Classification evidence | Immutable original/normalized precision evidence; rare transition writes are not ordinary CRUD. |
| Read consumers | quantity_precision reads original/normalized/residual boundaries for source and on-hand reconciliation. |
| Write consumers | quantity_precision_transition.apply writes immutable transition checkpoints. |
| Runtime source evidence | artifacts/api-server/backend/app/services/quantity_precision.py:36 (checkpoints); artifacts/api-server/backend/app/services/quantity_precision.py:51 (source_residual) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:173 (_lock); artifacts/api-server/backend/app/services/quantity_precision_transition.py:350 (apply) |
| Outgoing relationships | No outgoing FK declared. |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | resource/source/purpose identifiers include logical correlations not fully represented by FKs |
| Triggers | quantity_precision_immutable -> inventory_immutable [enabled=O]; quantity_precision_no_truncate -> inventory_immutable [enabled=O] |
| Sensitive categories | Business/technical metadata; identifiers and history may still be sensitive |
| Model evidence | artifacts/api-server/backend/app/db/quantity_precision_models.py:21 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0092_quantity_hundredths.py:23 |
| Creation revision | 0092_quantity_hundredths |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.quantity_precision_snapshots`

| Field | Finding |
| --- | --- |
| Purpose | Immutable original and normalized encrypted document evidence used to read historical quantities without rewriting originals. |
| Owning feature | Two-decimal quantity transition and historical interpretation |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Retained historical / audit use |
| Confidence | High (transition writer and retained consumers) |
| Classification evidence | Immutable original/normalized precision evidence; rare transition writes are not ordinary CRUD. |
| Read consumers | quantity_precision and procurement readers resolve normalized historical document snapshots. |
| Write consumers | quantity_precision_transition.apply records original and normalized archives once. |
| Runtime source evidence | artifacts/api-server/backend/app/services/purchase_orders.py:83 (operational_line); artifacts/api-server/backend/app/services/quantity_precision.py:15 (ciphertext) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:477,491 (_inventory); artifacts/api-server/backend/app/services/directory_rotation.py:173 (_lock); artifacts/api-server/backend/app/services/quantity_precision_transition.py:355 (apply) |
| Outgoing relationships | No outgoing FK declared. |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | resource/source/purpose identifiers include logical correlations not fully represented by FKs |
| Triggers | quantity_precision_immutable -> inventory_immutable [enabled=O]; quantity_precision_no_truncate -> inventory_immutable [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose) |
| Model evidence | artifacts/api-server/backend/app/db/quantity_precision_models.py:36 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0092_quantity_hundredths.py:34 |
| Creation revision | 0092_quantity_hundredths |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.quantity_precision_thresholds`

| Field | Finding |
| --- | --- |
| Purpose | Original/normalized/residual allergen threshold values archived by the quantity transition; retained provenance, not a live threshold lookup. |
| Owning feature | Two-decimal quantity transition and historical interpretation |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Retained historical / audit use |
| Confidence | High (transition writer and retained consumers) |
| Classification evidence | Immutable original/normalized precision evidence; rare transition writes are not ordinary CRUD. |
| Read consumers | Readiness probes the schema; directory rotation locks its retained archive. No normal business reader found. |
| Write consumers | quantity_precision_transition.apply archives original/normalized/residual thresholds; migration-only business writer. |
| Runtime source evidence | No ordinary business source consumer; see background/operator and migration evidence. |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:173 (_lock); artifacts/api-server/backend/app/services/quantity_precision_transition.py:365 (apply) |
| Outgoing relationships | public.allergen_products: FOREIGN KEY (allergen_id) REFERENCES allergen_products(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | quantity_precision_immutable -> inventory_immutable [enabled=O]; quantity_precision_no_truncate -> inventory_immutable [enabled=O] |
| Sensitive categories | Business/technical metadata; identifiers and history may still be sensitive |
| Model evidence | artifacts/api-server/backend/app/db/quantity_precision_models.py:45 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0092_quantity_hundredths.py:40 |
| Creation revision | 0092_quantity_hundredths |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.refresh_sessions`

| Field | Finding |
| --- | --- |
| Purpose | Hashed rotating refresh-credential history, session-owner binding, replacement links and absolute family expiry; retains revoked legacy history. |
| Owning feature | Identity, authentication and security history |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/repositories/sessions.py:48 (get_credential); artifacts/api-server/backend/app/services/auth.py:524 (refresh_session); artifacts/api-server/backend/app/services/auth.py:388 (rotate_refresh) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/repositories/sessions.py:189 (replace_active_sessions); artifacts/api-server/backend/app/repositories/sessions.py:137 (revoke_session); artifacts/api-server/backend/app/services/auth.py:313 (create_refresh) |
| Runtime source evidence | artifacts/api-server/backend/app/repositories/sessions.py:47,48,49 (get_credential); artifacts/api-server/backend/app/repositories/sessions.py:189,190 (replace_active_sessions); artifacts/api-server/backend/app/repositories/sessions.py:137,139,140 (revoke_session); artifacts/api-server/backend/app/services/auth.py:313 (create_refresh); artifacts/api-server/backend/app/services/auth.py:523,524,525 (refresh_session); artifacts/api-server/backend/app/services/auth.py:387,388,392 (rotate_refresh) |
| Background and operator consumers | artifacts/api-server/backend/app/initialize_database.py:55,57 (empty_retirement); artifacts/api-server/backend/app/services/account_migration.py:122 (prepare); artifacts/api-server/backend/app/services/organization_retirement.py:176,182,183,203,216,240 (catalog); artifacts/api-server/backend/app/services/organization_retirement.py:404 (load_backup); artifacts/api-server/backend/app/services/organization_retirement.py:64 (lock); artifacts/api-server/backend/app/services/organization_retirement.py:278,317,327 (preflight); +2 additional function groups in Evidence |
| Outgoing relationships | public.refresh_sessions: FOREIGN KEY (replaced_by_id) REFERENCES refresh_sessions(id); public.auth_sessions: FOREIGN KEY (session_id, user_id) REFERENCES auth_sessions(id, user_id); public.users: FOREIGN KEY (user_id) REFERENCES users(id) |
| Incoming dependencies | public.refresh_sessions (fk_refresh_sessions_replaced_by_id_refresh_sessions) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Authentication/security identifiers or credential digests; never export row values; Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/models.py:111 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0001_identity_foundation.py:49 |
| Creation revision | 0001_identity |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.role_hostnames`

| Field | Finding |
| --- | --- |
| Purpose | Saved exact hostname-to-portal-role assignments for domain admission and independently approved recovery routing. |
| Owning feature | Role hostname Settings |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/api/v1/role_urls.py:218,259 (domain_action); artifacts/api-server/backend/app/api/v1/role_urls.py:92 (mutate); artifacts/api-server/backend/app/api/v1/role_urls.py:176 (primary); artifacts/api-server/backend/app/services/domain_policy.py:21 (admitted) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/api/v1/role_urls.py:106 (mutate) |
| Runtime source evidence | artifacts/api-server/backend/app/api/v1/role_urls.py:218,259 (domain_action); artifacts/api-server/backend/app/api/v1/role_urls.py:77 (listing); artifacts/api-server/backend/app/api/v1/role_urls.py:92,106 (mutate); artifacts/api-server/backend/app/api/v1/role_urls.py:176 (primary); artifacts/api-server/backend/app/api/v1/role_urls.py:62 (resolve); artifacts/api-server/backend/app/services/domain_policy.py:21,22 (admitted) |
| Background and operator consumers | artifacts/api-server/backend/app/fresh_install.py:295 (finalize); scripts/diagnose-portal-runtime.py:101,107,112,140,141 (diagnose); scripts/operator-hostnames.py:118 (inspect_database); scripts/operator-hostnames.py:175,180,182,185,190,196 (verify_result) |
| Outgoing relationships | public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.users: FOREIGN KEY (updated_by) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/role_url_models.py:10 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0031_role_hostnames.py:12 |
| Creation revision | 0031_role_hostnames |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.sales_targets`

| Field | Finding |
| --- | --- |
| Purpose | Shared MR quarterly budgets for consecutive April–March financial years, with exact monetary validation and retained soft deletion. Not sales achievements. |
| Owning feature | MR Sales Targets and reporting |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/mr_sales.py:44 (target_for_year); artifacts/api-server/backend/app/services/sales_target_transfer.py:132,221 (work); artifacts/api-server/backend/app/services/sales_targets.py:248 (find); artifacts/api-server/backend/app/services/sales_targets.py:163,167,202,203 (work) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/sales_targets.py:231 (insert) |
| Runtime source evidence | artifacts/api-server/backend/app/services/mr_sales.py:44,45,46,47 (target_for_year); artifacts/api-server/backend/app/services/mr_sales.py:87 (work); artifacts/api-server/backend/app/services/sales_target_transfer.py:132,133,219,221,222 (work); artifacts/api-server/backend/app/services/sales_targets.py:248 (find); artifacts/api-server/backend/app/services/sales_targets.py:231 (insert); artifacts/api-server/backend/app/services/sales_targets.py:130,134,136,139 (predicates); +2 additional function groups in Evidence |
| Background and operator consumers | scripts/seed-master-data.py:314,340 (main); scripts/seed-master-data.py:255,263 (run); scripts/seed-master-data.py:127,129 (schema_ready) |
| Outgoing relationships | public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.users: FOREIGN KEY (deleted_by) REFERENCES users(id); public.mr_directory: FOREIGN KEY ("mrId") REFERENCES mr_directory(id); public.users: FOREIGN KEY (updated_by) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/sales_target_models.py:12 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0023_sales_targets.py:12 |
| Creation revision | 0023_sales_targets |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.settlement_batches`

| Field | Finding |
| --- | --- |
| Purpose | Owning-MR cash-receipt batch headers with date, actor and encrypted allocation evidence; not order sales. |
| Owning feature | Owning-MR cash Accounts and verification |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/settlements.py:425 (attempt); artifacts/api-server/backend/app/services/settlements.py:355,500 (work) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/settlements.py:467 (attempt) |
| Runtime source evidence | artifacts/api-server/backend/app/services/kits_payments.py:22 (with_status); artifacts/api-server/backend/app/services/mr_dashboard_spt_financials.py:67,69 (orders); artifacts/api-server/backend/app/services/mr_dashboard_spt_financials.py:17,18,25,31,36 (payment_manifest); artifacts/api-server/backend/app/services/settlements.py:425,467 (attempt); artifacts/api-server/backend/app/services/settlements.py:134,135 (history); artifacts/api-server/backend/app/services/settlements.py:355,500 (work) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:226 (_lock); artifacts/api-server/backend/app/services/directory_rotation.py:520 (_order_payloads); artifacts/api-server/backend/app/services/directory_rotation.py:681 (batch); artifacts/api-server/backend/app/services/directory_rotation.py:764 (main) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id); public.mr_directory: FOREIGN KEY (mr_id) REFERENCES mr_directory(id) |
| Incoming dependencies | public.settlement_entries (settlement_entries_batch_id_fkey) |
| Logical relationships | kind/order_id is polymorphic across the four order families, not a single enforced order FK |
| Triggers | settlement_batches_immutable -> guard_settlement_immutable [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/settlement_models.py:10 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0077_settlements.py:14 |
| Creation revision | 0077_settlements |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.settlement_credit_notes`

| Field | Finding |
| --- | --- |
| Purpose | Protected non-cash order credit notes with permanent sequence, MR ownership, saved invoice reference and encrypted facts. |
| Owning feature | Settlement non-cash credits |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/credit_notes.py:231 (attempt); artifacts/api-server/backend/app/services/credit_notes.py:122 (detail_in_transaction); artifacts/api-server/backend/app/services/credit_notes.py:81 (history); artifacts/api-server/backend/app/services/credit_notes.py:17 (ready); artifacts/api-server/backend/app/services/credit_notes.py:103 (revision); artifacts/api-server/backend/app/services/credit_notes.py:261 (work) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/credit_notes.py:221 (attempt) |
| Runtime source evidence | artifacts/api-server/backend/app/services/credit_notes.py:221,231 (attempt); artifacts/api-server/backend/app/services/credit_notes.py:122 (detail_in_transaction); artifacts/api-server/backend/app/services/credit_notes.py:81,82,83 (history); artifacts/api-server/backend/app/services/credit_notes.py:17 (ready); artifacts/api-server/backend/app/services/credit_notes.py:103,104,105,106,107 (revision); artifacts/api-server/backend/app/services/credit_notes.py:256,258,260,261,262 (work); +1 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:424 (_inventory); artifacts/api-server/backend/app/services/directory_rotation.py:125 (_lock) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id); public.mr_directory: FOREIGN KEY (mr_id) REFERENCES mr_directory(id) |
| Incoming dependencies | public.settlement_credit_reversals (settlement_credit_reversals_note_id_fkey) |
| Logical relationships | kind/order_id is polymorphic across the four order families, not a single enforced order FK |
| Triggers | settlement_credit_notes_actor -> guard_credit_actor [enabled=O]; settlement_credit_notes_immutable -> guard_settlement_immutable [enabled=O]; settlement_credit_order -> guard_credit_order [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/credit_note_models.py:10 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0112_settlement_credits.py:16 |
| Creation revision | 0112_settlement_credits |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.settlement_credit_requests`

| Field | Finding |
| --- | --- |
| Purpose | Durable actor-bound credit issue/reversal/cancellation outcomes for safe uncertain-response handling. |
| Owning feature | Settlement non-cash credits |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Owning feature reconciles a saved actor/request key and returns the durable outcome. Business query/lookup evidence: artifacts/api-server/backend/app/services/credit_notes.py:19 (ready); artifacts/api-server/backend/app/services/credit_notes.py:145,158 (work) |
| Write consumers | Owning feature inserts encrypted terminal save/cancel outcomes atomically with mutations; see cited request service functions. |
| Runtime source evidence | artifacts/api-server/backend/app/services/credit_notes.py:19 (ready); artifacts/api-server/backend/app/services/credit_notes.py:145,158,174 (work) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:425 (_inventory); artifacts/api-server/backend/app/services/directory_rotation.py:125 (_lock) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | kind/order_id is polymorphic across the four order families, not a single enforced order FK |
| Triggers | settlement_credit_requests_actor -> guard_credit_actor [enabled=O]; settlement_credit_requests_immutable -> guard_settlement_immutable [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/credit_note_models.py:41 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0112_settlement_credits.py:39 |
| Creation revision | 0112_settlement_credits |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.settlement_credit_reversals`

| Field | Finding |
| --- | --- |
| Purpose | Append-only one-per-note reversal evidence; does not post cash or erase the original credit. |
| Owning feature | Settlement non-cash credits |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/credit_notes.py:18 (ready); artifacts/api-server/backend/app/services/credit_notes.py:103 (revision) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/credit_notes.py:241 (attempt) |
| Runtime source evidence | artifacts/api-server/backend/app/services/credit_notes.py:235,241 (attempt); artifacts/api-server/backend/app/services/credit_notes.py:81 (history); artifacts/api-server/backend/app/services/credit_notes.py:18 (ready); artifacts/api-server/backend/app/services/credit_notes.py:103,105 (revision); artifacts/api-server/backend/app/services/credit_notes.py:261 (work) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:424 (_inventory); artifacts/api-server/backend/app/services/directory_rotation.py:125 (_lock) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id); public.settlement_credit_notes: FOREIGN KEY (note_id) REFERENCES settlement_credit_notes(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | kind/order_id is polymorphic across the four order families, not a single enforced order FK |
| Triggers | settlement_credit_reversals_actor -> guard_credit_actor [enabled=O]; settlement_credit_reversals_immutable -> guard_settlement_immutable [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/credit_note_models.py:31 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0112_settlement_credits.py:32 |
| Creation revision | 0112_settlement_credits |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.settlement_entries`

| Field | Finding |
| --- | --- |
| Purpose | Immutable per-order cash allocation evidence with separate protected verification metadata; legacy payment flags are not receipts. |
| Owning feature | Owning-MR cash Accounts and verification |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/kits_payments.py:22 (with_status); artifacts/api-server/backend/app/services/mr_dashboard_spt_financials.py:35 (payment_manifest); artifacts/api-server/backend/app/services/settlements.py:134 (history); artifacts/api-server/backend/app/services/settlements.py:402,406 (work) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/settlements.py:473 (attempt) |
| Runtime source evidence | artifacts/api-server/backend/app/services/free_kits.py:142 (eligibility); artifacts/api-server/backend/app/services/kits_payments.py:22,23,24 (with_status); artifacts/api-server/backend/app/services/mr_dashboard_spt_financials.py:67,68 (orders); artifacts/api-server/backend/app/services/mr_dashboard_spt_financials.py:29,30,31,35,36,37,38 (payment_manifest); artifacts/api-server/backend/app/services/settlements.py:473 (attempt); artifacts/api-server/backend/app/services/settlements.py:128,129,134,135 (history); +1 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:226 (_lock); artifacts/api-server/backend/app/services/directory_rotation.py:521 (_order_payloads); artifacts/api-server/backend/app/services/directory_rotation.py:681 (batch); artifacts/api-server/backend/app/services/directory_rotation.py:764 (main) |
| Outgoing relationships | public.settlement_batches: FOREIGN KEY (batch_id) REFERENCES settlement_batches(id); public.users: FOREIGN KEY (verified_by) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | kind/order_id is polymorphic across the four order families, not a single enforced order FK |
| Triggers | settlement_entries_immutable -> guard_settlement_entry_verification [enabled=O]; settlement_reference -> guard_settlement_reference [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose) |
| Model evidence | artifacts/api-server/backend/app/db/settlement_models.py:21 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0077_settlements.py:23 |
| Creation revision | 0077_settlements |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.settlement_rejections`

| Field | Finding |
| --- | --- |
| Purpose | Retained rejected/failed settlement attempt evidence and actor context, not successful payments. |
| Owning feature | Owning-MR cash Accounts and verification |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | settlements reconciliation/history paths retain failed-attempt evidence; directory rotation preserves it. |
| Write consumers | settlements.work appends rejection evidence; this does not create a successful payment. |
| Runtime source evidence | artifacts/api-server/backend/app/services/settlements.py:357,489,503 (work) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:226 (_lock); artifacts/api-server/backend/app/services/directory_rotation.py:522 (_order_payloads); artifacts/api-server/backend/app/services/directory_rotation.py:681 (batch); artifacts/api-server/backend/app/services/directory_rotation.py:764 (main) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id); public.mr_directory: FOREIGN KEY (mr_id) REFERENCES mr_directory(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | kind/order_id is polymorphic across the four order families, not a single enforced order FK |
| Triggers | settlement_rejections_immutable -> guard_settlement_immutable [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/settlement_models.py:40 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0077_settlements.py:37 |
| Creation revision | 0077_settlements |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.spt_order_patients`

| Field | Finding |
| --- | --- |
| Purpose | Ordered membership linking an SPT order to either an existing Master patient or an SPT-only registration. |
| Owning feature | SPT orders and registrations |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Owning feature resolves linked members/files and enforces saved membership/ownership. Business query/lookup evidence: artifacts/api-server/backend/app/services/spt.py:201,203 (apply); artifacts/api-server/backend/app/services/spt.py:334,335 (work) |
| Write consumers | Owning feature creates/replaces the association rows during authorized parent saves; retained recipe membership is revision-specific. |
| Runtime source evidence | artifacts/api-server/backend/app/services/spt.py:201,203 (apply); artifacts/api-server/backend/app/services/spt.py:334,335 (work) |
| Background and operator consumers | No direct scheduled/operator reference found; shared backup/restore and migration tooling may still depend on it. |
| Outgoing relationships | public.patient_directory: FOREIGN KEY (master_patient_id) REFERENCES patient_directory(id); public.spt_orders: FOREIGN KEY (order_id) REFERENCES spt_orders(id); public.spt_patients: FOREIGN KEY (spt_patient_id) REFERENCES spt_patients(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Patient/clinical association metadata |
| Model evidence | artifacts/api-server/backend/app/db/spt_models.py:42 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0063_spt_orders.py:36 |
| Creation revision | 0063_spt_orders |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.spt_orders`

| Field | Finding |
| --- | --- |
| Purpose | Saved SPT draft/final order snapshots, owner, decisions, pricing and source identity; separate from generic incomplete-order drafts. |
| Owning feature | SPT orders and registrations |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/spt.py:70 (find); artifacts/api-server/backend/app/services/unified_order_drafts.py:137,138,162 (listing) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/spt.py:189 (apply) |
| Runtime source evidence | artifacts/api-server/backend/app/services/doctor_orders.py:21 (<module>); artifacts/api-server/backend/app/services/doctor_overview.py:28 (<module>); artifacts/api-server/backend/app/services/spt.py:189 (apply); artifacts/api-server/backend/app/services/spt.py:70 (find); artifacts/api-server/backend/app/services/spt.py:401 (prepare); artifacts/api-server/backend/app/services/spt.py:326,330,332,334,337,339,341,369,375 (work); +1 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:253 (_lock); artifacts/api-server/backend/app/services/directory_rotation.py:545,553 (_order_payloads); artifacts/api-server/backend/app/services/directory_rotation.py:681 (batch); artifacts/api-server/backend/app/services/directory_rotation.py:764 (main) |
| Outgoing relationships | public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.doctor_directory: FOREIGN KEY (doctor_id) REFERENCES doctor_directory(id); public.mr_directory: FOREIGN KEY (mr_id) REFERENCES mr_directory(id); public.users: FOREIGN KEY (updated_by) REFERENCES users(id) |
| Incoming dependencies | public.spt_order_patients (spt_order_patients_order_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/spt_models.py:20 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0063_spt_orders.py:19 |
| Creation revision | 0063_spt_orders |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.spt_patients`

| Field | Finding |
| --- | --- |
| Purpose | SPT-only encrypted patient registrations with explicit optional MR owner; never creates Patient Master or login accounts. |
| Owning feature | SPT orders and registrations |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/spt.py:102 (patient_snapshot); artifacts/api-server/backend/app/services/spt.py:282,312 (work) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/spt.py:256 (create) |
| Runtime source evidence | artifacts/api-server/backend/app/api/v1/spt.py:94 (register); artifacts/api-server/backend/app/schemas/spt.py:71 (<module>); artifacts/api-server/backend/app/services/spt.py:256 (create); artifacts/api-server/backend/app/services/spt.py:102,103 (patient_snapshot); artifacts/api-server/backend/app/services/spt.py:97 (registration_scope); artifacts/api-server/backend/app/services/spt.py:282,312,313 (work) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:253 (_lock); artifacts/api-server/backend/app/services/directory_rotation.py:545,550,554 (_order_payloads); artifacts/api-server/backend/app/services/directory_rotation.py:681 (batch); artifacts/api-server/backend/app/services/directory_rotation.py:764 (main) |
| Outgoing relationships | public.mr_directory: FOREIGN KEY (owner_mr_id) REFERENCES mr_directory(id); public.users: FOREIGN KEY (created_by) REFERENCES users(id) |
| Incoming dependencies | public.spt_order_patients (spt_order_patients_spt_patient_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/spt_models.py:10 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0063_spt_orders.py:13 |
| Creation revision | 0063_spt_orders |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.spt_requests`

| Field | Finding |
| --- | --- |
| Purpose | Durable actor-bound encrypted SPT order/registration mutation outcomes. |
| Owning feature | SPT orders and registrations |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Owning feature reconciles a saved actor/request key and returns the durable outcome. Business query/lookup evidence: artifacts/api-server/backend/app/services/spt.py:221 (idempotent) |
| Write consumers | Owning feature inserts encrypted terminal save/cancel outcomes atomically with mutations; see cited request service functions. |
| Runtime source evidence | artifacts/api-server/backend/app/services/spt.py:221,238 (idempotent) |
| Background and operator consumers | artifacts/api-server/backend/app/services/directory_rotation.py:253 (_lock); artifacts/api-server/backend/app/services/directory_rotation.py:545,555 (_order_payloads); artifacts/api-server/backend/app/services/directory_rotation.py:681 (batch); artifacts/api-server/backend/app/services/directory_rotation.py:764 (main) |
| Outgoing relationships | public.users: FOREIGN KEY (actor_id) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/spt_models.py:56 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0063_spt_orders.py:45 |
| Creation revision | 0063_spt_orders |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.staff_login_identifiers`

| Field | Finding |
| --- | --- |
| Purpose | Blind-index login aliases bound to staff accounts, keeping enabled authentication separate from encrypted staff contact fields. |
| Owning feature | Staff Management and explicit sign-in provisioning |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active background / infrastructure use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/staff_identifiers.py:57 (resolve) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/staff_identifiers.py:45,48 (save_identifiers) |
| Runtime source evidence | artifacts/api-server/backend/app/services/staff_identifiers.py:57 (resolve); artifacts/api-server/backend/app/services/staff_identifiers.py:45,48 (save_identifiers) |
| Background and operator consumers | No direct scheduled/operator reference found; shared backup/restore and migration tooling may still depend on it. |
| Outgoing relationships | public.users: FOREIGN KEY (user_id) REFERENCES users(id) |
| Incoming dependencies | No incoming live FK found; logical/external dependencies remain possible. |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | trg_staff_alias_guard -> evexia_staff_alias_guard [enabled=O] |
| Sensitive categories | Authentication/security identifiers or credential digests; never export row values; Account/employee/representative linkage and attribution; Keyed equality indexes disclose matching/frequency |
| Model evidence | artifacts/api-server/backend/app/db/staff_models.py:48 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0059_staff_unified_access.py:16 |
| Creation revision | 0059_staff_unified_access |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.staff_profiles`

| Field | Finding |
| --- | --- |
| Purpose | Encrypted staff profiles, designation and permission-role links, status and explicit workspace-login opt-in; not a payroll ledger. |
| Owning feature | Staff Management and explicit sign-in provisioning |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/repositories/reporting.py:18 (eligible); artifacts/api-server/backend/app/services/auth.py:180 (_load_identity); artifacts/api-server/backend/app/services/inventory.py:590 (review_move); artifacts/api-server/backend/app/services/mr_staff_references.py:16,17,37 (choices); artifacts/api-server/backend/app/services/mrs.py:187 (projection_context); artifacts/api-server/backend/app/services/mrs.py:470 (validate_assignments); +9 additional function groups in Evidence |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/staff.py:265 (work) |
| Runtime source evidence | artifacts/api-server/backend/app/repositories/reporting.py:18,19,20,21,22 (eligible); artifacts/api-server/backend/app/services/auth.py:65 (<module>); artifacts/api-server/backend/app/services/auth.py:180 (_load_identity); artifacts/api-server/backend/app/services/inventory.py:590 (review_move); artifacts/api-server/backend/app/services/inventory.py:535 (work); artifacts/api-server/backend/app/services/invitations.py:18 (invite); +18 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/services/account_migration.py:122 (prepare); artifacts/api-server/backend/app/services/organization_retirement.py:64 (lock); artifacts/api-server/backend/app/services/organization_retirement.py:297 (preflight); artifacts/api-server/backend/app/services/role_attribution.py:70 (reconcile); artifacts/api-server/backend/app/services/staff_account_numbers.py:18,19,20 (assert_available); scripts/seed-staff-search-preview.py:46 (<module>) |
| Outgoing relationships | public.custom_roles: FOREIGN KEY (custom_role_id) REFERENCES custom_roles(id) ON DELETE RESTRICT; public.users: FOREIGN KEY (deleted_by) REFERENCES users(id); public.designations: FOREIGN KEY (designation_id) REFERENCES designations(id) ON DELETE RESTRICT; public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.users: FOREIGN KEY (updated_by) REFERENCES users(id); public.users: FOREIGN KEY (user_id) REFERENCES users(id) |
| Incoming dependencies | public.mr_directory (fk_mr_reporting_staff); public.purchase_receipts (purchase_receipts_staff_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | trg_staff_immutable_profile -> evexia_staff_immutable_identity [enabled=O]; trg_staff_profile_link -> evexia_staff_identity_check [enabled=O] |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution; Keyed equality indexes disclose matching/frequency |
| Model evidence | artifacts/api-server/backend/app/db/staff_models.py:13 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0009_staff.py:14 |
| Creation revision | 0009_staff |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.storage_locations`

| Field | Finding |
| --- | --- |
| Purpose | Shared named physical/business storage locations and addresses used by the catalogue. Not private-file object storage or stock balances. |
| Owning feature | Storage Location Master |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/allergens.py:63 (projection); artifacts/api-server/backend/app/services/immunotherapy_consumption.py:50 (consume); artifacts/api-server/backend/app/services/in_house_stock.py:61 (snapshot); artifacts/api-server/backend/app/services/inventory.py:585 (review_move); artifacts/api-server/backend/app/services/inventory.py:332 (validate_initialization); artifacts/api-server/backend/app/services/inventory.py:413,513 (work); +12 additional function groups in Evidence |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/locations.py:79 (insert) |
| Runtime source evidence | artifacts/api-server/backend/app/services/allergen_transfer.py:200 (resolve); artifacts/api-server/backend/app/services/allergens.py:16 (<module>); artifacts/api-server/backend/app/services/allergens.py:63 (projection); artifacts/api-server/backend/app/services/allergens.py:146 (validate_references); artifacts/api-server/backend/app/services/immunotherapy_consumption.py:50,51,53 (consume); artifacts/api-server/backend/app/services/in_house_stock.py:61 (snapshot); +19 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/services/reference_privacy_migration.py:68 (backfill); artifacts/api-server/backend/app/services/reference_privacy_migration.py:19 (prepare); scripts/activate-development-0044.py:76 (data_inventory); scripts/activate-development-0044.py:115 (postconditions); scripts/seed-master-data.py:62 (<module>); scripts/seed-master-data.py:314 (main) |
| Outgoing relationships | public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.users: FOREIGN KEY (deleted_by) REFERENCES users(id); public.users: FOREIGN KEY (updated_by) REFERENCES users(id) |
| Incoming dependencies | public.allergen_products (allergen_products_storage_location_id_fkey); public.in_house_postings (in_house_postings_location_id_fkey); public.inventory_adjustments (inventory_adjustments_location_id_fkey); public.inventory_balances (inventory_balances_location_id_fkey); public.inventory_lots (inventory_lots_origin_id_fkey); public.inventory_movements (inventory_movements_destination_id_fkey); public.inventory_movements (inventory_movements_source_id_fkey); public.inventory_postings (inventory_postings_location_id_fkey); public.product_assemblies (product_assemblies_location_id_fkey); public.purchase_orders (purchase_orders_location_id_fkey); public.purchase_receipts (purchase_receipts_location_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/location_models.py:11 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0012_storage_locations.py:12 |
| Creation revision | 0012_storage_locations |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.users`

| Field | Finding |
| --- | --- |
| Purpose | Core sign-in accounts with encrypted login identifiers, blind indexes, password hashes, security versions and protected system-role flags. |
| Owning feature | Identity, authentication and security history |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/api/v1/reporting.py:98 (users); artifacts/api-server/backend/app/repositories/reporting.py:98 (summary); artifacts/api-server/backend/app/repositories/sessions.py:58 (lock_user); artifacts/api-server/backend/app/services/account_crypto.py:295,296 (matching_user_ids); artifacts/api-server/backend/app/services/auth.py:335 (identity_from_token); artifacts/api-server/backend/app/services/auth.py:240,246 (login); +21 additional function groups in Evidence |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/domain.py:48 (provision_mr); artifacts/api-server/backend/app/services/mrs.py:570 (insert); artifacts/api-server/backend/app/services/staff.py:260 (work) |
| Runtime source evidence | artifacts/api-server/backend/app/api/v1/reporting.py:98 (users); artifacts/api-server/backend/app/repositories/downloads.py:63 (listing); artifacts/api-server/backend/app/repositories/reporting.py:16,19,24,25,26,27,28 (eligible); artifacts/api-server/backend/app/repositories/reporting.py:229,230,233 (event_candidates); artifacts/api-server/backend/app/repositories/reporting.py:193,195 (event_search); artifacts/api-server/backend/app/repositories/reporting.py:246 (events); +42 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/bootstrap.py:35,39,68 (bootstrap_super_admin); artifacts/api-server/backend/app/operator.py:40,44 (main); artifacts/api-server/backend/app/role_attribution_preflight.py:1 (<module>); artifacts/api-server/backend/app/services/account_migration.py:22,33 (inventory); artifacts/api-server/backend/app/services/account_migration.py:122 (prepare); artifacts/api-server/backend/app/services/expiry_worker.py:97,98 (prepare); +21 additional function groups in Evidence |
| Outgoing relationships | No outgoing FK declared. |
| Incoming dependencies | public.account_identifier_reservations (account_identifier_reservations_user_id_fkey); public.allergen_products (allergen_products_created_by_fkey); public.allergen_products (allergen_products_deleted_by_fkey); public.allergen_products (allergen_products_updated_by_fkey); public.auth_sessions (auth_sessions_user_id_fkey); public.combo_product_revisions (combo_product_revisions_actor_id_fkey); public.combo_products (combo_products_created_by_fkey); public.combo_products (combo_products_deleted_by_fkey); public.combo_products (combo_products_updated_by_fkey); public.communication_configurations (communication_configurations_created_by_fkey); public.communication_configurations (communication_configurations_updated_by_fkey); public.courier_partners (courier_partners_created_by_fkey); public.courier_partners (courier_partners_deleted_by_fkey); public.courier_partners (courier_partners_updated_by_fkey); public.custom_roles (fk_custom_roles_created_by); public.custom_roles (fk_custom_roles_deleted_by); public.custom_roles (fk_custom_roles_updated_by); public.designations (designations_created_by_fkey); public.designations (designations_deleted_by_fkey); public.designations (designations_updated_by_fkey); public.doctor_assignment_events (doctor_assignment_events_actor_id_fkey); public.doctor_directory (doctor_directory_created_by_fkey); public.doctor_directory (doctor_directory_updated_by_fkey); public.doctor_directory (fk_doctor_directory_deleted_by_users); public.domain_policies (domain_policies_created_by_fkey); public.domain_policies (domain_policies_updated_by_fkey); public.download_grants (download_grants_user_id_fkey); public.download_logs (download_logs_actor_id_fkey); public.email_attempts (email_attempts_actor_id_fkey); public.email_attempts (email_attempts_user_id_fkey); public.email_templates (email_templates_created_by_fkey); public.email_templates (email_templates_updated_by_fkey); public.files (files_kits_owner_id_fkey); public.files (files_lupin_owner_id_fkey); public.files (files_uploader_id_fkey); public.free_kit_policy (free_kit_policy_actor_id_fkey); public.free_kit_use (free_kit_use_actor_id_fkey); public.gst_policy_revisions (gst_policy_revisions_actor_id_fkey); public.headquarter_areas (headquarter_areas_created_by_fkey); public.headquarter_areas (headquarter_areas_deleted_by_fkey); public.headquarter_areas (headquarter_areas_updated_by_fkey); public.headquarters (headquarters_created_by_fkey); public.headquarters (headquarters_deleted_by_fkey); public.headquarters (headquarters_updated_by_fkey); public.hsn_changes (hsn_changes_actor_id_fkey); public.hsn_mappings (hsn_mappings_created_by_fkey); public.hsn_mappings (hsn_mappings_updated_by_fkey); public.immunotherapy_dilution_material (immunotherapy_dilution_material_created_by_fkey); public.immunotherapy_orders (immunotherapy_orders_created_by_fkey); public.immunotherapy_orders (immunotherapy_orders_updated_by_fkey); public.immunotherapy_requests (immunotherapy_requests_actor_id_fkey); public.in_house_stock (in_house_stock_actor_id_fkey); public.in_house_stock_requests (in_house_stock_requests_actor_id_fkey); public.inventory_adjustment_requests (inventory_adjustment_requests_actor_id_fkey); public.inventory_adjustments (inventory_adjustments_actor_id_fkey); public.inventory_batch_costs (inventory_batch_costs_actor_id_fkey); public.inventory_expiry_disposals (inventory_expiry_disposals_actor_id_fkey); public.inventory_expiry_requests (inventory_expiry_requests_actor_id_fkey); public.inventory_movements (inventory_movements_actor_id_fkey); public.inventory_postings (inventory_postings_actor_id_fkey); public.inventory_requests (inventory_requests_actor_id_fkey); public.invoice_settings_requests (invoice_settings_requests_actor_id_fkey); public.invoice_settings_revisions (invoice_settings_revisions_actor_id_fkey); public.it_combination_requests (it_pricing_rule_requests_actor_id_fkey); public.it_combination_rule_status (it_combination_rule_status_actor_id_fkey); public.it_combination_tariffs (it_combination_tariffs_actor_id_fkey); public.kits_orders (kits_orders_created_by_fkey); public.kits_orders (kits_orders_updated_by_fkey); public.kits_requests (kits_requests_actor_id_fkey); public.language_changes (language_changes_actor_id_fkey); public.languages (languages_created_by_fkey); public.languages (languages_deleted_by_fkey); public.languages (languages_updated_by_fkey); public.lupin_orders (lupin_orders_created_by_fkey); public.lupin_orders (lupin_orders_updated_by_fkey); public.lupin_requests (lupin_requests_actor_id_fkey); public.mr_directory (mr_directory_created_by_fkey); public.mr_directory (mr_directory_deleted_by_fkey); public.mr_directory (mr_directory_updated_by_fkey); public.mr_profiles (mr_profiles_user_id_fkey); public.opening_balance_import_reviews (opening_balance_import_reviews_actor_id_fkey); public.opening_balances (opening_balances_created_by_fkey); public.opening_balances (opening_balances_deleted_by_fkey); public.opening_balances (opening_balances_updated_by_fkey); public.opening_stock (opening_stock_actor_id_fkey); public.opening_stock_requests (opening_stock_requests_actor_id_fkey); public.opening_stock_revisions (opening_stock_revisions_actor_id_fkey); public.order_draft_requests (order_draft_requests_actor_id_fkey); public.order_drafts (order_drafts_created_by_fkey); public.order_event_templates (order_event_templates_created_by_fkey); public.order_event_templates (order_event_templates_updated_by_fkey); public.order_notification_alerts (order_notification_alerts_user_id_fkey); public.order_notification_deliveries (order_notification_deliveries_user_id_fkey); public.order_notification_events (order_notification_events_placer_user_id_fkey); public.order_notification_origins (order_notification_origins_user_id_fkey); public.patient_directory (fk_patient_directory_deleted_by_users); public.patient_directory (patient_directory_created_by_fkey); public.patient_directory (patient_directory_updated_by_fkey); public.pr_batch_allocations (pr_batch_allocations_actor_id_fkey); public.product_assemblies (product_assemblies_actor_id_fkey); public.product_categories (product_categories_created_by_fkey); public.product_categories (product_categories_deleted_by_fkey); public.product_categories (product_categories_updated_by_fkey); public.product_requests (product_requests_actor_id_fkey); public.purchase_order_requests (purchase_order_requests_actor_id_fkey); public.purchase_orders (purchase_orders_created_by_fkey); public.purchase_receipt_requests (purchase_receipt_requests_actor_id_fkey); public.refresh_sessions (refresh_sessions_user_id_fkey); public.role_hostnames (role_hostnames_created_by_fkey); public.role_hostnames (role_hostnames_updated_by_fkey); public.sales_targets (sales_targets_created_by_fkey); public.sales_targets (sales_targets_deleted_by_fkey); public.sales_targets (sales_targets_updated_by_fkey); public.settlement_batches (settlement_batches_actor_id_fkey); public.settlement_credit_notes (settlement_credit_notes_actor_id_fkey); public.settlement_credit_requests (settlement_credit_requests_actor_id_fkey); public.settlement_credit_reversals (settlement_credit_reversals_actor_id_fkey); public.settlement_entries (settlement_entries_verified_by_fkey); public.settlement_rejections (settlement_rejections_actor_id_fkey); public.spt_orders (spt_orders_created_by_fkey); public.spt_orders (spt_orders_updated_by_fkey); public.spt_patients (spt_patients_created_by_fkey); public.spt_requests (spt_requests_actor_id_fkey); public.staff_login_identifiers (staff_login_identifiers_user_id_fkey); public.staff_profiles (fk_staff_deleted_by); public.staff_profiles (staff_profiles_created_by_fkey); public.staff_profiles (staff_profiles_updated_by_fkey); public.staff_profiles (staff_profiles_user_id_fkey); public.storage_locations (storage_locations_created_by_fkey); public.storage_locations (storage_locations_deleted_by_fkey); public.storage_locations (storage_locations_updated_by_fkey); public.vendors (vendors_created_by_fkey); public.vendors (vendors_deleted_by_fkey); public.vendors (vendors_updated_by_fkey); public.zones (zones_created_by_fkey); public.zones (zones_deleted_by_fkey); public.zones (zones_updated_by_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | trg_account_namespace -> evexia_account_namespace [enabled=O]; trg_account_reserve -> evexia_account_reserve [enabled=O]; trg_mr_user_identity -> evexia_mr_directory_identity [enabled=O]; trg_protect_super_admin -> evexia_protect_super_admin [enabled=O]; trg_staff_immutable_user -> evexia_staff_immutable_identity [enabled=O]; trg_staff_user_link -> evexia_staff_identity_check [enabled=O] |
| Sensitive categories | Authentication/security identifiers or credential digests; never export row values; Keyed equality indexes disclose matching/frequency |
| Model evidence | artifacts/api-server/backend/app/db/models.py:23 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0001_identity_foundation.py:24 |
| Creation revision | 0001_identity |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.vendors`

| Field | Finding |
| --- | --- |
| Purpose | Shared vendor tax, registered-address and contact directory. Not purchase orders, payments or a payable ledger. |
| Owning feature | Vendor Master |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/services/procurement_documents.py:36 (po_supplement); artifacts/api-server/backend/app/services/purchase_received.py:141 (review_data); artifacts/api-server/backend/app/services/vendor_transfer.py:101,104,162 (work); artifacts/api-server/backend/app/services/vendors.py:120 (find); artifacts/api-server/backend/app/services/vendors.py:85 (work) |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/vendors.py:102 (insert) |
| Runtime source evidence | artifacts/api-server/backend/app/services/procurement_documents.py:36 (po_supplement); artifacts/api-server/backend/app/services/purchase_received.py:141 (review_data); artifacts/api-server/backend/app/services/vendor_transfer.py:101,102,104,105,162,163 (work); artifacts/api-server/backend/app/services/vendors.py:120 (find); artifacts/api-server/backend/app/services/vendors.py:102 (insert); artifacts/api-server/backend/app/services/vendors.py:55,59 (predicates); +2 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/main.py:275 (validation_error); artifacts/api-server/backend/app/services/directory_inventory.py:25,41 (<module>); artifacts/api-server/backend/app/services/directory_rotation.py:247 (_lock); artifacts/api-server/backend/app/services/directory_rotation.py:274,275 (_tables); artifacts/api-server/backend/app/services/directory_rotation.py:337 (_values); artifacts/api-server/backend/app/services/directory_rotation.py:641 (prepare); +5 additional function groups in Evidence |
| Outgoing relationships | public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.users: FOREIGN KEY (deleted_by) REFERENCES users(id); public.users: FOREIGN KEY (updated_by) REFERENCES users(id) |
| Incoming dependencies | public.purchase_orders (purchase_orders_vendor_id_fkey); public.purchase_receipts (purchase_receipts_vendor_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Encrypted personal, commercial or configuration payload (scope described in purpose); Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/vendor_models.py:23 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0022_vendors.py:14 |
| Creation revision | 0022_vendors |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


### `public.zones`

| Field | Finding |
| --- | --- |
| Purpose | Shared zone names and status used by the MR directory, with versioned edits and retained soft deletion. |
| Owning feature | Zone Master |
| Inventory scope | Observed connected database |
| Category | Application |
| Usage status | Active runtime use |
| Confidence | High source evidence; invocation frequency unverified |
| Classification evidence | Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit. |
| Read consumers | Business query/lookup evidence: artifacts/api-server/backend/app/api/v1/mrs.py:31 (zone_filter); artifacts/api-server/backend/app/schemas/master_validation.py:141,182 (master_field_errors); artifacts/api-server/backend/app/services/doctors.py:63 (assignment); artifacts/api-server/backend/app/services/doctors.py:132,143 (predicates); artifacts/api-server/backend/app/services/doctors.py:86 (projection); artifacts/api-server/backend/app/services/doctors.py:249 (work); +12 additional function groups in Evidence |
| Write consumers | Owning feature mutation evidence (constructor/SQL operations): artifacts/api-server/backend/app/services/zones.py:87 (insert) |
| Runtime source evidence | artifacts/api-server/backend/app/api/v1/mrs.py:31 (zone_filter); artifacts/api-server/backend/app/schemas/master_validation.py:141,182 (master_field_errors); artifacts/api-server/backend/app/services/doctor_mapping.py:183,184,199 (work); artifacts/api-server/backend/app/services/doctors.py:63 (assignment); artifacts/api-server/backend/app/services/doctors.py:132,143 (predicates); artifacts/api-server/backend/app/services/doctors.py:86,98,99 (projection); +24 additional function groups in Evidence |
| Background and operator consumers | artifacts/api-server/backend/app/main.py:275 (validation_error); artifacts/api-server/backend/app/services/reference_privacy_migration.py:73 (backfill); artifacts/api-server/backend/app/services/reference_privacy_migration.py:19 (prepare); scripts/master_demo_data.py:12 (catalogue); scripts/seed-master-data.py:61 (<module>); scripts/seed-master-data.py:314,344 (main); +1 additional function groups in Evidence |
| Outgoing relationships | public.users: FOREIGN KEY (created_by) REFERENCES users(id); public.users: FOREIGN KEY (deleted_by) REFERENCES users(id); public.users: FOREIGN KEY (updated_by) REFERENCES users(id) |
| Incoming dependencies | public.doctor_directory (doctor_directory_zoneId_fkey); public.headquarters (headquarters_zone_id_fkey); public.mr_directory (mr_directory_zoneId_fkey); public.mr_zone_assignments (mr_zone_assignments_zone_id_fkey) |
| Logical relationships | See purpose and consumer evidence; FK inventory is not exhaustive for logical links. |
| Triggers | None observed |
| Sensitive categories | Account/employee/representative linkage and attribution |
| Model evidence | artifacts/api-server/backend/app/db/zone_models.py:12 |
| Migration evidence | artifacts/api-server/backend/alembic/versions/0010_zones.py:12 |
| Creation revision | 0010_zones |
| Alembic model aggregator | Registered |
| Unresolved checks | External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval. |


## Retired names — historical migration evidence only

These names are absent in the observed catalog and no longer current model tables. Their removal/rename is an existing source fact, not an action performed by this audit. Older encrypted order snapshots and renamed request responses remain separate evidence; no restoration or data inspection was attempted.

| Historical name | Created at | Operation | Current disposition | Retirement evidence |
| --- | --- | --- | --- | --- |
| it_category_count_tariffs | artifacts/api-server/backend/alembic/versions/0102_category_count_tariffs.py:12 | drop_table | Removed from current source and not observed | artifacts/api-server/backend/alembic/versions/0110_retire_legacy_pricing.py:28 |
| it_pricing_rule_categories | artifacts/api-server/backend/alembic/versions/0087_pricing_rule_categories.py:11 | drop_table | Removed from current source and not observed | artifacts/api-server/backend/alembic/versions/0110_retire_legacy_pricing.py:25 |
| it_pricing_rule_requests | artifacts/api-server/backend/alembic/versions/0086_it_pricing_rules.py:31 | rename_table | it_combination_requests | artifacts/api-server/backend/alembic/versions/0110_retire_legacy_pricing.py:22 |
| it_pricing_rule_targets | artifacts/api-server/backend/alembic/versions/0086_it_pricing_rules.py:25 | drop_table | Removed from current source and not observed | artifacts/api-server/backend/alembic/versions/0110_retire_legacy_pricing.py:26 |
| it_pricing_rules | artifacts/api-server/backend/alembic/versions/0086_it_pricing_rules.py:11 | drop_table | Removed from current source and not observed | artifacts/api-server/backend/alembic/versions/0110_retire_legacy_pricing.py:27 |
| memberships | artifacts/api-server/backend/alembic/versions/0001_identity_foundation.py:35 | drop_table | Removed from current source and not observed | artifacts/api-server/backend/alembic/versions/0032_remove_organizations.py:58 |
| organizations | artifacts/api-server/backend/alembic/versions/0001_identity_foundation.py:17 | drop_table | Removed from current source and not observed | artifacts/api-server/backend/alembic/versions/0032_remove_organizations.py:59 |


## Other database objects (excluded from table counts)

Observed **23 sequences**, **105 non-internal triggers** and **279 foreign-key constraints**. No non-system view dependencies were returned because no views/materialized views were observed. Internal FK enforcement triggers are excluded from the non-internal trigger count. Sequence names: `public.account_crypto_state_id_seq`, `public.allergen_number_seq`, `public.directory_crypto_stage_id_seq`, `public.doctor_number_seq`, `public.free_kit_policy_version_seq`, `public.gst_policy_revisions_version_seq`, `public.gst_settings_id_seq`, `public.immunotherapy_dilution_material_id_seq`, `public.immunotherapy_order_number_seq`, `public.invoice_settings_revisions_version_seq`, `public.kits_order_number_seq`, `public.lupin_order_number_seq`, `public.mr_login_number_seq`, `public.patient_number_seq`, `public.pr_batch_settings_id_seq`, `public.purchase_order_number_seq`, `public.purchase_receipt_number_seq`, `public.quantity_precision_boundary_id_seq`, `public.settlement_credit_number_seq`, `public.spt_order_number_seq`, `public.spt_patient_number_seq`, `public.staff_account_number_seq`, `public.staff_employee_number_seq`.


## Coverage and delivery validation

| Check | Result | Coverage |
| --- | --- | --- |
| Unique inventory rows equal observed union source-defined/source-migration tables | PASS | 134 |
| Every observed table appears exactly once in observed scope | PASS | 127 |
| Every source-only table appears exactly once in source-only scope | PASS | 7 |
| Every literal declaration loaded into full metadata | PASS | 132 |
| Applied migration ancestry table set matches observed inventory | PASS | 126 |
| Source-only difference explained by excluded low-stock ancestry | PASS | 7 |
| Every table has purpose, owner, status, confidence, consumers and evidence | PASS | 134 |
| All aggregator-omitted declarations explicitly disclosed | PASS | 9 |
| Source revision still matches collector | PASS | c946527addef60436640c644dad2ffd7b5a2884b |
| Workbook round-trip / no formulas / no external links | Checked after write | See validation.json |


The matching Excel workbook splits the same keyed inventory into Inventory, Consumers, Dependencies and Statistics sheets for readable column widths; Summary, Foreign Keys, Findings, Limitations, Evidence, Retired Names, Other Objects, Migrations and Coverage provide the supporting audit. Filter and freeze panes are enabled; long text wraps and can be expanded in Excel. No formulas, macros, external links, record values, connection strings, credentials or encrypted payloads are included. The generator validates all rows after workbook round-trip, unique IDs, reconciled counts, source revision/hash and evidence locations. See `generated-artifacts/table-usage-audit/validation.json` for machine-readable results. No managed preview or application verification was necessary or performed for this report-only task.
