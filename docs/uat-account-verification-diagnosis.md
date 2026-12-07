# UAT account verification: investigation and approved recovery handoff

## Final recovery outcome

The user manually confirmed **both** existing-session verification and a
separate fresh Admin sign-in reached the protected Admin page after activating
the approved compatibility image. No success timestamp or request ID was
provided; these must not be invented.

The established defect was an exact schema compatibility gap: independently
identified UAT had the sole revision `0138_reporting_spotlight_merge`, while
the inspected account-readiness source rejected its reviewed successors. The
two-file correction retains inherited capability checks, both merge branches,
unknown/multiple-revision rejection and all account/key/session protections.
Recovery did not require key replacement, account recreation, password
resets, ciphertext rewrites or a database migration. These successful Admin
operations do not certify unrelated accounts or all background features.

The approved active image is
`sha256:0c501e8828f21dd84d89f173ff3687d65e1213b6025b44ebb9689730707fc88a`,
container `9879520d87d7c72e9a5922fdae4bcdd9ac0356e1fed12c13589b50be77fa2b76`.
The original remains stopped and a latest-original-image workers-off fallback
was retained. Do not start the original backup: its normal command can resume
background processing. Do not automatically roll back a candidate that may
have accepted local uploads.

**Operational limitations:** notifications, expiry, low-stock and
Immunotherapy document workers remain **off** because the approved recovery
uses `--lifespan off`. Resumption requires separate approval; it is not part
of the confirmed login recovery. Keep the deployment hold until an approved
durable rollout includes this correction, or an ordinary deployment can
replace it with the original failing source. No regression/release checks,
startup suites, migrations or ordinary deployment wrappers were invoked.

The sections below preserve the chronological incident evidence and earlier
stop points. Their historical uncertainty is superseded only by the explicit
later observations, not by an assumption of general system health.

## Current evidence and stop point

Affected destination: `https://admin-uat.allergyevexia.in/admin`.
Reported request: `ea8399d3-2de0-45d4-a686-b7d31104bf5e`;
reported error: `account_crypto_unavailable`. Its timestamp was not supplied.

Subsequent user-supplied browser evidence identified `POST /api/v1/auth/refresh`
returning 503 on 7 December 2026 at 08:22:28 UTC, request
`0d2b9762-ef72-4beb-beb5-a531b97fbac9`. The latest reported reproduction
has request ID `cf1dd04c-78e2-492a-8d57-2192032b5c4b`, the same operation,
503 and `account_crypto_unavailable`; its time has not been supplied.
These are browser/user reports, not same-runtime operator log correlation.
Use the latest ID for the investigation; do not infer its time from the older
request.

### Operator evidence received

The operator reports candidate container
`9261d1b738cae3bfe44703c8d7e7430909251b3c4b83396a4b4059b9296dbec1`,
image `sha256:417d99db28e0c66716bd633723dbf407698b02d7c97474845a3da27490f90d97`,
running since `2026-12-07T08:22:01.820230783Z` on
`newuatallergyevexiain_default`. A bounded lookup returned one `http_request`
entry for the latest request ID at `2026-12-07T08:27:58.733213475Z`,
status 503. Its path did not equal `/api/v1/auth/refresh`; the actual path
was not returned. This correlates the request ID with the candidate container's
log, but does not establish the precise route, upstream topology or replica
inventory.

Operator-supplied fingerprints of all five requested files matched this
checkout's pre-correction bytes: account crypto, Spotlight capability, MR Admin references,
system routes and schema constant. The installed constant is reported as
`0136_allergy_consent_merge`. This establishes inspected disk-file equality,
not worker-loaded source equality. Independent database identity records and
actual revision rows have not yet been supplied. No failure stage is proven.

**Subsequent fixed-target observation supersedes that database uncertainty:**
the user confirmed the UAT database has not been recreated, restored or replaced
since the 5 December incident. That incident's independently recorded endpoint,
database name, cluster system identifier and OID were used as expected values.
The operator's bounded read-only observation returned `target_matches: true`
and exactly `["0138_reporting_spotlight_merge"]`. The final container ID,
image, running state and start time were unchanged.

The original matching inspected `account_crypto.ready()` source has no compatibility
path for 0138, so it necessarily rejects this database before constructing
account crypto or comparing anchors. It checks prohibited SQL logging first;
effective worker logging has not been measured, and a logging rejection could
precede the independently established revision rejection. This proves a
schema-compatibility blocker, not that it is the only blocker or that all
capabilities, keys, anchors and individual encrypted records are healthy.
Actual worker-loaded bytes, proxy topology/replica inventory and the logged
path discrepancy remained unverified at that stage. The later explicit
temporary activation approval is recorded below; it does not establish recovery.

A public `GET /api/v1/version` during this investigation returned schema
`0136_allergy_consent_merge`, source
`fddae728f26edc09ed01e51ca4ef446dcc2b19ec9904452096bb3b1d3ee84d8f`.
That source object is unavailable in this checkout. These are loaded build
claims, not evidence of the actual database revision or installed source.
This workspace's deployment lookup reports no Replit deployment; it supplies
no access to the VPS serving the supplied host.

