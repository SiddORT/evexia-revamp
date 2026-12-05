---
name: Operator revision boundaries
description: Head changes can strand approved offline maintenance even if its domain storage is unchanged.
---

When adding a schema revision, reconcile offline maintenance revision allowlists
as well as application readiness. Test an already paused maintenance operation
crossing the new boundary, not only starting on the new head.

**Why:** Advancing the head after directory encryption initially left the merged
key-rotation tool unable to verify or finish a frozen rotation despite unchanged
encrypted directory storage.

A generic identity-encryption-unavailable failure on a new schema can mean its
explicit compatible-revision boundary was not reviewed, even when the migration
adds only unrelated tables. Do not replace keys to resolve a schema rejection.

**Why:** Identity crypto readiness rejects unreviewed heads before ordinary
authenticated feature operations, independently of whether their new tables
contain account data.

**How to apply:** Accept only explicitly reviewed compatible revisions, verify
the required physical storage projections, retain existing approval/recovery
evidence, and preserve fail-closed behavior for unknown future schemas.

Application readiness and unattended post-merge schema checks must share the
current coordinated release head, not a historical operator revision.

**Why:** Maintenance compatibility across approved older schemas does not mean
the current application can safely serve them after adding encrypted fields.

After synchronizing source branches, inspect the ancestry of newly authored,
unapplied forward revisions, not just textual conflicts.

**Why:** Independently staged changes can merge cleanly while retaining sibling
schema heads. A clean Git merge does not establish a coordinated Alembic chain.

**How to apply:** Re-anchor only verified-unapplied task revisions to the
appropriate inherited named revision. Never rewrite applied history or infer
permission to activate inherited staged work. Review full revision identifiers,
not just numeric filename prefixes.

Separately approved retained-document extensions can predate their normal
Alembic catch-up. A predecessor revision therefore does not prove that only
predecessor document kinds are stored.

**Why:** Previously activated Abroad letters existed while the recorded revision
still preceded shipping; traversing shipping's narrower allowlist rejected those
retained rows and rolled back the complete synchronization.

**How to apply:** Preserve exactly verified installed successor capabilities when
reconciling this approved extension history. Keep normal first-install behavior,
partial/unknown-schema rejection, graph ancestry and retained data intact; never
delete documents, stamp history or infer installation from column presence alone.
