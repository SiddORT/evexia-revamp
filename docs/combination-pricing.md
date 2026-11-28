# Combination Pricing Master — prepared source only

## Pricing Rules CSV transfers — source-only delivery

The saved listing offers **Import data** and **Export CSV**. The shared Masters
import route `/admin/masters/import/pricing-rules` has a Super Admin-only selected
tab and **Back to Pricing Rules**. It uses authenticated samples/review/commit,
not mock master templates or a new generic master permission.

### File contract

Keep these twelve columns in order:

1. Product Category ID
2. Product Category Name
3. Dosage
4. Allergen 1 ID
5. Allergen 1 Name
6. Allergen 2 ID
7. Allergen 2 Name
8. Allergen 3 ID
9. Allergen 3 Name
10. Total MRP
11. Effective From
12. Status

CSV export appends **Latest Recorded Revision** (the exact key's immutable
revision version) and **Recorded At** (server ISO timestamp). These two columns
are informational, accepted but ignored on import, never restored. Export
includes one row for **every matching exact key**, not summary groups or just
the visible page. Search matches saved category/allergen/dosage snapshots, with
dosage, category ID and status applied as on the listing. The highest recorded
revision version is exported, **not necessarily the price effective today**.
Names are immutable saved snapshots and may differ from today's catalogue.
Export refuses above 1,000 matching exact rules, rather than truncating.
Saved-name search remains bounded at 20,000 candidate rules.

Canonical saved UUIDs are authoritative. Names may be blank when IDs are given;
supplied names must match their current catalogue record after ordinary name
normalization. With blank IDs, names must resolve unambiguously to nondeleted
catalogue records (allergens within the chosen category). Current eligibility
is then checked separately. Deleted, inactive, wrong-category and bound Dilution
members are rejected, as are Dilution categories, duplicate members and
non-Mix pairs/triples. One to three explicit distinct members are required;
there is no broad-selector expansion. Dosage is PD, DD or B1–B8.

Total MRP is the entire combination's nonnegative INR MRP, not a per-allergen
amount. It is required, up to 999999999999.99 and at most two decimals; no
rounding or float conversion. Explicit zero is valid, blank is not. Workbook
numeric MRP is recovered from its original validated XML lexeme; bounded exact
scientific notation is accepted when its source fractional precision is at most
two places. Keep long prices as text before entering them into Excel: precision
already lost by a producer cannot be recovered. Effective From must be a real
ISO `YYYY-MM-DD` string (not an Excel serial/date-formatted number); Status must
be explicit lowercase `active` or `inactive`.

Limits: 2 MiB per file, 1,000 data rows, 500 distinct imported allergen IDs,
200-character catalogue names, 10,000 characters per cell, twelve sample or
fourteen export columns. XLSX is a genuine single-sheet workbook, with at most
100 archive members, 8 MiB total expanded and 4 MiB per member. Shared inert
archive/XML validation rejects formulas, external links, macros, embeddings,
duplicate ZIP entries and out-of-bound row/cell coordinates. UTF-8 CSV supports
BOM, quoted commas, quotes and newlines. Text output uses the existing leading
apostrophe formula escape, including literal apostrophes; imports decode only
this documented convention for name columns. Sample workbooks store all cells,
including amounts and ISO dates, as text.

Exports are structurally importable snapshots, **not an update/restore format**.
Existing exact category/dosage/member keys always conflict, including inactive
rules and rules with other dated revisions. Historical saved names may also
fail current-catalogue name matching. No audit identity/time is restored.

### Authorization, atomic confirmation and recovery

All five endpoints are under `/api/v1/admin/pricing-rules/combinations`:

- `GET /sample?format=csv|xlsx`
- `GET /export?query=...&dosage=...&categoryId=...&status=...` (CSV only)
- `POST /import/review?filename=...`
- `POST /import/commit?filename=...&digest=...&confirm=true&idempotencyKey=...`
- `POST /import/recover`, JSON `{ "idempotencyKey": "<original UUID>" }`