**A schema-compatibility blocker is established; UAT recovery has not been
demonstrated.** No live runtime
code was changed. No checks, preview restoration, app imports/startup, migrations,
database connections, secret changes, restarts or deployments were invoked by
the agent. A process-only observation found no matching release/API/portal
processes at that instant; this is not an audit of earlier execution.

On resumption, process inspection found an already-running development API
launcher/listener, but no release-check wrapper. It was not started, restarted,
or used for UAT evidence by this investigation. Connected integrations expose
GitHub only, not an authorized UAT server/log/database connection.

Do not use historical batch-recovery approval or its old image/database pins
as authorization or current target evidence for this incident.

## Prepared source correction — not activated

The user separately approved preparing a **source-only** correction. The two
changed application files are:

- `app/services/account_crypto.py`: exact singleton 0138 requires the existing
  mandatory MR Admin-reporting capability and then follows 0137. Exact singleton
  0137 requires the existing mandatory Spotlight revision capability and then
  follows the unchanged 0136 consent chain.
- `app/api/v1/system.py`: when the coordinated source target is exactly 0136
  consent, readiness additionally admits only the exact singleton 0137 and 0138
  revisions. Its predecessor walk follows the same required capabilities;
  accepting a head cannot skip inherited readiness probes.

This is not a broad future-version allowlist. Unknown revisions, no revisions,
multiple heads and duplicate revision rows do not match these exact paths.
No predecessor's capability contract was widened or newly made dependent on
a later schema.

### Reviewed ancestry and retained capabilities

| Installed revision | Required traversal before existing account checks |
| --- | --- |
| `0136_mr_reporting_admin` | Existing reporting probe → existing 0135 Allergy Results chain; unchanged. |
| `0136_allergy_consent_merge` | Existing consent probe → existing 0135 Allergy Results chain; unchanged. |
| `0137_spotlight_revisions_downloads` | Mandatory Spotlight revisions **and consent** → existing 0136 consent → existing 0135 Allergy Results chain. |
| `0138_reporting_spotlight_merge` | Mandatory MR Admin reporting **and** the entire 0137/0136 consent/Allergy Results chain. |

The two new source paths were inspected against the complete migration
definitions for 0137 and the 0138 merge, both 0136 parents, and their independent
0135 Allergy Results and testimonial-consent ancestors. The shared
0134 Spotlight/category ancestry and all earlier capability/account traversal
remain unchanged.

0137 adds only immutable testimonial revisions/edit receipts, Doctor-owned
download bindings/history epoch, constraints and binding/retention triggers.
It does not modify account ciphertext, account identifier reservations, login
roles, passwords, account encryption AAD, lookup indexes or anchors.
0136 MR reporting adds a nullable explicit Admin-parent reference, constraints,
index and guarded relationship; it leaves account storage and keys unchanged.
0138 has no DDL but joins both real DDL-bearing branches, so both capabilities
remain mandatory.

The existing helpers still require consent columns/constraints/evidence
triggers, revision/download columns/constraints/retention/binding guards and
history epoch, and MR reporting type/constraints/guard. The inherited results
checks still require result/report columns and retention guards. The existing
Spotlight/category, Stellergo and full earlier account traversal follow them.
SQL logging rejection, crypto construction, stable configuration/protected
identifier anchor comparisons and per-record decryption/index validation are
unchanged. System readiness retains its consent email-template probe and every
other predecessor probe.

No migration file, declared schema constant, development contract, activation
target, authentication/session implementation, frontend, key, password or
encrypted record was changed. There is no data-repair or encryption bypass.
The source-only file fingerprints are:

| File | Original inspected SHA-256 | Prepared SHA-256 |
| --- | --- | --- |
| `app/services/account_crypto.py` | `20260e3fc65e65a1a1a3e55b15fe7abc44b2b781447ae288d2c6943fca23e617` | `a71ef1f1c67d3a8ca310b97db8d3953f0a96fab0a946c1d1def4a8f19d20a4e8` |
| `app/api/v1/system.py` | `59330d3eaf6aeb3a5af12211c4a1ae2de9d74e9ac189f622d44054d97db22d53` | `a12f7142d3f8f680c428e99ea87f2e0d4bd4f5226b19c38ec26eb690d447c6d6` |

Source/diff inspection only: no tests, builds, typechecks, release/regression
suites, automated readiness calls, app imports, restarts or preview restoration
were performed for this source correction. Its runtime behavior remains
unverified.

### Remaining operator handoff

The known serving candidate is the container/image recorded above, on the
independently matched database at the single 0138 revision. Before proposing
execution, finish verifying the hostname's proxy path and complete replica
inventory, and establish whether source overlays or changed files make worker
bytes differ from inspected disk files. The earlier `refresh_path_matches:
false` log result is unresolved, not permission to change routing.

