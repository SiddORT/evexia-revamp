# Address geography data

The address selectors use **country-state-city 3.2.1** by **Harpreet Singh**
and its contributors, from
https://github.com/harpreetkhalsagtbit/country-state-city.
The package and its data are distributed under **GPL-3.0**:
https://www.gnu.org/licenses/gpl-3.0.html.
The complete license is retained in the installed package's LICENSE file.
The city field also links to a copy of that license included as a build asset.
Upstream credits its geographical data source at
https://github.com/dr5hn/countries-states-cities-database.

## Local asset preparation and delivery

`scripts/prepare-address-geography.mjs` partitions the installed, exactly pinned
3.2.1 dataset into ordinary local JSON assets. The Vite configuration invokes it
before development serving and packaging, including direct Vite invocations;
`pnpm --filter @workspace/evexia-portal prepare:geography` is an optional
preparation-only command. Neither preparation path invokes tests, release
checks, migrations, or application services. A changed package version fails
explicitly until its data contract has been reviewed.

The country list retains every source country. Each country has a separate
state list, and each source country/state pair has its own city-name file,
including explicit empty files for states without cities. All city groups are
retained, even if a group has no corresponding source state entry. Coordinates
and unused country metadata are not sent to the browser. Only exact duplicate
city names within a state are collapsed, as in the previous selector.

Output lives in `public/address-geography/<fingerprint>/`. The fingerprint
covers the preparation format, all three source JSON files and the license.
A complete output directory is published atomically. These generated files are
excluded from Git and deployment inputs and are recreated locally from the
locked dependency; Vite includes them in the packaged site's public output.
The complete upstream license and source metadata accompany that output.
No generated dataset needs to be committed.

Published catalogue directories explicitly use mode `0755`. Preparation uses
`mkdtemp`, whose owner-only `0700` root otherwise survives the atomic rename
and a container build's copy into nginx. A worker with a different user cannot
traverse that root even when the JSON files themselves are readable. Preparation
also corrects the root mode when reusing an existing fingerprint directory;
the fingerprint and data contract remain unchanged. nginx's catalogue location
returns a real 404 for unavailable files instead of the SPA's HTML fallback,
without bypassing host admission.

The browser fetches the country list, the selected country's states and only
the selected source state's city names. For example, Maharashtra uses
`cities/IN/MH.json` while keeping the existing normalized state identity `27`.
Indian alias aggregation still unions every applicable source-state file
(including the merged Dadra and Nagar Haveli / Daman and Diu entries). City
selection identities remain normalized-country/state plus encoded original
name; country-name versus country-code save contracts do not change.

These are same-origin, base-path-aware assets, not runtime imports of the
worldwide JSON and not a remote geography provider. All data is bundled for
local delivery without contacting the publisher. No address or PIN is sent to
the dataset publisher. PIN requests continue to use the existing authenticated
master-specific India Post adapters.

## Loading and recovery

Every country, state and city load in the shared selectors has a 12-second
deadline. Success, failure, timeout, parent change and unmount clear the
deadline; failure, timeout and cleanup abort that attempt's fetches. A late
completion cannot replace a terminal result or another parent's choices.
Changing parents also hides obsolete choices immediately, before effects run.
No automatic retries, page reloads or address mutations are performed.

Only successfully parsed and validated JSON arrays are cached. Pending promises
and failures are not cached, and explicit retry starts a new, revalidated fetch
for failed assets rather than reusing a rejected module import. Timeout and
failure messages retain the entered address and offer a keyboard-accessible
retry button outside the dropdown as well as the existing menu action.
Historical and postal-only choices remain available under their original
parents. The same behavior is shared by Doctor, MR, Patient and optional Storage
Location geography; PIN lookup has its own independent feedback and retry.

The catalogue is not an authoritative postal directory. Saved spellings and
valid India Post results may differ and must not be silently replaced.

## Compatibility and verification

Only Storage Location submits an ISO country code; MR, Patient and Doctor
continue to submit country names. Indian state aliases map to the established
State/UT names. No saved address is rewritten just by opening an edit form.
All existing master validation remains in place, including MR's existing
six-digit PIN rule and Storage Location's supported-country and Indian-state
validation. Foreign country selection does not trigger India Post requests.

Source inspection found that the previous city loader dynamically imported
the entire worldwide city JSON (8,064,491 bytes in the installed package) for
one state, then filtered/transformed it in the browser. The shared catalogue
hook had no deadline. These are confirmed source-level reliability defects,
not proof of the specific runtime cause of the reported Maharashtra stall.
No safe existing asset response was inspected, so asset-delivery failure,
JSON transformation failure, an exception and a still-pending operation could
not be distinguished at runtime. The authenticated PIN provider was not
identified as the cause and was not changed.

Verification for this repair was limited to reading source and diffs: asset
preparation/resolution, Vite entrypoints, response validation, parent/alias
mapping, timeout cleanup, retry/cache behavior, retained addresses and shared
consumers. The shared Doctor Add/Edit identity section's disabled password
controls, their tooltip and password-only CSS were removed; saved-record
invitation actions and password onboarding code were left unchanged.

No asset-preparation command, tests, builds, browser scripts, screenshots,
regression suites, release checks, migrations, managed workflow starts/restarts
or runtime requests were run. Actual asset generation/delivery, rendering,
keyboard interaction, retry recovery and PIN requests remain unverified at
runtime. This source review does not claim observed runtime success.

## Doctor Add Patient assistance repair

Source inspection confirmed the generated countries asset exists locally with
`isoCode`/`name` rows, and Indian state/city excerpts match the client contracts.
Vite preparation precedes public-file discovery, exposes the fingerprint through
`__ADDRESS_GEOGRAPHY_PATH__`, and serves/copies the public directory. The client
prefixes it with `import.meta.env.BASE_URL`; the registered portal base is `/`.
The static container copies that packaged public output to nginx. No source
evidence required a new provider, replacement dataset or Doctor/Admin grant.

The existing local fingerprint root has owner-only permissions, matching the
preparation defect described above. This establishes a cross-user static-serving
failure condition, **not the observed cause of the Doctor preview report**:
the running response, process identity, asset status and content type were not
probed. Actual Doctor catalogue loading/retry and packaged delivery remain
unverified. No preparation command was executed and existing generated assets
were not changed manually.

The repair leaves client parsing, success-only caching, explicit retries,
deadlines, stale-response protection, parent dependencies and historical/postal
address retention unchanged. The separate central API gate now admits only
the existing Doctor language GET, six-digit nonzero-leading PIN GET and fresh
Patient POST in addition to its previous routes. Dedicated identity validation,
name-only bounded language paging, server-derived assignment and uncertain-save
guards are unchanged; no Patient edit/delete/remap/import/export is admitted.
Only source/file/diff reading was performed: no tests, builds, typechecks,
regression/release/completion-validation commands, runtime/API/browser probes,
service/workflow actions, migrations, activation or deployment.
