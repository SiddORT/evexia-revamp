# Admin permissions: source enforcement inventory

## Status and execution boundary

**Prepared source only. Untested. Not operationally activated.**

This is a source inventory, not evidence of successful authorization at runtime.
No tests, typechecks, builds, release checks, browser/API probes, workflow/service
starts, database operations, migration application or deployment were performed.
Only narrowly scoped offline OpenAPI/client generation was executed.

This inventory records the prepared menu/action-to-UI/API boundaries, not a
runtime certification. Do not enable the expansion in a running environment
on the strength of source inspection or generation alone.

## Subsequent source progress

The mapping, shipment and Accounts cohort has explicit catalogue keys and
source enforcement. The additional cohorts are traced below.

| Resource | Grants | UI / early API gate / fresh transaction |
| --- | --- | --- |
| Doctor MR Mapping | `doctor_mapping.view/reassign/area/history` | Mapping screen, ordinary Doctor form assignment controls and navigation; dedicated mapping dependencies and parsed bulk-operation boundary; `doctor_mapping.admin`, transfer/area checks and the existing version/territory/graph locks |
| Doctor Patient Mapping | `patient_mapping.view/reassign/history` | Mapping screen, Patient form Doctor selector and navigation; explicit endpoint mapping in the Patient dependency; `patient_mapping.admin/change`, retained MR/unmapping rules and existing version/graph locks |
| Shipments | `shipment.view/preview/dispatch/delivery/return/export` | Menu, direct route, action buttons, preview/export controls and transport; explicit endpoint-action router; fresh saved grants inside shipment financial/policy transaction before retries and writes |
| Settlements | `settlement.view/verify` | Menu, direct route, read/history and verification controls; multi-resource early endpoint router; fresh Accounts resource authorization and independent verification check inside the existing financial transaction |
| Credit Notes | `credit_note.view/create/revert` | Menu, direct route, create/reversal controls and actor-bound reconciliation transport; explicit early route rules; operation-specific create/revert revalidation including historical retry reads |

Settlement View includes the existing embedded transaction history and its
detail route: listing already contains those same receipts. A duplicate History
checkbox would not provide a separate boundary, so none was invented.
Verification remains independent of reading, and cash posting remains exclusive
to an authenticated owning MR. Credit creation is noncash only.

Mapping reference authorization is limited to the existing MR/Doctor choices
and current Patient detail needed for assignment review/reconciliation; it does
not grant the parent directory's listing, exports or mutation powers. Dedicated
assignment-history reads require History. Existing create-time initial
assignments remain under master Add; changing a saved assignment through a
general edit cannot bypass the new mapping action.

Shipment preview additionally requires the corresponding order-family read
access. It passes the saved order through its public projection, including
attachment/financial redaction, rather than exposing encrypted revision or
physical-history internals. Dispatch, delivery, return and export do not imply
each other or general order-edit/approval permission.

Create Credit alone completes a credit without Settlements View: it may list
payable orders of one type and load a selected payable order's financial history
(including patients and receipts). It does not open the Settlements page, show
orders that cannot take a credit, or verify payments.

Credit reconciliation requires a current mutation grant, then checks the saved
request's exact operation, actor and unchanged payload. An unknown request is
not interpreted as cancellation. Existing zero-balance reversal, saved invoice
reference and Free KIT financial guards remain unchanged.

Prepared forward source `0125_admin_workflow_grants.py` expands the frozen
allowlist only; it has not run and does not update any saved role. It follows
the unapplied order-grant migration. That cohort contains 180 supported keys.
Prepared `0126_admin_inventory_pricing.py` adds Inventory, Pricing, reporting,
Documents and shared Settings, including nested Stock Status consumption.
The complete source catalogue contains 233 keys; newly introduced keys remain
unselected in existing saved arrays.
Readiness/schema snapshots and operational integration remain unapplied.
The full named forward chain starts after incoming `0126_it_bottle_labels`:
`0124_order_correction_grants` → `0125_admin_workflow_grants` →
`0126_admin_inventory_pricing`. Revision identifiers include their full names;
the repeated numeric prefixes are not identical Alembic revisions. These
unapplied task revisions and their inherited staged predecessors require
separate approval. This is not permission to run a broad upgrade-to-head or
activate unrelated staged features.

Offline generation found and prompted correction of source import/indentation
blockers, including missing previous-order guards in the earlier order writers.
Generation subsequently completed. This is **not** a passing test, typecheck,
build, API probe or runtime verification.