Obtain a reviewed, immutable **backend-only** candidate that contains only the
two-file correction relative to the verified serving source. Do not substitute
the entire newest checkout without comparing it: other merged work may be
unrelated. Record its actual image digest and corrected file fingerprints.
The user subsequently approved **candidate image preparation only**, not
activation. The guarded procedure is retained in
`scripts/prepare-uat-account-compat-image.sh`. It pins the original container,
image, start time and network; rejects inherited ONBUILD instructions; copies
only the two source files to a private new staging directory; requires both
original and resulting fingerprints; and builds a uniquely tagged COPY-only
child of the existing local image. It performs no dependency installation,
API startup, database connection, check suite, registry push or service change.
The existing serving image tag is not modified. It reports the candidate image
ID and rechecks the serving container metadata; a mismatch blocks continuation.
Only the operator may execute this separately approved procedure on UAT.
The operator subsequently returned:

- `SOURCE_READY` for both files with the prepared fingerprints above.
- Candidate tag `evexia-uat-account-compat:94xtCkpc`.
- Candidate image ID
  `sha256:d30fa276061906bf5a5680c70e9a726e81f3bb7dd2fd90ae0bedf113839a8222`.
- Build output containing only the existing-image base and two COPY steps.
- `IMAGE_PREPARED_ONLY: serving runtime unchanged; activation NOT authorized`.

The image exists according to operator output; it has not been activated or
used to establish account-readiness, anchor/decryption health or UAT recovery.
No rollout, restart, database write, secret change or check-suite approval
follows from the image-preparation approval.

Further operator metadata reports the original backend has `/app` working
directory, no entrypoint, the known `uv run ... uvicorn` command, no configured
healthcheck or mounts, and `unless-stopped` restart policy. Its Compose sources
are the UAT root's `docker-compose.yml` and `docker-compose.override.yml`.
The three inspected main/config/session source fingerprints match the
preparation checkout. Main's ordinary lifespan starts notification, expiry,
low-stock and order-document workers; normal startup must not be treated as
an inert recovery operation.

A read-only, in-memory comparison of resolved Compose environment plus inherited
candidate-image environment against the running backend returned
`environment_matches: true`, no configured mounts or healthcheck, but
`compose_configuration_hash_matches: false`. This is not evidence of bad keys
or necessarily a substantive change; it blocks assuming the saved Compose
service exactly reproduces the running runtime. Do not invoke Compose up while
that difference remains unexplained. No raw environment values were returned.

The subsequent field comparison returned matching entrypoint, working
directory, user, restart policy, published ports, privileged/read-only settings
and Compose version; command and network-name comparisons were false. These
are resolved-plan comparisons, not authorization to run the saved command or
create the differently named network.

### Separately approved temporary activation

The user explicitly approved a temporary backend-only start of the pinned
candidate with direct Python/Uvicorn and `--lifespan off`, preserving runtime
environment, network and security settings. Approval includes brief API
downtime, paused notification/expiry/low-stock/document workers, and an
original-image rollback that also keeps workers off. It does not authorize
normal worker resumption, frontend/database changes, migrations, checks or
deployment wrappers.

The bounded procedure is retained as
`scripts/activate-uat-account-recovery.py` and requires the explicit
`--approve-temporary-workers-off` argument. Rather than apply drifted Compose
files, it uses the verified local Docker Engine to clone the original
container's configuration privately in memory. It preserves HostConfig,
environment, project/service labels, network address and aliases, and only
changes image, the explicitly approved command and the now-inapplicable Compose
configuration-hash label. No environment contents are printed or saved.

Preflight requires the pinned original container/image/start time, expected
port/network, no mounts/anonymous volumes/healthcheck, and no filesystem changes
outside known temporary/cache locations or verified empty local-storage
directories and their parent-directory metadata. Nonempty unmounted storage
requires a separately reviewed preservation plan, not a bypass. The procedure creates two
**stopped** containers (candidate and workers-off original-image fallback) and
compares their resolved configurations before stopping the original. It uses
the existing deployment lock and does not run any application readiness probe.

Only after those guards pass does it stop/retain the original, assign the
candidate the existing backend name and start it with workers off. The same
network address is requested to preserve existing proxy connections to that
address. It never removes a container. A start-operation failure attempts the
already-approved workers-off fallback, not a normal original startup. The
original backup must not be started manually: its original command would
resume workers.

The fallback is automatic only if the candidate has never started. If Docker
reports that it is running or has previously started, the procedure retains it
and requests operator attention instead of rolling away potentially new local
uploads. A later manual rollback or normal-worker resumption must first assess
that active container's storage; the original empty-root observation does not
establish that its replacement remains empty.

The operator's first activation attempt returned
`RECOVERY_BLOCKED_STAGE=unmounted_storage` and
`ORIGINAL_RUNTIME_NOT_CHANGED`. This stage occurs before any prepared
container is created or any serving container is stopped. The stage covers
case-insensitively ambiguous environment names or a configured unmounted
local storage root; the precise condition still needs a metadata-only
observation. No source guard is to be removed to force a replacement.
Local file preservation, if necessary, requires a separately reviewed and
approved plan; database preservation alone is insufficient.

