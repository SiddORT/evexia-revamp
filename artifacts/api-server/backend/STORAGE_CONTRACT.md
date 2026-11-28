# Communication configuration storage

## Doctor invitation identity — prepared source only

### Confirmed deleted Staff email release — prepared, not applied

`0120_doctor_email_release` follows the patient-mapping main path;
`0121_doctor_release_merge` is its optional DDL-free staged join. Both are
classified `operator_only`. The development contract/source schema pin names
`0120`, but the operational review manifest has **not** been refreshed.
No schema synchronization, migration or email delivery was performed.

`doctor_staff_email_releases` is append-only, protected ownership provenance.
It retains the account lookup digest, former Staff/User IDs, saved Doctor/new
User IDs, confirming Super Admin ID and timestamp. `evidence_ciphertext` uses
the validated directory/account keyring with the separate AAD
`evexia:doctor-email-release:v1:{release UUID}:evidence`. Its authenticated JSON
contains the exact former encrypted reservation/owner/field, original User email
and account-label evidence, original Staff contact envelope/index/deletion/version,
email-alias evidence and administrator reason. The short-lived confirmation uses
the distinct `:confirmation` AAD bound to the saved Doctor UUID, actor/session,
Doctor/version, former Staff/User/version and exact reviewed ownership snapshot.
It stays in request bodies and component memory, never URLs or ordinary logs.

Only that exact archived release exempts the retained Staff email from Doctor
resend conflict scans. Other historical aliases, employee codes, active or merely
inactive Staff, protected or mixed identities and ambiguous ownership remain
blocked. The original Staff profile, account ID/username, employee-code
reservation/alias, assignments, role and activity records are retained. The
former User is permanently disabled, its approved current email cleared, email
alias removed and token/identity versions incremented; sessions are revoked.
The reservation is re-encrypted for a separate Doctor-only User in the same
transaction as the Doctor link, immutable archive and normal pending email attempt.
Failed preconditions roll back all preparation; committed SMTP failures never
reverse ownership. Consent is never inferred from reopening, retrying or closing.

Database guards prevent history deletion/rewriting, former-account activation,
Staff restoration and released-email alias reclamation. Deferred integrity
requires complete new Doctor ownership before commit. Release evidence is
authenticated/counted by final-schema directory maintenance, never rewritten
through mutable or historical inventories. Retain old directory/account and
Staff decryption keys for the immutable original envelopes. Historical staging
and retirement inventories are unchanged. No general identifier recycling or
live Doctor business access is authorized.

The request/response source contracts and scoped Doctor clients were aligned
manually, without executing export/codegen, checks or application imports.
See `docs/doctor-invitations-and-sessions.md` for the source-only handoff and
separately authorized activation requirements.

`0118_doctor_invitations` adds a one-to-one `doctor_accounts` ownership link to
the existing encrypted User store, permits the Doctor-only system role and
seeds one protected Doctor invitation template without provisioning any accounts.
Only protected Super Admin's explicit saved-record invitation may create a link.
Namespace conflicts, including unresolved Staff aliases, are rejected without
identity adoption. No Doctor directory assignment, number, verification or
business history is changed. Existing encrypted account/email-attempt fields
and AAD/index domains are reused; historical encryption inventories are unchanged.

Doctor email/status/deletion updates permanently invalidate affected links and
sessions through version increments and recorded `identity_change` revocations.
Email rewrites additionally require setup; ordinary unchanged-email edits retain
the envelope. Authentication checks the actual linked active Doctor and current
recipient on issuance/refresh/use. Doctors have no business permissions: common
bearer authorization permits only self identity/current-session reads and
bounded session-bound Doctor-portal page reports. Logout uses existing server
sessions/cookies. Global logs remain protected Super Admin-only and retain
Doctor history after inactivation/deletion.

The former Doctor preview modules are unavailable behind the identity-only
authenticated shell; there is no access to patient/order/clinical/financial
records. This supersedes older blanket statements that Doctor login does not
exist, not the separate business authorization boundaries. `0119` is only the
optional staged-ancestry join. Neither migration was applied. No runtime checks,
services, emails or activation were run. See
`docs/doctor-invitations-and-sessions.md` for configuration, source-only evidence
and required separately authorized operational verification.

## Language catalogue

