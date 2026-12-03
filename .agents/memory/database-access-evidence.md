---
name: Database access evidence
description: Connection discovery can disagree with the secure development SQL path.
---

Do not treat a connection-discovery result of `not-connected` alone as proof
that approved read-only development database inspection is impossible.

**Why:** Connection discovery reported no configured connection while secret
existence and the secure development SQL callback subsequently succeeded.
Stopping at discovery produced an unnecessary diagnosis blocker.

**How to apply:** When database metadata inspection is explicitly authorized,
try a bounded read-only metadata query through the secure database callback.
Do not expose credentials, select business payloads or infer production access.
Actual catalog results establish what was inspected; they do not prove which
database an unavailable or separate running service uses.
