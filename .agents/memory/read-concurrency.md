---
name: API read concurrency
description: GET requests are lock-free snapshot reads; how to classify new routes and test lock behaviour.
---

Authenticated GETs run in one REPEATABLE READ snapshot with advisory and row locks skipped; writes keep exclusive locks.

**Why:** shared advisory locks would still queue every reader behind a writer waiting on a slow report.

**How to apply:** a new GET that writes anything, or reconciles an in-flight save, must be added to the exclusive list (see docs/api-read-concurrency.md). Rate-limit counting depends on READ COMMITTED after a lock. Rollback-style test fixtures hold xact advisory locks for the whole test, so concurrency tests need real commits on a private database copy. One API process serializes CPU-bound reads, so lock removal helps waiting requests, not CPU-heavy bursts.