Language Master is protected singleton-only and outside assignable Staff
permissions. Its sole business value is a 200-character trimmed Unicode name,
stored as a non-personal catalogue label like Zone. Server actor/time/version and
soft-deletion evidence are retained. Name snapshots in append-only
`language_changes` and metadata-only success audits commit atomically with every
mutation. PostgreSQL live-name uniqueness and expected-version checks arbitrate
concurrency; deleted history remains protected/readable. No patient values,
local datasets or credentials are copied. See `docs/language-master.md`.

## Live inventory successor (activation pending)

`0046_live_inventory` is an automatic successor to accepted `0045_pr_batch_numbers`. Accepted server
receipt quantities post atomically into receipt/PO-line-specific lots and exact
nonnegative location balances; movements are immediate append-only paired
postings. Stock never comes from browser/demo data or catalogue locations.
Protected singleton authorization is repeated inside transactions. Inventory
descriptive payloads, immutable movement history and retry results use independent
PR keys with forward `inventory:*` AAD purposes. Operational UUIDs, exact
quantities, posting correlations and timestamps remain plaintext for integrity.
Retain old PR keys for these new surfaces; historical encryption inventories
remain unchanged. Quantity/coverage, forward rotation scope, initialization
procedure, observed blockers and separate activation gates are in
[`docs/live-inventory.md`](../../../docs/live-inventory.md). Source changes and
focused disposable CRUD are not managed activation approval.

`communication_configurations` encrypts **all** user-entered values in authenticated
payload/credential ciphertexts, bound to record/channel/type/purpose with versioned
independent operator keys. Only structural UUIDs, channel/type, default/version,
actor UUIDs and timestamps remain plaintext. Credentials never appear in reads or
audits. `communication_channels` has three lock/version rows. A partial unique
index and serialized versioned transactions maintain one default per nonempty
channel. Migration `0039_communication` is operator-only; no legacy local data is
read or migrated. See [the operating guide](../../../docs/communication-configuration.md).
Recovery SMTP and provider delivery do not consume these records.

# Private storage feature contract

Private PDF preparation and local grant redemption require durable metadata-only
download-log acceptance before stream release. S3 PDF capability issuance is
logged as issuance, not delivery. Logging failure closes the prepared spool and
releases the transfer lease without sending a file. Accepted preparation remains
history if a later stream/handoff fails. See `docs/download-logs.md` for privacy,
retry keys, rollout and release coverage.

This contract supersedes organizational authorization for the new foundation.
Historical organization/membership rows and scope correlations are removed at
`0031_remove_organizations` only after approved inventory/recovery gates.
Unmapped accounts remain unmapped, and retired credentials stay rejected through
credential-bound audit evidence. No membership is converted to a privilege.
See `docs/organization-retirement.md` for external recovery and rollout limits.
No tenant identifiers, folder scope, or portal/demo import is introduced.

## Identity and permissions

Login uses the existing User, Argon2id, fixed-algorithm JWT and rotating hashed
refresh-session foundation. Explicitly provisioned `super_admin`/`mr` identities
and opt-in active StaffProfile-linked workspace identities may authenticate.
Staff have no system role; custom role labels are never identities and staff
cannot access private files or domain administration. Legacy/unmapped users and old credentials
are denied. Mapping or privilege/activation changes bump the identity version
and revoke refresh sessions. Public registration remains unavailable regardless
of its old setting. Bootstrap/mapping is an audited operator command with hidden
password input; there is no default elevated account.

