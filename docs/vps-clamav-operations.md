# VPS ClamAV operations

Docker Compose provisions the private malware scanner for VPS file uploads.
This does not change the Replit Preview scanner supervisor or its
`127.0.0.1:3310` endpoint. Do not publish the scanner port or route it through
the frontend/reverse proxy.

## Service and configuration

The `clamav` service uses Cisco Talos' maintained `clamav/clamav:stable_base`
image, with signed virus definitions stored in the private
`evexia_clamav_database` Docker volume. The image starts `freshclam` and `clamd`;
`FRESHCLAM_CHECKS=24` requests checks throughout the day. Definitions are
updated independently of image rebuilds and survive container replacement.
The initial definition download and engine load can take several minutes.
ClamAV is configured for a 100 MiB streamed/file limit, a 400 MiB total scan
limit, two scan threads, and a queue of eight. Keep any deployment-specific
backend upload limit at or below the ClamAV stream limit. Compose allows up to
30 minutes before treating the first scanner health check as a failure.

The scanner TCP port is not published. Only the backend and scanner share the
dedicated `scanner` bridge network; the backend resolves `clamav:3310` there.
That network is not marked `internal`, so FreshClam can reach its official
update service. PostgreSQL and the frontend are not attached to it. The backend
starts when the scanner container starts, not only when it becomes healthy, so
scanner startup or outage does not disable unrelated API features.

Compose overrides only the Docker backend's scanner settings:

```text
SCANNER_BACKEND=clamd
CLAMD_HOST=clamav
CLAMD_PORT=3310
```

Keep the existing production `.env` values for database, authentication, and
private storage. Do not copy the Replit development `.env.example` defaults
over the Compose scanner settings. ClamAV needs several GiB of memory to load
definitions; Compose reserves 3 GiB and limits the service to 6 GiB and 2 CPUs.
Keep sufficient VPS memory available for signature reloads. Do not reduce the
upload/stream scan bounds to work around a scanner resource failure.

## Health checks

Docker checks ClamAV's `PING`/`PONG` protocol locally. Check container health
without printing the expanded environment:

```sh
docker compose ps
docker inspect --format '{{.State.Health.Status}}' evexia-clamav
```

The backend exposes `GET /api/v1/health/scanner` as scanner-specific evidence:

- HTTP 200 with `{"status":"ready","backend":"clamd"}` means clamd answered.
- HTTP 503 with `{"detail":{"status":"unavailable",...}}` means the backend is
  configured with scanning disabled.
- HTTP 503 with `{"detail":{"status":"unreachable","backend":"clamd"}}` means
  the configured scanner did not answer its private endpoint.

The endpoint never returns the scanner host, port, file data, or signature
details. `GET /api/v1/health` and `/api/v1/health/readiness` remain independent:
the first reports API liveness and the second checks database/schema readiness.
Neither is made dependent on scanner health.

## Update and restart procedure

Run these commands on the VPS from the directory containing the approved
Compose file and `.env`. They update the scanner image, rebuild the backend,
and recreate only those two services; they do not run database migrations or
change existing file records.

```sh
docker compose config --quiet
docker compose pull clamav
docker compose build backend
docker compose up -d --force-recreate clamav backend
docker compose ps
```

Wait until `evexia-clamav` reports `healthy`, then check
`GET /api/v1/health/scanner` through the configured application HTTPS origin.
First startup may remain `starting` while FreshClam downloads definitions and
clamd loads them. If it remains unhealthy, investigate the logs and available
memory before restarting repeatedly. Recreating the scanner preserves its
signature volume; do not remove that volume as part of routine updates.

## Safe diagnostics

Use bounded service logs and inspect only startup, update, health, and sanitized
error evidence:

```sh
docker compose logs --since=30m --tail=200 clamav
docker compose logs --since=30m --tail=200 backend
```

For ClamAV, check that FreshClam completed an update and clamd loaded the
databases without memory or startup errors. For the backend, check the
`/health/scanner` status and the request ID plus `scanner_unavailable` or
`scanner_failed` error code. Do not copy raw logs into tickets without review:
never include patient details, filenames, request bodies, file bytes,
credentials, or expanded Compose configuration. The application sends file
bytes to clamd with `INSTREAM`; it does not send the client filename.

An unavailable or unreachable scanner is not a clean result. Uploads remain
quarantined and unreadable; Immunotherapy multipart uploads return a clear 503
scanner error and are not attached. Infected uploads remain rejected. Restore
scanner health, then use the existing authorized reconciliation flow for a
quarantined file; it must pass format, integrity, and a fresh clean scan before
it becomes readable.

Do not upload the EICAR test string to a live VPS. The isolated backend suite
has an opt-in real-clamd case for clean JPG, PNG, and PDF files and a direct
EICAR signature scan. Run it only against an isolated test scanner:

```sh
cd artifacts/api-server/backend
DATABASE_URL=sqlite:///unused APP_ENV=test SCANNER_BACKEND=unavailable \
TEST_CLAMD_HOST=127.0.0.1 TEST_CLAMD_PORT=3310 PYTHONPATH=. \
  python3 -m pytest -q tests/test_verification.py -k real_clamd_scans
```

The EICAR sample is sent only to clamd; it is not a valid upload format. The
regular isolated tests separately cover format validation, clean upload
publication, infection rejection, scanner-unavailable quarantine, and
unreachable-host quarantine. Without `TEST_CLAMD_HOST`, only the real-daemon
test is skipped.