The subsequent operator observation returned unambiguous environment names,
local storage configured as an existing directory, zero regular files, zero
bytes, zero symlinks, and a completed bounded scan. Based on this evidence the
procedure now permits only the **revalidated empty-directory case**, not
arbitrary local storage. It rechecks metadata before stopping, rejects
files/links/special entries, and verifies directory-only archive headers again
after the original stops, before the replacement starts. No archive is
extracted and no stored files are copied. If the post-stop observation is
inconclusive or finds a file, the original remains retained/stopped for
preservation rather than activating a replacement with disconnected data.
The unchanged LocalStorage adapter recreates its private directories on
authorized storage use. Future uploads still lack durable mounted storage;
this recovery does not silently authorize storage migration or container cleanup.

The revised operator attempt saved its procedure at
`/var/tmp/evexia-account-recovery.n95ie1Zy.py` and returned
`RECOVERY_BLOCKED_STAGE=runtime_filesystem` with
`ORIGINAL_RUNTIME_NOT_CHANGED`. Thus empty-storage verification passed, but the
writable-layer inventory contained changes outside the permitted locations.
No replacement/fallback containers were created, and no backend was stopped.
Their nature remains unproven; do not assume that they are bytecode/cache files
or omit potential runtime dependencies. The next observation must classify the
unexpected entries using bounded metadata only, without exposing private paths
or contents, before proposing any further activation change.

The returned classification counted eight expected entries and exactly two
unexpected **added directories**, with no unexpected regular files, symlinks or
deletions reported. The user explicitly requested removal of unnecessary
guards and repeated the prohibition on regression/release checks. The procedure
therefore no longer rejects an added directory solely because its path was not
prelisted: a bounded metadata-only observation permits it only when its entire
tree contains directories, no files/links/special nodes, and no inaccessible
entries. The saved-file and local-storage protections, pinned target,
configuration comparison, exact schema probes, session protections and
workers-off command remain unchanged. Updating the saved operator procedure
does not itself establish candidate activation or authentication recovery.

The next attempt passed the directory allowance and created stopped prepared
containers, then returned `RECOVERY_BLOCKED_STAGE=resolved_configuration` and
`ORIGINAL_RUNTIME_NOT_CHANGED`:

- Candidate: `8ce6b429e71ff9ea5a2c06f923cd8ab17690e448f417d2a48d4365629adce611`.
- Workers-off fallback: `3b6312a92f5f9133909d701d9a402d0a17241e8cc1e1968eb4f54edb4a884069`.

No stop/start action has been reached. The exact comparison that failed is
not yet known: Config, HostConfig, stopped/mount state or requested network
metadata. Inspect only differing top-level field names/types and match
booleans before changing comparisons. Never print environment values or
resolve this by silently accepting different authentication/security settings.
Do not rerun the saved activation procedure unchanged: prepared names now
exist and require an explicitly verified reuse/resume path, not blind creation.

The redacted comparison returned identical Config objects for both prepared
containers, including unchanged environments, the approved command and image.
Both were stopped/never started, without mounts, with the requested network
and IPv4 configuration matching. The only HostConfig difference was
`OomKillDisable`: original null versus prepared boolean. The actual boolean
was deliberately not included in that observation.

The correction accepts only the precise null-to-**false** default
materialization for this field; true and all unrelated differences still fail
closed. It reuses only the two exact prepared IDs above and revalidates names,
images, never-started state and full expected configuration before any stop.
No duplicate container creation, secret/configuration replacement, resource
policy broadening, tests or release commands are needed. Actual activation and
manual Admin verification remain pending.

The operator applied the null-to-false/resume update successfully, but its
execution returned `RECOVERY_BLOCKED_STAGE=pinned_runtime` and
`ORIGINAL_RUNTIME_NOT_CHANGED`. This means this attempt made no serving-runtime
change; it does **not** prove that the runtime remained unchanged since the
earlier observation. At least one identity/state/configuration pin now fails,
or the original container cannot be read. The exact failing pin and current
serving state are unproven. Pause activation and obtain a sanitized current
inspection of the original container ID and the `evexia-backend` name.
Do not relax target pins, update timestamps blindly, recreate prepared
containers, or attribute any intervening restart/replacement to an actor
without evidence.

### Replacement runtime observed; previous recovery target retired

The subsequent operator status inspection established:

- The old container ID no longer exists.
- `evexia-backend` now identifies
  `da59b3db1eb22c201c86872d4ef02607755445a9ef28b0fce58fb652e6bd65e6`.
- Its image is
  `sha256:4b40bd302cb27ee685876aa209ac67331d3b99c195efe9e3cd31096ec282833a`.
- It is running, not restarting, started at
  `2026-12-07T10:00:22.244321304Z`, with restart count zero, no reported OOM kill
  and exit code zero.
- The observed working directory, unset entrypoint, no-mount/no-volume/no-
  healthcheck state, project-label presence, named network and loopback
  `8080` binding match the earlier surface configuration.

The actor, reason and complete source/configuration changes behind this
replacement are unproven. None of the supplied recovery attempts reached
stop/start; do not attribute this deployment to that procedure. Its pinned old
ID correctly prevented acting against the replacement.

