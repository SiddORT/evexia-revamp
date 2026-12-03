# Doctor scheduling failure: diagnosis and blocked activation

## Evidence obtained

Read-only queries against the project's development database returned:

- Actual Alembic revision: `0124_it_order_documents`, matching the unchanged
  development contract.
- `allergy_appointments` and `allergy_appointment_events`: absent.
- Scheduling retention triggers: absent (their target tables do not exist).
- `ck_email_attempt_purpose`: exists but does not allow `allergy_schedule`.
- The fixed `allergy_test_scheduled` and `allergy_test_confirmed` template/event
  assignments: both absent. Only existence booleans were selected.
- Directory staging metadata: encrypted phase and both configuration anchors
  present. These booleans do **not** prove the configured encryption keys match;
  no keys or encrypted/decrypted business payloads were inspected.

Both scheduling reads call `authorize`, which revalidates identity, checks
directory encryption and calls scheduling `ready`. Its first table projection
cannot succeed on this catalog. An authorized eligible Doctor reaching that
probe will encounter an undefined relation, not an empty calendar or missing
Patient/MR eligibility. The former unhandled database error explains a shared
500 failure mechanism; changing the Doctor route allowlist again cannot supply
these missing capabilities.

No historical request exception was available in this fork: all managed
workflows were NOT_STARTED and returned no logs. Accordingly, this establishes
the development database's concrete capability blocker, not a captured traceback
for either original HTTP request or proof that no earlier prerequisite can fail.
The database-connection classification callback initially reported
`not-connected`; the secure SQL callback subsequently succeeded. Actual catalog
results, not that initial classification, establish the evidence above.

## Narrow code repair

- Recognized missing scheduling relations, columns or functions, or recognized
  database connection/timeout/availability failures **inside the existing
  scheduling capability probe**, now raise a dedicated sanitized error.
- Missing retention guards, email purpose or required assignments raise the same
  fail-closed error, with an internal source-owned reason.
- The API handler returns HTTP 503, code `allergy_scheduling_unavailable`,
  `Cache-Control: no-store` and `Retry-After: 60`. The header does not start a
  retry, promise a recovery time, or enable booking.
- Protected diagnostics retain the request reference and known reason.
  Unexpected database probe failures remain unexpected errors, not empty
  success or recognized outages. Unexpected scheduling request diagnostics
  include exception type only, never exception text, SQL, values or traceback.
- Calendar and booking-options transport distinguishes 503 availability from
  unexpected 500 failures and from connection failures. Options explicitly say
  eligibility has not been checked; calendar guidance explicitly rejects an
  empty-calendar interpretation. Existing explicit Retry controls remain.
- No mutation replay or ambiguity behavior changed. All POST 5xx responses
  still retain the existing unknown-save handling.
- Doctor/user ownership, current Patient/MR checks, saved original participants,
  encryption, policy/graph locks, idempotency, retention checks and MR-only
  confirmation are unchanged. A failure still aborts the operation.

**Scheduling is not restored.** This repair makes missing capabilities truthful
and diagnosable; it does not install them. No service was started or restarted
to load the repair.

## Exact source ancestry requiring separate approval

The following is the complete source-ancestry difference between observed
`0124_it_order_documents` and fixed scheduling target
`0128_allergy_scheduling`. It was derived by reading migration assignments,
without importing/running migrations or release/preflight tools. Parent nodes
not listed here already belong to the observed revision's source ancestry.
This is not evidence that every ancestor's live catalog matches source.

| Revision to include | Direct parent(s) |
| --- | --- |
| `0091_low_stock_alerts` | `0089_it_material_pricing` |
| `0092_low_stock_cron` | `0091_low_stock_alerts` |
| `0094_language_low_stock_merge` | `0092_low_stock_cron`, `0093_language_status` |
| `0093_designation_short_name` | `0094_language_low_stock_merge` |
| `0095_quantity_staged_merge` | `0092_quantity_hundredths`, `0093_designation_short_name` |
| `0097_hsn_staged_merge` | `0096_hsn_master`, `0095_quantity_staged_merge` |
| `0099_opening_staged_merge` | `0098_opening_corrections`, `0097_hsn_staged_merge` |
| `0101_gst_staged_merge` | `0100_applicable_gst`, `0099_opening_staged_merge` |
| `0103_tariff_staged_merge` | `0102_category_count_tariffs`, `0101_gst_staged_merge` |
| `0105_combination_staged_merge` | `0104_combination_pricing`, `0103_tariff_staged_merge` |
| `0107_combination_status_merge` | `0106_combination_rule_status`, `0105_combination_staged_merge` |
| `0107_territory_staged_merge` | `0106_territory_assignments`, `0107_combination_status_merge` |
| `0109_mapping_staged_merge` | `0108_doctor_mr_mapping`, `0107_territory_staged_merge` |
| `0111_pricing_retirement_merge` | `0110_retire_legacy_pricing`, `0109_mapping_staged_merge` |
| `0113_credits_staged_merge` | `0112_settlement_credits`, `0111_pricing_retirement_merge` |
| `0115_free_kit_staged_merge` | `0114_free_kit_limits`, `0113_credits_staged_merge` |
| `0117_history_staged_merge` | `0116_achievement_history`, `0115_free_kit_staged_merge` |
| `0119_doctor_staged_merge` | `0118_doctor_invitations`, `0117_history_staged_merge` |
| `0119_patient_mapping_merge` | `0118_patient_doctor_mapping`, `0119_doctor_staged_merge` |
| `0121_doctor_release_merge` | `0120_doctor_email_release`, `0119_patient_mapping_merge` |
| `0123_finished_staged_merge` | `0122_it_finished_inventory`, `0121_doctor_release_merge` |
| `0125_document_staged_merge` | `0124_it_order_documents`, `0123_finished_staged_merge` |
| `0126_it_bottle_labels` | `0125_document_staged_merge` |
| `0124_order_correction_grants` | `0126_it_bottle_labels` |
| `0125_admin_workflow_grants` | `0124_order_correction_grants` |
| `0126_admin_inventory_pricing` | `0125_admin_workflow_grants` |
| `0127_order_cancellation` | `0126_admin_inventory_pricing`, `0126_it_bottle_labels` |
| `0128_allergy_scheduling` | `0127_order_cancellation` |

