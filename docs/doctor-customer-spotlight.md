# Doctor Customer Spotlight

## Original-preview Doctor access repair — 2026-12-06

The affected original preview's running API returned HTTP 403 for both
testimonial listing and Allergen Category choices. The central Doctor access
allowlist omitted the existing Spotlight operations, so these requests were
rejected before the feature's patient-ownership checks. The browser's generic
assignment warning did not establish an actual mapping problem.

After explicit user approval, Doctor admission was extended only to these
already-registered operations under `/api/v1/doctor/testimonials`:

- `GET` and `POST` on the collection.
- `GET /patients` and `GET /categories`.
- `GET /requests/{request_id}` and `GET /{testimonial_id}`.
- `POST /patients/{patient_id}/images`.
- `GET /{testimonial_id}/images/{image_id}`.

Dynamic identities must have the exact hyphenated hexadecimal UUID shape.
Matching is method-specific and full-path, not a prefix-wide grant. Other
methods, sibling paths, Admin directories and MR-only scheduling confirmation
remain outside the grant. Endpoint Doctor-only authorization and all fresh
identity, creating-Doctor/current-Patient, revision, image, scanner and private
storage checks were left unchanged. No mapping or business record was edited.

The existing original-preview API was reloaded once using its declared
`EVEXIA_PREVIEW_ONLY=1` command: no schema synchronization or lifespan workers.
The routed version endpoint returned HTTP 200 with schema
`0134_spotlight_category_merge` and the newly loaded source identity.
Unauthenticated testimonial and category requests still returned HTTP 401.
The API is running; regression/release workflows remained stopped.

Verification was limited to source/diff inspection, the running service's
sanitized request logs and bounded HTTP observations. No Doctor login or
impersonation, testimonial submission, image upload, migration, test suite,
regression/release check, build, typecheck or document generation was performed.
The signed-in Doctor screen and authoring flow are not independently verified.
Use the existing Testimonials and category-menu Retry controls without
changing assignments or reloading an unsaved form.

## Historical source-only activation status

Source/schema preparation only. Focused source and diff review was performed.
No tests, regression/release checks, typechecks, builds, code generation,
database queries, migration commands, previews, workflow starts/restarts,
background-service activation or deployment were run for this change.
There is **no runtime, browser, scanner, storage or migration verification**.

`0133_doctor_spotlight` is prepared after the current source predecessor,
`0132_stellergo_library`, and is explicitly `operator_only`. The application
schema requirement, development contract, production activation authority and
existing migration execution targets were not advanced. This migration was
**not applied**. Do not treat a generic upgrade-to-head command as approval:
the predecessor chain includes other staged, operator-only work.

The development source-review manifest has intentionally not been regenerated:
its policy/environment/revision fingerprints must be refreshed and reviewed
under separately authorized activation work. Do not run a startup wrapper just
to inspect this feature; existing startup can reconcile schemas automatically.
The OpenAPI source was extended narrowly; generated packages were left unchanged.
The new UI uses the dedicated handwritten Doctor transport, not generated hooks.

## Scope and data boundaries

- Doctor navigation has Testimonials and an empty Success Stories destination.
  Settings previews, scheduling and Patient Master retain their separate purposes.
- Saved testimonial access requires **both** the creating account/Doctor and
  current assignment to its non-deleted Patient. It does not transfer on mapping.
  The same server-derived predicate scopes listing/counts, detail, request
  reconciliation, image reservation, publication, attachment and image reads.
- Reference searches return only Patient identity/code/registration evidence and
  Allergen Category identity/name. Patient search examines at most 500 scoped
  candidates per explicit cursor request; category reads return at most 25.
  The browser retains at most 100 selector choices and never auto-scans.
- Dosage is the existing PD, DD, B1–B8 order-entry enumeration, never a therapy
  catalogue or recommendation. No previous-order or dosage-progression API is used.
- Duration is calculated live as Kolkata calendar days from the Patient's saved
  creation timestamp. Missing, naive or future server evidence is unavailable.
  No duration is persisted and testimonial dates do not change registration facts.
- Text, comments, the canonical retry payload and saved category label use the
  existing validated directory keyring in a separate versioned Spotlight AAD
  namespace. Existing historical staging/retirement inventories are untouched.
  The relational owner/reference/filter/date/rating/outcome metadata remains
  queryable in the protected database.
- No public route, management permission, MR access, edit/delete operation,
  export, notification or Success Story publishing path was introduced.

## Private images

Images use the configured existing private local/S3 storage adapter; this change
does not provision or move anything into a public bucket or App Storage.
The separate `spotlight/<doctor UUID>/images/<image UUID>.<extension>` namespace
is not accepted by generic Patient/order download grants.

JPEG, PNG and WebP have a maximum of 5 MiB, or the lower configured service limit.
Both ASGI request counting and the image parser enforce the boundary. The existing
isolated media parser and real malware scanner validate content; only a clean
scan can produce verified metadata. Storage metadata must match the verified
size, checksum and media type. An unavailable scanner/storage provider is an
explicit failure, not an attachment.

A committed reservation records the owner/Patient/private key before storage I/O.
Interrupted or rejected/quarantined reservations are never attachable or readable.
A storage write followed by failed publication may leave a private object tracked
by its incomplete reservation; it is not automatically published or deleted.
Unattached image UUIDs have **no read endpoint**. Readable images require an
immutable saved testimonial association, current scope, clean scan and verified
checksum/size, with authorization repeated after storage I/O.

No background cleanup service was activated. Retained incomplete-upload custody
requires an explicitly reviewed retention/cleanup policy, not a broad file sweep.

## Save recovery and mounted drafts

Create requests have a creator-bound immutable request UUID and canonical payload.
PostgreSQL transaction locks serialize original requests, identical retries and
status reads; the database also uniquely constrains creator/request identity.
Identical retries return the existing saved record; changed payloads conflict.
Reconciliation returning `absent` is deliberately **nonterminal**: an earlier
request may still arrive. Only the unchanged request may be retried.

Once a save is uncertain the form remains frozen through subsequent session,
assignment, validation or network failures. It offers explicit status lookup and
identical retry, never a replacement request or automatic replay. Confirmed
initial rejection permits correcting the preserved draft.

Drafts, image files and object URLs live only in mounted memory. Navigation uses
the existing platform confirmation guard; tab close/reload uses the browser's
native leave warning. In-flight submissions cannot be discarded through in-app
navigation. Transient renewal keeps the mounted form; logout/identity change
unmounts it and revokes object URLs. No sensitive browser persistence was added.

## Outstanding before activation

1. Authorize and review the intended migration path, including all staged
   ancestors, without silently expanding activation approval.
2. Refresh the source-review metadata and, if desired, regenerate the client
   contracts only when execution of those tools is authorized.
3. Apply the approved schema in an appropriate non-production environment.
4. Verify real authentication, current-assignment changes, concurrent/lost-response
   retries, media parsing/scanning, storage interruption, private image reads and
   responsive/keyboard/light/dark behavior. None were executed here.
5. Retain all historical directory decryption keys. Existing key-rotation tooling
   rejects later unreviewed schema revisions; do not broaden its compatibility
   allowlist or remove old keys until a separately reviewed new-head inventory
   includes Spotlight payloads and all other staged encrypted feature tables.