| Action | Super Admin | Active MR |
|---|---|---|
| Provision/map login and MR; create patient; assign patient | yes | no |
| Staff list/detail/create/edit/status/access/soft-delete (`staff.manage`) | protected singleton only | no |
| Zone list/detail/create/edit/status/soft-delete/import/export | all; opt-in staff limited to five explicit Zone grants | no |
| Courier Partner list/detail/create/edit/status/soft-delete/import/export (`admin.access`) | protected singleton only | no |
| Storage Location list/detail/create/edit/status/soft-delete/import/export (`admin.access`) | protected singleton only | no |
| Designation list/detail/create/edit/status/soft-delete/import/export/sample (`admin.access`) | protected singleton only; Zone staff grants do not apply | no |
| Vendor list/detail/create/edit/status/soft-delete/import/export/sample (`admin.access`) | protected singleton only; not assignable in the eight-master staff catalogue | no |
| Sales Target list/detail/choices/create/edit/status/soft-delete/import/export/sample (`admin.access`) | protected singleton only; not assignable in the eight-master staff catalogue; shared MR/zone/headquarter references and server-owned target audits | no |
| Headquarter list/detail/create/edit/status/soft-delete/import/export/sample (`admin.access`) | protected singleton only; Zone staff grants and business labels do not apply | no |
| Product Category list/detail/create/edit/status/soft-delete/import/export/sample (`admin.access`) | protected singleton only; no Zone/custom-role elevation | no |
| Allergen catalogue CRUD/status/soft-delete/import/export/sample/reference choices (`admin.access`) | protected singleton only; outside staff master permission domains | no |
| Opening Balance CRUD/soft-delete/import/export/sample/minimal Doctor references (`admin.access`) | protected singleton only; outside the eight-master staff catalogue | no |
| MR business directory list/detail/edit/status/contact/soft-delete/reference/PIN/export/sample (`admin.access`) | protected singleton only | no |
| MR account create/import/reset/generate username (`admin.access` AND `domain.provision`) | protected singleton only | no |
| Upload, metadata, verified download, download grant | system-wide | own MR or currently assigned active patient |
| Delete, replace, retry verification/cleanup | yes | no |

Permission-to-role mapping is separate from object ownership. A patient has
at most one assigned MR. An MR profile belongs to one login. Reassignment
changes database authorization, never keys. Authorization is repeated after
slow I/O and on every local grant redemption. Denials must occur before adapter
calls. MR/profile deactivation and user version checks also apply.

Staff uses the same User credential store but is intentionally unmapped and
ineligible for login. Only explicitly linked staff or directory-backed MR Users can omit email;
staff email exists only as AES-GCM ciphertext in the profile, with a unique
HMAC-SHA256 blind index. Name/phone ciphertext uses randomized nonces and
record/field/version binding. Business roles/designations never affect
authorization. Directory status does not enable login.
All staff mutations are atomic and stale-version checked; passwords are
generated server-side, Argon2id-hashed and returned once on create only.
No hard-delete, import, invitation, password reset or rotation API
exists. Legacy browser-local staff storage is untouched/unused; Designation
Master offers bounded active server UUID choices. Required Staff designation
references restrict hard deletion and expose derived names; unchanged inactive/
deleted references are retainable metadata, never authorization. Staff soft deletion
retains ciphertext/User/role links and status with server-owned time/actor, version
checks and atomic session revocation. Tombstones are excluded from normal Staff
operations and authentication, but kept in role-reference checks, history and key
inventory. Migration `0028` verifies every historical label before removing text.
See `docs/staff-security.md` for key retention and coordinated backup/recovery.

MR Master is a one-to-one business extension of MRProfile, not an automatic
promotion of identity-only profiles. Enrollment atomically creates fresh User,
MRProfile and directory rows. Patient/file history and browser-local MR consumers
remain separate. Status/deletion coordinate identity versions and session revocation;
all previous account identifiers remain reserved, including tombstones. Labels,
Zone grants and arbitrary account links confer no MR identity.
See `docs/mr-master.md` for rollout, resources, transfers and one-time secrets.

MR designation is required UUID catalogue metadata with hard-delete RESTRICT,
not authorization or identity mapping. Read-only names include catalogue
tombstones. New assignments require active live records; unchanged inactive
assignments are retained and deleted ones require replacement. Forward
`0027_mr_designation_identity` checks all historical labels with catalogue
normalization and refuses unmatched/ambiguous mappings atomically; managed rollout
needs separate approval. Renames prevent reconstructing original text, so
populated downgrade is refused. Staff follows its own reviewed `0028` mapping and
allows unchanged deleted designation references to remain retainable.

Zone Master uses server-owned UTC audit times and User actor references, immutable
creation metadata, mandatory expected versions and non-deleted lower-name
uniqueness including inactive rows. Deletion retains a database tombstone and
deleter metadata; no normal lookup/export exposes deleted rows. CSV/XLSX imports
are explicit, bounded review/confirm, create-only and transactional. Imported
audit strings are ignored. Legacy local-zone demo relationships remain untouched.
See `docs/zone-master.md` for exact schemas, limits and failure recovery.

