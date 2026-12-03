---
name: Self-contained PostgreSQL recovery
description: Schema-filtered archives may omit shared extension dependencies needed by restoration.
---

Use a full-database archive for recovery rehearsals when the application's schema
depends on extensions or operator classes installed in another schema.

**Why:** A schema-scoped archive successfully captured application tables but
failed during actual restoration because the shared pg_trgm operator class was
absent. Successful export or a matching checksum does not establish restorability.

**How to apply:** In disposable migration tests, isolate the entire database and
dump it completely rather than filtering only the test schema. For operator
recovery, retain and actually restore the complete reviewed backup with its
dependencies and independently recoverable keys. Never skip failed restore
objects or call an integrity check a restoration rehearsal.

Export recovery snapshots from the top-level transaction, not an ORM savepoint.

**Why:** PostgreSQL rejects snapshot export inside a subtransaction. Closing an
ORM session can roll back to a savepoint without releasing that savepoint, so
session closure alone does not establish a top-level snapshot context.

**How to apply:** Run connection-only identity checks on the owning connection
before snapshot export; keep the consistent snapshot and writer-exclusion locks
alive until the full archive and source comparison inventory are captured.
An independent restore can then be compared with that immutable captured
inventory after releasing live writer locks; do not compare against a moving
live database or claim later background writes were caused by restoration.

**Why:** Holding live locks through upload and a separate restoration is
unnecessary when archive, schema, table hashes and sequence states were captured
consistently. Releasing them after capture limits interruption to users.

Normalize timestamps when comparing exact restored records; do not hash Python
tuple representations containing timezone objects.

**Why:** Source and restored sessions represented the same timestamp with
different timezone object names. Tuple equality and normalized JSON agreed,
while a repr-based hash falsely reported a changed order.

**How to apply:** Use stable serialized values or typed equality alongside the
captured full-table comparison; do not weaken schema, data or sequence equality.
