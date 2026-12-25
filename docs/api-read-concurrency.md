# API read concurrency and request timing

## Rule

| Request | Isolation | Advisory and row locks |
|---|---|---|
| Authenticated `GET` | one `REPEATABLE READ` snapshot | none taken |
| `GET` listed in `EXCLUSIVE_GET` | unchanged (`READ COMMITTED`) | unchanged, exclusive |
| `POST` and other methods | unchanged | unchanged, exclusive |
| Workers and operator commands | unchanged | unchanged, exclusive |
| Talk to Data lookups | snapshot | none taken |

The switch is in `app/db/read_snapshot.py`: `current_identity` starts the
snapshot after authentication, and two session events skip
`pg_advisory_xact_lock` statements and `SELECT ... FOR UPDATE/SHARE` for that
request. Services are unchanged. The three MR dashboard routes that already
opened a snapshot keep it.

**Adding a `GET`:** it is a lock-free read by default. If it writes anything, or
must wait for an in-flight save, add it to `EXCLUSIVE_GET`.

**What changes for revocation:** a permission or session change applies to every
request that starts after it commits. A read already running finishes on its
earlier snapshot; before, the change waited for that read to finish.

## Lock callers

"Access" is the access-policy lock (`zone_policy.lock_policy`); "Financial" is
`order_eligibility.LOCK` (145580). "By method" means the helper serves both:
reads under `GET`, writes under other methods.

| Caller | Locks | Classification |
|---|---|---|
| `mr_orders.authorize` (orders, drafts, references, financial reports, ledgers, dashboards, MR sales, document views) | Access, Financial | By method |
| `settlements.transaction` | Access, Financial (twice) | By method; save-outcome checks exclusive |
| `shipments.transaction` | Access, Financial | By method |
| `upcoming_dosage._authorize` | Access, Financial | By method; exports exclusive (download evidence) |
| `patient360.transaction` | Access, Financial | Read; report source exclusive (audit) |
| `order_notification_worker` | Financial | Write |
| `capability_policy.authorize_options` (settings and operational screens) | Access | By method |
| `master_policy.authorize_master` (master screens) | Access | By method; exports, samples and PIN lookups exclusive |
| `zones`, `roles`, `staff`, `doctors`, `doctor_patients`, `allergens`, `pricing_rules`, `immunotherapy_extract`, `allergy_schedules` authorization | Access | By method |
| `file_policy.authorize` | Access | `/files/` routes exclusive (audit and quota) |
| `downloads.record` | Access | Write |
| `invitations`, `api/v1/reporting` activity | Access | Write |

## Reads that write, or must wait (kept exclusive)

- Save-outcome checks (`.../requests/{key}`, credit, adjustment and edit
  recovery, expiry reconcile): an absent result is only trustworthy once the
  original save has finished, and some record a cancellation.
- Master exports and samples, download and dosage exports: download evidence.
- Private files, episode and spotlight images, allergy sources and templates,
  Patient 360 report source: audit and rate-limit rows.
- PIN lookups: rate-limit rows.
- Immunotherapy box, bottle, address and abroad-letter status and every
  Immunotherapy PDF: can update saved document state or write an audit row.
- Invoice Details: reclaims expired image reservations.

Order, shipment, purchase and report listings and their row-data exports write
nothing and are lock-free.

A sign-in session found expired is still recorded as expired, because
authentication commits before the snapshot starts.

## Request log

Each `http_request` entry has `duration_ms` and `lock_wait_ms` (time waiting on
the access-policy and financial locks only; row locks and other advisory locks
are not counted). Both are numbers; no identifiers or SQL are added.

## Measured (disposable database, synthetic data, one API process)

| Case | Before | After |
|---|---|---|
| Six MR home calls together, 400 ms of added work each | 3774 ms, waits up to 2041 ms | 2407 ms, no waits |
| Five Admin reads together, 400 ms of added work each | 3154 ms, waits up to 1634 ms | 2090 ms, no waits |
| Six MR home calls together, real queries | 1723 ms | 2070 ms |
| Five Admin reads together, real queries | 1391 ms | 1715 ms |
| Six MR home calls one at a time, summed | 1173 ms | 1127 ms |

The third and fourth rows are slower on purpose-built tiny data: those requests
are almost entirely Python CPU work, and one Python process runs that on one core
at a time. Running them truly together used about 40% more CPU. The gain is for
requests that wait (database time, slow reports), which no longer hold up others.
The 400 ms delay is a sleep, so it shows the best case for waiting work.

Focused test: `tests/test_read_concurrency.py`, run through
`scripts/test-api-foundation.sh`.