Operational changes of the non-merge ancestors:

1. `0091` adds low-stock settings/request/weekly-delivery evidence tables.
   `0092` adds recurring schedule, occurrence and delivery-claim tables.
   All seven tables were absent in the bounded catalog read. They have no
   migration seed rows, but later normal startup includes a low-stock worker;
   adding capabilities must not accidentally authorize delivery.
2. `0093_designation_short_name` relaxes the saved designation short-name CHECK
   to allow blank values; it does not rewrite existing values.
3. `0126_it_bottle_labels` extends document-kind columns, keys, indexes and
   CHECKs for retained bottle-label documents. Both `kind` columns already
   exist in this database. Column presence alone is **not** proof of a complete
   compatible extension. Its existing verified-kind reconciliation must be
   preserved; no stamp, skip, DDL rewrite or backfill is authorized here.
4. `0124_order_correction_grants` expands the admissible permission CHECK and
   SPT status CHECK to include Delivered. `0125_admin_workflow_grants` expands
   permissible mapping/shipment/accounts keys. `0126_admin_inventory_pricing`
   expands permissible inventory/pricing/reporting/Settings keys. These change
   allowed arrays, not saved role arrays; they do not automatically grant roles.
5. `0127_order_cancellation` adds Cancelled statuses, admissible cancel grants,
   immutable request evidence, terminal-order guards and finished-unit
   cancellation provenance. The request table and the added finished-unit
   `registered_at`/`source_kind` columns were absent.
6. `0128_allergy_scheduling` adds both encrypted appointment/event tables,
   ownership/status/version/idempotency/FK constraints, indexes and retention
   guards, expands template assignment/provenance and email-purpose CHECKs,
   and inserts only the two new fixed scheduling template defaults. It refuses
   template collisions rather than rewriting existing templates. It creates no
   appointments, does not backfill history and does not activate SMTP or send.

The other listed nodes are source-declared DDL-free ancestry joins, not
permission to replay their already-applied parent migrations.

### Approval granted; execution deferred

The user explicitly approved a **separately scoped development activation
repair** for the fixed `0128_allergy_scheduling` target and the entire
ancestry/effects presented above. This approval was not executed in this task.
Availability remains **BLOCKED** until that operational work is carried out.
It must independently identify the development target, retain recovery/identity
guards, review the existing document-kind extension and coordinate API/UI/schema
rollout while preventing unintended background jobs or email delivery.
The development declaration, reviewed catalogs and integrity artifacts must be
aligned through their normal process only in that separately authorized work.
The approval does not authorize tests, builds, typechecks, regression/release
checks or completion-validation suites, nor any activation during this task.

Do not advance the development contract as a shortcut, apply scheduling DDL
piecemeal, upgrade to arbitrary head, stamp revisions, seed assignments by hand,
disable capability guards or bypass existing recovery requirements. Scheduling
approval does not cover `0129_stellergo_templates`, `0130_it_shipping_address`,
`0131_it_abroad_letter` or the separate Abroad letter repair.

## Verification limits

Only source/diff inspection, source-ancestry extraction and bounded read-only
development metadata queries were performed. The grouped catalog queries used
read-only transactions, five-second local statement timeouts and rollback.
No credentials, contacts, business rows or encrypted/decrypted payloads were
selected. No migration/release preflight was run.

No tests, builds, typechecks, regression/release checks, completion-validation
suites/wrappers, app-preview screenshots, managed service starts/restarts,
schema/data writes, deployment, SMTP activation, emails, live bookings or
confirmations were run. No affected authenticated HTTP reads were attempted:
there is no existing running service reflecting this repair.

Runtime 503 rendering/retry, successful authorized calendar/options loading
after separately approved activation, encryption key agreement, ownership and
mutation behavior, concurrency and notification delivery remain unverified.