Review and commit accept exactly one multipart `file` or raw octet-stream bytes
through the existing bounded master-file reader. Downloads use existing
server-recorded initiation evidence, metadata-only `pricing_rules` source and
protected browser blob release. No browser-reported pricing download operation
or general staff permission is added.

The existing policy/configuration/actor/pricing lock boundary revalidates the
protected Super Admin. Review saves nothing. Its HMAC binds authenticated actor,
session, exact file bytes, filename and relevant category/member versions/names
and Dilution binding. Commit resolves and rechecks the whole file under the
same authoritative locks, including catalogue phantom protection, before any
tariff writes. Every revision and explicit initial status shares one transaction,
current actor and server time. Invalid/stale batches save no rule rows.

The encrypted request ledger stores a distinct `pricing-transfer-v1` operation
and actor-bound durable outcome. Historical save/status request canonicalization
is untouched. Retrying the original identical commit key returns its original
outcome, not another import; the UI does not automatically replay it. After any
unconfirmed commit (including malformed successful replies), file changes,
another import and navigation are blocked until explicit recovery. Recovery
returns the stored outcome, or serializes a **durable cancellation** under the
same pricing lock so a delayed original commit cannot save later. Merely reading
an empty directory is not recovery. File/session changes invalidate reviews;
identity changes, including same-user re-login, clear sensitive in-memory state.
Browser unload uses the native warning; it cannot guarantee a tab remains open.
If the tab is nevertheless lost, no automatic replay is made; create-only
exact-key rejection still prevents importing the same rules twice.

### Delivery and unverified behavior

Only source/diff inspection and narrow isolated offline Orval generation were
performed. No tests, builds, typechecks, regression/release/completion wrappers,
API/browser/runtime probes, screenshots, workflow starts/restarts, migrations,
live imports, startup/post-merge automation or deployments were run.

**Runtime remains unverified:** server startup/import compatibility, actual
authorization and download logging/release, CSV/XLSX parser behavior, exact money,
all filter/export bounds, catalogue-change/concurrent-key conflicts, rollback of
an entire failed batch, lost-response/delayed-request recovery, same-user/session
cleanup, browser navigation/busy handling, accessibility and responsive layout.
No source changes were made to saved orders, quote selection or financial
calculations; their runtime behavior was not exercised.

The canonical contract gains only these transfer schemas/paths. Isolated
`pricing-transfer.orval.config.ts` generates the new client/validator namespaces
without importing the application lifecycle or changing unrelated refined
contracts. The multipart projection preserves both server upload media types
while avoiding invalid generated Blob/object-union serialization.

## Singleton targets and saved-directory controls — source-only extension

Add Rule defaults `allergenType` to `both`. For Individual / 1 allergen,
administrators can choose `mix` or `no-mix` and save each separately. Both
intentionally targets both sets, not a third price identity or fallback.
Membership is resolved from saved master flags, active/nondeleted eligibility,
category membership and the Dilution exclusion. Separate-type saves append only
their exact singleton targets; Both overlaps those same dated timelines and
retains duplicate-date conflict rules. Selected-category/dosage and legacy
all-category entry use the same authoritative target filter. Existing whole
catalogue/request bounds remain conservative, including nontarget members.
Explicit subsets containing the wrong singleton type are rejected, not trimmed.
Pairs/triples remain category-local Mix-only; nondefault singleton type values
with those sizes are rejected. Exact-rule Edit hides this selector and retains
its fixed members, category and dosage.

Nondefault types are bound into scope evidence and encrypted request
canonicalization. Omission and explicit Both retain the historical canonical body
and eligibility evidence, allowing pre-extension requests to replay. A key used
for Mix cannot be reused for No Mix or Both. The first submitted body, including
the target filter, is frozen for uncertain-outcome recovery. No new price
precedence, identity, schema migration or change to exact order lookup is added.
Historical rates, status, saved orders and financial snapshots are unchanged.

The saved listing adds independent `dosage` and stable `categoryId` filters to
`GET .../combinations/groups`, applied before matching counts, grouping and
pagination. `total` retains the unfiltered directory count; `filtered` reflects
search, status, dosage and category together. Responses echo both optional filters.
Dosages use PD, DD, B1–B8 ordering. Reset clears search/status and both new filters;
each filter change resets the page. Details is already fixed to the selected
category/dosage and continues the same search/status predicate.

