---
name: Development catalog statistics
description: Why development database row and scan statistics cannot establish unused tables.
---

Treat development row/scan statistics as supporting evidence, never proof of
emptiness or inactivity. A NULL reset timestamp means the observation window is
unknown, not that counters cover the lifetime of the database.

**Why:** A read-only development audit found all live-row statistics at zero
while many planner row estimates were positive. Restored or forked statistics
can disagree with retained planner estimates.

**How to apply:** Keep planner estimates separate from statistics estimates,
record reset/observation caveats, and require source, dependency, rare-use and
retention review before treating a table as a cleanup candidate. Do not run
business-row counts or reset statistics merely to resolve this discrepancy.
