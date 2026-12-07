# Testimonial consent and private PDFs — source handoff

## Doctor downloads and editing extension

This extension is also **source-only, unapplied and runtime-unverified**.
No tests, regressions, release checks, builds, typechecks, code generation,
verification/completion/release shell wrappers, migrations, deployments,
workflow starts/restarts, previews or real email sends were performed.
No live business data was used for verification.

### Prepared activation prerequisites

- The additive migration `0137_spotlight_revisions_downloads` follows the
  DDL-free `0136_allergy_consent_merge` join. Its staged Spotlight, consent and
  allergy-results ancestors need separately reviewed activation. Do not run an
  unrestricted upgrade or widen any existing operator/startup revision allowlist.
- New tables retain encrypted authored revisions and edit retry receipts, plus
  private source/revision/disclosure bindings to the existing download ledger.
  Original testimonial rows, original creation requests, disclosures, consent
  requests/decisions, historical photos and old ledger entries are not rewritten.
  An immutable epoch records when Doctor download recording was installed;
  there is no download/consent/content backfill.
- Existing directory keys must remain available for original content,
  disclosures, appended revisions and edit receipts. Include all additive tables
  and existing private image/report objects in coordinated backups; preserve
  every previously used decryption key. No new secret is required by this change.
- Private report storage, verified-image storage and the real clean malware
  scanner remain prerequisites. New media is attached through immutable revision
  references; it never overwrites original image bindings or bytes.
- The checked-in OpenAPI source and narrow handwritten Doctor transport are
  updated together. Generated clients/validators were **not regenerated**:
  the normal generation command chains a prohibited typecheck. Review scoped
  generation and all validation separately when execution is explicitly
  authorized. Deploy backend and frontend contracts together, after reviewed
  schema activation, not independently.
- Existing trusted consent URL, secure saved SMTP selection and dedicated
  consent-email configuration remain unchanged. Editing and downloading do not
  send, replay, enqueue or automatically request consent. Configuration was
  not inspected or changed here.

### Ownership, initiation and count policy

- The Doctor profile menu links to `/doctor/download-logs`. Its bounded API
  is `GET /api/v1/doctor/testimonials/download-logs`, with limit/offset,
  timezone-aware inclusive start/exclusive end, and format filters.
  Account ownership is derived server-side; there is no actor selector.
  Responses contain only event ID, time, generic document/module labels,
  format, provenance, pagination and recording epoch. They contain no
  Patient narratives, filenames, tokens, raw sessions or document bytes.
- Only explicit Spotlight PDF actions (both views and their design panels)
  and the Doctor's explicit allergy-report Download action add evidence.
  Opening cards, choosing designs, loading images, reading the inline report
  and previewing a PDF layout are not downloads. Browser-native actions outside
  the app's explicit controls are not asserted as recorded file saves.
  The MR report flow and protected global reporting admission are unchanged.
- Preparation finishes before initiation. Spotlight acceptance revalidates
  creator/current non-deleted Patient assignment, exact authored version,
  current immutable disclosure and approval state. Allergy acceptance rechecks
  original-participant access, safe report state and stored PDF integrity.
  Authorization and durable ledger/source binding commit before browser release.
- Provenance is `browser_reported`: this records an authorized browser-reported
  initiation, not server PDF rendering or proof of an operating-system save.
  Browser cancellation after acceptance still counts. Preparation failures,
  stale authorization and denied sources add no new initiation.
- Unacknowledged attempts keep their operation identity in memory and reconcile
  by actor plus operation, including after same-account session renewal.
  Identical retries count once; acknowledged actions clear that identity so a
  later intentional action counts again. Logout loses in-memory retry custody;
  inspect history before repeating an uncertain pre-logout action. No browser
  storage or fabricated historical totals are used.
- One grouped source-binding query supplies lifetime counts for each list page;
  detail responses use the same ledger. Counts are shared across Testimonials,
  Success Stories, designs and edits. Acknowledged initiations refresh mounted
  lists without replacing every card with a loading skeleton.

### Editing and consent rules

- Edit is available from every saved testimonial and approved Success Story.
  It loads a fresh scoped record into the existing authoring/validation flow,
  keeps the Patient fixed, and supports removing/replacing either photo.
  Historical category labels remain readable; changed categories must still be
  eligible. New photos must be owned, verified clean, same-Patient unused uploads.
