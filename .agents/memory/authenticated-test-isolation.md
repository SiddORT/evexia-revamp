---
name: Authenticated test isolation
description: Concurrent portal validation must isolate API listeners and diagnostics as well as databases.
---

Run broad browser audits and separate authenticated feature suites serially,
even when their databases, listeners and accounts are private.

**Why:** A broad Chromium audit stopped with an unexplained browser closure
while other isolated browser suites ran concurrently; the serial audit
completed. Fixture isolation does not isolate CPU and browser resource load.

**How to apply:** Keep the application source frozen, queue heavy browser runs
instead of launching them together, and report interrupted runs as incomplete
evidence rather than product layout failures.

Give each authenticated browser-test run its own API and portal listeners, and
its own result directory. Readiness must confirm that the newly launched
service started, not merely that some listener returns a successful response.

Navigation tests that provision staff and assigned custom roles must also use
a separate database from suites asserting empty staff directories or deleting
every role.

**Why:** Persistent synthetic staff assignments prevent role cleanup and change
the empty-directory baseline even when each test uses a fresh browser context.

**How to apply:** Use the authenticated harness's dedicated-fixture pattern for
staff-provisioning navigation specs when running a combined release suite.

**Why:** Fixtures share synthetic identities. Two otherwise database-isolated
fixtures on fixed ports can accidentally connect to one API; MR/Doctor logins
replace each other's sessions and test mutations share unintended data. Shared output directories
also let concurrent Playwright runs erase each other's failure evidence.

**How to apply:** Allocate distinct free ports per run, fail closed on occupied
explicit overrides, and preserve per-run diagnostics. Investigate session
replacement notices in failed browser tests before assuming chunk-loading
latency or raising all timeouts. This is test-fixture isolation, not a reason to
weaken the role-scoped production session policy.

Concurrent service tests acting as one administrator should share one genuinely
authenticated session across their independent database connections.

**Why:** Sharing an authenticated actor keeps allocator/mutation tests focused,
even though Admin/staff now allow independent sessions. MR/Doctor workers still
exercise replacement if each creates a new login.

**How to apply:** Establish and commit the session once before releasing the
worker barrier. Construct each worker's identity from its own database Session
with the same authenticated session identifier; do not bypass revalidation or
relax the role-scoped session policy.

Commit synthetic ORM setup before invoking an API whose expected outcome is a
transaction rollback, even when the fixture itself is protected by an outer
disposable transaction.

**Why:** An API transaction can share the overridden fixture Session. An
expected failure correctly rolls back uncommitted setup as well as request
work, making later count assertions look like catalogue data loss.

**How to apply:** Establish the fixture's own safe commit/savepoint boundary
before error-path assertions. Do not change production rollback behavior to
retain test-only setup.

Authenticated browser fixtures must await the verified destination after each
hard navigation before issuing another hard navigation.

**Why:** Document load does not imply refresh-cookie restoration has completed.
Interrupting a rotating refresh can consume the server credential without
accepting its replacement cookie; the next load then correctly rejects replay.
This is distinct from testing SPA navigation or mounted-draft renewal.

**How to apply:** Wait for an authenticated screen element, not a fixed sleep or
only the navigation promise, when a fixture intentionally visits consecutive
protected documents. Keep replay rejection and role-scoped session policy unchanged.

Synthetic authenticated API fixture identities must satisfy the real response
validation rules; an intentionally undeliverable reserved suffix is not
necessarily accepted by an email validator.

**Why:** A synthetic MR with an `.invalid` email authenticated internally but
failed the safe identity response's EmailStr validation, masking access-denial
tests with a server error. This is fixture validity, not authorization behavior.

**How to apply:** Use fictional addresses on a validator-supported example
domain for isolated identity fixtures, with no outbound mail/provider connection.
Do not weaken production email validation to accommodate synthetic tests.

Generate unique business identities on every fixture initialization, including
worker-level setup, rather than reuse a constant name/phone/date combination.

**Why:** Playwright restarts workers after a failed assertion while the isolated
API database remains alive. Repeated setup and subsequent engine projects can
then fail on business uniqueness before reaching the actual regression.

**How to apply:** Include a fresh synthetic tag in each seeded business identity;
do not erase records or relax production uniqueness to make later cases run.

