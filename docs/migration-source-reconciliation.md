# Reporting and Spotlight source reconciliation

## Doctor Episodes source branch reconciliation

The independent prepared `0140_doctor_episodes` branch introduced another
source head beside `0139_website_source_merge`, causing merge setup's source
review to stop before database synchronization.

The empty `0141_episodes_source_merge` joins those exact heads. It preserves
existing migration bytes, development/operator targets, readiness boundaries,
single-head enforcement and generated review metadata. Its classification
describes only the empty join, not activation permission for Episodes, Website,
Admin reporting or editing/downloads.

Literal source-graph inspection found one resulting head. Setup was not retried:
the wrapper performs database synchronization and service reconciliation.
No migration, record mutation, service action, regression/release check,
build or typecheck was run. Future setup success and runtime feature activation
remain unverified and separate.

## Doctor Website source branch reconciliation

The Doctor Website source introduced a second head, `0137_doctor_website`,
beside `0138_reporting_spotlight_merge`. This caused source review during merge
setup to stop before database synchronization.

The empty `0139_website_source_merge` joins only those exact source heads.
Its explicit automatic classification applies to the empty join, not permission
to execute either ancestry. Existing migration bytes, development target,
readiness boundaries and generated review metadata remain unchanged.
The setup script still fails closed on malformed graphs; it was not weakened.

Only source inspection and literal graph inspection were performed. No setup
retry, migration, schema review refresh, regression/release check, build,
typecheck, workflow restart or record mutation was run. A future setup run
remains unverified. In particular, the Doctor Website handoff forbids reloading
its ORM/runtime into an unmigrated service; this source join neither resolves
nor authorizes that separate activation.

## Prepared source only — 2026-12-07

The MR Reporting merge introduced `0136_mr_reporting_admin`, independently
descending from `0135_allergy_results`. The existing Spotlight branch ends at
`0137_spotlight_revisions_downloads`, through the Allergy Results/consent join.
These two source heads caused post-merge source review to stop with
`MULTIPLE_OR_MISSING_SOURCE_HEADS`, before database synchronization.

With explicit approval for source-only reconciliation,
`0138_reporting_spotlight_merge` joins those exact two heads. Its upgrade and
downgrade contain only `pass`; it changes no tables or business records.
Its explicit `automatic` classification describes only this empty join, not
approval for its ancestors or activation of either feature.

The development contract remains exactly `0135_allergy_results`. No existing
migration ancestry, migration bytes, activation boundary or schema target was
changed. The post-merge script's single-head guard and failure propagation remain
in place; no exception was suppressed or treated as successful setup.

Do not upgrade to this new source head to repair a running preview. Its ancestry
includes staged consent, editing/download and Admin reporting capabilities.
Each operational activation remains subject to its own scope and prerequisites.

Verification is limited to source/diff inspection and parsing revision literals.
The declared graph now has one source head and the development target's ancestry
is unchanged. Source-review manifests and generated schema metadata were not
refreshed. No setup/review/synchronization wrapper, migration, database operation,
test, build, typecheck, regression/release check, workflow action or service
restart was performed. A successful future post-merge execution has not been
observed; this removes the identified graph blocker, not all possible later
dependency, metadata, target-binding or readiness failures.
