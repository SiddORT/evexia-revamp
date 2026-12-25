# Doctor Episodes — source only, activation not performed

Episodes now opens a dedicated saved listing; `/doctor/episodes/new` is the
separate guarded entry page. Saved summary counts/paging intersect creating
account, saved Doctor and current nondeleted Patient assignment. Lookup failures
retain safe Episode-specific retry meaning rather than appearing empty.
Read-only task-development catalog observations found revision
`0136_allergy_consent_merge` and all three Episode tables absent; this confirms
that environment's persistence blocker, not the original preview's actual
request failure. Missing-table readiness now identifies pending activation.
Exact `0140_doctor_episodes` activation remains unapproved and unexecuted.
For this repair, source/diff inspection and narrow offline contract/client
generation only, plus those read-only observations; no checks, tests, builds,
typechecks, completion-validation commands, workflows/restarts, migration,
clinical writes or production/UAT actions. Runtime behavior is unverified.

Doctor `/doctor/episodes` and Admin `/admin/masters/symptoms` are prepared in
source. Episodes remain creating-Doctor/current-Patient-assignment private;
`symptom.view/add/edit` maintain only the master, never clinical access.
Saved symptom wording and exact optional Delivered IT SUB references are
encrypted snapshots. Independent episode photos use existing verified private
storage/scanner custody; no public URLs or testimonial consent/file grants.

Additive `0140_doctor_episodes` is an independent branch from the coordinated
`0136_allergy_consent_merge` predecessor. The active schema/development targets,
approval manifests and startup hooks are unchanged. Do not upgrade heads or
activate parallel staged branches to enable Episodes. Source readiness for the
exact successor retains all predecessor probes. See `docs/doctor-episodes.md`
for contracts, storage/key custody, retry semantics and activation prerequisites.

No tests, builds, typechecks, regression/release/completion-validation wrappers,
browser/API probes, screenshots, workflows/service starts/restarts, migrations,
activation, clinical writes/uploads, production/UAT actions or deployment were
run. Narrow offline contract/client generation and source/diff inspection only;
signed-in rendering, persistence, permissions, concurrency and photos remain
unverified at runtime.

# Testimonial consent enablement — source handoff, activation after merge

The user requested making the prepared source ready for Review/Merge first,
then continuing the narrow activation from the original workspace. This handoff
does not assert a merge or live enablement. Database activation, the approved
development review URL and original API-only reload remain to be performed
there after merge; no source-only task completion substitutes for those steps.

The prepared development source now targets `0136_allergy_consent_merge`,
joining existing Allergy Results with only testimonial consent. Generated schema
and development integrity target were coordinated manually; migration bytes,
hashes and policy classifications were not changed. Independent editing/download
successors remain staged. Readiness preserves consent structural guards plus
Allergy Results and predecessor probes. Get consent entry points, explicit saved
disclosure review and Approval awaited display wording are prepared in source.

The connected database matches the original-development binding and was observed
at `0135_allergy_results` with no consent inventory/template. Saved default SMTP
was readable and secure through an offline read-only configuration observation.
Original-preview HTTP access redirected to Replit's access screen; this task
session could not establish control of that original service. No activation,
environment change or service reload was attempted. Coordinate the original
service before advancing its database, not merely the task-fork listener.

Pre-existing release wrappers were found running on entry and again on session
resumption and stopped; prior
execution is unknown. No tests/builds/typechecks/regression/release or
compatibility/completion/verification wrappers were invoked by this task, and
no screenshots/preview restoration, emails, testimonial mutations, production
or UAT actions were performed. Source/diff and bounded read-only operational
observations only; rendered interaction and actual consent activation remain
unverified. Exact original-only prerequisites and the approved review URL are
in `docs/testimonial-consent-and-pdfs.md`.

# Allergy Results preview restoration — historical source-only handoff

The coordinated development target for that earlier work was `0135_allergy_results`, not the source
merge with testimonial consent. The original preview was not activated from the
task fork. Keep the exact predecessor appointment-only fallback and all original
participant, confirmation, encryption, retention and Doctor-review guards.
See `docs/allergy-results-preview-restoration.md` for the precise original-only
activation handoff and bounded read-only evidence. No regression/release or
compatibility checks, tests/builds/typechecks, lifecycle hooks, service restarts,
migrations, clinical writes, uploads, bookings or sends were run for this repair.
Do not use Project/preview restoration actions that auto-start release workflows.

# Shared batch configuration — UAT restored, both environments confirmed

Continuation on 2026-12-05 confirmed that the task fork still has the valid
initial singleton, not that the affected original preview is repaired. UAT's
public version endpoint reports schema `0124_it_order_documents`. Subsequent
user-run read-only inspection reports the UAT backend uses production-designated
`postgres:5432/newevexia_db`, OID `16389`, actual revision
`0131_it_abroad_letter`, with all batch tables present but no settings row,
counters or allocations. The user confirmed fresh creation and no successfully
saved batch policy; a further read-only inspection confirmed cluster
`7695689362652876835`, valid PR key configuration and the recovery module's
presence. The user explicitly approved restoring only UAT's initial
`(1,1,NULL)` singleton. `scripts/recover-approved-uat-batch-settings.sh` is the
separate, fixed-target UAT operator entry point reusing the installed recovery
transaction. The user reported `UAT_BATCH_RECOVERY:
MISSING_CONFIGURATION_RESTORED` after executing it; that success is emitted
only after commit. The user subsequently confirmed Manual loads without error
in the existing signed-in UAT session.

Read-only version requests now connect the exact supplied Replit-preview origin
to the already-running local API's reported source/schema. Development metadata
still has the valid initial singleton; no development write was applied.
The user confirmed Manual loads without error in the existing signed-in
Replit-preview session as well. The user also confirmed **Error cleared,
entries kept** after explicit batch-default retries in the existing Purchase
Received drafts in both environments. Both Settings reads and kept-draft
recovery are confirmed. Intentional policy save/reload and automatic allocation
remain unverified; Manual remains saved and no new policy is authorized.
The development-only CLI and its fork guards are unchanged.

During this later preview inspection, 15 already-running release wrappers and
three descendants were found and stopped immediately; zero wrappers remained.
No workflow/check/startup command was launched by the agent, but earlier
execution of these externally started checks cannot be claimed absent.
The approved user-run UAT repair is the only confirmed database write.
See the first section of `docs/pr-batch-number-settings.md` for observations,
automation hazards and verification boundaries. Do not use the development-only
recovery command against UAT or interpret this repair as approval for policy
changes, deployment or automatic allocation tests.

## Historical development-only inspection — before the UAT repair

Bounded read-only development inspection on 2026-12-04 found revision
`0124_it_order_documents`, all three batch tables, the valid `(1,1,NULL)` initial
settings record and empty counters/allocations. This task fork's local API reports
the same schema; it does not establish the affected signed-in browser's target.
No database repair was necessary or performed on the inspected copy.

The standalone `app.pr_batch_recovery` command requires independent original
development target and latest-state evidence approval, preserves valid existing
settings as a no-op, and inserts a missing singleton only under transactional
writer exclusion. Empty counters alone never prove that Manual was the previous
policy. No migration, startup recovery, client fallback, permission or session
change was added. See `docs/pr-batch-number-settings.md` for exact eligibility,
evidence contract and the still-required affected-target mapping/recovery evidence.

No checks, tests, builds, typechecks, completion-validation wrappers, workflow
starts/restarts or startup/post-merge runners were invoked by the agent.
However, 21 pre-existing release wrappers and their three present descendants
were found running at entry and stopped immediately. Their earlier execution
is not claimed absent or verified. Existing API/session state was left alone.
Source/diff inspection and bounded read-only database/local-version observations
only; authenticated load/save and runtime recovery remain unverified.

- Master import selection is create-only and explicit: valid new entries may be imported while invalid entries are skipped, including a single valid entry; zero eligible entries cannot be confirmed. Product recipes and HQ/area groups remain indivisible, and an invalid same-file MR manager makes its dependants ineligible. Signed confirmation binds the fresh eligible content, not just uploaded bytes; changed eligibility requires re-review. Completion retains skipped-row reasons. Opening Stock preserves separate untouched, invalid and already-imported outcomes plus inventory command/token authority. This delivery is source/diff-inspection-only and runtime behavior is unverified; no checks, previews, workflow changes, migrations, activation or post-merge automation were run. See `docs/master-import-valid-entries.md`.
# Doctor scheduling failure diagnosis — activation blocked

Bounded read-only development metadata confirmed actual revision
`0124_it_order_documents`, missing appointment/event tables and retention guards,
missing scheduling email-purpose support and both event assignments. The
development target is unchanged; no migration, activation, service action or
business mutation was performed. The shared scheduling probe now translates
recognized capability outages to sanitized `allergy_scheduling_unavailable` 503
responses. Unexpected failures remain errors with protected sanitized diagnostics.
Calendar/options guidance retains explicit Retry without empty-success or false
eligibility claims; mutation ambiguity and all ownership/retention guards remain.
Scheduling is **not restored**. The user approved the fixed-target development
activation as separate operational work; none was executed here. Exact ancestry
and operational effects, plus narrow evidence and verification limits, are in
`docs/doctor-scheduling-failure-repair.md`. No tests/builds/typechecks,
regression/release/completion-validation suites or wrappers were run.

# Doctor scheduling access repair — source only

The central authenticated Doctor gate now admits only the existing scheduling
requests: `GET` and `POST /api/v1/allergy-tests`,
`GET /api/v1/allergy-tests/options`, and
`GET /api/v1/allergy-tests/requests/{request_id}` with an exact hyphenated
8-4-4-4-12 hexadecimal UUID path. No prefix-wide grant is used; other methods
and sibling paths, including appointment confirmation, remain denied to Doctors.
Endpoint role checks, fresh saved-identity revalidation, Doctor/user ownership,
eligible Patient/linked MR/saved venue prerequisites and MR-only confirmation
are unchanged. Booking transport still never automatically retries mutations;
uncertain saves retain their same request reference for explicit reconciliation.

Source tracing connects the screenshot's repeated active-saved-identity messages
to the transport's 403 handling and the missing central route entries. This
establishes a source mismatch, not the running environment's complete health.
Real authorization/service failures remain visible. List view now avoids an
empty-month message after a failed read, matching the existing agenda safeguard.

Only source/diff inspection and the supplied screenshot were reviewed. No tests,
builds, typechecks, regression/release/completion-validation commands, browser/API
probes, preview or service/workflow starts/restarts, migrations, activation,
deployment, emails or live bookings were run. Runtime access, schema readiness,
persistence/concurrency, rendered interaction and email delivery remain unverified.

# Stellergo blank templates — prepared source only

Loading repair: bounded read-only development metadata inspection on
3 December 2026 found revision `0124_it_order_documents` and no Stellergo
relations in any schema. The listing's first template count therefore lacks its
required table on this database; this is not a photograph-provider diagnosis.
Sanitized server failure categories and fixed Retry guidance are prepared;
unknown-save recovery actions stay usable while edits remain frozen.
Availability is **still blocked** pending separate operational approval.
The exact 29-revision pending ancestry and its unrelated low-stock, designation,
document, permission, cancellation and scheduling effects are documented in
`docs/stellergo-kit-test-templates.md`. Do not infer activation approval from
this source repair or the separate Doctor scheduling repair.
No checks/suites/builds/typechecks/completion-validation wrappers, runtime API/
browser probes, screenshots, services/workflows, migrations, target advancement,
startup/post-merge hooks, notifications or deployments were run for this repair.
Only metadata reads and source/diff inspection were performed; patched runtime
behavior is unverified. Existing content, access and save contracts are unchanged.

Protected Super Admin profile → Stellergo Kit Test manages reusable blank
three-language allergy-report templates, not patient reports. Preserve saved
language labels, text/photo order, immutable revisions and request-bound retries.
Private template photographs reuse configured storage/verification under a
separate namespace with no order/patient grants. Preview, print and PDF share
prepared saved-snapshot pages with local shaping fonts and empty result fields.
No reference patient, clinic branding, watermark or clinical guidance is seeded.
See `docs/stellergo-kit-test-templates.md`.

