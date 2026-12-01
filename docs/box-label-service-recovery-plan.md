# Proposed service-only recovery for IT-000003

Status: the user subsequently approved the temporary session. Its pre-start
ownership check then found the API and portal already running, started
independently. No replacement session or configuration change was performed.
One exact unauthenticated routed status GET returned 401 JSON
`authentication_required`; authenticated status/PDF evidence remains pending.
See `immunotherapy-box-labels.md`. The plan below remains conditional, not an
instruction to replace or stop those independently running services.

## Findings

- The API artifact routes `/api` to port 8080. The portal artifact routes `/`
  to port 25965, with `BASE_PATH=/`.
- Saved logs show a successful earlier API start, then a later duplicate API
  bind failure on 8080, and a portal duplicate-start failure on 25965.
- Current task-container inspection found neither app process nor either
  listener. This does not establish the state of the user's original tab or
  prove the cause of its original fetch rejection.
- The normal API script refreshes schema metadata and runs development database
  synchronization before Uvicorn. It cannot be used under this task's
  restrictions.
- The API's FastAPI lifespan creates notification, expiry, low-stock and label
  workers. The notification and expiry loops can perform work immediately.
  Merely bypassing the shell startup script is therefore insufficient.
- All four worker launches are inside that lifespan. Uvicorn's explicit
  `--lifespan off` provides a proposed way to serve existing HTTP handlers
  without starting those workers. It does not disable authentication,
  authorization, host policy, private storage checks or request middleware.
  This proposal is based on source inspection, not an executed startup.
- Development compatibility diagnostics can run a preflight subprocess.
  Neither those endpoints nor readiness/release diagnostics should be called.

## Approval needed before execution

Approve a temporary, development-only API service command and starting **only**
the existing API and portal services. The API must skip the normal startup
script and disable lifespan processing. Do not click Project, use screenshot
tools, start Canvas or run release workflows. Do not alter production commands.

Use the artifact configuration tools to preserve existing routing and injected
service configuration; do not create replacement workflows or hand-edit
artifact manifests. If a temporary command cannot be applied without starting
unapproved automation, stop and report that blocker.

Proposed API command, run from its existing artifact directory:

```sh
APP_ENV=development EVEXIA_MANAGED_PREVIEW=1 \
python -B -m uvicorn app.main:app --no-proxy-headers \
  --app-dir backend --host 0.0.0.0 --port "${PORT:-8080}" --lifespan off
```

Keep the existing portal command and injected `PORT=25965`, `BASE_PATH=/`.
Do not add a Vite API proxy or change origins based on a direct-port response.
Do not install packages, rewrite generated metadata or repair a schema mismatch
if startup fails. Missing dependencies or stale schema declarations are stop
conditions requiring separate approval, not permission to run setup.

## Execution boundaries after approval

1. Recheck ownership of ports 8080 and 25965 immediately before starting.
   If occupied, identify the owning app and its impact; do not kill it or start
   a duplicate. Reconfirm the exact configured service commands.
2. Apply only the temporary development API command, then start only the two
   existing artifact services. Inspect their startup logs without calling
   compatibility, readiness or release endpoints. Confirm that no lifespan
   workers or unrelated workflows were started. Stop if the platform cannot
   preserve these boundaries.
3. Use the user's actual routed preview, never the direct Vite port as API
   routing evidence. Do not extract or borrow browser credentials, log in as
   the user or expose tokens/private links.
4. In the user's existing authorized session, the exact allowed product reads
   are:
   - `GET /api/v1/admin/immunotherapy-orders/60aef5ec-04b1-46c7-a724-5f926e47eeaf/box-labels`
   - only when ready, the same path plus `/pdf`, using Open saved PDF.
   An unauthenticated 401 proves only that the route is protected, not that the
   user's saved status or PDF works. If authorized browser evidence is not
   safely available, report that remaining limit rather than impersonating it.
5. Do not choose Prepare saved labels, Retry preparation or Rebuild saved PDF.
   Do not run the preparation operator, recover queues or regenerate files.
   A read may preserve a detected stale-document invalidation, and a successful
   PDF read writes its normal access audit; these existing handler behaviors
   are not business-record edits or permission to regenerate anything.
6. Record transport/HTTP outcome and safe error classification without patient
   data, credentials or private file URLs. Distinguish successful startup from
   successful authorized status, and status from actual saved-PDF opening.
7. Agree on the service-only session's duration before starting. It is a
   temporary diagnostic session, not normal operation: background jobs remain
   paused in that API process. On conclusion, stop only the services started
   for this session and restore the original development command **without
   restarting it**. Do not silently leave background processing disabled or
   activate the normal startup lifecycle.

## Still prohibited

No automated tests, builds, typechecks, regression/release checks,
completion-validation wrappers, preview screenshots, migrations, deployments,
business-record changes, unrelated activation or automatic POST retries.

The task cannot be declared resolved from this plan or the source-only error
handling changes. It requires current authorized status and retained-PDF
evidence through the actual routed preview, or an explicit report that access
remains blocked.