Courier Partner Master is separate shared persistence with server-owned UTC audit
times, User actor references, mandatory expected versions and partial normalized
name uniqueness including inactive rows. Soft deletion preserves the row and
deleter while excluding it from ordinary reads/exports. Imports are explicit,
identity-bound review/confirm, bounded, create-only and transactional; incoming
audit attribution is ignored. Local courier records remain untouched and unused.
See `docs/courier-partner-master.md` for transfer limits and operations.

Storage Location Master is a distinct shared name/address/status resource, not
private uploaded-file storage or a Zone. It uses server-owned UTC times, User
actor references, required expected versions, non-deleted normalized-name
uniqueness and retained soft-deletion evidence. CSV/XLSX imports are explicit,
identity/session-bound, create-only and atomic; imported audit values are ignored.
The legacy browser-local allergen dataset and PO/PR keep separate local location records and IDs.
See `docs/storage-location-master.md` for exact schemas, limits and recovery.

Designation Master uses separate shared name/short-name/status persistence,
server-owned User/UTC audit details, expected versions and normalized live-name
uniqueness including inactive rows. Tombstones preserve deletion attribution.
The protected singleton alone can use CRUD, identity/session-bound atomic CSV/XLSX
imports, samples and full-filter exports. Transfers require durable download
acceptance. No local data or staff labels are migrated; see
`docs/designation-master.md` for exact three/seven-column current and
ten/fourteen-column legacy import schemas and bounds. Retired level and six
allowance/tax values are absent from live contracts. Forward
`0026_designation_target` permanently discards them; backup and coordinated
operator-approved rollout are required, and downgrade cannot restore them.

Sales Target `annual_target` is PostgreSQL stored generated exact NUMERIC
`q1 + q2 + q3 + q4`, read-only and exposed through unchanged `annualTotal`
decimal strings. Quarter constraints remain unchanged; the annual maximum is
3999999999999.96. No independent annual input or transfer column is introduced.

## File API and validation

Product Category Master uses exact decimal-string rate transport. Forward
`0042_rate_hundredths` normalizes current Category prices and Allergen selling
prices/GST half-up to hundredths, using unconstrained NUMERIC plus explicit
two-place/range CHECKs. Rate source strings retain their six-place input limit;
canonical rates have exactly two fractional digits. Thresholds stay six-place,
quantities/paise amounts are unchanged, and original percentage bounds are checked
before rounding. Historical procurement/audit snapshots are never normalized.
Operator-only activation, backups, preflight and concurrency/version handling are
documented in `docs/rate-rounding-rollout.md`. Product Category retains
server-owned User/UTC audit evidence, live-name uniqueness, expected versions,
retained soft deletion and bounded identity/session-bound atomic CSV/XLSX imports.
Price bounds/search/status share predicates with full-filter exports. Allergen and
procurement keep untouched separate local category IDs. Transfers require durable
download acceptance. See `docs/product-category-master.md`.

Headquarter Master is a separate name/code/status catalogue with live-name
uniqueness, User/UTC audit metadata, expected versions and retained deletion
evidence. Code defaults abbreviate the HQ name, never geographic lookup;
manual overrides and saved edit codes persist. Identity/session-bound
create-only atomic CSV/XLSX transfers ignore incoming audit attribution and
require durable download acceptance. Legacy local records/drafts are untouched
and unused. See `docs/headquarter-master.md` for deterministic Unicode generation,
transfer schemas, resource bounds and approved-operator-only rollout.

Only `profile` and `documents`; only JPEG (`jpg`/`jpeg`), PNG, and PDF.
Profile permits images only. Uploads use a raw streamed request body, explicit
owner UUID/category and bounded safe original filename query fields; no multipart,
archives, arbitrary keys/paths, remote imports, direct upload grants or bulk API.
Unknown fields are rejected. All identifiers are UUIDs.

Generated immutable keys: `patients/{uuid}/{category}/{file_uuid}.{extension}`
or `mrs/{uuid}/{category}/{file_uuid}.{extension}`. Original names are display
metadata only and never a path. Metadata responses omit keys, paths and provider
details. Downloads are attachment-only, no-store, nosniff, with a fixed safe name.
Actual bytes and checksum are authoritative; Content-Length alone is not trusted.
Signatures, claimed MIME, extension, bounded parsing and independent trusted
malware scanning must all pass. Missing, timeout or error scanner results do not
make content readable. Test clean scanners are dependency injections, not settings.