Forward `0129_stellergo_templates` is staged, not applied. The development target
is unchanged to avoid unrelated predecessor activation. Only source/diff
inspection, reference visual inspection and narrow offline contract/client
generation were performed. No regression/release/completion-validation commands,
tests/builds/typechecks, runtime/browser/API probes, screenshots, workflows,
service starts/restarts, migrations, sends, deployment or startup/post-merge
automation were run. Runtime rendering/persistence/concurrency remain unverified.

# Doctor Patient Master — source only

The live authenticated Doctor workspace follows the MR presentation and responsive
navigation, with Dashboard and Patient Master only. Dashboard intentionally has no
widgets. The profile menu shows the saved Doctor identity and Logout; the existing
session verification, confirmation and unconfirmed-logout recovery remain.
Legacy fictional Doctor modules are not mounted.

`GET /api/v1/doctor/patients` is a separate Doctor-only read contract. Scope comes
from the freshly verified Doctor account, never request-supplied assignment
selectors. Both paging and counts exclude deleted, unassigned and other Doctors'
Patients. Only code, name, gender, status and record ID are returned, including
honest active/inactive status. Admin/MR directory permissions are unchanged.

Patient Master adds `/doctor/patients/new`, reusing the Admin identity/contact,
DOB/age, language, status and address form fields without a Doctor selector or
mapping controls. `POST /api/v1/doctor/patients` rejects supplied assignment,
ownership, identifier and edit fields. It revalidates the Doctor session, derives
the Doctor and MR server-side, and uses the existing fresh enrollment transaction
for encrypted fields, duplicate protection, PAT allocation, initial mapping and
actor audit. Creation requires the existing active Doctor/MR/Zone eligibility.
The response contains only ID and code; listing remains minimal and current-only.

Doctor-only `/language-choices` and `/postal/{pin}` under this endpoint supply
bounded language names and the existing quota-limited public PIN assistance.
Geography uses the existing bundled catalogue. No Admin directory request or grant
is added. Confirmed saves navigate to a fresh listing. Service failures retain
the mounted draft; uncertain saves pause further submission without replay.
Transient Doctor session renewal hides/locks rather than unmounts the form.

The central Doctor route gate admits these existing assistance GETs and fresh
Patient POST explicitly, with exact methods/paths and a nonzero-leading six-digit
PIN path. All dedicated service/identity/assignment checks remain required.
Geography preparation corrects the published public root's owner-only temporary
directory permissions for cross-user static serving; nginx no longer returns
SPA HTML for unavailable catalogue files. Local asset/source inspection does
not prove the reported runtime cause or successful runtime recovery. See
`artifacts/evexia-portal/GEOGRAPHY_DATA.md` for the delivery trace and limitations.

Source/diff inspection only for this extension. The API specification source was
updated manually; generated clients were not regenerated because codegen invokes
prohibited typechecks. The Doctor UI uses its scoped handwritten transport.
No tests, builds, typechecks, regression/release checks, completion-validation
commands, runtime/API/browser probes, previews, workflow/service actions,
migrations, activation or deployment were run. Runtime behavior remains unverified.

# Disposal loading compatibility — source only

Disposal's finished-bottle projection explicitly loads only its original stored
contract, with unexpected deferred-column access blocked. It must not require
the staged cancellation columns or activate that schema. Existing status/expiry
filters, bounded completeness failures, ciphertext evidence, history and totals
are unchanged, including on compatible successor schemas.

Inventory read failures now use fixed inventory/expiry guidance, retain known
safe error codes, HTTP status and UUID request references, and distinguish
received service failures from requests that could not be reached or timed out.
Mutation handling, session checks, role gates and pending-save recovery remain
unchanged. Failed loads do not claim no uncosted quantity or no digest.

Source inspection establishes the incompatible full-entity column dependency;
it does not establish the exact SQL behind the previously reported HTTP 503s.
Only source/diff inspection was performed. No tests, builds, typechecks,
regression/release/completion-validation wrappers, runtime/API/browser probes,
workflow/service actions, migrations or activation were run. Runtime loading
remains unverified and requires separately authorized operational scope.

# Compact Immunotherapy batch review — source only

The saved Admin approval area opens its supplying-batch review in the existing
dialog. Review requests and account/order/version-bound approval evidence stay
mounted independently of dialog visibility; explicit Refresh still invalidates
the evidence. The same six-calendar-month allocation policy, token recheck,
uncertain-decision recovery and returned finished-bottle review remain in place.

An “In-house diluted” badge is positive-only evidence from the original
reserve-linked inventory lot and its sealed conversion metadata. Unchanged
transfers retain that lot; their cleared movement dilution factor is not an
origin classification. Unknown/older provenance has no negative label.
New actual consumption retains the reviewed origin fact; saved history is not
enriched or rewritten.

Source/diff inspection and narrowly scoped offline client generation only.
No tests, builds, typechecks, regression/release/completion-validation wrappers,
runtime/API/browser probes, previews, workflow/service actions, migrations,
activation, deployment or startup/post-merge automation were run.
Runtime appearance, focus behavior and operational correctness are unverified.

# Returned IT finished inventory — prepared source only

Inventory → Finished Floor tracks separate physical returned IT bottles;
Inventory → Disposal is the shared allergen/finished-product destination.
Committed shipment plus exact actual suborder portions, not approval alone,
establishes prospective preparation evidence. Returns never restore ingredients.
Exact complete formulations may be explicitly selected during Admin/MR entry;
approval atomically rechecks the chosen unit and allocates raw materials only
for newly prepared SUBs. Preserve longer-life fallback, financial/prescription
policy and minimal cross-account candidate projections.

Kolkata earliest-source expiry is a software cutoff, not clinical certification.
Unused expired bottles carry evidenced actual cost once across pending/completed
disposal. A distinct reviewed six-calendar-month raw early flush does not weaken
expired-only disposal or change the existing 15-day expiry emails.
Forward `0122_it_finished_inventory` and its staged join are prepared, not applied.
See `docs/returned-it-finished-inventory.md`.

Only source/diff inspection and scoped offline contract/client generation and
generated-source formatting were performed. No tests, builds, typechecks,
regression/release/completion-validation wrappers, runtime/API/browser probes,
previews, workflow starts/restarts, migrations, deployment, startup or post-merge
automation were executed. Runtime/schema/concurrency/browser/accessibility
behavior is unverified; no fresh-install catalogue evidence was fabricated.

# Saved Admin IT pricing clarification — prepared source only

The saved Admin Immunotherapy editor shows its existing pre-tax Order amount,
current shared GST percentage, exact once-rounded illustrative GST and an
inclusive estimate. These are display-only: no saved total, payable balance,
pricing rule, approval payload or invoice is changed. Missing/unconfirmed policy
never becomes zero tax. See `docs/immunotherapy-pricing-display.md`.

The batch-review request and registered API route match in source. Generic
missing-endpoint responses now give availability guidance, not stock-shortage
claims. An older running API or routing mismatch remains an unconfirmed
hypothesis. Confirming or activating the running API requires separately
authorized operational work; see `docs/immunotherapy-batch-approval.md`.

Only source/diff inspection was performed. No tests, builds, typechecks,
regression/release or completion-validation automation, browser/API probes,
workflows, service starts/restarts, migrations, deployments or startup/post-merge
automation were run. Runtime behavior and service availability are unverified.

# Longer-life IT approval batches — prepared source only

Saved IT Admin approval now reviews order-specific batch allocations and uses
the same planner for actual deduction. Prefer expiry strictly beyond six
calendar months from the Asia/Kolkata business date, with month-end clamping;
use FEFO within preferred stock, then usable fallback stock. Fallback warnings
are nonblocking; total usable-stock shortages still block atomically. Changed
plans/dates require a fresh review. Actual encrypted consumption history retains
preference evidence; historical consumption and compositions without authorized
recipes are not reconstructed. See `docs/immunotherapy-batch-approval.md`.

Only source/diff inspection, scoped offline contract/client generation and
generated-source formatting were performed. Runtime behavior is unverified.
No tests, builds, typechecks, regression/release or completion-validation
wrappers, browser/runtime/API probes, previews, workflow starts/restarts,
migrations, deployments or startup/post-merge automation were run.

# Compact Email Logs — prepared source only

Email Logs has offset-based serial numbers, initially collapsed persistent
filters with an applied-filter count, and page-scoped compact table widths.
Long addresses/identifiers and fixed allowlisted SMTP guidance use native
keyboard-accessible disclosures. Shared tables, access controls, saved IDs,
ordering, report requests and delivery behavior are unchanged.

Only source/diff inspection was performed. No tests, builds, typechecks,
regression/release checks, completion-validation wrappers, browser/runtime/API
probes, workflow starts/restarts, migrations, deployments or startup/post-merge
automation were run. Runtime appearance and interaction remain unverified.

# Account-filtered activity reporting — prepared source only

Sessions & Activity Logs uses one shared reporting-category predicate for Admin,
MR and Doctor across sessions, events, bounded user search and both CSV exports.
Classification uses durable identity evidence, not login eligibility. Unknown/
system and otherwise unclassifiable actors stay under All accounts; null role
alone is not Admin. Global summaries, access controls and session lifecycle
calculations are unchanged. See `docs/reporting-account-filters.md`.

Only source/diff inspection and narrowly scoped offline contract/client generation
were performed. Runtime behavior was not verified. No tests, builds, typechecks,
regression/release checks, completion-validation wrappers, browser/runtime/API
probes, managed workflows, service starts/restarts, migrations, deployments,
startup or post-merge automation were run.

# Doctor Patient Mapping — prepared source only

Admin Doctor Patient Mapping and Patient Master assignment reviews now follow
`docs/doctor-patient-mapping.md`. The forward nullable-Doctor/history migration
and DDL-free staged join are prepared, not applied. Only source/static
inspection and scoped offline API/client generation were performed. No
tests, builds/typechecks, regression/release/startup gates, workflows,
browser/screenshot probes, migrations, live writes or deployments were run.
Fresh-install catalog evidence was deliberately not invented for the new
target; runtime/schema/concurrency/visual/accessibility behavior is unverified.

# Doctor invitations and sessions — prepared source only

Protected Super Admin may explicitly invite a saved active Doctor from Doctor
Master. This alone may provision an encrypted Doctor-only account with immutable
one-to-one ownership; no bulk/import/load provisioning or Staff/MR adoption.
The existing saved-SMTP invitation/template/Email Logs and authentication/session
systems are extended, not replaced. Doctor links remain purpose/recipient/version
bound, one-use and 15 minutes. Doctor email/status/deletion changes invalidate
old credentials. Profile logout is server-backed and global session/activity
reports retain Doctor history with an explicit Doctor filter.

Doctor entry is real authentication, but the workspace is an identity-only shell.
Old fictional clinical/financial/order modules are unmounted and unavailable,
including deep links. Do not treat login enablement as approval for live Doctor
business services or Doctor self-service reporting. A later source-only
Doctor entry change shares the MR sign-in layout and permits recovery only
after invitation setup is complete; see `docs/doctor-login-experience.md`.
Forward `0118_doctor_invitations` and optional DDL-free
`0119_doctor_staged_merge` are prepared, not applied. Source schema pins were
coordinated; operational schema-review evidence was not refreshed.

Only source/diff inspection and narrowly scoped offline OpenAPI/client/validator
generation were performed. No tests, builds, typechecks, regression/release or
completion-validation wrappers, runtime/browser/API probes, screenshots,
managed workflows, migrations, real email sends, deployments or startup/
post-merge automation were run. Runtime/schema/security/concurrency/browser/
accessibility behavior is unverified. See
`docs/doctor-invitations-and-sessions.md` before any separately authorized
activation or operational verification.

# Approved order IRNs — save only

Kits & Consumables, SPT, Lupin and Immunotherapy listings have an IRN metadata
action for existing family approvers; a saved IRN is editable until the order
first ships. Kits/Lupin remain protected
Super Admin-only; MR and non-approving staff receive no saved IRN metadata.
The existing encrypted order snapshot and actor-bound retry journal hold the
value; no new ledger or schema migration is introduced. Ordinary edits/imports
and fulfillment preserve it. Invoice references and financial facts remain
unchanged. Live invoice viewing/download and IRNs on issued invoices are deferred.
See `docs/order-irns.md`.

