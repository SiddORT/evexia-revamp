# Development migration execution

## Approved compatibility repair and successful retry — 2026-12-05

After reviewing the concrete failure below, the user explicitly chose
**Fix compatibility and retry**. The shipping migration now retains an already
installed, fully verified shipping/Abroad-letter kind schema instead of
narrowing its constraints over saved letters. Its existing base-schema guard
and the normal box/bottle-to-shipping upgrade remain unchanged.

The exact Spotlight/category-tag successor schemas now inherit account and
system readiness through 0132, including new-field probes and all predecessor
readiness. No arbitrary future revision is accepted and no existing readiness
probe was removed.

The approved retry committed all 35 pending revisions through
`0134_spotlight_category_merge`, using the existing development synchronizer's
bound database, advisory/table locks, source hashes, atomic migration execution
and readiness postcondition. The declaration and normally generated development
metadata now target that explicit head. No policy classifications changed.
The one-attempt approval acknowledgment plumbing was removed after execution;
the original synchronizer remains the ongoing mechanism.

Independent post-commit observations confirmed:

- Original database revision: exactly `0134_spotlight_category_merge`.
- All four saved document-state kind counts and all six retained PDF-object
  counts matched the pre-attempt observations, including the saved Abroad letter.
- Actual API `/api/v1/version`: 0134. The frontend's served development identity
  matched the loaded API identity exactly, without restarting the frontend.
- Routed API readiness: HTTP 200, `ready`.
- Normal inspection-account sign-in: HTTP 200. Authenticated template-list and
  allergen-library GETs both returned HTTP 200 with `items=[]`, `total=0`,
  matching the independent database counts. No template/sample was created.
- Only the inspection session was logged out afterward (HTTP 204).

These were bounded live metadata/API observations, not a browser or regression
test run. The rendered signed-in Stellergo page was not browser-verified.

The API continues to use the explicitly approved preview-only launcher, without
schema synchronization on startup or lifespan workers. No production activation,
notification delivery, PDF generation, sample records or reseeding is authorized
by this synchronization. No regression/release/completion wrappers, tests,
builds or typechecks were run.

## Historical failed attempt — rolled back

On 2026-12-05 the user requested execution of the accepted development database
synchronization task in the original workspace. Its approval included the
pending development ancestry through the current development head and prohibited
regression/release/completion checks, tests, builds and typechecks.

## Target and attempted execution

- Independently reconfirmed original workspace:
  `9bd1d1ea-b7fe-4e8b-8aa6-02e5591a96a0`.
- Reconfirmed the established `helium:5432` / `heliumdb` primary binding,
  cluster `7689828272860483604`, database OID `16384`.
- Actual predecessor: `0124_it_order_documents`.
- Current literal migration head: `0134_spotlight_category_merge`.
- The existing planner reported 35 pending revisions, including eight
  operator-classified revisions. The task supplied explicit development-only
  approval for this path; no production policy was reclassified.
- Stopped only the managed API before execution. Delivery/document workers
  were already disabled; no release workflow was started.
- Coordinated the declaration and existing generated source metadata to the
  explicit target. Invoked the existing development synchronizer's transaction
  with the exact approved protected revisions acknowledged for this attempt.
  The temporary CLI acknowledgment plumbing was removed afterward; no new
  persistent approval framework or migration system was retained.

## Concrete failure and reconciliation

Execution failed with PostgreSQL `CheckViolation`, SQLSTATE `23514`, while
installing the document-kind CHECK on `imm_label_states`.

The existing `0130_it_shipping_address` upgrade verifies the recognized
multi-kind schema, then unconditionally replaces both document-kind constraints
with an allowlist containing only `box-labels`, `bottle-labels` and
`shipping-address`. This database already has the separately activated
`abroad-letter` extension and retained rows of that kind. Narrowing the allowlist
therefore fails rather than preserving the existing retained document.

Independent read-only reconciliation after failure found:

- One actual revision, still `0124_it_order_documents`.
- Both original validated kind constraints still include all four document kinds.
- One `abroad-letter` state and one retained `abroad-letter` object remain.
- No Stellergo tables exist; its missing-storage incident is not resolved.

The development transaction rolled back. No stamp, manual table substitution,
document deletion/remapping, constraint bypass or historical migration edit was
performed. Source declaration/generated metadata were returned to the existing
0124 database revision so preview availability need not depend on this failed
upgrade. The managed API was resumed in its already-approved preview-only mode,
with schema synchronization skipped and background workers disabled.

## Required next work recorded at the failed attempt

Resolve the shipping migration's compatibility with the already-approved,
fully installed Abroad-letter successor without discarding retained documents
or weakening schema validation. Review historical/applied migration compatibility
before choosing the source repair; a later successor alone cannot fix failure
while traversing 0130. Then regenerate the existing development metadata and
retry the explicitly approved development path through the existing mechanism.

At that point the synchronization task was incomplete. The later approved
repair and committed retry are recorded at the start of this document.