## Authoritative path

- Navigation and direct URLs: `AdminLayout.jsx`, `App.jsx`, `capabilities.js`,
  `AdminBoundary.jsx`. All Masters is a filtered collection of existing master
  grants, not another blanket grant. Settings keeps personal preferences separate.
- Transport admission: `adminSession.js` and `orderFreshness.js`. These are
  supplementary UI restrictions, not the authorization authority.
- Server admission: `api/deps.py`, `capability_policy.py` and `mr_orders.py`.
  The order writer revalidates identity and saved grants under the existing
  policy/identity/financial locks; ownership scoping remains in place.
- Role persistence: `master_catalogue.py`, `schemas/roles.py`, `services/roles.py`
  and the frozen database allowlist. Historical migrations are unchanged.
- Matrix: `ZonePermissionMatrix.jsx` retains explicit Save/Cancel, search,
  group selection and saved selection markers. The two exceptional grants have
  a separate compact section and accessible scope explanations.

Paths here are relative to the portal's `src/` or API's `backend/app/` unless
another root is given. Earlier documentation asserting that KIT/Lupin have no
Edit action describes the predecessor source, not this prepared change.

## Menu/action coverage ledger

“Existing catalogue” means retained source coverage, **not a new verification
claim**. Standard master screens/transports use the master key, endpoint action
dependency and their existing fresh service authorization. Role/Staff metadata
never bypass the independent protected permission/access/credential guards.
No blanket CRUD grant or unsupported export/history action has been invented.