This delivery used source/diff inspection, scoped offline API/client generation
and generated-source formatting only. No tests, builds, typechecks,
regression/release/completion-validation commands, runtime/browser probes,
service starts/restarts, migrations, live writes or deployments were run.
Runtime, concurrency, persistence, visual and accessibility behavior remain
unverified.

# Settlement credit notes — prepared source only

Protected Super Admin Settlement credit notes are non-cash balance reductions.
Only the owning MR's existing Accounts history exposes read-only note evidence;
no MR mutation or new MR destination is authorized. Active credits reduce
outstanding/exposure/aging, never receipts, saved totals/taxes or cash collections.
Partial payment permits reversal; zero credit-adjusted balance blocks it.
Numbers use `CN/IMT|KIT|SPT|LPN/YY-YY/integer`, April–March Kolkata issue dates
and one non-resetting sequence; example 163 is not an opening seed. Preserve
order identifiers. New credits now require the server-owned saved order invoice
reference in `YYYY-YY/numeric-order-portion` form, based on the order-date
April–March year with saved numeric zeroes retained; no manual fallback. The
reference is assigned atomically at first successful approval, not by a new
counter. Kind/UUID remain authoritative because visible references can repeat
across families. Existing credit-note references remain immutable. Historical
adoption is prepared, bounded and explicit, not executed or run at startup.
Keep original Directory decryption keys for immutable credit archives. See
`docs/settlement-credit-notes.md` and `docs/order-invoice-references.md`.

Forward `0112_settlement_credits` and DDL-free staged join, coordinated source
metadata, APIs/clients and screens are prepared, not applied. Only source/diff
inspection and offline generation/formatting were performed. No tests, builds,
typechecks, regression/release/completion-validation wrappers, browser/runtime
probes, managed preview starts/restarts, migrations, live writes, production
access or deployment were run. Runtime/schema/visual behavior remain unverified.

# Kits financial contributions — prepared source only

Kits explicit financial saves retain server-owned `kits_parking_discount_v1`
sales and achievement evidence in the existing encrypted per-order snapshot.
Independent Business Parking is the basis: percentage deductions use original
Parking once/twice; fixed INR discounts subtract exactly D/2D, never an equivalent
percentage. Invoice pricing/GST stay separate. Preserve signed results, missing
inputs, old unchanged snapshots and saved owner/date/version evidence. Parking-only
changes never reprice invoices; nonfinancial writes do not upgrade policy.
Prior financial revisions remain encrypted and contributions remain protected
Super Admin-only facts, not earned credit or a new ledger. See
`docs/kits-orders.md` for both examples and `docs/mr-sales-achievement.md` for
the deferred reporting boundary. Dashboards/report aggregation are unchanged.

Only source/diff inspection, scoped offline contract generation and generated-
source formatting were performed. No tests, builds, typechecks, regression/release
or completion-validation wrappers, runtime/browser probes, service starts/restarts,
migrations, live data writes or deployments were run. Runtime is unverified.

# Doctor MR Mapping — prepared source only

The separate Admin Doctor–MR Mapping destination uses existing Doctor permissions,
bounded server-side filters, prospective encrypted assignment history and an
independently versioned optional Doctor Area link. Area means a saved catalogue
assignment, never a postal-address inference. Transfers preserve one current MR,
move linked Patients atomically, require reasons, and leave saved orders/financial
facts unchanged. Existing mappings have honest current-state baselines, not
invented original assignment dates. See `docs/doctor-mr-mapping.md`.

`0108_doctor_mr_mapping` and its DDL-free staged join are prepared, not applied.
Only scoped contract/client generation, source inspection and an isolated static
presentation fixture were used. No regression/release/completion-validation
wrappers, typechecks, live migration, production write, deployment, or managed
service start/restart was performed. Database behavior remains runtime-unverified.

# Category Count Pricing History — prepared source only

New governed MR Immunotherapy pricing and the combined Pricing Rules master now
follow `docs/category-count-pricing.md`. This supersedes the older Pricing Rules
editor and material-price policy below for new placements only. Saved orders
retain their existing policy/evidence and stock safeguards. Quantity Settings
and the combined master use one shared authority. The declared forward
`0102_category_count_tariffs` and DDL-free source join are prepared, not applied.
Only source/diff review and offline contract/client generation/formatting were
performed. No tests/builds/typechecks, regression/release or validation wrappers,
runtime/browser probes, service starts/restarts, live migrations, live writes
or deployments were run. Runtime behavior and migrations remain unverified.

# Two-decimal operational quantities — prepared source, not runtime activation

The approved business-quantity policy supersedes older thousandth/five-place
quantity/value guidance below in the inventory-coupled areas. New operational
quantities use exact decimal half-up hundredths. Accept bounded source precision
(up to six fractional digits), validate original range/whole constraints, then
normalize before review/calculation/persistence. Positive movement quantities
must not round to zero. Whole-combo restrictions and integer-paise settlement
accounting remain unchanged; concentrations, clinical results, identifiers and
counts are not quantity fields.

The coordinated automatic successor is `0092_quantity_hundredths`. Its locked,
transactional preflight authenticates dependencies and prepares an append-only
precision boundary; original postings and source ciphertext remain evidence.
Source-acceptance and location/on-hand residuals are distinct. Never independently
round old posting rows or remove their immutable guards. Retain original PR and
Directory decryption keys for the precision archives; ordinary live-envelope key
rotation does not authorize deleting historical keys.

See `docs/business-quantity-hundredths-preparation.md` for implementation, recovery
and blocked-case details. This work is source/migration preparation only: no tests,
builds, typechecks, regression/release wrappers, browser probes, managed service
restarts, migration execution, production access or deployments were authorized.
Do not start services or post-merge hooks as an indirect way to activate or test it.

# Automatic migration policy

Language Master status actions use Zone badges/power confirmations, with
Activate/Deactivate wording and no row/card History action. Retain the protected
history API and post-deletion history link; transfers remain name-only and
Patient/order choices remain unchanged. The declared `0093_language_status`
branches from `0089_it_material_pricing`; the DDL-free staged
`0094_language_low_stock_merge` preserves one source head without activating the
unrelated low-stock branch. See `docs/language-status-actions.md`.
This delivery used source/diff review and generation only: no tests, checks,
builds/typechecks, runtime/browser probes, service starts/restarts, migrations,
deployments or live writes. Runtime behavior remains unverified.

Invoice Details and the distinct MR invoice template category are Settings-only.
Protected shared issuer/payment/legal configuration has encrypted append-only
history; template style defaults remain browser-local. MR Accounts, live
invoice issuance, order actions and payment collection are not connected.
The prepared `0089_invoice_settings` schema is unapplied by this work. This
delivery is source-reviewed only: no tests, checks, builds, typechecks,
regression/release/completion-validation wrappers, runtime/browser probes,
service starts/restarts, migrations, deployment or live writes were performed.
See `docs/invoice-details-and-templates.md`.

New governed MR Immunotherapy placement explicitly consumes Pricing Rules in
INR/ml and actual configured Extract/Dilution ml before eligibility/confirmation.
Dilution is a separately bound inventory/pricing master, never a clinical child.
Only explicit Admin approval consumes saved quantities atomically from usable
allocated lots; no placement reservation or historical deduction. Positive MR
payment limit requires strict `<` exposure here only. See
`docs/immunotherapy-material-pricing.md`. Forward `0089_it_material_pricing`
is prepared; this delivery did not execute tests, release/validation wrappers,
runtime probes, restarts, migrations, deployments or live writes. Runtime
behavior remains unverified.
Applicable GST is protected Super Admin effective-dated shared policy with
immutable history: approved opening 12% through 21 September 2025 and 5% from
22 September 2025 inclusive. Keep legacy configuration as opening provenance;
conflicts need intentional confirmation. First Kits pricing uses its immutable
order date and saves rate/boundary/revision evidence. Existing saved totals and
tax remain unchanged; explicit pricing edits retain the saved tax rate. No new
GST model for Immunotherapy/Lupin/SPT, PO line-tax overrides, catalogue changes,
invoice activation or settlement backfill. `0100_applicable_gst` follows the
opening-only path; `0101_gst_staged_merge` does not activate unrelated staged
features in development. This delivery is source-only: no regression/release
checks, tests/builds/typechecks/validation wrappers, runtime/browser probes,
service starts/restarts, migrations, deployment or live writes.
Runtime behavior remains unverified.
See `docs/gst-settings.md`.

The Applicable GST presentation groups the current rate, conditional opening-policy
warning, effective/scheduled periods, retained baseline, editor and authenticated
history using GST-scoped DM Sans typography and existing semantic theme tokens.
Permissions, confirmation, draft/retry handling and history paging are unchanged.
This interface refinement was source/diff-reviewed only: no tests, builds,
typechecks, regression/release/validation wrappers, browser/runtime probes,
service starts/restarts, migrations, live writes or deployments were run.
Visual and runtime behavior remain unverified.

All migrations are automatic in both Replit development and VPS deployments.
This standing instruction replaces earlier per-revision `operator_only` and
additive-only normal-runner approval policies. Do not ask the user to approve
each new migration separately. Maintain the coordinated schema declaration and
generate integrity/catalog metadata as part of implementation, not as a separate
human approval. API startup and post-merge regenerate development review metadata.
See `docs/migration-automation.md`.

Preserve target identity checks, graph validity, database/deployment locks,
transaction/error handling, CI/artifact validation and actual runtime checks.
Do not edit applied migrations or fabricate the recovery evidence/attestations
required by historical migration guards. Those guards can still stop an old
database. Automatic classification is not permission to access the VPS, push or
deploy without authorization for that operation.

# Development release compatibility

Shared Immunotherapy Extract & Dilution settings are protected Super Admin
configuration for new MR category/Mix final placements only. Use explicit
category/dosage/count/rank ml pairs; Single, Double and Triple use independent
configured rows. Never infer clinical quantities, repack saved bottles or reapply
settings to history. Assignment and immutable provenance are saved atomically;
manual Admin edits and approval requirements remain. Forward
`0086_immunotherapy_extract`, readiness/maintenance compatibility, API/generated
source and coordinated development metadata are prepared but unapplied by this
work. Only source/diff review and source generation/formatting were performed;
no tests, validation/release wrappers, runtime probes, restarts, migrations,
deployments or live clinical edits. See `docs/immunotherapy-backend.md`.

Allergen expiry source uses Kolkata start-of-expiry-date exclusion, separate
Expiring Soon/Expired Products views, actual purchase/manufacturing cost only,
immutable reasoned disposal and one protected-Admin default-SMTP daily digest.
Unknown costs/dates are not inferred from prices or historical openings.
Forward `0084_allergen_expiry` and API/generated source are prepared only.
No tests, gates, migrations, restarts, runtime/browser probes or live emails
were run. See `docs/allergen-expiry-disposal.md` for operational limits.

Immunotherapy final placement now issues an immutable encrypted Order Batch No
such as `E | PD | 11 | 0002`, shared across actors/dosages per full saved-order
year/month. Drafts allocate nothing; historical missing batches remain
Unavailable. IT/SUB/inventory numbering is independent. Forward
`0083_immunotherapy_batches` and coordinated source metadata are prepared, not
executed by this work. No tests, check wrappers, service restarts or runtime
probes were run; runtime behavior and migration execution remain unverified.
See `docs/immunotherapy-backend.md`.

Explicit order drafts use the shared MR/Admin editors. Immunotherapy, Kits and
Lupin store creator-private encrypted incomplete documents; SPT retains its
existing durable draft contract. Only explicit final submission creates normal
order/financial/notification effects. See `docs/order-drafts.md` for ownership,
retry/version and attachment boundaries, numbering compatibility and source-only
delivery limits. No regression/release checks or service activation were run for
this implementation.

PO/PR saved document revisions retain encrypted canonical models with the
reviewed browser-local template/date snapshot. History reuses authenticated
audit evidence; PR remains quantity-based, and unavailable legacy layouts must
not be fabricated. See `docs/procurement-document-revisions.md` for migration,
renderer compatibility and download limitations. This delivery was source-only:
tests and runtime verification were explicitly not performed, and migrations
were prepared but not executed.

