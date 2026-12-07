# Doctor testimonial actions — source-only handoff

## Confirmed evidence and limits

Read-only development catalog inspection on 2026-12-07 found:

- `alembic_version`: `0136_allergy_consent_merge`.
- `doctor_directory` exists in `public`; `website_ciphertext` and
  `ck_doctor_website_cipher` are absent.
- All four independently staged editing/download tables are absent:
  `spotlight_revisions`, `spotlight_edit_receipts`,
  `doctor_download_bindings`, `doctor_download_history_epoch`.

The current Doctor-self profile explicitly selects `website_ciphertext`, and its
strict client requires an explicit string or null website. On this catalog the
column read cannot succeed. Do not relax validation to interpret an omitted field
as a genuinely missing website. The pre-change service wraps SQL failures as a
generic 503. This establishes a concrete development prerequisite, not the exact
request/status behind the supplied original-preview screenshot.

The available API workflow log contained no authenticated Doctor profile request
or its underlying exception. No original-preview session, bearer, credentials,
contact values or testimonial records were inspected. Session failure, an older
running API response without website, and source/runtime mismatch have not been
ruled out for the original preview.

Source independently confirms another save defect: Doctor authentication defers
website with `raiseload=True`, while presentation creation previously read the
property directly. Even an activated column does not authorize that implicit ORM
read. This repair keeps authentication unchanged and reads the saved encrypted
website explicitly under the already-authorized Doctor identity.

## Source repair

- After authorization, profile/new-design reads recognize missing website storage
  as `doctor_contacts_unavailable`, not blank successful contacts. Other failures
  still fail closed. The client keeps strict profile validation and gives fixed,
  actionable service/session/contract messages with explicit retry.
- Current Master contact summaries explicitly show “Not provided” for genuine
  saved null/blank values. Unverified authoring contacts do not render as
  successful blank-contact previews. Contact/disclosure retries preserve draft
  content, photos and template choices; only explicit user actions remove a design.
- A shared keyboard-discoverable Edit action serves Testimonials cards, list and
  table, and approved Success Stories. Confirmed `editingAvailable=true` uses the
  existing editor route. Otherwise a non-operative, `aria-disabled` action has a
  visible and programmatically associated explanation. It never pretends to save.
- The existing editor also reads the exact saved presentation for edit previews
  and checks its version/hash against the loaded record. Existing-disclosure
  edits preserve its historical Doctor contacts, Patient name and layout rather
  than loading/adopting current contacts first. Read failures preserve the draft.
- The backend validates the existing disclosure before reusing its identity.
  Comments/undisclosed metadata retain the existing disclosure digest and decision;
  changed disclosed text/photos/template produce new disclosure evidence with
  `Not requested`. Explicit separate Design saves remain the only adoption path
  for current contacts/layout.
- Creating Doctor/current Patient assignment, immutable originals and media,
  version/hash concurrency checks, edit receipt reconciliation, history and
  capability guards remain in place. No consent-status restriction was added:
  once persistence is active the same editor supports approved entries too.

## Approval required before activation

Merge the complete source first; coordinate the actual original development
service and its database. Obtain separate, explicit approval for:

1. The bounded existing `0137_doctor_website` migration, whose parent is
   `0136_allergy_consent_merge`. It adds the nullable encrypted column and
   ciphertext constraint only, without backfill or guessed websites.
2. If editing is desired, the separately staged
   `0137_spotlight_revisions_downloads` migration, also parented by
   `0136_allergy_consent_merge`. It creates immutable revision/edit-receipt and
   download-evidence tables, constraints, binding/immutability triggers and the
   download-history epoch. It is a coupled branch: this repair does not authorize
   applying only selected objects, bypassing capability checks, or newly exposing
   unrelated download/reporting features.

At activation time re-read the actual revision set and review sibling ancestry,
service readiness/admission, retained encryption keys and private media/scanner
availability. The two migrations above are siblings; applying both requires
reviewed multi-head handling, not an unrestricted `upgrade heads`, a reporting
merge, Episodes activation, or a changed global release target. If only website
is approved, Edit must remain explicitly unavailable. Partial/damaged revision
persistence must remain an error, not an available capability.

No activation, background workers, emails, production/UAT changes, credentials,
deployment or testimonial mutations are authorized by this handoff. A coordinated
original-service reload and signed-in behavior remain unverified and require the
operator's approval; this is source readiness, not proof the original preview is fixed.

## Verification restriction and inherited activity

Only source/diff inspection, existing workflow output and bounded read-only
catalog queries were used. No suites, builds, typechecks, checks, regression/
release/completion shell wrappers, startup scripts, browser/screenshot tools,
workflow starts/restarts or migrations were invoked by the repair.

The task environment had **already started** release-check workflows, API/frontend
services and a pytest child before inspection. These were stopped without restart.
The inherited API log states schema synchronization was skipped and background
workers disabled in preview-only mode (a scanner was running); this is not a
claim that all inherited workflows were harmless or that no checks ran before
they were stopped. No results from those checks were used as verification.

The only shared authentication file change is the fixed message for
`doctor_contacts_unavailable`; no refresh/session logic or Episodes code was changed.