`GET .../combinations/saved-categories` supplies independent searchable pages
of saved category identities, including categories absent/inactive/deleted in the
current master. Each label is the most recently recorded immutable category
snapshot (recorded instant, then revision UUID), not a current-master assertion
or a label derived from the current summary page. Unsearched reads decrypt only
the bounded page; search refuses above 20,000 saved categories and never creates
a plaintext name index or silently truncates results.

Pricing-only dependent regions reserve their prior geometry while loading.
Previous previews/results are explicitly unavailable and noninteractive; exact
read identity immediately withdraws save authority. Draft identity includes the
type, and changing it clears incompatible selections after dirty confirmation.
Late/aborted requests cannot establish a current save scope. Listing/Details
pagination remains mounted, page-size/filter controls remain usable during reads,
and loading feedback is local and accessible. Popup keyboard navigation scrolls
only its menu; pricing opts into deduplicated viewport placement updates.
These are source-level remedies for teardown/layout-collapse paths, **not a
runtime-confirmed diagnosis or a verified fix of the reported flicker**.

The offline contract exporter has a narrow `pricing-controls` scope. The isolated
`pricing-controls.orval.config.ts` exposes opt-in entry helpers/types under
`pricingControls` / `pricingControlTypes`, with Zod under `pricingControlsSchemas`.
Legacy default-Both generated entry clients are intentionally retained for
backward compatibility; the existing grouped-directory module is regenerated
for its new filter contract and saved-category endpoint. The portal continues
to use its authenticated transport and strict scope/member/response checks.

Delivery verification is limited to source/diff review and narrowly scoped
offline contract export/generation. **No tests, builds, typechecks, regression/
release checks, completion-validation wrappers, runtime/browser/screenshot
probes, service starts/restarts, live writes, migrations or deployments were
performed.** Runtime, accessibility, layout, replay and separate-save behavior
remain unverified by execution.

## Grouped saved directory — source-only listing extension

Pricing Rules now lists one group per saved **dosage + category identity**,
ordered PD, DD, B1–B8, then by stable category UUID within dosage. Names are
encrypted historical snapshots and can differ between exact rules belonging to
one category; ordering/grouping never treats a name as identity. The summary
label is the most recently recorded snapshot among matching latest rules
(recorded instant, then revision UUID). Details retains every rule's own saved
category/member names and Mix flags; no current-master label is substituted.

Protected Super Admin reads:

- `GET /api/v1/admin/pricing-rules/combinations/groups`: bounded summary page;
  `total` counts all saved groups, `filtered` counts groups with matching latest
  rules, and each `combinationCount` counts unique exact-member rules in the
  active search/status scope, not allergens, generated possibilities or revisions.
- `GET /api/v1/admin/pricing-rules/combinations/groups/{category_id}/{dosage}`:
  server-enforced exact-group page; `total` counts all saved exact rules in that
  group before search/status, `filtered` counts matching combinations. Both reads
  accept `query` (100 characters), `status=all|active|inactive`, `offset`
  (0–1,000,000) and `limit` (1–100, default 10), and echo search/status scope.

Both readers select the latest **recorded version**, independently of today's
effective date, and latest independent configuration status before filtering.
Missing status evidence refuses the directory rather than assuming Active.
Search matches each latest rule's saved category, dosage or allergen names;
an allergen match counts only the combinations whose own snapshots match.
Details uses exactly the same predicate, not the unfiltered group's membership.
All statuses remain visible by default, including inactive saved rules.

Unsearched grouping/counts run on the server before summary pagination; only
the summary page's representative names are decrypted. Details fetches only
its bounded rule page. Encrypted-name search streams batches of 100 and refuses
the entire search above 20,000 saved exact rules across the directory, even if
the selected status/group is small. It never returns truncated counts or adds
a plaintext name index. No whole-directory response is sent to the browser.