**The previous recovery script, image and prepared containers are obsolete for
activation against the current service. Do not retarget or start them.** Their
current existence has not been rechecked. The newer image's source,
environment provenance, database identity/revision, storage contents,
command/lifespan and background-worker state are not established by the
surface inspection. Earlier empty-storage findings do not apply automatically
to this replacement. No workers-off activation or recovery is claimed.

First obtain a manual existing-session verification outcome against the current
service and the current installed account/system/schema/helper fingerprints.
If the incident persists, correlate its fresh request ID and re-establish this
runtime's independently matched database and exact failure stage before any
new correction/approval. Do not roll the service back to the previous image
or reuse previous secrets/configuration merely to finish the old procedure.

The replacement's five reported source fingerprints exactly match the
original unpatched account guard, system API, schema constant and two
capability helpers listed earlier. Thus the prepared compatibility correction
is not installed in this replacement. Its current browser verification
outcome was not included with those fingerprints; do not infer a fresh 503,
current database revision or configuration provenance from source equality.
Obtain the current manual verification result and fresh error/request metadata
before issuing another rollout procedure. If it still fails, independently
reconfirm this replacement's database target and revision before proposing a
new, replacement-specific image or activation approval.

The user's subsequent browser outcome was `502 error`, without a request path,
time or request ID. This is not evidence of a fresh `account_crypto_unavailable`
503. The current failure layer is unproven. Before proposing another backend
replacement, use bounded unauthenticated GETs of `/api/v1/version` through the
loopback API port, the previously observed loopback frontend port and the UAT
HTTPS origin. Return only status/content type and the failing browser path
(without query strings). These are manual connectivity observations, not
health/readiness suites or startup workflows. Do not assume stale proxy
resolution, a stopped API, a key defect or successful recovery without further
evidence. No restart/reload or new-target rollout is authorized by this report.

The user subsequently clarified that the encryption error still appears.
Protected Admin access remains unavailable; the intervening 502 report does
not supersede that current confirmation, and no connectivity observation was
returned. Current status/time/request ID remain unavailable. The replacement's
unpatched source is established, but its actual database revision is not.
Next obtain one bounded read-only replacement-specific observation of the
independently recorded UAT database identity/revision, installed startup-source
fingerprints and local-storage emptiness, without reading file contents,
accounts, keys or anchors. This does not authorize a new image build,
replacement, restart or application readiness check.

### Second target disappearance; pause retargeting

The replacement-specific metadata command returned `No such container` for
`da59b3db1eb22c201c86872d4ef02607755445a9ef28b0fce58fb652e6bd65e6`.
The diagnostic interpreter did not start, so it obtained no new database or
storage observation. The latest target is no longer accessible on the
operator's current Docker daemon. Another replacement/deletion or a changed
terminal/daemon context must be distinguished; do not invent another active
ID, repin blindly, or reactivate either retired candidate.

Read-only inspection of the checked-in deployment workflow established that
`.github/workflows/deploy.yml` runs on pushes to `main`, invokes release and
Docker-initialization validation, and later force-recreates both backend and
frontend through Compose (lines 3–23 and 165–169 at inspection). Its promotion
path also contains migration/readiness operations. This is a plausible
replacement mechanism, **not proof of which run or actor removed either
container**. No workflow was triggered or changed during this inspection.

Pause further container-ID retries. Coordinate a short interval with no new
UAT rollouts or triggering merges/pushes and let any already-running rollout
finish before a new baseline is taken. Keep serving services/database running;
do not disable CI, cancel jobs, change workflow configuration, or invoke the
ordinary deployment path under this task's current permissions. Confirm the
operator remains on the same intended VPS/local Docker daemon. A current
target/DB/source/storage snapshot and replacement-specific approval are still
required before any live correction.

The operator has now explicitly confirmed that UAT deployments are idle and
held. This is an operator assertion, not independent workflow-run telemetry.
Resume with a single read-only name-to-ID discovery and before/after runtime
identity comparison in the same VPS terminal; do not carry either retired ID
forward. Collect the current eight source fingerprints, independently matched
database revision and current local-storage state together. Dynamic discovery
here is read-only and is not permission to activate an arbitrary named service.
Any later build/start must be pinned to that returned immutable identity.
An optional preparation-only approval may be collected against this observed
snapshot, conditional on a stable intended UAT target, the reviewed source
fingerprints and the exact reporting/Spotlight merge revision. It does not
authorize activation, restarts, old-image reuse or ordinary deployment paths.

### Stable current snapshot and fresh preparation-only approval

The operator returned a stable before/after snapshot for:

- Container `b96b4d3c2a68e75aac23ae648857100af496d8e56912260c633e7d27eb7588bb`,
  named `evexia-backend`, running since `2026-12-07T10:13:06.450607228Z`.
- Image `sha256:5eb666f5de2298e9b3f30943b099b99a635f169ea50e2efad8ca92935eb02b3f`.
- All eight account/system/schema/capability/startup fingerprints match the
  reviewed original sources.
- Intended endpoint and independent physical UAT database identity both
  matched; actual sole revision is `0138_reporting_spotlight_merge`.