| Navigation destination | Keys/source ownership | Current status / remaining work |
| --- | --- | --- |
| Dashboard | `dashboard.view` | Dashboard navigation/mount and transport; `admin_dashboard.transaction` uses fresh locked Dashboard authorization. No actual export control exists, so no export grant was fabricated. |
| Zone Master | `zone.*` | Existing catalogue; retain bounded consumer references. |
| Language Master | `language.*` | Existing catalogue. |
| Courier Partner | `courier.*` | Existing catalogue. |
| Storage Location | `location.*` | Existing catalogue; no required geography inference. |
| Headquarter Master | `headquarter.*` | Existing catalogue. |
| Designation Master | `designation.*` | Existing catalogue; no implied identity authority. |
| MR Master | `mr.*` | Existing catalogue; retain account-administration boundaries. |
| Doctor Master | `doctor.*` | Existing catalogue. |
| Doctor MR Mapping | `doctor_mapping.*` | Prepared independent mapping, Area correction, reassignment and history gates; see the source cohort above. |
| Patient Master | `patient.*` | Existing catalogue. |
| Doctor Patient Mapping | `patient_mapping.*` | Prepared mapping/history and reassignment gates; previous-MR read access and new-order eligibility rules retained. |
| Product Category | `product_category.*` | Existing catalogue. |
| HSN Master | `hsn.view/add/edit` | Existing source catalogue; predecessor permission CHECK omitted these keys. Prepared forward CHECK includes them without role rewrites. |
| Allergen Master | `allergen.*` | Existing catalogue. No extra measurement unit inferred. |
| Product Master | `product.*` | Existing catalogue. Product Assemble remains protected, not newly delegated. |
| Opening Stock | `opening_stock.view/add/edit/import/export` | Existing source catalogue; prepared CHECK also includes existing Edit. No invented usage, restore or manual adjustment grant. |
| Vendor Master | `vendor.*` | Existing catalogue. |
| Sales Target Master | `sales_target.*` | Existing catalogue. |
| Opening Balance | `opening_balance.*` | Existing catalogue. No financial posting implied by reads. |
| Finished Floor | `finished_floor.view/separate` | Floor navigation/list/detail; receipt transaction read gate; review and locked disposal transaction require Separate for floor-to-disposal movement. No ingredient restoration or implicit disposal authority. |
| Disposal | `disposal.view/dispose/flush/cost` | Disposal/Expiring/Expired routes and controls; expiry transactions and finished-bottle commits use exact mutation grants. Retry envelopes require the original operation grant again. |
| Low Stock Alerts | `low_stock.view` | Independent navigation, page and transport; fresh low-stock service read gate. Cron Jobs configuration is separate. No supported report export exists. |
| Purchase Orders | `purchase_order.view/add/edit/delete/export/print/history/activity/analytics` | Existing catalogue; nested output/history stay under this resource. |
| Purchase Received | corresponding `purchase_received.*` | Existing catalogue; preserve receipt/batch evidence. |
| Move Stocks | `stock_movement.view/create/activity/analytics` | Existing catalogue; no generic stock adjustment. |
| Stock Status | `stock_status.view/export/history/ledger/consumption` | Existing History is unchanged. The previously protected detailed Ledger and committed IT Order use each require a new independent grant, so existing roles gain neither automatically. Exact API operations and fresh receipt/inventory transaction gates; manual adjustment remains protected. |
| In-house Stock | `in_house_stock.view/add/export/transfer/convert` | Page, entry, export and reserve selectors; endpoint map and receipt transaction gates. Reserve move review, commit and committed retry reads require Transfer or Convert in addition to Move Stocks Create. |
| Immunotherapy Orders | `immunotherapy.view/add/edit/import/export/upload_attachment/read_attachment/print` | Family transport/router and fresh order writer; attachment gates retain verified prescriptions and exact associations. Print/PDF owns incoming approved Box/Bottle status, retry/generation and retained private PDFs, with fresh authorization before and after storage I/O. Historical prescription-folder preparation retains its protected actor/MR-ownership rule. Other unapproved row documents and bulk reference layouts are not activated by Print. |
| Kits & Consumables Orders | `kits.view/add/edit/import/export/upload_attachment/read_attachment` | **Prepared ordinary Edit** plus independent Parking endpoint. Protected decisions and Free KIT classification remain separate. |
| SPT Orders | `spt.view/add/edit/import/export` | Retained catalogue plus prepared late editing and Delivered status source/contract support. Migration is unapplied. |
| Lupin Orders | `lupin.view/add/edit/import/export/upload_attachment/read_attachment` | **Prepared ordinary Edit** plus conjunctive late policy. Protected approval/payment decisions retained. |
| Pricing Rules | `pricing_rule.view/edit/status/history/import/export` | List/editor/group controls and exact endpoint map; fresh pricing transaction gates, independent status/history and transfer/recovery gates. Narrow current-GST consumer reference does not expose Settings schedules or audit history. |
| Shipments | `shipment.*` | Prepared independent read/preview/dispatch/delivery/return/export gates. General order corrections cannot perform transitions. |
| Settlements | `settlement.view/verify` | Prepared reads with existing embedded history, plus independent verification. No invented export. Owning MR-only cash posting is not delegated. |
| Credit Notes | `credit_note.view/create/revert` | Prepared independent read/create/reversal gates and operation-bound retry reads. No invented export; financial invariants retained. |
| Staff Access | `staff_access.view` | Existing view-only catalogue; assigning access, enabling/disabling login, password resets and global revocation remain protected. |
| Staff Management | `staff.view/add/edit/delete/status` | Existing staff-directory actions; do not interpret directory status as delegated login control. |
| Roles & Permissions | `role.view/add/edit/delete`, `permissions.view` | Existing metadata/read grants. Changing saved permission grants remains protected; no delegation hierarchy introduced. |
| Documents | `document.view/download` | Existing authored public reference guide only. Preview calls fresh `GET /admin/reporting/documents/preview` without a download log; downloads require the independent grant in the existing download-audit transaction. No private-file or order-document authority is implied. |
| Settings | section ledger below | Personal/browser sections remain self-service; each shared section uses saved grants, fresh service checks and section-aware navigation. |
| Sessions & Activity Logs | `activity_log.view/export` | Navigation, report controls and transport; exact reporting endpoint map plus fresh policy/identity gate before report queries and CSV exports. Global revocation remains protected. |
| Download Logs | `download_log.view` | Independent read, navigation and report query gate; no actual export control to grant. Download creation separately rechecks the underlying resource/output action. |
| Email Logs | `email_log.view` | Fresh report and email-delivery service read gates. Metadata only; no credentials, message bodies, send, resend or replay authority. No actual export control. |
| Profile appearance / logout | personal preference/session exit | No privileged cross-user checkbox. |

## Settings ledger

`components/admin/settingsSections.jsx` is the actual section registry.