Development compatibility checks are manual-only: explicitly request
`pnpm check:development` or `pnpm verify:development` when diagnostics are needed.
Normal preview access, lifecycle/HMR events, ordinary API requests, managed
startup and post-merge do not run them or quarantine the app. Frontend/API/schema
compatibility is no longer automatically verified. Authentication, permissions,
mandatory security configuration and operation-level integrity remain enforced.
See `docs/development-release-gate.md`. Never migrate or replace keys to clear a
failed report. Production uses the empty-only initialization and automatic
patch-validation workflow in `docs/installation.md`; destructive existing-data
operations remain separately protected.

Run `pnpm check:development-schema` for the source-only consistency check; review and
explicitly regenerate development pins with
`python -B scripts/review-development-schema.py --refresh` when authoring a
schema feature. Never reclassify protected history to clear a sync block. See
`docs/development-schema-activation.md` for the single pending 0040→0044
activation/recovery handoff; process repair is not live email recovery.

# EVEXIA Portal

Stock Status → Consumption is a protected Super Admin-only, read-only page of
committed IT order allocations. New approvals add encrypted exact suborder
portions to the existing actual lot/location evidence without changing longer-life
selection or posting. Historical shared-material attribution stays unavailable;
never guess splits or infer consumption from requirements. See
`docs/order-allergen-consumption.md` for bounds, saved-identity filters and access.
This delivery is source/diff-only with narrow offline contract generation:
no tests/builds/typechecks, release/regression/validation wrappers, browser/runtime
probes, previews, service actions, migrations or deployment. Runtime is unverified.

MR and Doctor territory responsibility uses explicit reviewed MR scope (whole
Zone, whole selected HQs, or selected Areas only) and one exact Doctor
Zone/HQ/Area. Missing legacy collections never imply broad responsibility.
Territory affects assignment eligibility, not Doctor visibility; MR ownership
and historical Patients/orders remain intact. Forward `0106` and its DDL-free
staged join are prepared but unapplied here. No regression/release checks,
workflow starts, runtime/browser probes or live writes were run for this work.
See `docs/territory-assignments.md`.

Pricing Rules now uses the protected **Combination Pricing Master**: Product
Category → saved eligible allergens with read-only Mix/No Mix → canonical
PD/DD/B1–B8 dosage → individual/pair/triple. Specific member/dosage rates are
configuration-only Total Suborder MRP, not INR/ml or clinical quantities.
Existing count/material records remain read-only evidence; existing saved orders
and current order-price consumers are unchanged. Activating combination rates
in placement/quotation needs separate authorization. Forward `0104` and staged
join `0105`, schema/readiness metadata, API/client source and the replacement
workspace are prepared but unapplied. **No tests, builds, typechecks, regression/
release/validation wrappers, runtime/browser/preview probes, service starts/
restarts, migrations, live writes or deployment were performed.** Only source/
diff review and offline contract generation/formatting were used. See
`docs/combination-pricing.md` for bounds, copy/draft scope and activation limits.

MR Dashboard and Targets report only the authenticated MR's saved financial-year
target and approved-order sales across Immunotherapy, SPT, Kits and Lupin.
Approved/In process, Shipped and Delivered contribute by saved order date;
pending submissions, drafts and returned orders do not. Unknown saved prices
make aggregates explicitly incomplete, not zero. Admin target CRUD and Accounts
remain separate. MR Accounts now replaces demo Payments and uses the existing
settlement ledger; old Payments/Settlements URLs redirect without resolving demo
IDs. Only owning MRs post, while protected Super Admin may explicitly verify
individual recorded allocations without posting or changing balances. No other
settlement mutation is authorized. See `docs/accounts-settlements.md`.
This delivery is source-only and untested:
no tests, builds, checks, validation/release wrappers, runtime/browser probes,
service activation, migrations, live business mutations or deployments were run.
Only offline API/client generation and formatting were used. See
`docs/mr-sales-achievement.md` for scope, scan limits and verification boundaries.

MR-origin Immunotherapy placement has a narrow exception to the generic
order-event rules: preserve both existing bells, but external delivery is one
protected Super Admin email only, using the required Immunotherapy placement
record in Email Templates and saved default Communication SMTP. Its SMS/WABA
records are authoring-only even with provider metadata. Patient name and
Asia/Kolkata placement date appear only in the scoped Super Admin message/email,
never the MR feed. Forward `0081_immunotherapy_alerts` and source metadata are
prepared, not applied; delivery/inbox receipt remain unverified. No checks,
tests, builds, probes, sends, mutations, service starts/restarts or deployments
are authorized for this source-only work. See `docs/order-event-notifications.md`.

Other order-event notifications target only the protected Super Admin and the
authenticated **placing MR**, never managers, other MRs or ordinary staff.
The shared Settings order-template library covers Email/SMS/WABA; Email uses the
saved default encrypted SMTP, WABA supports explicit Meta Cloud template messages,
and SMS vendors remain blocked until their real wire contract is reviewed.
Blocked history never replays after configuration changes; uncertain external
outcomes never auto-resend. Forward `0079_order_notifications` and development
source metadata are prepared, not executed. This delivery is source-only: no
tests, builds, regression/release/validation wrappers, runtime/browser probes,
live sends, business mutations, migrations or service activation were performed.
Only offline contract/client generation and source metadata generation were
used. See `docs/order-event-notifications.md` for identity, retention, provider
contracts and fresh-catalog/key-custody limitations.

In-house Stock is a protected Super Admin-only server concentrate reserve under
Inventory, separate from ordinary inventory. Only the protected Super Admin may
move reserves through reviewed Move Stocks. An explicit No transfers reserve
classification unchanged; explicit Yes with 2-, 5- or 10-fold dilution consumes
input reserve and creates a distinct destination lot. Never infer conversion,
backfill existing reserves, expose raw reserves to orders/assemblies/adjustments,
or change catalogue concentrations. Saved identities are immutable snapshots.
See `docs/in-house-stock.md`.
Dilution accepts positive saved plain numeric concentrations without adding a
unit, while preserving explicit percent suffixes for historical percent reserves.
Each selected reserve is configured through its draft-only row-icon dialog;
Apply is not a save. In-house Stock's Move stock icon resolves the exact reserve's
live location balances, asks explicitly when split across sources, and never
chooses destination, delivery or dilution or replaces pending movement recovery.
Add in-house stock uses the existing server preview in a review modal before
explicit confirmation. Modal dismissal preserves the draft and invalidates that
review; pending saves cannot be dismissed, and uncertain outcomes retain the
existing recovery flow. Reserve workflow verification is limited to targeted
feature CRUD and modal/responsive interactions on disposable synthetic data;
do not run broad regression, release or completion wrappers for this work.

New In-house Stock drafts prefill editable expiry at local today plus five
calendar years; new Purchase Received rows use plus two years. Leap days clamp
to February 28 in non-leap target years. These are initialization-only defaults:
keep edited/cleared draft dates and all saved receipt dates (including blanks),
without recalculating on receipt-date edits or batch-number allocation.
The expiry-default delivery is source-only: no tests, builds, validation/release
checks, runtime/browser probes, service starts or restarts were performed.

Immunotherapy approval constraint repair is source-only: forward
`0072_imm_approved_status` adds the application's existing `Approved` state to
the database CHECK without changing historical migrations or saved orders.
Do not run tests, builds, validation/release wrappers, runtime/browser probes,
live order mutations, migrations or service activation for this repair.
Keep the unresolved editor mounted with its exact frozen request/key.
Automatic migration lifecycle is unchanged; this work does not apply the
migration or verify approval at runtime. Fresh-install catalog/release evidence
for the new head remains unavailable under this restriction; do not fabricate it.
See `docs/immunotherapy-backend.md`.

Signed-in MR/Admin/staff profiles use saved names above actual saved account
numbers. `0070_mr_account_numbers` prepares encrypted, reservation-preserving
conversion of explicitly directory-backed legacy MR logins; identity-only
profiles need explicit ownership review. This delivery is source-only:
no tests were added/modified/run and no runtime verification, restarts,
operational migrations, production access or deployment were performed.
See `docs/signed-in-identities.md` for conversion, session and catalog limits.

MR Orders now includes the existing shared SPT and Lupin workflows alongside
Immunotherapy and Kits & Consumables. The saved authenticated MR is fixed;
orders, references, transfers and private Lupin files are ownership-scoped.
SPT registrations remain SPT-only and do not create Patient Master/accounts.
The forward `0066_spt_registration_owner` source adds nullable explicit
registration ownership without backfilling old/Admin registrations. No migration
was executed. This delivery is source-reviewed and untested at the user's
request: no tests, builds, runtime/manual/browser checks, validation wrappers,
service restarts, migration execution or deployment. The schema must be activated
separately before operational use. See `docs/mr-order-workflows.md`.

Admin Lupin now uses protected persisted orders, real Doctor/MR references,
optional existing Patient links, encrypted historical identities and private
verified uploads. Its manually entered patient count is independent of linked
Patients and alone determines pricing with the exact per-test INR price.
CSV/XLSX use server review and atomic confirmation, not session fixtures.
`0065_lupin_orders` follows `0064_procurement_documents` under the existing automatic policy;
this is source metadata, not proof of database activation. Implementation is
source-only: no tests, builds, runtime/manual/browser checks, validation wrappers,
restarts, migration execution, push or deployment. See `docs/lupin-orders.md`.
- Individual-allergen Stock Status has an authoritative recorded lifetime Ledger
  and protected Super Admin-only append-only Manual adjustment. Adjustments post
  into existing balances under the shared inventory lock, never receipt/opening
  impersonation or browser storage. Type filters affect displayed rows, not
  underlying running balances/totals. See `docs/stock-ledger-adjustments.md` for
  snapshot/coverage bounds, retry cancellation and forward PR-key custody.
Admin Kits & Consumables now uses protected shared backend orders with optional
existing Patient selection, historical encrypted supply snapshots, private
verified attachments and CSV/XLSX server review/atomic confirmation. Supply
orders do not imply clinical history, stock or financial transactions. Forward
`0062_kits_orders` follows the automatic policy after `0061_immunotherapy_orders`.
This implementation is source-inspection-only: no tests, builds, browser/manual
scenarios, runtime probes, restarts, migrations or deployment. Production fresh
catalog evidence was not invented. See `docs/kits-orders.md`.
Saved Kits orders now have a protected Super Admin-only Edit source path with
exact decimal pricing, saved 5% GST, independent Business Parking, PO Number,
version conflicts and actor-bound retries. Financial fields are redacted from
MR/staff transport responses and preserved by omitted-field imports. This
feature was source-reviewed only: no tests, builds, runtime/browser/manual
checks, operational migrations, service actions or deployment were performed.
The new data stays inside existing encrypted order documents.

## Transactional onboarding email

MR/eligible staff password recovery, explicit Staff/MR invitations and template tests use only the saved default Email
SMTP configuration in Settings → Communication, with its encrypted credential,
sender address/name and verified STARTTLS or implicit TLS. Never fall back to
environment SMTP or another saved server. Recovery and invitation trusted URL
validation stays independent: an explicitly approved HTTPS `PASSWORD_RECOVERY_URL`
is mandatory, never inferred from preview/request origins. Protected database
templates remain shared; recovery retains `password_recovery`. Never email passwords.
Saving/selecting defaults alone never sends. Invitations never grant staff access or convert business MR labels
to identities. Email Logs report SMTP acceptance, not inbox delivery; uncertain
submissions are not automatically replayed. See `docs/email-invitations.md` for
eligibility, encrypted recipient/key custody and focused post-merge acceptance.
Saved-SMTP configuration failures expose only fixed Communication guidance in
invitation results and protected Email Logs; recovery public failures stay generic.
Recovery preflight checks URL/saved SMTP before identity lookup, immediately
discards decrypted transport and queues no SMTP credential. Actual sends resolve
one fresh saved snapshot. Anonymous failures carry fixed saved-SMTP categories or
the separate `recovery_url_invalid` URL blocker. This recovery/invitation transport change is
source-only at the user's request: no tests, builds, browser/manual scenarios,
runtime requests, service restarts, migrations or email sends.
No regression/release checks or wrappers are authorized for this source-only
change. Runtime trusted URL/default SMTP validity, SMTP acceptance and observed
inbox delivery remain unverified; further verification needs separate approval.