- Local storage is configured and empty.
- `RUNTIME_SNAPSHOT_STABLE=true`.

This re-establishes the unsupported-revision barrier on the current target;
it does not prove that no earlier logging or later key/record failure can
coexist. The reviewed compatibility correction remains unchanged.

The operator explicitly approved preparation only for this exact snapshot.
The image-preparation script is now pinned to the current immutable ID/image/
start time, copies the two original source files from that container, checks
their original and corrected hashes, and preserves their mode/ownership in a
COPY-only child of the current base. It no longer depends on a checkout working
directory or an unobserved network-name assumption. Exact target identity and
source fingerprints remain mandatory. No old image is activated or reused,
and no running container is created, stopped or changed. Activation still
requires separate approval after the new candidate digest is returned.

The operator successfully built the new child image with exactly the current
base plus two COPY layers (`--chown=0:0` for the original source ownership):

- Candidate tag `evexia-uat-account-compat:LrnabWxf`.
- Candidate image
  `sha256:0c501e8828f21dd84d89f173ff3687d65e1213b6025b44ebb9689730707fc88a`.
- Staging directory `/var/tmp/evexia-uat-account-compat.LrnabWxf`.
- Both corrected source fingerprints match the reviewed values above.
- `IMAGE_PREPARED_ONLY: serving runtime unchanged; activation NOT authorized`.

No startup, container creation/replacement, tests, migrations or key changes
occurred in this preparation procedure. The next action requires fresh
approval for this exact current container/base and new candidate, not either
retired image. Proposed activation is backend-only under the shared
`.deploy.lock`, preserving the current configuration/network address and
running direct Python/Uvicorn with `--lifespan off`. Explicitly disclose API
interruption, paused notification/expiry/low-stock/document workers, retained
original container and latest-original-image workers-off rollback. Keep the
deployment hold during verification. Do not invoke the ordinary deployment or
an application readiness suite to activate it.

No candidate start result has been returned. Acceptance of a Docker start
request alone will not prove application readiness or session recovery. Manual
Admin verification and separate fresh-sign-in evidence remain required, and
workers must not be silently resumed after verification.

The final execution proposal must pin the VPS/route, old and candidate image
digests, exact database identity/revision, environment provenance and explicit
old-image rollback action; disclose service interruption and session/draft
effects. It must identify the exact application command and inspect its actual
startup/import/lifespan path, rather than assume a direct Uvicorn start is
harmless. Obtain separate approval for any build/transfer, candidate
configuration/capability observation, restart or rollout. Key/anchor comparison
or account decryption observations require a bounded procedure whose output
contains only validity/match categories, never their values.

Do not push to a deployment-triggering branch or use the ordinary GitHub/Compose
deployment, development API launcher, post-merge setup, bootstrap or migration
runner: these paths can run prohibited checks or migrations. A source merge
alone is not approval to trigger such automation. Do not disable CI, remove
guards or change the activation target as a workaround.

**Only the explicitly approved, pinned, workers-off recovery procedure above
may proceed.** Do not substitute normal deployment or startup commands. The
complete proxy topology remains unverified; the bounded procedure preserves
the existing backend name, published port, network address and aliases rather
than changing routing or restarting the frontend. After authorized activation,
use the manual recovery evidence protocol in section 4; source delivery and
Docker start acceptance are not UAT recovery.

## 1. Establish the runtime without changing it

An authorized UAT operator should perform this section on the intended VPS.
Do not run Compose up/build, deployment scripts, release checks, bootstrap,
Alembic commands, health/readiness suites or service startup/restart commands.
Do not print `.env`, complete Docker inspection output, process environments,
database URLs, passwords, tokens, account identifiers or full request/response
payloads. Do not enable SQL logging or traceback capture.

1. In the existing Admin browser, preserve open drafts and the existing session.
   Supply the failed operation (`me`, `refresh` or `login`), HTTP status,
   timezone-qualified time and request ID only. Do not sign out, clear storage,
   export a HAR or repeatedly retry. If the old request's time cannot be
   recovered, state that explicitly before arranging one ordinary retry.
2. Use the operator's existing routing inventory and private proxy configuration
   viewer to follow **this hostname's API route** to the backend, including any
   upstream load balancer. Compare it with the running container, not just its
   friendly name. Record match/mismatch, immutable backend container/image IDs,
   and whether there are multiple API replicas. Inspect each implicated replica
   separately. Do not paste complete proxy configuration.
3. Locate the supplied request ID in retained proxy/API logs, first in the
   supplied time window (at most ten minutes). If time is unknown, use the
   logging system's bounded request-ID search and report its retention/window.
   Review raw matches privately. Return only time, operation, status, request
   ID, matching runtime ID, and a sanitized failure category if explicitly
   recorded. No match is not proof of success or a particular crypto failure.