| Section | Data boundary | Status |
| --- | --- | --- |
| General (`basic`) | Browser-local date/time/clock preferences | Retain personal scope, not shared administration. |
| Appearance (`ui`) | Personal/browser-local theme | Not privileged cross-user configuration. |
| Templates (`templates`) | Browser-local document defaults and Settings samples | Preserve separate PO/PR/label/instructions/letter/shipping/IT/MR defaults; no live-label/invoice activation. |
| Batch Number Settings | `setting_batch.view/edit` | `pr_batches` read/save and PR endpoint overrides. Existing PR Add/Edit retain minimum policy reads and batch allocation, not configuration writes. No separate history exists. |
| Applicable GST | `setting_gst.view/edit/history` | `gst_settings.transaction`; separate current-only consumer reference for Pricing/IT without schedules/baseline/audit data. Effective dates and saved taxes remain unchanged. |
| Invoice Details | `setting_invoice.view/edit/history` | Fresh operation/reserve checks, private owned QR staging, exact version/reconciliation and history. Noncurrent QR versions additionally require History. No issuance or historical document activation. |
| Immunotherapy | `setting_extract.view/edit` | Extract transaction read/single-write/bulk-write gates under the existing configuration locks. Bulk snapshot is a read; no nonexistent history/import/export grant. |
| Communication | `setting_communication.view/add/edit/default/delete` | Fresh operation authorization before channel locks. Secrets never leave storage; non-editors also receive a masked SMTP login name. Replacing a deleted default requires Default too. No connection test or send. |
| Cron Jobs | `setting_cron.view/edit` | Fresh low-stock settings read/save/reconciliation gates; protected mandatory recipient, runtime activation gates and non-replay policy retained. |
| Email & SMS Templates | `setting_templates.view/add/edit/delete/history` | Shared email and event-template APIs and controls. History owns existing order-delivery attempts. Test sends, delivery state changes and reassignment of an enabled delivery event remain protected; disabled drafts can be authored. Legacy browser-local examples do not confer shared authority. |
| Free KIT Order Limits | `setting_free_kit.view/edit` | Actual registry section, dedicated KIT endpoint override and fresh settings-resource transaction. Limits do not authorize classification, financial changes or quota refunds. |
| Role URLs | `setting_role_url.view` | Fresh read dependency and list authorization. Role-host changes, primary-domain changes, DNS verification and admission activation retain the protected actor boundary. |

Configuration never implies notification sending, activating queued delivery,
replaying blocked history or obtaining provider credential plaintext.

## Prepared order permissions and frontend/API enforcement

| Operation | Saved grants | Frontend | Server authority |
| --- | --- | --- | --- |
| Ordinary KIT edit | `kits.edit` | KIT list, summary and editor; `adminEditable` | KIT edit router, fresh family authorization, `require_write`, version-bound encrypted save |
| Ordinary Lupin edit | `lupin.edit` | Lupin list/form; `adminEditable` | Lupin edit router and equivalent locked writer |
| KIT Parking only | KIT read access + `custom.kits_parking` | `KitsParkingEditor`; separate form; `parkingEditable` | `POST /v1/admin/kits-orders/{record_id}/business-parking`; `KitsParkingUpdate` forbids every sibling field |
| Late Parking | preceding grants + `custom.approved_order_edit` | Same narrow form, lifecycle flag | Fresh grant check before durable retry reconciliation and versioned field-only write |
| Late business edit, all four families | that family's Edit + `custom.approved_order_edit` | `adminEditable`; IT lock helper; KIT/Lupin/SPT list and form controls | `order_corrections.require_write/require_edit` at locked writers and correction preservation |

Late means In process, Shipped or Delivered (the legacy Approved alias is
recognized in policy). MR ownership/edit rules are not replaced by Admin flags.
Returned and Free KIT orders remain locked. Pending import-only authority is
retained; a late import additionally needs the family Edit and exceptional grant.
Direct edit retries repeat the current editability check before returning
previous results. Parking retries also require the currently valid independent
Parking grant.

Parking accepts only `idempotencyKey`, `expected_version` and `businessParking`.
It uses the existing exact amount normalization, encrypted financial history,
contribution calculation and actor-bound retry store. It does not submit or
change pricing, PO number, items, approval, shipment, payments, invoice totals or
credit fields. Null/missing remains different from the real amount zero.

The compact Custom permissions section contains only the two exception grants.
Granting late editing alone never grants Parking; granting Parking never grants
ordinary full-form editing. Existing roles receive neither grant automatically.

## Correction integrity and explicit limits

- Corrections are normal version-bound saves, not a replay of approval,
  fulfillment, stock consumption, settlement or notification effects.