Endpoints are under `/api/v1`: `/domain` for minimal privileged provisioning
and assignments, `/files` upload, `/files/{id}` metadata/delete,
`/files/{id}/replacement`, `/files/{id}/download`, `/files/{id}/download-url`,
`/files/grants/{token}` redemption, and protected retry/reconciliation commands.
FastAPI schemas are authoritative; exported shared contract/client code is derived.

## Lifecycle and concurrency

`uploading -> quarantined -> verified` only after complete object write, format
verification, clean malware result, and final identity/ownership/version checks.
Invalid content becomes `rejected`; unavailable scanning remains `quarantined`.
`pending_delete` is inaccessible before object deletion; deletion is idempotent.
Storage failures return explicit errors and retain recoverable rows.
`deleted` is a tombstone. Metadata never claims unreadable data is verified.

Replacement creates a new immutable file; old verified content remains until
the replacement verifies. The new file is published and the old row marked
pending_delete in one short transaction, with explicit cleanup afterward.
Failed scanning never removes the original. Concurrent replacements use version
checks; interrupted uploads and pending deletes have privileged reconciliation.

Transactions are short, with lock order identity -> owner -> file(s). Patient
assignment uses the same owner lock as publication. No row locks are held during
storage/parser/scanner I/O. Per-file advisory operation locks prevent concurrent
recovery from racing active object writes; bounded operation slots and persisted
rate limits prevent resource abuse. Slow download streams keep bounded slots
until closed, but hold no row transaction locks.

Patient Master is a one-to-one directory extension of the existing Patient UUID,
not a competing file-owner system. Doctor assignment is authoritative for the
directory Patient's assigned MR. Patient edits, status and single/bulk Doctor
MR shifts synchronize owner/version atomically under the shared graph and ordered
User/MRProfile/Patient locks; no object keys move. Deactivation mirrors the owner
active state. Domain reassignment rejects directory Patients so it cannot
desynchronize them; identity-only owners retain original behavior. Empty
`0020_patient_directory` never promotes existing Patient/file history.
See [Patient Master operations](../../../docs/patient-master.md).

Doctor/Patient directory deletion is metadata-only, not an owner/file lifecycle
event. Nullable UTC deletion time and User attribution retain the original rows.
Patient deletion increments the shared owner version for directory concurrency
without changing assigned MR, owner active state, directory status, files or
object keys. Later Doctor assignment shifts skip deleted Patient extensions.
Deleted Doctors remain readable only as historical references; unchanged saved
references may be retained, but new assignments/imports must reject them.
Global registration/code/duplicate uniqueness remains reserved. Ordinary
directory queries/exports/actions and pickers exclude tombstones. Staff delete
grants authorize only these directory operations, never private-file deletion.
See the coordinated `0028_directory_soft_delete` rollout in the backend README.

## Grants and failure boundaries

### PR batch numbering

Shared PR batch defaults and actual reservations use the operator-only additive
`0045_pr_batch_numbers` successor. Protected Super Admin access is revalidated
for reads, versioned settings writes and bounded actor/request-bound allocations.
Source PO-line membership and catalogue product scope are derived on the server;
counter locks and encrypted retry persistence share one transaction. No browser
counter, global uniqueness rule on supplier batches, PR document renumbering,
stock posting, local import or managed activation is introduced.

Saved settings and complete allocation requests/results use independent PR
ciphertext with distinct AAD purposes. Plaintext is limited to singleton/version,
request/actor identity and operational scope/next-unused counters. Retain old PR
keys for these new payloads and active draft policy tokens as well as existing
receipt/history/retry data; do not modify historical encryption inventories.
See `docs/pr-batch-number-settings.md` for the forward inventory, suffix format,
gap semantics, source-only review limits and exact operator handoff.

Email template source is stored separately in `email_templates` (revision
`0043_email_templates`), not inside encrypted Communication transport rows or
browser storage. Source fields are bounded (name 100, description 500, subject
200, HTML 100,000, text 20,000 characters); the library is capped at 101.
Case-insensitive names and event assignments are database-unique. Super Admin
management repeats live identity authorization, serializes mutations, requires
optimistic versions and commits metadata-only audit/provenance with the write.
The migration seed has no invented human creator; administrator writes use the
verified user. Creation identities make explicit lost-response retries safe.