4. Pin the container ID from that independently established route. The following
   metadata-only command is safe **after replacing the placeholder**:

   ```sh
   container='INDEPENDENTLY_VERIFIED_FULL_CONTAINER_ID'
   docker inspect --format '{{.Id}}|{{.Image}}|{{.State.Running}}|{{.State.StartedAt}}|{{range $name, $_ := .NetworkSettings.Networks}}{{$name}};{{end}}' "$container"
   ```

   Inspect image revision labels privately if available; absence of a label is
   not a failure. Re-inspect the pinned ID after the following observation.
   A changed/replaced runtime invalidates correlation.

## 2. Bounded database/source observation on that pinned runtime

Obtain the expected database name, cluster system identifier and database OID
from independently maintained **current UAT** operator records, not by copying
values learned from this connection. Keep them private. If those records or
permissions are unavailable, stop and return the missing evidence category.

Confirm the installed Python path and backend working directory privately.
The historical container used `/workspace/.venv/bin/python`; do not install
packages, invoke `uv run` (which may synchronize dependencies), or substitute
an ordinary application entrypoint to make this command work.

Run the following only with the independently pinned container and replaced
placeholders. This starts a short-lived diagnostic Python interpreter, **not**
the API, lifespan, migration runner or an automated readiness/release check.
It reads source fingerprints and catalog metadata only; it does not load users,
keys, anchors, sessions or ciphertext. Logs are suppressed solely in this child
to protect diagnostics; this does not measure or alter the API's logging state.

```sh
docker exec -i "$container" /workspace/.venv/bin/python -B - <<'PY'
import hashlib
import json
import logging
from pathlib import Path

logging.disable(logging.CRITICAL)
engine = None
stage = "configuration"
try:
    from sqlalchemy import create_engine, text
    from app.core.config import get_settings

    expected = (
        "INDEPENDENTLY_APPROVED_DATABASE",
        "INDEPENDENTLY_APPROVED_CLUSTER_SYSTEM_IDENTIFIER",
        "INDEPENDENTLY_APPROVED_DATABASE_OID",
    )
    if any(value.startswith("INDEPENDENTLY_") for value in expected):
        raise ValueError()
    settings = get_settings()
    url = settings.database_url
    if url.startswith("postgresql://"):
        url = url.replace("postgresql://", "postgresql+psycopg://", 1)
    if not url.startswith("postgresql+psycopg://"):
        raise ValueError()
    # No app/session factory/main imports or pool readiness callbacks.
    engine = create_engine(
        url, echo=False, hide_parameters=True,
        connect_args={"connect_timeout": 5},
    )
    stage = "target_metadata"
    with engine.connect() as connection:
        with connection.begin():
            connection.execute(text("SET TRANSACTION READ ONLY"))
            connection.execute(text("SET LOCAL statement_timeout='5000ms'"))
            connection.execute(text("SET LOCAL lock_timeout='500ms'"))
            connection.execute(text("SET LOCAL idle_in_transaction_session_timeout='10000ms'"))
            actual = connection.execute(text("""
                SELECT current_database(), system_identifier::text,
                       (SELECT oid::text FROM pg_database WHERE datname=current_database())
                FROM pg_control_system()
            """)).one()
            if tuple(actual) != expected:
                print(json.dumps({"target_matches": False}))
                raise SystemExit(2)
            stage = "revision_metadata"
            revisions = list(connection.scalars(text(
                "SELECT version_num FROM alembic_version ORDER BY version_num LIMIT 3"
            )))
            print(json.dumps({"target_matches": True, "revision_rows_up_to_three": revisions}))
            # No commit; explicitly roll back even this read-only observation.
            connection.rollback()
    stage = "installed_source"
    import app
    root = Path(app.__file__).resolve().parent
    for relative in (
        "services/account_crypto.py", "services/spotlight_capability.py",
        "services/mr_admin_references.py", "api/v1/system.py", "core/schema.py",
    ):
        path = root / relative
        print(json.dumps({
            "source": relative,
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
        }))
except SystemExit:
    raise
except Exception:
    # Exception strings/tracebacks can contain SQL, parameters or secret inputs.
    print(json.dumps({"observation": "blocked", "stage": stage}))
    raise SystemExit(1) from None
finally:
    if engine is not None:
        engine.dispose()
PY
```

If `pg_control_system()` is denied, stop. Do not grant privileges, change roles
or replace the independent comparison with self-derived expected values.
Ask the DBA to attest the same cluster/database binding through their existing
read-only administrative channel. SQL timeouts and connection failure are
observation failures, not account-decryption diagnoses.

The file fingerprints describe disk files, not proof of imported worker bytes.
The operator must correlate image digest, mounts (including source overlays),
worker start time and deployment records; privately compare the installed
account guard and its imports with the exact image's source. Return the
revision-handling decisions and probe names with literals containing personal
identifiers redacted. Do not paste entire files or arbitrary exception text.
If files changed after workers loaded, report that uncertainty; do not restart
to remove it without separate approval.

## 3. Interpret only after same-runtime evidence