Required email content now has distinct staff/Admin `account_invitation` and
MR `mr_invitation` assignments; token/delivery purposes remain unchanged.
Saved-version test mail is an explicit protected `template_test` action, not an
account workflow. Modern HTML replacement is confirmed and draft-only.
This extension is untested at the user's request: no suites, browser/manual
scenarios, builds, migration execution or live sends during implementation.
Development source pins are generated; new production catalog/release evidence
requires a separately authorized real PostgreSQL catalog reproduction. Do not
fabricate it or interpret a test-email button as permission to exercise it.
See `docs/email-templates.md`.

- Live MR Master supports ordered shared multi-zone assignments. Its list zone
  filter uses any-zone matching; empty/Select all is unrestricted. Form Select all
  loads a complete active saved-zone snapshot, retains existing unavailable
  choices and does not assign future zones. The retained primary alone feeds
  Doctor/Patient/Sales Target. Forward `0051_mr_zones` follows `0050_opening_stock`.
  This change is implementation-only: no tests, browser/manual scenarios, builds,
  validation wrappers or migration execution. Development source metadata is
  updated; fresh-install catalog/release evidence remains blocked pending a
  separately authorized real catalog reproduction. See `docs/mr-master.md`.

- Opening Stock is physical pre-system initialization, not Doctor financial
  Opening Balance. It uses the shared allergen/product ledger with immutable
  opening-source lots, explicit NULL-location Unallocated stock and reviewed
  Move Stocks allocation. Finished-product openings never consume components.
  Independent exact unit rates are entered, never inferred from MRP/selling
  prices. Durable source/row identities make CSV/XLSX re-upload and backup
  re-import safe without name deduplication. `0050_opening_stock` follows
  `0049_product_language_merge` through normal automatic lifecycle. Fork work
  cannot establish post-merge original database/API/frontend alignment.
  Only focused operations are authorized for this feature:
  `sh scripts/test-opening-stock-operations.sh`; no release/regression/broad,
  development-validation or browser suites. See `docs/opening-stock.md`.

- Language Master is a shared, name-only protected Super Admin catalogue under
  Masters / Geography & Logistics. Its own Actions drawer shows retained
  chronological server history and whole-record committed action totals.
  `0047_languages` follows the single checkout head `0046_live_inventory`;
  `0048_language_unicode` then adds locale-independent Unicode name uniqueness.
  reconcile concurrent schema branches before automatic post-merge activation.
  Verify only focused Language CRUD and narrow revision/readiness observations;
   no regression/release checks. Patient Add/Edit reads current names through a
   bounded patient-authorized language-choice endpoint, without Language Master
   administration access. Saved Patient language text is retained independently
   of catalogue renames/deletions; names accept up to 200 characters. Staff
   permission domains are unchanged. Fork results are not original-runtime alignment.
  See `docs/language-master.md` and `sh scripts/test-language-crud.sh`.

- Language Master transfers use authenticated name-only CSV/XLSX samples,
  review/atomic confirmation and all-name-search-match exports (2 MiB/1,000 import
  records; 1,000-match export bound, explicit rejection not truncation). The
  shared import Language tab is server-only. PostgreSQL Unicode comparison,
  retained create history/audits and existing patient choices remain unchanged.
  An uncertain confirmation keeps its selected file and blocks resubmission;
  a fresh conflict-free review is not reconciliation. This transfer extension
  is implementation-only at the user's request: do not run any tests, browser
  checks, builds or broad validation/test-triggering wrappers. Only narrow
  contract generation, documentation and source reading are authorized.
  See `docs/language-master.md` for portable escaping and uncertainty limits.

EVEXIA Life Sciences portal with protected Admin and MR workspaces, a separate fictional IMMUNO Doctor demo, browser-local demonstration masters, and a FastAPI authentication/API service. Admin/MR authentication, Staff Management, Roles, Zone, Courier Partner, Storage Location, Designation, Headquarter, Product Category, Allergen, MR, Doctor, Patient, Vendor and Sales Target Masters use the backend; unrelated masters remain browser-local.

## Run & operate

- Shared Allergy Test Scheduling is prepared for Doctor booking and intended-MR
  confirmation with own-scope IST calendar/list views and two protected editable
  email templates. See `docs/allergy-test-scheduling.md` for contract, original
  recipient/venue custody, durable event intents and same-key retry rules.
  `0128_allergy_scheduling` follows the staged cancellation head; it is unapplied.
  Active development/operator targets are unchanged. Source/diff review only:
  no checks, tests/builds/typechecks, runtime/API/browser probes, service actions,
  migrations, live emails, staged activation or deployment were performed.
  Separate operational authorization is required before activation/verification.

- Product Master CSV/XLSX transfers are catalogue-recipe-only, protected Super
  Admin create-only review/atomic confirmation with actor-bound durable retry
  outcomes. Exports cover every search/status match or reject above 500 products /
  1,000 member rows; imports additionally cap files at 2 MiB. Saved Allergen UUIDs
  are authoritative. No stock/assemblies, uploaded history or Staff grants.
  Implementation is source-inspection-only: the user explicitly prohibited tests,
  manual/browser scenarios, builds and validation/release wrappers. See
  `docs/product-master-transfers.md`; no runtime verification is claimed.

- Fictional development master samples use `scripts/seed-master-data.py` with an independently confirmed development fingerprint. The seed reuses linked demo Allergens/MRs/Doctors and adds fictional Vendors, fixed 2026–2027 Sales Targets and signed Doctor Opening Balances atomically; exact matches skip and conflicting history blocks. It never resets identities, migrates, activates Purchase Orders or writes stock/payment transactions. Coverage, safe rerun command and actual execution evidence: `docs/development-master-seed.md`.

- Legacy organization retirement uses `0031_remove_organizations` after the
  reconciled directory-encrypted head. No tenants, account promotions or
  substitute archive tables are introduced. Managed rollout needs separate
  approval, read-only preflight, resolved retention, stopped writers, restricted
  durable external recovery and verified restoration. Downgrade always requires
  original recovery evidence, even for previously empty retired data; scoped
  credential rejection markers remain in audit history. Post-merge no longer
  applies pending migrations automatically at this coordinated boundary.
  Readiness requires the release revision. See `docs/organization-retirement.md`.
  The approved development inventory found zero retired rows/correlations at
  `0029_role_lifecycle`; no managed migration or production inspection occurred.

- Directory encryption has a coordinated ciphertext-only runtime and explicit bounded search/continuation. `0029_directory_crypto_additive` precedes separately approved `0030_directory_crypto_retirement`; final writers require verified encrypted phase and independent Directory keys. Never run final writers against predecessor plaintext schemas or infer managed rollout from synthetic tests. Exports include every match or reject the finite limits, never only the visible section. No shared migration, key change or deployment is authorized by this code. See `docs/directory-encryption.md` for field/account exceptions, key custody, approval/write-exclusion gates, recovery and actual test evidence.

- Doctor/Patient directory-only soft deletion uses additive `0028_directory_soft_delete`
  after accepted `0027_mr_designation_identity`. Nullable time/User metadata retains
  records and global uniqueness; deleted records are absent from live masters and
  choices. Saved Doctor references remain readable/unavailable and can be retained
  unchanged; Patient identity, status, assigned MR and private files are preserved.
  Readiness requires the migration; managed schema/API/frontend rollout needs
  separate approval and a coordinated backup. See the Doctor/Patient operations docs.

- Live MR designation uses required server UUID identity and derived readable names, not free text. Forward `0027_mr_designation_identity` follows the reduced designation cleanup; all historical labels must uniquely normalize to catalogue records or migration aborts. Managed rollout needs separate approval, backup and coordinated schema/API/frontend release; populated downgrade is refused. Local text stays unchanged. See `docs/mr-master.md`.

- The managed `artifacts/evexia-portal: web` workflow serves the portal preview.
- Loading presentation is request-driven: the HTML startup fallback and Admin access checks use the unchanged official logo; reporting tables use decorative cell skeletons with one status announcement. Local Master reads remain synchronous. Run `pnpm --filter @workspace/evexia-portal run test:loaders:browser` for loading, authenticated draft/session, and Activity Logs browser regressions.
- `pnpm --filter @workspace/evexia-portal run build` builds the web app.
- The managed `artifacts/api-server: API Server` workflow runs FastAPI directly with Python on `/api` (no Node.js or pnpm in the API artifact). The portal calls same-origin `/api/v1/auth` routes through its API proxy. API code and operational notes are in `artifacts/api-server/backend/README.md`. Database changes use Alembic migrations; do not create tables at startup.

## Stack and scope

### Current approved saved-role boundary (source only)

The explicit catalogue now covers sixteen Masters, Inventory, the four live
Orders workflows and bounded User Management: **154 assignable actions**.
This supersedes older eight-master and singleton-only authorization descriptions
below for precisely these approved actions; it does not expand their historical
migration approvals. See `docs/role-permission-expansion.md` for the complete
catalogue, source mapping and activation limitations.

Independent View grants are available without mutations or transfers. Existing
action keys retain minimum read/reference access, without rewriting roles or
adding grants. Staff authority comes only from the authenticated account's saved
custom-role assignment, never labels or designations. Product has no Assemble
grant. Assembly, manual inventory adjustments, initialization, protected batch
configuration, private clinical/payment history and unlisted domains stay
protected. MR ownership and relationships remain separate from staff authority.
Change Role Permissions, Assign Role and Enable/Disable Login are Super
Admin-only; metadata CRUD cannot perform them.

The `0069_workspace_permissions` constraint migration and coordinated contract
are **unexecuted source changes**. The operator review manifest intentionally
remains pinned to its previously approved target. Do not bypass that guard or
restart/apply migrations as part of this source-only work. No tests, builds,
browser/manual scenarios, smoke requests, runtime probes, release/validation
wrappers, service restarts, live role edits, migrations or deployments were run.
Necessary contract generation/formatting is not runtime verification.

- Live Purchase Orders creation/listing/detail/versioned edit/soft deletion/Activity/Analytics use protected Super Admin FastAPI persistence and shared Vendor/Storage Location/Allergen records. Explicit Place of supply plus supplier GSTIN determines CGST/SGST/UTGST/IGST for ordinary domestic goods; retained tax snapshots and aggregate-only historical totals must not be inferred or recalculated. `0038_purchase_orders` and additive `0040_po_tax_basis` are operator-only and need separate managed activation approval; existing pinned activation/release manifests do not authorize the latter. Legacy local PO/PR/master stores are untouched; invoices/stock and supplier submission remain excluded. Receiving is a separately operator-gated domain described below. Exact rounding, retry and focused-test guidance: `docs/purchase-order-backend.md`.

- Shared Allergen Master is protected singleton-only (no assignable staff Allergen permissions). `mix=true` means Mix; `false` means No Mix, catalogue metadata only. It uses shared category/location references, exact optional decimal strings, versioned soft deletion and bounded CSV/XLSX review/confirm/filtered exports with durable acceptance. No HSN in the current catalogue; explicit legacy CSV HSN is ignored. Migration `0022_allergen_catalogue` is empty and requires operator approval for managed rollout. The original local allergen/category/location and procurement datasets stay separate and untouched. See `docs/allergen-master.md`.

- Product Category Master is protected singleton-only shared persistence with exact decimal-string prices, server price/status/search filters, versioned soft deletion and bounded CSV/XLSX review/confirm/downloads. Rate sources accept up to six fractional digits and normalize half-up to two places. Operator-only `0042_rate_hundredths` normalizes current Category/Allergen rates and advances versions without rewriting historical procurement/audits; thresholds stay six-place. Legacy local datasets remain separate and normalize rates only on explicit writes. See `docs/product-category-master.md` and `docs/rate-rounding-rollout.md`; managed migration requires separate approval.

