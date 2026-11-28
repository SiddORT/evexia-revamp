# Sessions & Activity Logs account categories

The existing reporting page offers All accounts, Admin, MR and Doctor.
Category filtering is read-only and server-side, before bounded pagination.
The same predicate is used by Sessions, Activity events, the user picker and
the existing all-or-nothing CSV exports.

## Classification evidence

- MR and Doctor use the persisted account system role, not an active directory
  join, so inactive, disabled or unlinked accounts retain reportable history.
- Admin includes the protected Super Admin and null-system-role staff identities.
  Staff linkage counts even when deleted, inactive or login-disabled. Existing
  username-only Admin-portal credentials also count when no staff link remains.
- A null role by itself is insufficient. Missing actors, system events and
  otherwise unclassifiable accounts remain available under All accounts, not
  Admin. MR/Doctor roles cannot enter Admin through a staff linkage.
- These are reporting categories, not new roles, permissions or login grants.
  No historical identity or log is rewritten.

## Filter and request behavior

The category remains a draft until Apply, like dates, user and session state.
Changing the draft category clears the selected user and remounts its picker.
Picker requests include the draft category; search changes reset its offset.
Request keys hide stale picker results before effects cancel earlier requests.
Applying a changed category resets both report offsets through their existing
parameter-keyed paging. Switching tabs retains the applied category. Reset
returns both the draft and applied category to All accounts.

CSV requests use the applied category and retain the existing 5,000-row limit,
safe fields, formula handling, cancellation and authorization recheck. Pending
draft changes do not change an export's applied filters. Applied filter/tab/
account changes invalidate exports. A signed-in account change remounts the
account-owned page state, rather than rendering old filters or summaries first.

Category-filtered event search uses the original safe-projection SQL search path,
not globally capped search candidates that could discard matching category rows.
All-accounts search keeps its existing bounded candidate optimization and
Unknown/System search behavior. Global summaries and session lifecycle
eligibility/state calculations are unchanged.

## API source

The optional `account_kind` query parameter accepts `admin`, `mr` or `doctor`
on `/v1/admin/reporting/users`, `/sessions`, `/events` and both exports.
Omission means All accounts. Existing access restrictions and query bounds
remain in force.

The canonical OpenAPI document is scoped-exported with `reporting-accounts`.
As with the preceding Doctor reporting extension, current typed clients and
validators live in the existing `DoctorAccessApi`, `DoctorAccessTypes` and
`DoctorAccessValidators` namespaces. Their generation includes the user picker.
The page's existing authenticated reporting adapter sends the same parameters.
No unrelated generated contracts are regenerated.

## Verification boundary

Prepared using source/diff inspection and narrowly scoped offline contract/client
generation only. Runtime behavior was not verified. No tests, builds, typechecks,
regression/release checks, completion-validation wrappers, browser/runtime/API
probes, managed workflows, service starts/restarts, migrations, deployments,
startup or post-merge automation were run. Persistence, SQL execution/planning,
request races, CSV downloads and visual/accessibility behavior remain unverified.