- Legacy content is implicit version zero. Changes append a full encrypted
  version; original-row immutability is never relaxed. Expected version and
  disclosure checks explicitly reject stale edits. Separate immutable encrypted
  receipts bind the exact edit request and result; identical retries recover the
  same authored result even after later edits. Creation retries still compare
  and return original content, not the latest authored revision.
- No-op saves append no content revision, consent event, decision or download.
  They may retain an edit retry receipt. Comments and other undisclosed metadata
  may append authored history, but retain the existing disclosure and decision.
  Saved identity wording and historical photo ordering are preserved on edits
  so unrelated directory or serialization changes do not invalidate consent.
- Changed patient-reviewed text, included photos or design creates a new
  immutable disclosure and resets current consent to Not requested. Removing a
  selected design removes only the mutable projection. Neither operation deletes
  any historical disclosure, decision, image or request. Approved-only Success
  Stories membership disappears until a new explicit Patient approval.
- Previously issued links require the same current disclosure ID, latest request,
  eligibility and assignment; an old link cannot approve changed content.
  Consent review/send selection also binds the current authored version.
  Decision history identifies whether its original disclosure is current or
  historical, without rewriting the original decisions.
- Private previews reload the current saved authored content. PDFs use the
  current disclosure and watermark anything not currently approved. Design
  mutations, edit commands, consent sends and final PDF authorization reject
  stale versions/disclosures rather than silently applying them to newer text.
- Frozen drafts and retry identities remain mounted during session renewal.
  Ambiguous save/reconciliation absence never proves failure or unlocks a
  replacement automatically. Cancel, identical retry and explicit status checks
  remain user-controlled.

### Source-review limits and deferred execution

Source/diff inspection covered exact Doctor route admission, ownership-derived
queries, aggregate counts, retention triggers, legacy read/creation retry
compatibility, current-version list filters, revision image custody, stale link
checks, persist-before-handoff ordering, editor renewal/retry paths and
keyboard-native themed history controls. No executed evidence establishes
Python/SQL import validity, migration compatibility, generated-contract
consistency, browser layout/accessibility, concurrent behavior, private storage
availability, PDF handoff or SMTP connectivity. All runtime checks and activation
remain explicit prerequisites, not completed work.

## Activation status

This is prepared source, **not a verified or activated environment**. No regression
or release checks, tests, builds, typechecks, verification/completion shell
wrappers, code generation, migrations, deployments, workflow restarts or preview
startup were performed. No real Patient emails were sent and no live Patient or
testimonial records were changed for verification.

The review was limited to reading the changed source and focused diffs. It does
not establish runtime correctness, browser appearance, database compatibility or
SMTP connectivity.

## Prepared schema and configuration

- `0135_testimonial_consent` follows the existing
  `0134_spotlight_category_merge` head. It adds separate encrypted disclosure and
  request-batch envelopes, presentation pointers, one-Patient email-link groups,
  immutable included items, immutable per-item decisions and append-only events.
- It retains historical testimonial immutability and performs **no historical
  template or consent backfill**. On active consent persistence only, a record
  without a presentation is Not requested. Unactivated persistence is unavailable,
  never a recorded Not requested state.
- Evidence tables reject update/delete/truncate. Foreign keys and binding
  triggers retain the creating Doctor/Patient/disclosure relationship. Deferred
  projection guards require decision evidence for Approved/Declined status.
- The migration also adds the protected **Testimonial marketing consent** event
  and its eighth default email template to Super Admin Settings. Its only
  substitution values are `review_url` and `expiry_hours`. Existing authored
  templates are not rewritten. The library gains one slot for the added seed.
- Existing directory encryption key access and account/email-attempt encryption
  must be available. New ciphertext purposes do not modify frozen historical
  encryption inventories. Normal database backups must include the additive
  evidence tables, and their directory/account keys must remain recoverable.
- The operator must explicitly configure `TESTIMONIAL_CONSENT_URL` as the trusted
  HTTPS `/testimonial-consent` page on the chosen portal origin. The URL cannot
  contain credentials, a query or a fragment. It is never inferred from Host,
  the preview URL, password recovery or an environment SMTP server.