- Headquarter Master uses existing protected-admin/explicit Headquarter staff grants. Names are live-unique; State Codes remain editable HQ abbreviations, not geographic state codes. Forward `0051_headquarter_areas` follows `0050_opening_stock` automatically and adds optional legacy Zone links plus ordered, retained area history and a per-HQ sequence counter. New/explicitly edited HQs require a Zone; unchanged inactive/deleted links remain identifiable and retainable. Status/delete do not force legacy backfill. Saved area codes never regenerate; new automatic codes follow prefix edits, reserve numbers under the parent lock and never reuse saved removals. Current CSV/XLSX transfers include saved Zone IDs/labels and ordered area names/codes (one row per area, one blank-area row for no areas); review groups HQs before atomic create-only confirmation. Legacy exact three/seven-column files retain no-zone/no-area defaults. Imports allow 2 MiB/1,000 physical rows and 200 areas per HQ; all-filter-match exports reject over 5,000 parents/10,000 expanded rows or safe file/workbook size bounds, never truncate. Local records remain untouched. This transfer extension is source-inspection-only at the user's request: no tests, browser/manual scenarios, builds, validation wrappers, service restarts, migrations or live writes. Narrow contract generation is not runtime verification. Fork work does not prove original-runtime activation. See `docs/headquarter-master.md`.

- React with JavaScript/JSX, Vite, Wouter, and CSS. Keep the web artifact free of TypeScript files.
- Routes: `/` (portal selection); `/admin/login` (backend-authenticated workspace login); `/mr` (server-authenticated MR workspace); `/doctor` (IMMUNO demo entry) and `/doctor/*` (fictional, memory-only workspace); `/admin` and `/admin/*` (protected workspace).
- IMMUNO PORTAL is a frontend-only Doctor mock, never an account session. Its patient/test/dose/order/payment/review state is isolated in memory, survives SPA navigation and resets on reload or Exit demo. Cold Doctor deep links start fictional seed state, not restored authentication. It must never call business/auth/recovery APIs, read Admin/MR business stores or report activity. Only the existing hostname resolver and shared appearance/date preferences are reused. Doctor preference changes explicitly suppress activity observations. Clinical interpretation, dosing advice, real recovery, messages, gateways and uploads are excluded. Scope and focused checks: `docs/immuno-doctor-demo.md`.
- Admin routes require a verified backend session. The protected singleton has `admin.access`; explicitly enabled staff have only `workspace.access` and assigned Zone grants, with unrelated routes denied before mounting. The browser guard is not a substitute for server authorization. Sign Out revokes the server refresh session when available and clears the in-memory access token.
- The new backend is a separate foundation, not a replacement for existing browser-local master records. Do not silently migrate or overwrite those records.
- Doctor Master uses server records with MRProfile-linked IDs and derived MR Zones. Explicit staff Doctor grants permit only corresponding master actions; MR's associated-doctor viewer returns minimal bounded choices under MR grants. Migration `0019_doctor_directory` creates an empty table. Versioned/atomic actions, consuming-action PIN filling and full-field CSV/XLSX transfers never migrate local records or expose a payment ledger/login. Legacy opening-balance and demo-payment services remain unused local datasets. See `docs/doctor-master.md` and `docs/zone-role-permissions.md`.
- Opening Balance Master uses shared authenticated persistence with signed exact `NUMERIC(15,2)` amounts, adjacent financial years, live Doctor/year uniqueness and versioned soft deletion. It is protected Super Admin-only and outside the eight-master staff catalogue; its minimal bounded Doctor picker does not grant general Doctor access. `0024_opening_balances` creates an empty catalogue after `0023_sales_targets`; reconcile concurrent migration ancestry before operator-approved rollout. CSV/XLSX imports are create-only, atomic and single-use reviewed; downloads require durable logs. No local balances, doctors or payment-preview data are migrated or edited automatically, and no ledger/contact fields are introduced. See `docs/opening-balance-master.md`.
- Patient Master uses the empty one-to-one Patient identity extension `0020_patient_directory`, with live Doctor→MR→Zone references, transactional owner/status/version synchronization, full-field date-only/phone-country persistence and action-specific CSV/XLSX transfers. Explicit staff Patient grants exclude private files/treatment/history. Local Patient consumers remain untouched; live dosage/history never uses demo treatment. Operator approval is required for managed migrations; see `docs/patient-master.md` and `docs/zone-role-permissions.md`.
- All future backend work must follow the supplied EVEXIA Engineering and Security Standards. EVEXIA is non-tenant: use explicit system Super Admin/MR identities and database ownership/assignment policies, never tenant abstractions or implicit elevation from legacy memberships or portal role labels. See `artifacts/api-server/backend/STORAGE_CONTRACT.md`.
- Backend API and persistence contract: see `artifacts/api-server/backend/README.md`; FastAPI OpenAPI is authoritative and shared TypeScript clients are generated offline from it. Production uploads cannot rely on the app filesystem: Replit published app files reset on restart/publish, so use explicitly configured durable object storage and operator-managed data backups. See the backend README's official Replit documentation references and recovery procedure.
- Admin and MR authenticate against FastAPI with explicit portal-bound account verification. Access tokens are memory-only; rotating refresh credentials use an HttpOnly cookie. Login credentials are never stored in browser storage. Doctor login remains mock-only.
- MR business routes under `/mr/*` use that real MR identity boundary, with an isolated fictional memory-only workspace (doctors, representative orders, targets and advance/order payments). SPA navigation retains samples; reload, logout and account change reset them. No live business reads/writes or patient data exist in this prototype. Settings reuses browser-local Admin appearance/date preferences without Admin activity tracking; real change-password and logout remain authenticated operations. Focused checks: `test:mr-workspace` and `test:mr-workspace:browser` in the portal package.
- Super Admin profile > Sessions & Activity Logs (`/admin/activity-logs`) is read-only backend reporting. Counts are global registered backend accounts and distinct eligible session owners, not local records or presence. Histories use server filters and UTC dates; no private history is persisted in browser storage. See the backend README for scope and pagination semantics.
- Super Admin profile > Download Logs (`/admin/download-logs`) is a separate append-only, metadata-only initiation ledger starting at rollout. All file releases require durable acceptance; server preparation/issuance and browser-reported handoffs never claim disk completion. See `docs/download-logs.md` for coverage, retry keys, migration and verification.
- Both reporting tabs keep independent debounced searches, with search and CSV export in a responsive toolbar outside the tablist. Activity search is literal, case-insensitive and bounded to 100 characters, matches safe displayed metadata and explicit friendly labels, and uses identical server matching for pages and the existing 5,000-row export. Keep backend reporting label aliases aligned with the page's action/resource labels; portable CSVs still exclude references.
- Zone Master is shared FastAPI/PostgreSQL persistence. Its page shows only the current non-deleted directory, with no Current/Deleted view buttons or explanatory header paragraphs. The protected singleton retains current-record actions; explicitly enabled staff require assigned `zone.add`, `zone.edit`, `zone.delete`, `zone.export` or `zone.import` capabilities. Any grant permits list/detail; backend trash/restore remain singleton-only, without a recovery entry point on this page. No local migration or mirroring occurs. Demo assignments still use separate legacy browser-local zones. See `docs/zone-master.md`.
- Courier Partner Master is separate shared FastAPI/PostgreSQL persistence under system Super Admin `admin.access`. Old browser-local data remains untouched and unused; explicit CSV/XLSX review/confirm is create-only. Exports allow 5,000 matches; imports allow 2 MiB/1,000 rows. See `docs/courier-partner-master.md`.
- Storage Location Master is a separate shared name/address/status directory with optional structured PIN/country/State/UT/city. Operator-only `0041_location_geography` follows `0040_po_tax_basis`, keeps legacy geography empty and authorizes no managed activation. Location-authorized bounded PIN lookup and legacy/current CSV/XLSX transfers preserve create-only import, 2 MiB/1,000-row and 5,000-export bounds. Shared PO location choices suggest canonical Indian supply states, retain explicit overrides and saved tax snapshots; legacy browser-local datasets remain untouched. See `docs/storage-location-master.md`.
- Designation Master is separate protected Super Admin-only name/short-name/status persistence, never authorized by Zone staff grants. Versioned mutations, soft deletion, reduced three/seven-column CSV/XLSX transfers and explicit ten/fourteen-column legacy imports preserve server attribution. Staff choices use active server UUIDs through bounded searchable pages with explicit continuation; independently hydrated saved references remain preservable. No local migration or payroll. Forward `0026_designation_target` after `0025_vendor_phone` permanently drops seven designation columns and adds the exact stored generated Sales Target annual sum; backup and coordinated operator-approved rollout are required. Populated designation downgrades are refused and cannot restore removed values. See `docs/designation-master.md` and `docs/sales-target-master.md`.
- Designation Short Name is optional (empty string, never null), max 50 characters; nonblank semantic validation remains. Add-only initials follow Name until manual Short Name input or clearing; Edit and imports never regenerate saved values. Forward `0093_designation_short_name` after `0094_language_low_stock_merge` permits blank storage without rewriting rows. It is staged only: the incoming coordinated target is unchanged and no migration or runtime/check execution was authorized for this source-only change. See `docs/designation-master.md` for the unverified handoff and offline code generation.
- Vendor Master is protected singleton-only shared persistence outside the eight-master staff catalogue. Explicit `0022_vendors` creates an empty catalogue; versioned CRUD/soft deletion, six-field search/status paging and authenticated CSV/XLSX transfers preserve phone country and server audits. Add/Edit remains a modal with shared PhoneInput. Legacy local Vendor/PO/receipt records and IDs remain untouched and separate. See `docs/vendor-master.md`; managed migration/deployment requires separate approval.

- Doctor, Patient, MR, Staff and Vendor share the native Doctor-style PhoneInput and full maintained international calling-code catalog. Preserve each master's historical number acceptance. MR country defaults to India and is encrypted; the shared-phone migration follows the reconciled directory branch merge and requires separate operator approval.
- Sales Target Master is protected singleton-only shared persistence outside the eight-master staff catalogue. `0023_sales_targets` follows `0022_allergen_catalogue` and starts empty. Shared server MR references derive zone/headquarter; quarterly rupees are exact decimal strings; financial end year must equal start year + 1. Status/year/zone/MR/name filters and summaries/export cover all matches. Versioned soft deletion and bounded create-only CSV/XLSX transfers retain server audit evidence and explicit seven-column legacy CSV compatibility. No automatic migration or fallback to local target/MR/Zone stores. See `docs/sales-target-master.md`; managed migration/deployment requires separate approval.
- Settings > Communication is protected Super Admin-only shared encrypted configuration CRUD for Email (SMTP/API/Platform), SMS and WABA. All entered fields and write-only credentials are encrypted; saving/selecting defaults alone does not send. MR/eligible staff recovery, explicit template tests and Staff/MR invitations use only the saved default Email SMTP configuration, without environment fallback; real links independently require the trusted reset URL. Legacy browser records remain untouched and unused. Historical `0039_communication` follows the current automatic migration policy; independent key custody and destructive recovery remain separate from migration. The focused CRUD reference command is `sh scripts/test-communication-crud.sh` (not authorized during source-only changes); see `docs/communication-configuration.md` for the explicitly approved development reset, verified active-key roundtrip and original key-custody limits.
- Staff Management requires protected system Super Admin `staff.manage`. Encrypted directory fields and dedicated key handling remain unchanged. Credentials are provisioned without plaintext User.email or a system role. Staff login is disabled by default; only an explicit version-checked access change enables it and assigns a custom role ID. Business role/designation labels grant nothing. Existing generated User ID/password are reused, never reset or redisplayed on enablement. Active status is also required; disable/inactivation revokes sessions. See `docs/staff-security.md`.
- Staff Add/Edit shows optional manual Employee Code, not User ID. It is trimmed,
  at most 64 characters, without control characters; blank clears, omitted edit
  preserves, and legacy rows stay unset. Codes are business metadata, never login
  identities or permissions. Forward `0057_staff_employee_code` is source-only:
  no tests, builds, browser/manual scenarios, restarts, migrations or live sends
  were run. Generated API/schema source metadata is not activation evidence.