| Evidence | Next bounded investigation; not authorization to change |
| --- | --- |
| Unknown revision, multiple rows, or an exact revision rejected by deployed account guard | Review deployed migration ancestry and guard source. Do not stamp, migrate or accept arbitrary revisions. |
| Exact accepted revision, inherited feature probe fails | Identify the specific missing column/table/guard using source and catalog metadata. Do not activate another feature to satisfy login. |
| API SQL echo/INFO logging active | Inspect effective API engine/logger settings privately. A diagnostic child's logger settings cannot prove the API's settings. |
| Key configuration construction fails | Compare secret-manager version/provenance and availability privately; report presence/validity only, never values. Do not regenerate or rotate. |
| Account anchor comparison fails | With reviewed deployed code, compare in memory and return only missing/match/mismatch; never output anchors, hashes of keys or comparison inputs. |
| Readiness passes but verification still fails | Correlate the actual request path. An authorized narrowly scoped in-memory read may be needed for the affected account's ciphertext/index consistency; do not scan all accounts or return identifiers/plaintext/ciphertext. |

The last three rows require a separately reviewed diagnostic matched to the
installed source; the first observation above deliberately does not access
keys or account records.

The original inspected source accepts both exact 0136 branches, but does not accept
`0137_spotlight_revisions_downloads` or `0138_reporting_spotlight_merge` in
account readiness. Operator-supplied database metadata and matching inspected
source now establish this compatibility blocker for 0138. The merge's full consent/Spotlight **and**
MR-reporting ancestry must be reviewed, retaining Allergy Results and all
predecessor probes. Neither a source-only merge nor a version label proves
compatibility. Do not advance the activation target as a workaround.

## 4. Required return evidence and activation boundary

Return only:

- Request operation, status, time/timezone and request ID.
- Proxy-to-runtime match; pinned container/image IDs and replica count.
- Independent database identity match (boolean; retain actual values privately).
- Actual Alembic revision rows and installed source fingerprints.
- Sanitized explicitly observed failure category, or `not yet isolated`.

Those results established the revision blocker and led to the approved
source-only correction above. Any proposed UAT change
must then name the independently pinned target, proven defect, minimal
source/configuration delta, exact commands and separate explicit approval.
Exclude release/regression checks, bootstrap, migrations and background feature
activation from that execution path. Preserve identities, passwords, key
history, encrypted records, authorization and session protections.

Following an approved correction, the user should retry verification in the
original Admin browser and confirm the protected destination without clearing
mounted drafts. Record only operation/status/time/request ID. **Existing-session
verification is not evidence of fresh sign-in.** If new-login recovery is
required, arrange a separate user-performed fresh sign-in and record it
separately. Until then neither kind of recovery is claimed.

## Current-base activation approval and handoff

The user separately approved backend-only workers-off activation of candidate
`sha256:0c501e8828f21dd84d89f173ff3687d65e1213b6025b44ebb9689730707fc88a`
against the stable original container
`b96b4d3c2a68e75aac23ae648857100af496d8e56912260c633e7d27eb7588bb`,
image `sha256:5eb666f5de2298e9b3f30943b099b99a635f169ea50e2efad8ca92935eb02b3f`,
started `2026-12-07T10:13:06.450607228Z`.

`scripts/current-uat-account-recovery-handoff.py` is the operator handoff for
that approval. It makes a new private copy of the retained VPS procedure,
requires each historical assignment to match exactly once, replaces the
retired prepared-container references with fresh stopped-container creation,
and executes only the new independently pinned procedure. The historical
procedure is not edited or executed. Its reviewed empty-directory allowance,
null-to-false OOM default comparison, storage preservation checks, shared
deployment lock and direct workers-off command remain in force.

The original serving container is retained. The workers-off fallback uses the
latest original image, not either retired base. No rollback automatically
stops a candidate that may have served requests. No regression/release checks,
API readiness suite, migration, bootstrap or deployment wrapper is invoked.
Deployments must remain held. The user must return the start result and then
manually confirm the protected Admin destination; fresh sign-in remains a
separate observation. Activation and recovery are **not yet evidenced**.

The operator subsequently reported `RECOVERY_START_REQUEST_ACCEPTED` from
`/var/tmp/evexia-current-account-recovery.8zfrvpen.py`:

- Active candidate container:
  `9879520d87d7c72e9a5922fdae4bcdd9ac0356e1fed12c13589b50be77fa2b76`.
- Active image: the approved `sha256:0c501e8828f21dd84d89f173ff3687d65e1213b6025b44ebb9689730707fc88a`.
- Workers-off fallback:
  `9cd128e60d7e0da163bdf999bcae85afa68629d073f8a1977890e0abc26e8be1`.
- Original container retained stopped: the approved `b96b4d3c2a68…` target.
- `BACKGROUND_WORKERS=OFF`.

This supersedes the preceding not-yet-activated status only. Docker accepted
the start; application readiness, existing-session recovery and fresh sign-in
are not yet confirmed. No further restart or worker activation is authorized
by this result.

The user then explicitly confirmed that retrying verification in the existing
Admin tab opened the protected Admin page. Existing-session recovery is now
manually confirmed following the approved compatibility-image activation.
The user did not supply a success timestamp or request ID, so neither is
inferred. Fresh sign-in remains unverified. Background workers remain off;
the deployment hold and later normal-release overwrite risk still require
an explicit operational handoff.