The compact Details dialog reuses the portal dialog, table, pagination, status
badge, buttons and theme tokens. It shows exact members, Individual / 2-allergen /
3-allergen size, **Rate per Combination (INR)**, applicable starting date and
status. Rates are the saved total MRP for the exact members, including explicit
₹0.00, not per-allergen/per-ml rates; latest recorded rates may be future-dated
and do not claim to be today's applicable prices. Edit, Activate/Deactivate
and History target individual exact rules only.

Reads are abortable and owned by group, filter, page and refresh generation.
Loading replaces stale rows/counts; errors offer explicit retry; shrinking
results clamp the corresponding page. Refresh and confirmed status changes
invalidate summary and Details together while retaining the selected group and
scope. Nested History/confirmation dialogs retain exact records and focus return.
After refreshed rows replace the original trigger, focus returns to the stable
Details context or page heading rather than a detached node. Existing stale
guards, owner-bound identical retries and unknown-outcome navigation locks are
unchanged; an unresolved status submission also blocks Details dismissal.

Existing exact-rule reads/mutations and all order pricing consumers are unchanged.
There is no schema/data migration, repricing, service restart or deployment.
The scoped offline OpenAPI export adds only these two paths and three response
schemas. Additive generated client/Zod modules are isolated from older refined
contracts; the portal retains its authenticated, identity-bound transport and
strict response validators.

Verification was **source/diff review only**, including a comparison of offline
contract source objects. No tests, builds, typechecks, regression/release checks,
completion-validation wrappers, runtime/browser/visual probes, service starts or
restarts, migrations, live writes or deployment were run. Offline contract
export/generation only wrote source files; runtime and visual behavior remain
unverified.

## All Categories individual base entry — source-only extension

All Categories retains **Individual / 1 allergen** alongside 2 and 3 allergens.
For Individual, the common Base MRP and explicit effective date append one
independent singleton revision for every eligible saved allergen across active,
nondeleted saved categories, including both Mix and No Mix. Inactive/deleted
allergens and the separately bound Dilution material remain excluded. Two- and
three-allergen rules still contain only Mix members within the same category.
Base does not mean a fallback, multiplier, surcharge or sum: singleton, pair and
triple member keys keep independent dates, totals, versions, status and history.

The category review identifies included/skipped categories and their eligible
counts. The paged searchable review identifies each individual and its Mix flag.
The full unfiltered scope count, keys and row versions accompany every review
page; search and paging never constrain the submitted common-price batch.
Authoritative generation/save still reject more than 500 active categories,
500 eligible catalogue members (including members of skipped categories), or
1,000 generated rules, without truncation or partial saves. The complete scope
is reconstructed under existing locks and checked against both version digests
before insertion. Authorization, encrypted revisions/retry outcomes, category
audit events, atomic date conflicts and frozen identical retries are unchanged.

This is one-time configuration for the selected dosage/date and current saved
catalogue. Future allergens/categories and other dosages are not automatically
priced. No order consumer, saved order, clinical quantity or stock is changed.
Single-category subsets, per-combination custom entry and exact saved-rule edits
retain their existing behavior and draft/navigation/recovery guards.

Verification for this extension was **source/diff review only**. No tests,
builds, typechecks, regression/release/completion-validation wrappers, browser
or runtime probes, service starts/restarts, migrations, deployment or live
database writes were performed. Runtime behavior and layout remain unverified.
The wire shapes already support sizes 1–3 and boolean Mix flags, so no new
types, endpoints or schema migration are needed. OpenAPI descriptions and
client type comments were narrowly synchronized in source without executing
export/code-generation wrappers or altering unrelated generated contracts.

## Activation boundary

The protected Super Admin **Pricing Rules** route is a saved-records master list.
**Add Rule** opens `/admin/pricing-rules/new` with the **Add Pricing Rule**
workspace: category → saved allergens → canonical dosage → Individual /
Combination of 2 / Combination of 3. Mix / No Mix is read-only Allergen Master
metadata. Exact-key **Edit** opens `/admin/pricing-rules/:id/edit`; the ID anchors
an immutable revision and resolves its latest category/dosage/member-key record.
No inline draft, Copy controls or unconfigured generated rows appear on the list.

