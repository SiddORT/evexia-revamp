# Original-preview bottle recovery review — 2026-12-03

## Scope and outcome

The initial read-only review identified historical recovery records but did
not establish recovery of the current database and exact requested order.
The user then explicitly approved a fresh private backup and isolated
restoration. That work has now succeeded. The user subsequently explicitly
confirmed independent recovery-key verification. Recovery preparation is complete
on that operator-attested basis; bottle activation is not approved.

No migrations, label preparation, original-database business writes, workflow
starts, screenshots, tests, builds, typechecks or regression/release/completion
wrappers were invoked. Only the separately approved temporary PostgreSQL
restoration cluster was started and then stopped.

## Independently compared target and route

- Runtime workspace and development hostname match the original preview in the
  approval handoff.
- The API artifact routes `/api` to port 8080. A local Uvicorn process with the
  original API artifact working directory listens on that port.
- That process has established database connections to the address independently
  returned by resolving the reviewed `helium` hostname, port 5432.
- The original public preview's exact protected box-label route returned HTTP
  401 without credentials. This is routed authentication evidence, not signed-in
  label status or PDF evidence.
- A transaction through the application's existing session factory was explicitly
  read-only. It returned database `heliumdb`, cluster
  `7689828272860483604`, OID `16384`, not a replica, matching the pre-existing
  reviewed database binding. No confirmation was generated from that result.
- The platform database-classification callback reported `DATABASE_URL` as
  `not-connected`; it did not attest this runtime connection. The actual
  application connection, process peer and pre-existing binding were therefore
  recorded separately rather than substituting that classification.
- The workflow manager reported the API workflow failed despite the listening
  API process. No restart or claim of healthy managed lifecycle was made.

## Current order and document prerequisite evidence

- Alembic remains at `0124_it_order_documents`. Neither document table has a
  `kind` column; the bottle-only extension has not been applied.
- There were zero label states marked leased and zero document objects marked
  writing at inspection. This is a point-in-time observation, not a writer lock.
- Exact order `60aef5ec-04b1-46c7-a724-5f926e47eeaf`, number `IT-000003`,
  remains In process, version 3, with saved approval.
- Its saved encrypted snapshot authenticated using the current application
  key configuration and contained one attachment reference. One finalized,
  clean, verified order-owned prescription record matched its patient and had
  a checksum and positive size. Prescription bytes were not retrieved.
- Current decryption is not independent encryption-key recovery evidence.
- The prepared transactional SQL was inspected, not executed. It preserves
  Alembic history and requires the exact predecessor, identity and absence of
  outstanding leases/write intents. The broader migration path is not approved.

## Historical private recovery evidence inspected before the new backup

Only the existing private operator-recovery namespace and targeted local
recovery locations were inspected. No private object names, URLs, archive
contents, keys or credentials are included in this report.

- The complete namespace listing returned 53 objects, including 14 archive
  files and eight `recovery.json` reports.
- All eight archives referenced by those reports were retrievable, their
  streamed SHA-256 values matched the recorded hashes, and anonymous archive
  access was denied at inspection.
- Historical reports record independent restoration and matching restored
  contents for earlier schema states. These records were inspected; no
  restoration was repeated during this review.
- Additional October 22 evidence records schema `0054_modern_email_tests`,
  an independent restored cluster, matching schema/table/sequence data, and
  operator confirmation of separate recovery-key copies. Older reports also
  include explicit statements that independent key recovery was not attested.
  Those distinctions must not be replaced by a blanket claim that no historical
  recovery or key-custody evidence exists.
- The newest archive in this namespace was created November 23. Its accompanying
  records describe an earlier maintenance operation. It predates the requested
  order's November 28 creation timestamp (November 29 saved order date) and
  cannot recover that order. No current-target archive plus corresponding successful
  independent restoration and current key-recovery evidence was established.

## Subsequently approved fresh backup and isolated restoration

The user selected **Approve backup and isolated restoration**. The completed
session independently checked the original workspace, unchanged target binding,
database/cluster/OID and exact `0124_it_order_documents` revision before capture.

- Used the already-installed PostgreSQL 16.10 utilities, matching the source
  server, rather than the default PostgreSQL 17 utilities.
- Took a complete custom-format archive using an exported consistent snapshot.
  Brief SHARE table locks protected capture; locks were released before private
  retention and restoration. No live table contents or sequences were changed.
- Retained the archive in a new private operator-recovery run. Authenticated
  readback matched its SHA-256 and anonymous access was denied.
- Actually restored into a separate PostgreSQL cluster, using a private local
  socket and no TCP listener. Its cluster identifier differed from the source.
- Compared the complete restored schema against a canonically restored
  source-schema reference, excluding ownership and access grants.
- All **137 tables**, **7,987 rows** and **23 sequence states** matched the
  original captured snapshot. This comparison was against captured evidence,
  not a live database that background processing could subsequently change.
- Restored the exact requested order and its unchanged saved encrypted snapshot,
  including saved approval. Current runtime Directory keys authenticated that
  restored snapshot; no keys were exported or copied.
- Retained the successful recovery report privately. The temporary cluster was
  stopped after the operation.

Early attempts stopped at tool/locale compatibility or a comparison that used
Python timestamp representation. The completed session used catalog locale
metadata and normalized timestamp serialization; complete schema, table and
sequence equality remained mandatory. Failed/interim records are not the
successful final evidence.

This is database recovery evidence: private prescription/PDF blob bytes were
not included, and the rehearsal did not restore original database owners/ACLs.
No runtime-key decryption result is described as independent key recovery.

## Remaining approval boundary

The fresh database archive and isolated restoration are now established.
The user answered **Yes, independently verified** when asked whether secure
recovery copies of all required current and historical encryption keys had
been independently checked and could be recovered, rather than merely being
present in workspace Secrets.

That current operator attestation was retained privately alongside the completed
recovery report, bound to its SHA-256 and the archive SHA-256. Its authenticated
readback matched and anonymous access was denied. No recovered key values were
requested, accessed or copied by the agent. This is explicitly user-attested
independent custody, not a claim that the agent personally inspected offline keys
or reran restoration with independently recovered copies.

The requested recovery review and preparation are complete on that basis.
Any later activation must freshly revalidate the target, revision, exact order,
leases and unknown-write state, and obtain separate bounded execution approval.

Do not activate the bottle extension, advance migration ancestry, generate
labels, restart ordinary startup processing, or run completion automation on
the strength of backup/restoration alone. No release workflow was running when
inspected; previously failed workflow statuses were not restarted or treated as
proof that no earlier checks executed.