- Staff uses required catalogue `designation_id` and read-only `designationName`; unchanged inactive/deleted references remain retainable. Forward `0028_staff_designation_lifecycle` follows merged `0028_directory_soft_delete` after MR `0027` and requires complete reviewed historical mapping before removing text; read-only preflight and exact-label UUID overrides never create catalogue rows. Versioned soft deletion retains encrypted profiles, Users, status and relationships, revokes sessions and excludes tombstones from normal operations/authentication, not backup/rotation/history. Managed rollout requires separate approval, backups and coordinated schema/API/frontend; populated downgrade is refused. See `docs/staff-security.md`.
- Roles & Permissions uses the approved explicit four-module catalogue documented above. Custom roles default to empty grants. All/Clear selects supported assignable actions, not broad administrator power. Role metadata CRUD and View Permissions have separate capabilities; permission writes remain protected Super Admin-only. Staff remain explicitly enabled and assigned by saved role ID. Metadata and permissions preserve each other and share a concurrency version; all retained Staff links block role deletion. Lost outcomes require authoritative review and drafts are retained. Historical `0021_master_permissions` preserved saved Zone grants and added no grants or login upgrades; the new constraint likewise grants nothing. Only separately approved operators may activate schema changes. See `docs/role-permission-expansion.md`; `docs/zone-role-permissions.md` describes the earlier rollout.
- Role attribution and retained soft deletion use forward `0029_role_lifecycle` after accepted Staff lifecycle. Required creator/updater User UUIDs need verified complete audit evidence or reviewed field-specific maps; never guess legacy actors. All Staff links block deletion, including deleted history. Tombstones retain global names/grants but never authorize or remain assignable. Connected development rollout was separately approved and applied with backup and reviewed updater mapping; production remains unverified/unmodified, and other databases require separate approval. See `docs/role-lifecycle-operations.md`.


## Settings extensions

- Settings categories are additive entries in `src/components/admin/settingsSections.jsx`, with stable URL IDs, labels, icons, descriptions, keywords and components. Register only implemented sections; do not expose placeholders.
- General and Appearance retain the `basic` and `ui` URL IDs. Category navigation preserves unrelated query parameters and supports browser back/forward.
- Keep Settings styling scoped in `src/adminSettings.css`. Existing local preference keys and document/template behavior must remain unchanged.
- The existing browser-local Classic/Modern theme also applies to `/`, `/admin/login` and `/mr` through the reactive Admin preference source. These entries use light surfaces; official logo artwork stays unchanged. Doctor-only IMMUNO entry/workspace deliberately supports shared Classic/Modern and light/dark preferences independently. Missing, invalid or blocked storage defaults to Classic; same-visit in-memory choices survive failed persistence.
- Entry-theme regressions are included in the release harness. Run them independently with `sh scripts/run-authenticated-previews.sh artifacts/evexia-portal/tests/entry-theme.preview.spec.mjs`.
- Settings > Email & SMS Templates (`message-templates`) manages content only, separately from document layouts and Communication provider metadata. System examples are immutable and not wired to events. User templates use a dedicated versioned browser-local store; clearing browser data removes them. Mutations require Web Locks and reject stale drafts. HTML preview uses a formatting allowlist and a scriptless, opaque-origin sandbox with restrictive CSP; no authored HTML enters the Admin DOM and no external assets load. Provider/DLT IDs are string references, not proof of registration or approval.
- Focused checks: `node --test artifacts/evexia-portal/settings-navigation.test.mjs artifacts/evexia-portal/admin-preferences.test.mjs artifacts/evexia-portal/src/services/poInvoice*.test.js`.

## Browser regression test

- Kits & Consumables is an isolated frontend-only mock: fictional recipients and orders in memory, reset by full reload; attachment metadata only, no uploads, live master reads, prices or processing. Service checks: `pnpm --filter @workspace/evexia-portal run test:kits-orders`. Its authenticated browser suite runs with `pnpm --filter @workspace/evexia-portal run test:kits-orders:browser` and is included in the default authenticated harness.

- Master form refinements keep the existing listing-notice cleanup separate. Category UI filters are search/status only (the API still supports price ranges). HQ Add generates abbreviations while typing unless explicitly overridden; opening Edit preserves saved/manual codes. Sales Target filters use a closed-by-default disclosure with independent draft/applied values. Opening Balance Add uses the same controller in a listing modal and the `/new` deep link; Edit remains a page.
- Vendor alone uses the full maintained `libphonenumber-js` / Python `phonenumbers` country catalogue with ISO identifiers and normalized national numbers. Other phone consumers keep their existing country contracts. `0025_vendor_phone` expands the column and constraints without rewriting records, and blocks narrowing downgrades when any international history exists. It is pending operator approval for managed/production databases. Run focused API checks with `sh scripts/test-api-foundation.sh tests/test_vendors.py tests/test_migration_vendors.py`; affected authenticated specs are headquarters, product-categories, vendors, sales-targets and opening-balances backend preview specs.

- Move Stocks and Stock Status now use the protected server inventory service in source. `0046_live_inventory` is the single successor to accepted `0045_pr_batch_numbers`, using main's version-2 default-automatic policy and existing lifecycle. Accepted server receipts are the sole stock source, exact to 0.001 procurement quantity units, with receipt/PO-line provenance and lifetime on-hand. Transfers are immediate and append-only, with encrypted immutable details and saved before/after balances. Existing receipts require explicit reviewed initialization; demo/browser data is never imported. The updated handoff allows isolated source submission for merge first. Original main independently reported `0045` ready; after merge main must automatically activate `0046`, restart, verify actual database/API/frontend agreement, and review/initialize receipts before declaring final live acceptance. No fork identity bypass or original-target migration was performed. See `docs/live-inventory.md`.

- Inventory verification is restricted to focused CRUD only: `sh scripts/test-inventory-crud.sh` names only the changed inventory and directly affected receipt CRUD files against synthetic disposable PostgreSQL. Do not run release/development validation scripts, regression/default/broad harnesses, browser automation, builds or test-triggering verification commands for this task. Migration alignment may be observed only by narrow read-only revision and running readiness/version requests. Legacy demo-service tests are not evidence for these live screens.
- Main's automatic-migration source has been integrated; do not restore the earlier operator-only policy or add an inventory-specific schema approval gate. Original-development runtime alignment and reviewed receipt coverage are post-merge final-acceptance checks, not reasons to migrate the original target from an isolated task.

- `pnpm run test:authenticated-previews` is a broad historical browser harness, not the verification command for shared encrypted Communication. Use `sh scripts/test-communication-crud.sh` for Communication CRUD only. `pnpm --filter @workspace/evexia-portal run test:template-preferences` runs template service and browser checks separately.
- The authenticated-preview harness starts a temporary local-only PostgreSQL database, applies migrations, creates a synthetic protected Super Admin through the backend bootstrap command, starts FastAPI and a Vite dev server, and removes the database/processes on exit. It overwrites database/auth fixture settings with synthetic test-only values and never connects to a configured or managed database.
- Preview requests stay same-origin: the harness's opt-in Vite `/api` proxy targets its isolated FastAPI process. Happy-path and existing preference/communication tests use real login and `/me`; protected pages restore with the real refresh-cookie flow. The Admin-auth negative cases intercept outage, rate-limit, expiry, and missing-permission responses to confirm fail-closed UI handling; they never bypass a guard.
- The harness requires `initdb`, `pg_ctl`, `createdb`, Python backend dependencies, `pnpm`, `curl`, and installed Playwright Chromium, Firefox and WebKit. The Download Logs spec runs in all three engines sequentially against the same isolated fixture, using `playwright.downloads.config.mjs`; missing engines fail the gate. Optional `EVEXIA_TEST_PORT` and `EVEXIA_TEST_API_PORT` change its local Vite/API ports.
- The isolated harness passing is evidence for those synthetic code regressions only; it is not a live managed-preview or deployment check. For a live authenticated preview, the API database must already be migrated and contain the protected singleton. On a fresh database, bootstrap requires the operator-managed `SUPER_ADMIN_INITIAL_PASSWORD`; missing/invalid initial configuration or a conflicting reserved identifier blocks bootstrap. Record that live check as **BLOCKED**, not passed, when its bootstrap prerequisite is unavailable. Do not seed a managed/shared database with the synthetic fixture. Existing protected accounts can be bootstrapped idempotently without the initial secret and are never reset by it. See the backend README for the explicit migration/bootstrap sequence.
- Message-template service checks: `node --test artifacts/evexia-portal/src/services/messageTemplates.test.js artifacts/evexia-portal/src/services/messageTemplatePreview.test.js`. Its existing browser suite also uses the real synthetic-account fixture and runs in the authenticated harness.

## Purchase Received persistence

- Stock-enabled Product Master extends the existing inventory ledger and
  Products & Supply navigation, without new Staff capabilities. Explicit
  reviewed assembly consumes individual lots and creates whole-combo stock;
  master saves never create stock. Preserve original recipe/price/source-lot
  snapshots through edits, deactivation/deletion and transfers. No clinical
  semantics, unit conversions, disassembly or component re-debit on transfer.
  See `docs/stock-enabled-products.md`.
- Product Master controls and form refinements are source-inspection-only:
  no tests, builds, browser/manual scenarios, validation/release wrappers,
  service restarts, migrations or live mutations. Narrow contract generation
  and source/documentation review are allowed, not runtime verification.
  Category filters current recipe members' shared Allergen category identities;
  products have no independent category assignment.
- Historical Product verification was focused synthetic isolated CRUD/assembly only:
  `sh scripts/test-products-crud.sh` explicitly names the changed product
  operations and directly affected inventory/receipt resources. No broad,
  default, regression, release or browser harness, build, original-target
  migration, receipt initialization or production action. Automatic activation
  remains the existing managed lifecycle; final live acceptance needs narrow
  read-only database/API/served-frontend observations after merge in main.

- PR Batch Number Settings are shared protected Super Admin configuration, not
  browser-local preferences. Operator-only `0045_pr_batch_numbers` follows
  `0044_purchase_received`; it authorizes no managed migration, key change,
  deployment or broader predecessor activation. Manual is initially required;
  automatic numbers use at least eight digits and real server reservations,
  which may leave gaps. See `docs/pr-batch-number-settings.md` for the encrypted
  forward inventory and explicit handoff. This feature was source-reviewed only:
  no tests, automation, builds, diagnostics or release gates are authorized by
  its delivery; runtime behavior remains unverified.

- Live PR screens use protected server receipts, never local demo data. The additive
  `0044_purchase_received` migration and independent `PR_ENCRYPTION_KEYS` /
  `PR_ENCRYPTION_KEY_ID` need separate operator activation; delivery is not approval
  to migrate managed/shared databases, install keys or deploy. Existing PO encryption
  scope is unchanged. See `docs/purchase-received-backend.md` for the encrypted
  receipt/history/retry inventory, bounded reads and operational plaintext fields.
- For this connection, verification is limited to PR CRUD:
  `sh scripts/test-purchase-received-crud.sh`, optionally one authenticated CRUD smoke
  using `sh scripts/start-pr-crud-preview.sh`. No regression/release/default browser
  harnesses or development compatibility checks are authorized by this task.

## Release validation