These are **configuration-only** combination rates. **No current placement,
quotation, confirmation, approval, clinical quantity or inventory consumer reads
this table. Activating combination rates in those consumers requires separate
authorization.** Existing category/count and legacy material-price consumers,
policy identifiers, order snapshots, money, dates and behavior remain unchanged.
Replacing the editor does not delete their records or convert them to combination
rates. Count evidence is available read-only for the selected category; legacy
material evidence stays a secondary read-only disclosure with its truthful INR/ml
units. The Settings Extract & Dilution editor retains its own authority.

> **Superseded activation boundary:** The user subsequently approved combination
> pricing for order placement and retirement of the old material/count structure.
> See [Legacy pricing retirement](pricing-retirement.md). Configuration-only
> restrictions above and below describe the earlier rollout, not the new runtime.

## Identity, eligibility and exact money

A new key is Product Category UUID + canonical dosage PD, DD or B1–B8 + sorted
distinct allergen UUIDs. Each key has independent append-only dated revisions.
The amount is **Total Suborder MRP in INR**, never per ml, a per-allergen price,
a sum of individual prices or an inferred cost. Each supplied amount has two
decimal places in transport/storage. The UI accepts integer/one-decimal entry
and pads exact trailing zeroes without floating-point conversion. It never
rounds excess precision. Explicit zero is valid; blank is not zero.

Discovery uses active, nondeleted saved categories and allergens, excluding the
immutable separately bound Dilution inventory material by ID, not name.
Individuals include either Mix flag. Pairs/triples contain distinct Mix members
only, all from one category. Generation is unordered: four Mix allergens produce
four individuals, six pairs or four triples. No Mix never enters a pair/triple.

Selecting a category initially selects **all** its eligible members, not just the
visible page. Allergen search/pagination never change that selection. A deliberate
subset limits generated keys without altering Allergen Master. Categories with
more than 500 eligible members require Clear all and explicit paged subset
selection (up to 500). This is an explicit refusal, not truncated “all” coverage.

Each scope is capped at **1,000 generated combinations**, counted before
enumeration. Larger scopes are rejected with their actual count and instructions
to select fewer allergens. Generated search/pages are bounded to 100 rows and
include the complete bounded key list and a full-scope count/version. No operation
claims all combinations were covered when a bound was exceeded.

## Draft editing and atomic Save

The row Rate is an independent draft entry, shown beside the latest recorded MRP.
Nothing is seeded from Unit Price, count tariffs, per-ml rules, quantities or sums.
Untouched blank entries create no revisions; explicitly edited zero does.
Clearing a rate outside Copy omits that new revision, never deletes saved history.
With an applied Copy baseline, clearing an override is invalid until a rate is
entered or the whole draft is explicitly discarded.

**Copy rate to all** requires an explicitly entered source rate and applies to
every generated key in the selected category, dosage, allergen selection and
combination size. Search-hidden/nonvisible pages are included. It never affects
another scope or persisted history. Differing draft amounts require a platform
overwrite confirmation. A later row override affects only that row. Explicit Save
appends all supplied draft rates under one explicit Effective From date in one
transaction. A duplicate date for any affected key rejects the entire batch.
Dates retain inclusive-start semantics: the greatest saved effective date not
after a future separately authorized pricing date would be applicable; latest
recorded/dated is not necessarily effective today.

Navigation, category, dosage, size and selection changes cannot silently discard
edits. Scope changes require platform confirmation. Before-unload retains the
browser's native warning boundary. Pending/unknown saves lock editing and
navigation. The exact frozen body/key is retained in memory for retry; no browser
storage persists private drafts/rates. Auth renewal keeps the mounted draft under
the existing portal boundary; owner remounts cannot expose another user's draft.

Discovery captures category/member versions, saved Mix/name/status/category
eligibility and the Dilution binding in an eligibility digest. A separate
scope-version digest binds every latest key revision, independent of visible
search results. On Save, shared policy/configuration locks, authenticated owner
revalidation, bounded catalogue table/row locks and new reads reconstruct the
whole scope and revalidate both digests. Master changes, new applicable members,
status/membership changes, competing rate revisions and same-date conflicts fail
without partial writes. Reload keeps the draft and blocks when a captured scope
changed. The operator can review history, then explicitly discard and regenerate.
No stale copy baseline is reassigned to new members automatically.