The immutable recovery identity is assigned to `password_recovery` and a separate
required invitation identity is assigned to `account_invitation`; database
constraints/triggers and APIs protect its event/identity from removal, reassignment
or truncation while allowing direct content edits. Recovery snapshots and validates
the stored content, substitutes only literal event variables, and releases the
read transaction before sending multipart text/HTML with a fixed owned inline
MIME logo through approved environment-configured TLS SMTP. It never persists
rendered URLs or tokens, consults Communication defaults, or falls
back to hardcoded email content. See `docs/email-templates.md` for delivery HTML
validation versus inert preview and the separate migration/activation boundary.

`email_attempts` stores encrypted historical recipients using the existing
directory key custody but mail-specific row/field AAD and equality-index domains.
Clear operational metadata is limited to purpose/portal, account/actor/template
references, template version, times, status and a fixed failure category.
Authorized Super Admin display decrypts the recipient; exact keyed search leaks
only equality, not substring indexes. Do not remove historical directory keys:
existing directory/account rotation inventories do not rewrite mail snapshots.
No rendered bodies, secrets, token hashes/URLs or raw SMTP exceptions are stored.
`users.password_setup_required` is non-secret onboarding state; successful
invitation/recovery setup clears it atomically with version/session revocation.
SMTP acceptance is not inbox delivery, uncertain sends are not retried, and no
delivery/open/click analytics are fabricated. See `docs/email-invitations.md`.

Local grants contain no path/key, have bounded expiry and identity/version
binding, and are reauthorized against live database state on redemption.
S3 presigning uses the identical authorization/state gate and bounded expiry.
S3 URLs remain bearer capabilities until expiry: reassignment/deletion cannot
guarantee immediate revocation. Do not log credentials or signed URLs.

Object and PostgreSQL transactions are independent. Operators must reconcile
interrupted writes, scanner outages and pending cleanup before retention expiry.
Adapter checksums are SHA-256, never inferred from S3 ETag. Local storage is
private, explicitly configured and not statically mounted. Selecting a provider
never silently falls back to another backend.

## Abuse cases and verification

Super Admin session/audit reporting is read-only and permission-gated by
`admin.access`, not by requested user IDs or browser role labels. Counts describe
persisted backend accounts and distinct currently valid session owners, not
browser-local records or online presence. Histories preserve missing/unattributed
actors with outer joins and expose only bounded safe projections, never refresh
credential history or arbitrary metadata. UTC timestamp ranges are half-open;
the UI's inclusive end day maps to the following midnight. Reporting queries
must not change lifecycle state or infer unrecorded activity. Existing owner-only
session APIs retain their scope.

Cover invalid/expired/wrong issuer/audience/algorithm/version tokens, unmapped
legacy accounts, function-level privilege escalation, guessed file IDs,
reassignment during slow I/O, stale replacement versions, actual-byte overflow,
unsafe filenames, type mismatch, parser/decompression bombs, scanner outage,
symlink/traversal races, adapter/commit failures, interrupted cleanup, denied
adapter-call assertions, grant expiry and response/log secrecy. PostgreSQL tests
use isolated schemas, and concurrency tests independent committed connections.

# Protected Invoice Details addition

Invoice Details and append-only revisions are protected Super Admin-only,
encrypted shared Settings content. They do not issue invoices or enforce legal
or financial policy. QR images are bounded normalized PNG/JPEG pixels encrypted
in the configured private local/S3-compatible adapter, with durable request
reservations before publication, version-linked retained evidence and explicit
serialized reconciliation. The database stores no QR bytes. The dedicated
`invoice-settings/.../documents/....enc` namespace does not widen existing
patient/MR/order file keys or grant access through general file endpoints.
No public URL, presigned QR link or actual QR enters an invoice sample.
Pending staging cleanup cannot remove committed historical evidence.
See `docs/invoice-details-and-templates.md` for storage, retention, encryption
and source-only delivery limits. Forward schema is prepared, not executed.

# Stock-enabled product extension

The Product Master successor extends the authoritative inventory lot identity.
Recipes, revision histories, assembly provenance and actor-bound retry results
are encrypted with the existing independent PR keyring under new forward
`inventory:*` purposes. Operational relationships/quantities remain available
for integrity and ledger locking; a live-name HMAC discloses scoped equality.
Historical crypto stage/retirement inventories are unchanged. See
`docs/stock-enabled-products.md` for the forward rotation inventory, exact
quantity/pricing contract, immutable snapshots and post-merge activation
evidence boundary. Do not retire old keys or mutate immutable history as an
incidental migration.
