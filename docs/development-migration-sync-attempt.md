# Development migration execution: blocked at the shipping constraint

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

## Required next work

Resolve the shipping migration's compatibility with the already-approved,
fully installed Abroad-letter successor without discarding retained documents
or weakening schema validation. Review historical/applied migration compatibility
before choosing the source repair; a later successor alone cannot fix failure
while traversing 0130. Then regenerate the existing development metadata and
retry the explicitly approved development path through the existing mechanism.

The synchronization task remains incomplete. No Stellergo listing success,
production change, notification or PDF generation is claimed.
