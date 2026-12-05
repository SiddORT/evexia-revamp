---
name: Manual-only work and preview workflows
description: Avoid accidentally starting preconfigured release checks while restoring a preview.
---

For manual-only work, use an isolated listener for disposable CRUD rather than
restoring managed preview services solely to obtain verification evidence.
Inspect configured workflow states before and after any preview restoration.
An app-preview screenshot can itself restore all managed workflows when they
are stopped; it is not a read-only request to an isolated listener. For work
that forbids release checks, capture an isolated listener directly instead.
Stop unexpected release checks immediately and disclose the observed execution;
do not claim no suites ran merely because none were intentionally invoked.

Inspect processes at the start of a forked task too: the execution workspace
can already have started configured release workflows and the ordinary API
launcher before the first agent command. Stopping them does not erase prior
execution; preserve that distinction in manual-only handoffs.
Recheck isolation after a user-form response or other execution handoff, not
only at the beginning of the task. Previously stopped workflows can be running
again without an agent start call; do not assume a prior observation still holds.

**Why:** Restoring a frontend preview coincided with automatic startup of every
configured release workflow and the API's original-target migration lifecycle,
despite the task explicitly prohibiting automated verification.
This also occurred from an app-preview screenshot without an explicit workflow
start call.

**How to apply:** Keep isolated CRUD/schema-generation evidence separate from
managed startup observations. Do not bypass identity checks or claim an isolated
fork's results establish post-merge runtime alignment.

When release checks are prohibited, do not call the app-preview screenshot tool
at all. Compile the actual changed components into an ignored static harness on
a separate, unregistered loopback port and capture it directly with local
Chromium. Never reuse a registered artifact port for this harness.

**Why:** Even a screenshot requested after starting an isolated listener can
restore the managed app, occupy its registered port, and start release checks.

An explicitly approved, time-bounded service-only recovery may use the existing
artifact routing with a temporary direct Uvicorn command and `--lifespan off`.
Do not run the ordinary startup wrapper or leave this mode enabled silently.
Restore the normal command only after stopping the temporary service, without
restarting normal processing unless separately authorized.

**Why:** The user confirmed that explicit label generation and private PDF
opening worked in the original signed-in preview during this bounded mode;
ordinary API startup would also synchronize schema and activate unrelated jobs.

**How to apply:** Inspect the complete lifespan and launcher first, disclose
scanner/background-service interruption, preserve authentication and storage
checks, and require actual signed-in product evidence rather than treating
an unauthenticated response as proof of success.