- Prepared Vite and nginx source adds no-store/no-referrer handling for that
  exact page. The nginx page policy blocks third-party content, permits local
  scripts/styles and private blob images, and retains existing ingress host
  admission. Other static hosting must apply equivalent headers and serve the
  route from an already approved portal origin. None of these serving changes
  were started or verified. Ordinary portal webfonts are loaded separately so
  the consent entry does not inherit a third-party font request.
- A readable **saved default Email SMTP** configuration with TLS or STARTTLS is
  required in Settings → Communication. Missing, unsupported or insecure saved
  defaults fail closed; there is no alternate-server or environment fallback.
- Private image storage and scanning retain their existing approved setup. PDF
  generation requires the bundled official logo and local Noto fonts. Unsupported
  glyphs fail explicitly rather than exporting ASCII replacements.
- New API contracts are prepared in `lib/api-spec/openapi.yaml`; current callers
  use narrow handwritten transports. Generated clients and unrelated validators
  were deliberately not regenerated under the source-only constraint.

Activation requires a separately authorized operator review of the **whole
staged ancestor graph**, schema compatibility and trusted-origin/static-page
serving before applying anything. This work does not expand approval to activate
other staged features, send historical requests, or run a blanket upgrade.

## Original-preview compatibility correction — 2026-12-07

After the source-only repair below was loaded, the original preview returned
`spotlight_consent_schema`. Read-only metadata on the development database
confirmed exactly `0135_allergy_results`, with all seven consent relations and
all four editing/download relations absent. This independent Allergy Results
successor does not install Spotlight persistence. The prior exact predecessor
allowlists omitted it in both consent and editing/download admission.

With explicit user approval, both admission paths now recognize this exact
reviewed revision when their optional inventory is wholly absent. Consent
absence additionally still requires the entire editing/download inventory
absent. Partial installations, unknown revisions and active-installation
column/constraint/trigger checks remain fail-closed. No consent approval,
editing/download availability or historical download count is inferred.
This is not authorization to apply the consent or editing migrations.

Both corrected capability functions were invoked against the actual development
database inside a read-only transaction: each returned `False` without the prior
schema exception. The managed API was then reloaded once using its existing
`EVEXIA_PREVIEW_ONLY=1` command. It is running on port 8080 with lifespan off;
the original routed version endpoint serves the new source identity. No
migrations, business-record writes, document/delivery workers, tests, builds,
typechecks or regression/release/completion wrappers were run. The existing
upload scanner remains supervised by the launcher. The signed-in Doctor
listing was not independently exercised; its current Retry action remains the
rendered-page confirmation boundary.

## Testimonial loading repair — historical source-only handoff

Source tracing found that listing serialization unconditionally queried
`spotlight_presentations` for each saved testimonial. The listing itself does not
read object storage; `spotlight_storage` wraps SQLAlchemy failures and is not
evidence of an image-storage outage. **The live schema and the original preview
failure have not been observed or confirmed during this repair.**

The source now distinguishes three cases before optional consent queries:

- Exactly `0134_spotlight_category_merge`, with **all seven** consent relations
  absent: normal testimonial listing/detail/create-response/recovery serialization
  retains the encrypted saved text, Patient facts and verified-image references.
  Responses explicitly carry `consentAvailable: false`, `consentStatus: null`,
  `templateId: null` and an availability explanation. These nulls describe an
  unavailable capability, not a historical template choice or Patient decision.
- Complete persistence: readable mapped columns, validated structural constraints
  and enabled evidence/binding triggers are required before existing presentation
  projections run. Actual saved templates and consent states retain their meaning.
- Partial tables, missing columns/guards/constraints, or absent consent tables at
  another revision: explicit failure. SQL/decryption errors are not caught and
  reinterpreted as unactivated persistence or empty records.

Cards/List/Table, existing filters, count queries, pagination and image access
predicates are retained. Unavailable controls explain the limitation; saved-content
viewing does not mount presentation/history effects. Success Stories returns an
explicit capability error and notice instead of reporting zero approved stories.
The optional design picker uses a bounded existing listing read to learn capability
even when there are no testimonials, never a deliberately failing consent request.
Core submission without a design remains possible. Unavailable selected designs
require an explicit user choice, not silent removal. Existing frozen request bodies,
uncertain-outcome handling and request matching are retained.

Presentation selection, consent review/request/history and token-bound operations
require persistence before their business mutations. Template-bearing core saves
are rejected before testimonial/image attachment changes on the compatible
predecessor. No activation, backfill or email replay was added.

