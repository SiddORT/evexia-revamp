# Testimonial saves, Doctor contacts and miniature previews

## Source-only delivery boundary

No tests, builds, typechecks, regression/release checks, completion/verification
shell wrappers, workflow restarts, preview/browser tools, migrations, deployments,
emails or live-record verification mutations were executed for this change.
Source and diff inspection are the only verification performed. Runtime saves,
rendered layouts, PDF pagination, imported backups and activation are unverified.

The existing observation was HTTP 201 for both uploads followed by HTTP 503 for
testimonial creation. Its underlying exception was not logged. The optional
revision-table read in creation is a confirmed source defect, not a proven
diagnosis of that particular incident.

## Changes prepared

- Creation admits optional revision persistence through `revisions_available`
  before querying revision media. Empty image selections execute no media query.
  Full installations retain media-reuse checks; partial/damaged installations
  still fail closed. Clean scans, ownership/current Patient assignment, image row
  locks and transactional attachment remain mandatory.
- Creation/recovery retain their shared request lock, original encrypted request
  comparison and original receipt content. Uncertain submissions remain frozen
  with the identical request ID. Absent recovery is nonterminal. Safe storage
  guidance supplements uncertainty rather than claiming no commit occurred.
  Matching successful results notify the parent once; a parent navigation error
  cannot unlock a replacement submission.
- Doctor Master has an optional validated HTTP(S) Website. Its nullable encrypted
  column uses the existing directory field/AAD/key lifecycle. No historical
  website is inferred. Doctor-self reads the saved value without any editing
  rights. MR read projections exclude it and MR exports leave it blank.
- Complete older transfer header sets remain recognized. Missing Website defaults
  explicitly to blank. Existing contact requirements and normal change
  attribution are unchanged. Omitted website on an older edit retains the saved
  value rather than erasing it.
- New `spotlight-layout-v2` disclosures encrypt and hash Doctor name, email,
  phone and website from the owning Doctor Master, alongside the disclosed
  content. Every new template and PDF shows all four, with “Not provided” for a
  missing saved value. PDF contact lines wrap and paginate rather than truncate.
- The original `spotlight-layout-v1` renderer and digest remain supported. GET
  previews and consent review never save a design. Content editing preserves the
  previous contact/name/layout snapshot; explicit Design saves adopt the current
  contacts/layout and reset consent when the disclosed identity changes. The
  same-template update is an explicit preview/save action, not automatic adoption.
- Creation, Design, Patient review and PDFs carry the appropriate current or
  immutable saved contact values. The account/login display name is never used as
  a Doctor Master fallback. Summary-only Success Stories remain labeled
  illustrations without substituted current contacts.
- Settings and picker miniatures fit the measured complete design; they resize
  with content, image loading and container width. Verified selected and saved
  photos reach photo-capable previews; text-only templates omit them.

## Additive schema preparation — NOT ACTIVATED

`0137_doctor_website` is an independent successor of
`0136_allergy_consent_merge`, adding only nullable
`doctor_directory.website_ciphertext` plus its ciphertext-format constraint.
It does not activate `0137_spotlight_revisions_downloads`, reporting, downloads,
editing or any other staged branch. Existing ciphertext and disclosure rows are
not backfilled or rewritten. Downgrade refuses destructive loss of websites.

The Doctor ORM/runtime expects the new column. Do not reload these sources into
an unmigrated running service. After merge, an authorized operator must review the
actual original-workspace schema, coordinate source/schema activation and target
only the reviewed additive migration. Do not use `upgrade heads` or activate the
editing branch as a save repair. This handoff is not permission to activate it.
The development target, readiness contracts and migration manifests have not
been advanced by this source-only change.

Historical encryption inventories remain frozen. Runtime crypto includes Website,
and the new schema's directory-rotation field selection includes it; old schemas
retain their previous field selection. The existing offline rotation runner
already rejects consent-era schemas, and its independent lock/schema admission
has deliberately **not** been broadened here. Whole-schema offline rotation at
the new head remains blocked, not certified. Before retiring directory keys,
the operator needs a separate reviewed maintenance admission covering all retained
consent/Spotlight ciphertext as well as Doctor websites. Keep historical keys.

The OpenAPI source, existing Doctor generated interfaces and used generated
Doctor validators were synchronized by focused edits. No code-generation command
or its bundled typecheck was run. Spotlight and Doctor-self currently use their
narrow handwritten transport/response contracts, updated alongside the backend.

## Later verification, only with new approval

Review optional-persistence boundaries with/without images and designs, delayed
original submissions and identical retries, legacy and new disclosure identity,
changed Doctor Master contacts, Patient review, long-contact PDFs, responsive
miniatures and old CSV/XLSX imports. None of these runtime checks was performed.