## Persistence, evidence and transport

`app/schemas/combination_pricing.py` and the OpenAPI document define:

- GET `/admin/pricing-rules/combinations/categories`: bounded searchable choices;
  inactive/deleted categories with retained pricing evidence remain reviewable.
- GET `/admin/pricing-rules/combinations/allergens/{category_id}`: bounded eligible
  saved members and read-only flags.
- POST `/admin/pricing-rules/combinations/generate`: read-only bounded generation,
  latest saved evidence, scope identities, search and pagination.
- POST `/admin/pricing-rules/combinations/save`: atomic dated append with explicit
  source-copy baseline and per-key overrides.
- GET `/admin/pricing-rules/combinations/history/{category_id}`: bounded immutable
  saved revisions by canonical dosage, optionally by exact member key.

Every operation revalidates protected Super Admin authorization. No Staff/MR
permissions are added. Frontend transport allowlists only these exact paths and
read/write methods; generated POST discovery is explicitly not a mutation.
Save-result validation matches the original request ID, category/dosage/date,
both scope digests, complete expected key set, exact amounts and attribution.
Unknown/malformed replies never count as success.

Money and immutable saved member/category names/flags use existing PR AES-GCM
keys with AAD domain `it-combination-tariff`. Stable category/member UUID key,
dosage, date/version, authenticated actor and recorded time are queryable
operational metadata, not encrypted names or clinical quantities. The existing
actor-bound encrypted `it-pricing-request` ledger stores exact-body outcomes and
durable rejections. Shared locking serializes request-key ownership checks.
An owner/body-matched rejection sets the existing tariff rejection header only
after commit, allowing an uncertain editor to unlock safely. Unrelated-key or
nonterminal errors cannot close an already uncertain retry.

History keeps immutable member/name/Mix snapshots even after rename, category
move, No Mix conversion, deactivation or deletion. “Review all saved [dosage]
combinations” includes no-longer-generated keys. Soft-deleted categories with
retained records remain history-only choices. New eligibility never rekeys old
rates. Actor IDs, timestamps, revision IDs and versions remain visible in history.
Audit records attribute one atomic batch to the authenticated actor/session.
Keep all historical PR decryption keys; no key rotation or history rewrite is
authorized by this feature.

## Prepared migration and source handoff

### Separate entry and independent configuration status

The saved list uses the standard master DataTable, toolbar, status badges,
confirmation dialog and TablePagination. It shows Sr No, saved Product Category
and Allergens, Dosage, Combination Size, Latest Recorded MRP (including explicit
zero), Effective From, Status and row-specific Edit, Activate/Deactivate and
History actions. The default includes Active and Inactive keys. Historical
category/count and legacy material evidence remain read-only disclosures.
Loading, errors with explicit retry, and empty results are separate states.

GET `/combinations/rules` returns bounded pages of latest **recorded version**
per exact key, with complete total/filtered counts, never catalogue-generated
combinations. Unsearched/status-only reads paginate in SQL and decrypt only that
page. Search matches encrypted saved category/member names and dosage, streaming
batches of 100 and retaining only the requested page. Above 20,000 saved keys it
refuses search rather than show partial results or invented counts. Clearing search
still allows ordinary pagination. There is no plaintext name search index.
GET `/combinations/rules/{record_id}` resolves the saved exact key.

Edit freezes category, dosage, size and member IDs. It prefills the latest rate,
but leaves Effective From blank: a new revision requires an explicit unused date,
including corrections to past rates. The existing atomic append endpoint, exact
decimal normalization, eligibility/scope digests and unchanged-body uncertain
retry are reused. An exact-key edit cannot change another combination.
Ineligible saved members stay readable, but new rate revisions still require
current eligibility. Back/Cancel retain the existing draft confirmation/unknown
save guards; confirmed saves clear the draft and return to a freshly loaded list.