- Late corrections retain encrypted before-revision snapshots (bounded to 100)
  and original approval, rejection, shipment, IRN and physical evidence.
  Internal revision arrays are removed from public order projections.
- KIT financial history remains independently encrypted in its existing
  envelope. Saved GST evidence is retained; today's GST is not applied to an
  approved correction.
- Existing received payments plus active credits form the minimum corrected
  amount. An order with committed payments/active credits cannot change
  MR/Doctor/Patient attribution without separately reviewed reconciliation.
  This check occurs inside the existing financial transaction.
- IT prescription/formulation/prepared-bottle changes are rejected, rather
  than restoring/reconsuming ingredients or returned finished bottles. A late
  IT save cannot reset to today's tariff/clinical defaults. Previously used
  bottle selections are retained as evidence, not offered for consumption again.
- Changed clinical membership, dosage, quantities, histamine/saline, finished
  selections or incompatible legacy evidence require a separately approved
  physical adjustment/reconciliation policy. Historical orders lacking
  consistent approved pricing/prescription evidence can remain noncorrectable.
  These are explicit limitations, **not unrestricted full-field correction**.
- Saved order dates remain immutable where the existing family contract makes
  them immutable. Returned and Free KIT exceptions are not introduced.
- General correction fields cannot change lifecycle/payment decisions or IRN.
  Existing separately authorized decision/IRN operations retain their original
  controls; the exceptional late grant does not authorize them.
- Import/retry/document/reference sources retain their owning operation gates
  and exact association rules. Source inspection is not executed verification:
  no injection, concurrency or browser-flow test claim is made.

## Unapplied schema and runtime limitations

Prepared forward source:
`artifacts/api-server/backend/alembic/versions/0124_order_correction_grants.py`.
It freezes the permission allowlist rather than importing the runtime catalogue.
It adds the four new order grants, carries existing HSN/Opening Stock Edit keys
missing from the predecessor CHECK, and allows the SPT Delivered lifecycle
already supported by shipment reporting.

It rewrites no saved roles, orders or ledger data. Downgrade refuses to erase
expanded grants or Delivered SPT evidence. **It has not been applied.**

Readiness/schema-head pins, exported database schema snapshots, startup
automation and deployment configuration have not been advanced or activated.
Those are explicit integration gaps. The migration must not be assumed ready
to run simply because its source exists.

The new role keys cannot be assumed persistable against the predecessor CHECK.
Existing API processes, authenticated identities and browser bundles were not
deliberately refreshed or runtime-verified here; no running revision is claimed.
No account or role has been granted new authority.

Offline generation uses the `role-corrections` scope and a source-only client
reconciliation utility to avoid unrelated drift from older generated clients.
Generation success is not a build, typecheck or execution verification.

## Source integration and operational limitations

- Navigation/route gates are supplementary. Settings, inventory, pricing,
  financial mutations and reports revalidate saved grants in their protected
  service transaction; no new role snapshot is trusted as write authority.
- Already-mounted editor lifetimes retain the verified owner across a missing
  identity or revoked read grant. Fresh action flags and transport deny further
  operations; `AdminBoundary` hides/inerts denied same-route content. A known
  different owner replaces the subtree. This is draft retention, not access.
- Late-order controls combine current family/custom grants with server-derived
  editability rather than treating an earlier `adminEditable`/`parkingEditable`
  response as lasting authorization.
- Reserve reconciliation derives Convert from either the original dilution
  choice or saved factor. Encrypted disposal retry envelopes retain the exact
  grant; untagged historical acknowledgements require protected review rather
  than guessed staff authority.
- Official read-only outputs remain under their owning resource. Receipt/PO
  document exports retain their existing Print/Export grants and file custody;
  shipment preview also requires the order-family read. Incoming approved IT
  Box/Bottle labels have an owning Print grant and permission-aware private
  viewer guards; historical preparation still requires the original protected
  actor/owner. Other unapproved order document actions are not activated or
  converted into ineffective checkboxes.
- No regression/release check, test, typecheck, build, runtime/browser/API probe,
  service/workflow, migration, startup automation or deployment was run.
  Offline contract/client generation is the only executed generation step.
- Before operational use, separately review the staged migration chain and
  readiness/schema artifacts, approve a controlled rollout, and authorize
  isolated validation. No production data, saved role or runtime was changed.
