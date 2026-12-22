---
name: Merged migrations are not activated
description: A merged feature can ship a migration while the development schema target stays behind, so its pages fail
---
A merged task may add a migration without advancing the coordinated development schema target. The standard sync then reports READY while the feature's tables are missing.

**Why:** the learning library showed a generic request failure after merge for this reason.

**How to apply:** compare the database revision, the development contract's target and the migration head. Before advancing, teach the runtime revision allowlists (account, readiness and key-rotation checks) about the new head, or sign-in can fail closed.