POST `/combinations/rules/{record_id}/status` appends independent status evidence.
Every existing/new key has a persisted **Active** baseline at status version 1.
The additive migration prepares baseline rows for existing keys; new-key creation
initializes its baseline in the same atomic transaction. Baseline evidence is
explicitly labelled: its actor identifies the original source rate owner, its
timestamp is baseline initialization time, and its revision ID preserves source
provenance. It never claims a historical user activation. Later events record the
actual status-change actor/time. Existing-key rate revisions do not touch status,
so neither editing nor Copy/batch creation can reactivate inactive rules.
Missing status rows fail explicitly rather than assume Active.
GET `/combinations/rules/{record_id}/status-history` exposes paged immutable
status evidence alongside dated rate history. Catalogue status stays independent.

Status actions require the unchanged latest rate revision and expected status
version. The shared transaction serializes rate/status changes. The actor-bound
encrypted request ledger uses a separate operation identity for exact-body retry
and durable rejection. Unknown/malformed outcomes lock navigation and other
actions until **Retry same submission** resolves them. A definitive stale
rejection requires closing, explicitly refreshing and reviewing before a fresh
action. Activation reconstructs the exact eligible group; it never revives
deleted/inactive categories, moved/inactive members, No Mix pairs/triples or the
bound Dilution material. Deactivation remains available for historical keys.

`0106_combination_rule_status` follows only `0104`, adding an append-only status
table with initial Active baselines, per-key version uniqueness and
UPDATE/DELETE/TRUNCATE guards. It does not rewrite rate history.
`0107_combination_status_merge` retains the separate staged ancestry via `0105`.
Development declaration/readiness now target `0106`. Exact `0107` compatibility
checks status, combination, count-tariff and both inherited predecessor branches.
Account/Directory maintenance supports only reviewed exact successors, without
altering historical encryption inventories. Source policy classifications and
literal development hashes are coordinated, not permission to execute migrations
or activate unrelated staged features.

The source handoff includes the four new contracts and generated client/Zod
source. Only offline scoped OpenAPI export, direct Orval generation, constant
hoisting and generated-source formatting were used. The package codegen wrapper
was not used because it chains a prohibited typecheck. An initial offline export
stopped on mismatched declarations; it generated after declaration coordination.
Unrelated contract semantics were retained.

**Source review is not runtime verification.** No tests/builds/typechecks,
regression/release checks or validation wrappers, runtime/browser/preview probes,
service starts/restarts, live writes, migration execution or deployments were
performed by this task. UI, API and responsive/theme behavior remain operationally
unverified. The new database changes are prepared, not applied.

### Previous combination-only migration ancestry

`0104_combination_pricing` follows the declared `0102_category_count_tariffs`
branch, creates an empty append-only encrypted table, unique date/version
constraints and UPDATE/DELETE/TRUNCATE immutability guards. It seeds no data.
`0105_combination_staged_merge` joins that branch with the pre-existing staged
`0103` source ancestry without making staged low-stock/designation features part
of the development target. The predecessor declaration/readiness used `0104`, and
exact `0105` runtime compatibility retains **both** predecessor probe paths.
Account/Directory maintenance inherits only the explicitly supported independent
PR-key successor; existing historical encryption inventories are not rewritten.
Automatic migration classification remains the existing policy, not permission
to apply it during this source-only delivery.

The development metadata contains the prepared target and literal source hashes.
They were updated as source metadata only, **not** by running review, validation,
release or completion-check scripts. Production fresh-install catalogs, protected
review manifests and recovery attestations were not replaced or fabricated.

Prepared changes include backend schemas/models/services/routes, two additive
migration sources, readiness/maintenance compatibility, narrow authenticated
portal transport, the replacement workspace and scoped CSS, OpenAPI and generated
client/validator source, and this handoff. Offline OpenAPI export, direct Orval
generation/constant hoisting and source formatting only were performed.

**No tests, regressions, release checks, builds, typechecks, validation wrappers,
browser/manual/runtime probes, preview tools, service starts/restarts, live
migrations, database/business writes, deployments or live repricing were
performed.** Runtime behavior, database application and visual layouts are
unverified. Any future operational activation/verification is a separate action;
source delivery does not authorize it.