Concurrent-work boundary: synchronization brought in the delivered Doctor
Downloads/Editing source. The repair preserves its revision-aware filters, fresh
detail reads, original creation receipts, edit retry receipts and grouped lifetime
counts. Its separately staged revision/download tables are now capability-checked
before base reads too: completely absent tables on source-known predecessors
yield original version zero, `editingAvailable: false` and **null**, not zero,
download counts. Partial/damaged persistence fails explicitly. Editing and
download actions are unavailable until their own persistence is active; active
branch behavior, immutable history and stale-version guards are retained.
Original and revision image references retain creator/Doctor/Patient, verified
and clean-image checks. The delivered Allergy Results source in this checkout
still declares `0134_spotlight_category_merge`; this repair does not change it,
duplicate either concurrent feature or activate any staged branch. A newly
advanced consent-absent schema boundary still requires explicit review rather
than a blanket revision fallback.

No regression/release checks, tests, builds, typechecks, code generation,
compatibility/completion/verification shell wrappers, preview tooling, workflow
starts/restarts, migrations, live record changes, uploads, emails or deployment
were performed. Review was source/diff only. This is a prepared repair, **not an
observed fix in the original preview**. Generated clients were not regenerated
because generation chains a prohibited typecheck; current callers use the updated
narrow handwritten validator. Consent/PDF activation still requires separately
authorized schema/operator review of the staged branch and its dependencies.

## Privacy and decision semantics

- Every protected read/write requires the creating Doctor and current assignment
  to the non-deleted Patient. Success Stories is approved-only and private to
  that Doctor; it is not an all-Doctor or public gallery.
- Template selection is separate presentation metadata, not an edit of immutable
  testimonial facts. An explicit selection snapshots the saved Doctor/Patient
  names, testimonial text, selected layout version, consent wording/version and
  included private-photo IDs/checksums. Text-only designs disclose no photos.
- Changing a disclosure starts Not requested again. There is no inferred
  historical choice, approval inheritance from another disclosure, or
  Doctor-controlled approval field.
- A request contains at most 25 explicit records. The server rechecks each
  selection and groups eligible records by the authoritative saved Patient.
  Missing/invalid Patient email, minors without verified guardian authority,
  changed disclosures and lost assignment return per-record reasons.
- All groups/items/attempts persist before the first SMTP handoff. The same
  request identity and ordered selection return existing outcomes, never resend.
  A changed retry conflicts. Unknown or interrupted handoffs are not retried
  automatically; SMTP acceptance is **not** confirmed inbox delivery.
- The 256-bit random token is purpose-bound, hash-only at rest, and expires after
  24 hours. It travels in an email fragment, then only in bounded POST bodies;
  it is not a query/path parameter or a portal session. The Patient page removes
  the fragment, uses memory only and avoids account lookup and third-party
  resources.
- Token reads are no-store/no-referrer and do not decide or send mail. Media
  reads are limited to the request's immutable disclosed photographs and
  checksum-checked private files, with scope revalidation after storage I/O.
- Decisions are explicit POSTs. The selected subset is validated atomically;
  each included item is answered once. Identical retries retain the original
  timestamp; conflicting/consumed/stale/expired/superseded choices cannot replace
  history. Remaining undecided items may be answered separately while the
  request remains valid. Configuration changes do not replay requests.
- Evidence describes an **emailed-link response**, not verified legal identity.
  A forwarded link can be used by its holder; the email warns not to forward it.
- Approved PDFs use the same immutable disclosure identity. Other output is
  visibly a private preview, not approved marketing. Downloads are explicit,
  generated on the Doctor's device, not uploaded/published or emailed as an
  attachment. Internal comments and unrelated contacts/clinical fields are
  excluded.

## Source review covered

Reviewed the additive migration graph and immutable-evidence bindings; Doctor
route admission and creator/current-assignment predicates; same-Patient grouping;
saved-email/minor restrictions; persist-before-send and unknown-outcome paths;
protected Super Admin template registration, literal voluntary notice and safe
link rendering; token admission/media restrictions and no-decision reads;
decision transaction/replay handling; and filtered approved-only counts/pages.
Frontend source review covers shared template identity, populated previews,
private PDF preparation, bounded selection, explicit decisions, timestamp
presentation, route isolation and in-memory cleanup. These are source findings
only, not results from an executed application.