- `pnpm run build` runs `pnpm run validate:release` automatically before typechecking or producing build output. A failed service or browser test blocks the build. The direct artifact `build` command is for compilation only, not release approval.
- The gate runs authentication (including Zone, Courier and role transport), staff CSV/validation, courier, storage-location, role and preference service checks, isolated role/storage-location API/migration/concurrency tests, then the authenticated browser suites including Staff Management, Zone Master, Courier Partner Master, Storage Location Master and role CRUD/recovery in one isolated harness/Playwright invocation. It is registered as the project's `release` validation command. Backend parser/API/migration/race checks run with `pnpm run test:api-foundation`.
- The harness starts Vite in dev mode because the template-preferences spec imports a Vite source module. It does not depend on or alter a managed workflow or its database.
- Master listing notice checks run with `pnpm --filter @workspace/evexia-portal run test:master-listing-notices:browser` and in the default authenticated release harness. They cover desktop/mobile notice absence, retained domain guidance, controls, header-to-panel spacing and actionable export-limit errors; form/import wording remains outside their removal assertions.
- Set `EVEXIA_CHROMIUM_PATH` when a specific supported Chromium executable is needed. Otherwise the gate selects `chromium` / `chromium-browser` from PATH, falling back to Playwright's installed Chromium. Missing or invalid browser executables fail the gate.
- For the download matrix, `EVEXIA_FIREFOX_PATH` and `EVEXIA_WEBKIT_PATH` can select supported Playwright-patched engine executables (WebKit normally uses `pw_run.sh`). Without overrides, Playwright uses its installed engines; on conventional CI install them with `pnpm exec playwright install --with-deps chromium firefox webkit`. Engine versions are printed in test results. WebKit evidence is not native Safari/macOS evidence, and browser download events do not prove user disk completion.
- NixOS development uses `EVEXIA_NIX_DOWNLOAD_ENGINES=1`, `EVEXIA_NIX_BROWSER_LIBRARY_SOURCE` (preinstalled Nix bundle, dependency paths only) and `EVEXIA_NIX_BROWSER_LOADER` (matching current tools' glibc loader). The harness runs `scripts/prepare-nix-download-browsers.mjs` to install missing **current** Firefox/WebKit assets and prepare cached interpreter/library settings without changing browser code or shared-library ABIs. The old preinstalled engines cannot substitute for current ones: launch alone is insufficient to detect protocol incompatibility. Missing dependencies or failed installation fail explicitly.
- Run just the download release gate with `sh scripts/run-authenticated-previews.sh artifacts/evexia-portal/tests/download-logs.preview.spec.mjs`. It covers fail-closed acceptance, committed/lost-ack retry deduplication, server versus browser evidence, cancellation, handoff failures, CSV/XLSX/PDF bytes, and light/dark desktop/mobile Download Logs. Fixtures never use configured account credentials or databases.
- Patient enlarged-text checks run in the default release harness through `playwright.patients.config.mjs`. Run them alone with `sh scripts/run-authenticated-previews.sh artifacts/evexia-portal/tests/patients-layout.preview.spec.mjs`: Chromium/Firefox/WebKit, 390px and 768px, Classic/Modern light/dark, 200% computed text sizes (not device-scale-factor zoom), real CSV/XLSX reviews, form errors/PIN/reference paging, and export dismissal/focus. Only long diagnostics and paged reference/PIN responses are intercepted; login and imports use the isolated API. `EVEXIA_PATIENT_LAYOUT_GREP` and `EVEXIA_PATIENT_LAYOUT_MAX_FAILURES` are diagnostic-only controls; leave both unset for release evidence.
- Roles and Permissions checks run with `sh scripts/run-authenticated-previews.sh artifacts/evexia-portal/tests/roles-permissions.preview.spec.mjs`: existing Chromium CRUD/recovery plus the focused `playwright.roles-permissions.config.mjs` matrix (Chromium/Firefox/WebKit). The matrix covers five-action rows at 1024px/1440px, neutral theme surfaces, separate saved/selected states, catalogue help via hover/keyboard/Escape/touch without drafts (including busy/read-only help), roving keyboard tabs, native mixed groups, search-independent selection/persistence, and both tabs at 200% computed text sizes, 1440px/1024px/375px, Classic/Modern light/dark. Sequential projects use the private authenticated fixture, unique disposable roles and separate results; missing engines fail. Engine/version attachments and screenshots are evidence, not native Safari/macOS verification. Use the same engine overrides/Nix setup as the download matrix.
- `EVEXIA_ROLES_LAYOUT_ONLY=1` and `EVEXIA_ROLES_LAYOUT_GREP` are diagnostic-only controls for that focused spec; leave both unset for release evidence. The former skips the unchanged Chromium baseline, and the latter filters only the tagged cross-engine matrix.
- Outside Replit, run `EVEXIA_CHROMIUM_PATH=/path/to/chromium pnpm run build` (omit the executable override when using installed Playwright Chromium).
- The existing Canvas build also requires `PORT` and `BASE_PATH`; for a full workspace build from a plain shell, supply them (for example `PORT=5173 BASE_PATH=/ pnpm run build`).
- Tests create a fresh, non-persistent browser context for each case; only the two test tabs share storage. Do not replace this with a real browser profile or saved user storage.

## Where things live

- Admin SPT uses protected persistent orders and SPT-only registrations, not
  Patient Master creation or login provisioning. Its source-only delivery ran
  no tests, builds, runtime checks, restarts, migrations or deployments.
  Runtime behavior remains unverified. See `docs/spt-orders.md` for encryption,
  historical snapshots, Draft/Saved semantics and transfer/activation limits.

- MR Immunotherapy, Kits & Consumables, SPT and Lupin reuse the live Admin order services
  with mandatory authenticated MR ownership and MR-shell navigation. Generic
  Patient/Allergen administration is not granted. Dashboard and Targets use the
  saved financial-year projection; Accounts uses the live settlement ledger,
  never demo payments. Delivery is source-reviewed
  only and untested at the user's request: no tests, builds, runtime checks,
  service restarts, migrations or live writes. See `docs/mr-order-workflows.md`.

- Admin Immunotherapy uses protected server orders and encrypted historical
  snapshots, not the retained legacy demo/transfer fixture module. Its backend
  delivery is source-only: no tests, builds, runtime checks, service restarts or
  migrations were run. Normal authorized development activation remains
  separate from source completion. See `docs/immunotherapy-backend.md`.
  Current Admin review explicitly adopts stable SUB-header cards with one
  MRP and multiple child allergens carrying independently entered extract and
  dilution (ml). Original bottle/occurrence history remains encrypted and
  read-only. Only synthetic presentation layout checks were performed for
  this contract change; backend behavior remains unverified. No schema
  migration is needed or applied for the additive encrypted representation.

- Date displays must use the shared subscribed browser presentation helpers; pure
  documents receive an explicit preference snapshot. Keep native input values,
  APIs, storage and CSV/XLSX canonical. See `artifacts/evexia-portal/DATE_PRESENTATION.md`
  for the inventory, UTC filter exceptions and date regression commands.

- `artifacts/evexia-portal/src/App.jsx` — routing
- `artifacts/evexia-portal/src/config/roles.js` — role content
- `artifacts/evexia-portal/src/components/` — shared portal and auth UI
- `artifacts/evexia-portal/src/pages/` — landing, login, and not-found pages
- `artifacts/evexia-portal/src/index.css` — styling and responsive rules
- `artifacts/evexia-portal/src/components/admin/`, `src/pages/admin/`, and `src/admin.css` — Admin shell and Zone Master UI
- `artifacts/evexia-portal/src/services/serverZones.js`, `src/hooks/useZones.js` — shared Zone Master transport and state; `src/services/zones.js` remains the untouched legacy demo dataset for unrelated masters.
- `artifacts/evexia-portal/public/images/` — coordinated role photography

## New MR Immunotherapy grouping

New MR placements, including resumed incomplete drafts on final submission,
use category-UUID/Mix groups: up to three Mix children per SUB and isolated
No Mix children. The server reconstructs groups from authoritative masters and
issues one parent-derived SUB header per group, already using suborder MRP.
Draft groups have no issued identity. Saved grouping basis and membership stay
historical; compatible edits never automatically repack or renumber SUBs.
This does not change historical conversion or unrelated Admin creation policy.
See `docs/immunotherapy-backend.md` and `docs/mr-order-workflows.md`.
Source/diff review only; no checks or service restarts were run for this change.

## IT Pricing Rules configuration

Singleton Add entry now has Both (default), Mix and No Mix generation/save
targets, using saved master flags without changing exact-member price identity.
Separate saves target only that type; Both overlaps the same dated singleton
timelines, not a fallback. Pair/triple scopes remain Mix-only and exact Edit
cannot retarget. Omitted/default Both preserves historical request replay;
nondefault types bind new eligibility/retry evidence. Category/dosage multiselect
and complete bounded atomic saves remain intact.
The saved directory has independent clinical Dosage and saved Product Category
filters, before server grouping/pagination. Saved category choices are bounded,
searchable and independent of current master status or the current result page;
labels come from immutable saved snapshots, without new plaintext name indexes.
Pricing-only loading retains explicitly stale/noninteractive previews and stable
dependent-region space/pagination. This is a source-level flicker remedy only;
no runtime diagnosis or visual verification was performed.

Pricing Rules is a protected Super Admin saved-records master directly below
Orders. Add Rule opens a dedicated Add Pricing Rule route; Edit opens a separate
exact-key page. The key is category + canonical dosage + sorted exact allergen
members (one to three); rates are total suborder MRP, not per ml/per allergen.
Effective-date revisions are append-only and reject duplicate dates per key.
The list groups complete saved rules by clinical dosage (PD, DD, B1–B8), then
stable category identity, before server pagination. Summary counts are unique
saved exact-member combinations in the selected search/All/Active/Inactive scope.
Paged Details uses that same scope and exposes exact-rule Edit, Activate/Deactivate
and read-only History. Rates are latest recorded total combination MRP, including
zero, possibly future-dated; never per allergen/ml or necessarily today's price.
Category labels are saved snapshots that may differ between combinations, not
current-master claims. Encrypted-name search refuses above 20,000 saved rules
without partial counts; unsearched summary/details decrypt bounded pages only.
Refresh/status success invalidates both views, clamps pages and isolates stale
responses. The existing shared dialog/table/theme conventions apply.
New/existing rules start Active; independent audited status events never reset
on rate/batch saves. Reactivation revalidates current catalogue eligibility.
Retain all draft/stale/owner/unknown-outcome protections and exact-body retries.
Legacy material rules and category/count tariffs remain read-only evidence.
No order workflow fetches or applies combination rates or their status; activating
combination pricing in any consumer requires separate authorization.
Catalogue prices, saved orders and clinical extract/dilution behavior are unchanged.
See `docs/combination-pricing.md` and `docs/it-pricing-rules.md` for the historical
contract. Additive `0106`/`0107` schema sources and coordinated readiness/metadata
are prepared, not applied. Source/diff review and offline contract generation only:
no tests/builds/typechecks, regression/release or validation wrappers,
runtime/browser probes, service starts/restarts, live writes, migrations or deployment.

## Talk to Data

Read-only admin data chat, off until the operator sets an AI provider and key.
Setup, permissions and limits: `docs/talk-to-data.md`.

## Assets

### Connected Patient 360

Dedicated Doctor/Admin Patient 360 pages compose connected, read-only saved
sources without expanding clinical, original-participant, attachment or order
permissions. Registration uses the Patient Master creation timestamp, never an
inferred care-start date. Full-period private episode trends reject incomplete
coverage; structured triggers and unlinked clinical reports remain explicitly
unavailable. Exact SPT master memberships are retained without name matching.
See `docs/patient-360.md` for the role matrix, date meanings, bounded source
inventory and prerequisites. Source inspection and narrow offline contract
generation only: no tests, builds/typechecks, release/regression/validation
commands, browser/runtime checks, service starts/restarts, migrations or
activation were performed.

### Source-only Admin permission expansion

Prepared source extends the saved-role catalogue across existing Admin menus,
nested operations and shared Settings, with independent KIT Business Parking
and approved-order editing exceptions. Existing role arrays are not upgraded.
Protected identity/security actions, Free KIT classification, manual adjustment
and Product Assemble stay protected. Unsupported clinical/physical corrections
fail instead of replaying approval or restoring ingredients.
See `docs/admin-permission-source-inventory.md` for the UI/API enforcement ledger,
exact correction limits and unapplied forward schema/readiness limitations.
This work is untested and not operationally activated. Offline client generation
is not a build, runtime verification or permission to activate the expansion.

The supplied transparent EVEXIA logo is displayed by the shared brand component on the landing and login form panels, not over the role photography. Keep the original artwork intact; the local PNG is only cropped to remove transparent margins. The logo is a small raster source, so do not stretch it unnecessarily or redraw it.

Ordinary unshipped-order cancellation is prepared as source only. See
`docs/order-cancellation.md` for grants, financial/physical blockers, immutable
request recovery and reporting boundaries. Its forward cancellation schema is
operator-only and unapplied; no runtime checks or operational activation were
authorized. This is not Settings Order Reversal, deletion, reopening or refunds.

## Best Practices revision history

Admins with `best_practices.manage` have a read-only History view per item,
including each revision's private file. Additive `0157_best_practice_publication`
records published/draft on new saves; earlier non-current revisions stay "not
recorded" and are never inferred. It follows `0156_best_practices_library`, and
the Best Practices code needs both. The declared development schema was not
advanced by this work.
