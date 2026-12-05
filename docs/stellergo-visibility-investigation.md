# Stellergo visibility investigation — blocked at original-preview access

## Target and evidence boundary

The affected target supplied for this work is:

`https://9bd1d1ea-b7fe-4e8b-8aa6-02e5591a96a0-00-4nbv234okadk.sisko.replit.dev`

The execution workspace reports a different, fork-suffixed preview hostname.
Its running Uvicorn process serves port 8080 with `--lifespan off`.
That process is not evidence of the original preview's API or database.

Direct, redirect-disabled GET requests to both original-preview paths returned
HTTP 307 to Replit's `https://replit.com/__replshield` access gate:

- `/admin/stellergo-kit-test/allergens`
- `/api/v1/admin/stellergo/allergens?limit=25&offset=0`

Redirect query parameters were not retained. These responses precede application
authentication; they establish neither an empty library nor an application
failure. No original-preview protected response or database identity was
available. A fork-local unauthenticated request returned JSON HTTP 401, but no
fork-local login, library read or import was used as a substitute.

## Source and historical observations

- The library route is linked from the Stellergo template listing.
- The listing requests 25 rows, supports search and offset paging, and rejects
  unconfirmed responses rather than treating them as an empty result.
- Backend listing counts and returns all saved library snapshots; it has no
  completeness filter.
- Historical import and reconciliation reports respectively record 200 imported
  and 200 already-present entries. Both report unchanged saved templates.
  Neither establishes the original preview's current data.
- The historical Milk identity is
  `b96ceea9-5726-57f2-9a58-1f4c197df7f9`.

There is not yet evidence for a route, validation, rendering, schema or data
repair. No application code, library records, photographs, templates, PDFs,
permissions, runtime configuration or migrations were intentionally changed.
No seed was run.

## Pre-existing execution disclosure

At the first process inspection, configured release-check processes and an
`alembic upgrade head` process were already running. The check process trees,
including then-active migration descendants, were stopped immediately after
discovery. A subsequent bounded process observation found no matching check or
migration processes.

This task did not launch suites, builds, typechecks, workflow restoration,
startup hooks, post-merge runners or preview tools. Stopping pre-existing
processes does not prove that their earlier execution had no effects; no such
claim is made.

## Needed to continue

The user subsequently confirmed that their signed-in library displays
“library is empty.” This is original-browser presentation evidence, not yet a
captured protected response, database identity or proof that the stable seed
records are absent. No error, response total, search result or page-change
result was supplied.

Use the user's existing authorized original-preview browser session to open
the library, explicitly Refresh, note the displayed total or exact error,
change page if available, then search for Milk. Do not share credentials,
cookies, access tokens or a full network archive.

If it still fails, obtain the bounded protected listing response's HTTP status
and application error through an authorized original-target session before
choosing any repair. Map that target to its actual API/database before any
data write. Missing schema belongs to the existing separate development
synchronization work, not this task.

If protected original-target access cannot be supplied to this execution
workspace, continue in the original app's main Agent conversation, which can
inspect that workspace's already-running API and development database. Carry
forward the prohibition on checks, workflow restoration, startup hooks and
migrations. Do not run the seed merely because a fork's library is empty.

The restoration remains **incomplete**. Original-preview data, photograph
integrity, saved-snapshot integrity and signed-in rendering have not been
confirmed in this investigation.
