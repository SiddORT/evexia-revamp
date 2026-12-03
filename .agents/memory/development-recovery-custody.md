---
name: Development recovery custody
description: Approved storage boundary for original-development recovery evidence.
---

Receipt-backed stock recovery is scoped to the database serving the user's
Replit preview, not hosted UAT or production. The preview environment category
does not identify the exact target or authorize mutation.

**Why:** The user clarified that the reported stock error occurs in Replit
preview rather than the hosted UAT website.

**How to apply:** Independently verify the preview-to-API-to-database mapping
and exact target identity, then obtain separate explicit recovery approval.

The user approved private Replit App Storage for original-development recovery
backups and actual independent restoration checks. This does not authorize UAT
or production operations.

**Why:** The user initially requested a project backup folder, but the reviewed
recovery tooling rejects workspace paths. They then explicitly approved private
App Storage instead.

**How to apply:** Keep durable archives and rehearsal evidence in the private
storage namespace, never public assets, Git, or downloadable Library cards.
Verify authenticated readback and rejected anonymous access. Local working files
must remain outside the repository with private operator-owned directories/files
(0700/0600). Restoration must actually run against a distinct disposable cluster.
Retain separate reports for archive integrity, successful restoration, and
independent encryption/signing-key recovery; none proves the others. Reconfirm
the execution scope before applying guarded migrations.

An original-workspace-bound activation must execute from that approved workspace,
not a task fork with copied source/database names. Independent confirmation of
the original target and keys does not turn the fork into that target.

**Why:** A confirmed original-development handoff still stopped before connecting
because its task runtime was a different workspace. Matching copied metadata is
not execution authority.

**How to apply:** Preserve the workspace guard. Hand off execution to the original
approved context, or obtain a genuinely separate target review and tooling scope.
Never replace the expected workspace with the runtime identity to unblock it.

When reviewing existing recovery evidence, inspect the complete bounded private
recovery namespace, including operation reports with nested recovery records,
rather than looking only for files named `recovery.json`. Distinguish current
archive-integrity verification, historical restoration records and independently
confirmed key custody; none establishes the other two or current coverage.

**Why:** Recovery and separate-key-copy attestations were present in differently
named historical operation reports. A filename-only scan missed them, while the
newest archive still predated the exact order requiring protection.

**How to apply:** Report what was freshly verified versus merely recorded, compare
archive coverage with the current target and required records, and preserve the
explicit authorization boundary before creating new recovery evidence.

PostgreSQL connection metadata alone may not expose the application-to-database
TCP route in this runtime.

**Why:** The original preview API had active TCP database connections, while
PostgreSQL reported NULL server addresses/ports and Unix-socket client ports.
The database service proxies those connections; missing TCP metadata did not
establish that a different database was being queried.

**How to apply:** Independently bind the original workspace and preview to the
loaded local API, compare that process's database peer with the canonical
application database configuration, and retain the reviewed database, cluster
and database-OID checks. Never substitute mutable or self-derived target approval
for these checks, or treat a partial connection-metadata mismatch as permission
to change the approved target.

Source merge readiness and original-development live acceptance are separate
for forked schema work. Submit verified source with an explicit activation/
initialization handoff; the main workspace owns automatic migration, restart and
actual database/API/frontend agreement after merge.

**Why:** The main-workspace handoff explicitly removed a circular requirement to
migrate the original target before isolated source could be submitted for merge.

**How to apply:** Do not call source readiness live acceptance, and do not bypass
fork identity to satisfy a pre-merge runtime check. Keep actual target revision,
readiness, source agreement and receipt coverage as final post-merge checks.
