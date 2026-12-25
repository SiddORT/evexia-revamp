---
name: Stale backend test baseline
description: Before blaming a change for permission, role, cleanup or sync test failures
---

A broad test failure after a change may predate it: older fixtures can lag behind
business rules (permission, role, MR setup, cleanup and sync areas especially).

**Why:** a large failure count after a permission change looks like a regression
and is not.

**How to apply:** export an untouched copy of HEAD, run the same files there, and
compare the failing names before investigating. Give the permission group over
three minutes.