Explicitly reselect a fixture's own record after reload when a directory resets
its selection, rather than assume the first row still belongs to that test.

**Why:** Sequential engine projects share the disposable database. A later
project can reload into an earlier project's alphabetically first role and
mistake that role's empty grants for failed permission persistence.

**How to apply:** Retain the created synthetic record's identity and verify its
selection before asserting persisted state. Do not clear other projects' data
just to force a predictable first row.

For read-only layout matrices, reuse credential-producing reference identities
across viewport and appearance cases within each engine.

**Why:** Each independently seeded layout case consumes the real actor/hour
provisioning budget; changing browser engines does not reset the shared
disposable database's audit ledger.

**How to apply:** Seed unique valid references per engine and reuse them only
for non-mutating layout assertions. Keep mutation/credential scenarios isolated
and never raise production limits merely to expand the visual matrix.

Cold synthetic previews can exceed short browser defaults when the workspace is
CPU-contended, even with correctly isolated listeners. Wait for authenticated
content and route data with bounded startup deadlines, without dropping exact
assertions or adding retries.

**Why:** A full release reached working loaders but exceeded five-second
readiness assertions and thirty-second multi-step budgets across changed and
unchanged pages. The same journeys passed under lower load.

**How to apply:** Distinguish loader/time-budget failures from authorization,
data or layout failures before changing production code. Increase only bounded
test readiness/time budgets, not accepted outcomes or security checks.

Long release suites should run through configured validation or a background
shell whose result is explicitly awaited, rather than a foreground shell
deadline that may end before the suite's summary.

**Why:** A progressing isolated release run exceeded the shell's execution
deadline before reporting its final result. Passing individual flows did not
prove that the entire release gate completed.

**How to apply:** Retain the isolated result paths and require a final suite
result. If one flow failed, verify only that failed or unverified remainder with
the existing tester; do not launch another broad browser pass for confidence.

Shared browser fixture suites need explicit ordering of data-producing scenarios
relative to empty-state assertions. Do not assume the CLI spec argument order is
the execution order.

**Why:** A cross-master Staff selector scenario passed alone but seeded a staff
record before the existing empty-directory assertion in the full release.
Playwright sorted files independently of the supplied spec sequence.

**How to apply:** Keep uncleanable data-producing Staff scenarios after the
empty-directory assertion in the same spec, or use genuinely separate fixtures.
Do not weaken the empty-state assertion or add destructive cleanup endpoints.

Credential-producing suites must also isolate their actor/hour audit budgets.
Do not weaken production rate limits or erase protected credential history to
make a broad browser gate pass.

**Why:** Doctor fixtures and consuming workflows such as Opening Balance
legitimately provision server MR accounts. Sharing one synthetic actor's hourly
ledger across those workflows, Patient setup or MR reset scenarios can exhaust
the real credential budget despite each suite passing independently.

**How to apply:** Use a separate private database and listeners for credential
flows when combining suites; retain ordinary server provisioning and audit rules.

Verify the collected test count when forwarding a targeted name filter through
the shell preview harness; avoid whitespace in the filter unless argument
preservation has been confirmed.

**Why:** A quoted multiword `--grep` was flattened by the wrapper and unexpectedly
ran the whole spec instead of only the previously blocked journey.

**How to apply:** Use a distinctive single-token filter and check the terminal
collection count before interpreting the run as a focused continuation.

Prove later-section encrypted directory choices from the actual returned IDs,
not alphabetical fixture names or insertion order.

**Why:** An older paging assertion assumed the highest-numbered synthetic name
would be on the next page. Bounded encrypted scans use UUID continuation, so a
working next page can contain a different name and the presumed last name can
already be in the first section.

**How to apply:** Capture first-section IDs and select an eligible newly returned
ID from a later section. Keep real server paging and retained-choice assertions;
never change production search ordering to satisfy the fixture.

An isolated browser matrix can still share its synthetic database across
engines. Never assume unfiltered totals contain only the current engine's seed.

**Why:** A toolbar check passed in Chromium but failed in Firefox because the
previous engine's valid target remained in the same disposable database.

**How to apply:** Compare reset outcomes to the full-list baseline, and assert
single-record amounts only after applying the unique synthetic reference.
