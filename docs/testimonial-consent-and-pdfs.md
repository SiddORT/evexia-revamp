# Testimonial consent and private PDFs — source handoff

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
  template or consent backfill**. Historical records start Not requested.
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
