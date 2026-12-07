# Source-reviewed Stellergo seed

This is a **manually run, development-only data seed**, not a PDF-import feature,
translation provider, migration, startup hook or release check.

## First-time setup from the library page

The protected Super Admin library page now offers **Seed allergens** beside
Refresh and New entry. This prepares source code only; it does not authorize
reseeding the populated shared preview or production execution.

- Setup status uses the whole saved library, stable source UUIDs and unique
  exact name/text equivalents, never the visible page or search/language/status
  filters. Loading, unreadable status and API errors disable setup.
- A fully accounted-for library shows **Already seeded**, even if source
  entries were subsequently edited or deactivated. Those differences are
  reported, never reset. A populated unrelated library is blocked. Missing
  source identities with ambiguous same-name entries remain conflicts rather
  than being declared successfully seeded.
- Opening the page, dialog or **Reconcile setup status** performs reads only.
  The themed confirmation describes the 200 entries, 198 reviewed private
  photographs, seven uncertain Marathi fields and two absent photographs.
  Missing selected-language text is now allowed to remain blank in templates;
  the older all-three-texts-required statement below is historical, superseded
  by the current blank-language template policy. Photos remain mandatory.
- English, Marathi and Hindi must each resolve to one exact active,
  non-deleted Language Master choice. Missing/unavailable/ambiguous choices
  block setup. **Open Language Master separately** uses the existing protected
  page: explicitly add Marathi there if missing, then return and reconcile.
  Setup never creates, reactivates or duplicates a language.
- Only `APP_ENV=development` admits setup inspection or a step. Non-development
  requests return a protected, non-cached 403 with development-only guidance
  **before** resolving or reading optional seed inputs. No source counts or
  eligibility are inferred from this response; the normal library listing is
  independent and may truthfully be empty.
- Development reads an explicit absolute `STELLERGO_SEED_DIR` when configured.
  That directory must contain `source-names.tsv`, `photo-checksums.json` and
  `photos/001.jpg` through `photos/198.jpg`. A configured path is authoritative:
  missing/changed files never fall back to another package. With no configured
  path, source checkouts locate `seeds/stellergo` beneath an ancestor containing
  `pyproject.toml`; no fixed ancestor index or working directory is assumed.
  Missing files, a relative path, changed source TSV/checksum manifest or
  changed crop bytes return sanitized 503 guidance, never setup eligibility.
  No path/provider exception text is returned.
- The backend Dockerfile's optional **development-seed** target copies only the
  reviewed TSV, checksum manifest and JPEG crops to `/app/stellergo-seed` and
  declares that private path. A separately approved development image may select
  that build target; it does not set `APP_ENV`, create languages or execute setup.
  The default final **production** target and unchanged `docker-compose.yml`
  exclude the optional package. Other development installations may supply the
  same package in a private read-only server directory with an explicit path.
  Never place these photographs in frontend/public assets. Normal startup and
  non-development setup status do not require the package.
- The confirmed run sends sequential **one-row** requests, not a background
  task or subprocess. A row's names and photo are committed atomically through
  ordinary validated library saving, active-language admission, optimistic
  revision checks, clean-image scanning, private put/head and protected
  checksum-verified photo read-back. No new database table/migration is needed.
- Each step requires a fingerprint of the current saved identities/revisions,
  source, language admission and environment. A transaction-scoped library
  admission lock serializes setup with ordinary name saves, including
  equivalents under other IDs; existing row/revision locks protect photo and
  status races. Stale fingerprints or duplicate requests stop with a conflict.
- Stable saved rows are the durable progress journal. Unique exact equivalents
  are skipped without attaching any photo. Only a matching, active,
  revision-one stable source entry with no current/retained photos can receive
  its missing source photo. No edited/inactive entry or existing photo is
  replaced. No template/PDF operation is called.
- Pausing/leaving stops subsequent requests; the current request may finish.
  Scanner/storage/transport failures stop the run without retries. After an
  uncertain response, explicitly **Reconcile setup status**, then review and
  confirm **Resume setup**. A concurrent/original request either holds the
  admission lock or invalidates the prior fingerprint when it commits, so an
  absent read never authorizes a blind replay.
- Progress and final counts describe all source rows: imported stable source
  entries, skipped equivalents, conflicts, pending rows and incomplete rows.
  “Imported” is saved-state evidence, not an attribution to the current browser
  run. Intentional blanks/photos remain incomplete. Source row details identify
  incomplete/conflicting entries. Completion refreshes the normal listing.

### Setup/filter repair — source-only review, 2026-12-07

The previous import-time sixth-ancestor expression is incompatible with the
Docker `/app/app/services/stellergo_seed.py` layout: its parent chain has fewer
than six entries. The route imports this service lazily, so the defect can
affect setup while leaving the separate empty listing operational. The default
image also omitted the repository seed directory. These are confirmed source
and packaging findings, **not** confirmation of the exact deployed VPS failure.
No VPS revision, traceback or current server log was supplied for this repair.

The fix resolves assets lazily, rejects non-development setup first and retains
the existing sanitized error transport instead of changing the successful
200-row response contract. The UI shows **Setup unavailable**, disables setup
and displays the server's actionable explanation; unavailable input never
becomes an empty-success/counts response. Reconcile is still explicit and
read-only. Successful development responses, source checksum constants, stable
identities, admission/fingerprint/row locks, no-overwrite rules, private
scanner/storage requirements and historical template/PDF behavior are unchanged.

Only source and diff inspection was performed for this repair. No syntax
parser, checksum command, generator, test, build, typecheck, regression/release
suite, completion-validation wrapper, API/browser/runtime check, screenshot,
workflow restoration, service start/restart, database read/write, migration,
deployment or startup/post-merge operation was run. The development image,
runtime path handling, authenticated UI, keyboard behavior, responsive geometry,
scanner/storage and concurrency have **not** been executed or verified.
Earlier verification notes below describe earlier work only.

### Verification limits for the original setup control

No seed execution, API mutation, database access, shared migration, service
start/restart, managed preview restoration, screenshot or browser test was
performed for this addition. No disposable target was approved, so neither the
signed-in UI nor scanner/storage/concurrency behavior was verified live.
Only changed-source inspection, syntax-only parsing, reviewed-input checksum
inspection and scoped offline API-contract/client generation were performed.
These are not regression/release results or source-photo reapproval.

At entry, 21 release-check process roots (24 processes including descendants)
were already running and were stopped. Their earlier execution is disclosed,
not claimed absent. No regression/release suite, build, typecheck or
completion-validation wrapper was intentionally invoked. Do not use preview
tooling that restores workflows to collect evidence for this restricted task.

## Template-picker runtime repair — 2026-12-06

The original preview still contained all 200 library entries. Its running API,
however, predated the merged activation controls: library responses omitted
`status`, and both `status=active` and `status=inactive` returned all 200 entries.
The updated editor correctly rejected that unconfirmed response. This was not
another missing-data incident and did not justify reseeding or assuming Active
in the client.

Only the existing managed API service was reloaded using its declared
`EVEXIA_PREVIEW_ONLY=1` command. Schema synchronization was skipped and lifespan
workers remained disabled. The reloaded original routed API returned:

- Active listing: HTTP 200, total 200, 25 rows on each of the first two pages,
  with explicit `status: "active"`.
- Inactive listing: HTTP 200, total zero.
- Active Milk search: HTTP 200, one matching entry with explicit Active status.

No library/template/photo writes, reseeding, migration or document generation
were performed. The frontend contract and eligibility guards were not weakened.
The existing picker's **Retry** action reloads its results without discarding the
mounted template draft. The rendered signed-in picker has not been independently
verified after the reload.

Eight release-check workflows were already running at entry and were stopped.
Their earlier execution is not claimed absent. No regression/release checks,
builds, typechecks or completion-validation commands were launched for this
repair.

## Original-preview visibility repair — 2026-12-05

The original workspace `9bd1d1ea-b7fe-4e8b-8aa6-02e5591a96a0` and its
already-running API were inspected before importing. Its confirmed development
binding was `helium:5432/heliumdb`, primary, cluster `7689828272860483604`,
database OID `16384`, actual schema `0134_spotlight_category_merge`.
The saved library contained **zero** rows and no Milk source identity. The
affected routed protected API likewise returned HTTP 200 with `total=0`.
The earlier historical reports below were therefore not evidence that this
target currently contained the entries.

The existing seed was then explicitly applied to that existing local API, whose
loaded identity matched the affected routed preview. The already-approved
Marathi choice was added through the protected Language Master API; English,
Hindi and Gujarati were not changed. The import saved **200** source entries
with their stable IDs and **198** verified private photographs. No source
spellings, uncertain Marathi fields or missing source photos were invented.
The nine incomplete rows below remain incomplete. Saved template versions
remained zero before and after; no template/PDF was created or edited.

`original-preview-import-report.json` retains this run separately from the
historical reports, including the confirmed target and post-import observations.
Independent read-only database observations found all 200 stable seed IDs.
Protected reads through the affected original preview returned 25 distinct rows
on each of the first two pages with total 200. Milk search found the stable
source identity and its three saved language texts; its protected photograph
returned HTTP 200 and matched the reviewed checksum.

The original API process was left running unchanged, with lifespan workers
disabled. No check commands, builds, typechecks, migrations, startup hooks,
service starts/restarts or workflow restoration were invoked. No preview tool
or automated browser run was used. The user subsequently confirmed in the
existing signed-in session: **Visible; Milk and paging work**. The actual
preview's rendered listing, Milk search and page navigation are therefore
user-confirmed, independently of the protected API observations above.

## Saved outcome

The first import saved **200 new reusable Stellergo library entries** in the
existing development API, starting from an empty library:

| Result | Count |
| --- | ---: |
| Numbered source rows accounted for | 200 |
| New saved library records | 200 |
| Already-present records during first import | 0 |
| Conflicting records during first import | 0 |
| Verified, privately stored source photographs | 198 |
| All three printed names plus verified photograph | 191 |
| Incomplete records requiring clarification or a photo | 9 |

`import-report.json` records the actual first-import identities, source page/row,
saved revisions and verified photograph metadata. Photo bytes were read back
through the protected library endpoint and matched the reviewed checksums.
The saved-template listing was identical before and after the import.
No inventory Allergen Master write, template save, PDF issuance, translation
request, storage/scanner setting change, migration or service restart was used.

Marathi was missing from active Language Master. The user explicitly approved
adding it through the existing protected Language Master API. English, Hindi
and Gujarati were not edited. Gujarati is **not** a printed source column.

### Incomplete records

These source rows have verified photographs and English/Hindi text, but their
**Marathi text was left absent**, not guessed or corrected:

| Source row | PDF page | Printed English label | Clarification |
| --- | --- | --- | --- |
| 136 | 5 | Ailanthus Excesia | Marathi glyphs |
| 160 | 6 | Aspergillus Niger | Marathi transliterated spelling |
| 163 | 6 | Candida Albicans | Marathi conjuncts |
| 165 | 6 | Curvularia lunata | Marathi vowel marks |
| 167 | 6 | Aspergillus Flavus | Marathi transliterated spelling |
| 188 | 8 | Mite (D Pteronyssinus) | Marathi parenthesized spelling |
| 197 | 8 | Cricket | Marathi conjunct |

Rows **199 Histamine** and **200 Saline**, both on PDF page 8, have all three
printed texts but **no printed photographs**. No images were invented or
attached. They cannot be used in a new template until independently approved
photographs are provided. The incomplete printed Hindi phrase for Histamine
is preserved literally, not completed or clinically interpreted.

The other seven incomplete rows cannot be used in an English/Marathi/Hindi
template until their Marathi field is clarified. A library photograph alone
does not establish completeness for a particular set of three template languages.

Authored odd spellings and distinctions (including repeated Marathi/Hindi names
for different English source entries) are intentional. This is not a spelling,
translation, taxonomy or clinical-quality correction exercise.

## Files and privacy

- `source-names.tsv`: visually reviewed printed text; blanks identify uncertain
  language fields. The internal label is the printed English source label.
- `photo-regions.json`: exact source page/row mapping and photo-only crop geometry.
- `photos/001.jpg` through `198.jpg`: approximately 0.6 MB total of reviewed
  seed-input crops. Runtime photographs are served from the existing verified
  private storage, **not** from these repository inputs or public URLs.
- `photo-checksums.json`: approved crop checksums, validated before any seed login.
- `import-report.json`: first-import result; keep this as historical evidence.
- `reconciliation-report.json`: subsequent read-only reconciliation of the saved
  records; no library/photo writes were requested during that pass.

The original PDF and full-page scans are deliberately **not bundled** with the
seed. No cover, clinic header/branding, patient identity/contact information,
handwriting, measurements, results or signatures are included in the crops.
Printed names come only from the three printed language columns.

Source PDF SHA-256:
`a7251ada32ae6c5d9718fe5bf3993b93d03b18d97fe8f99d20cabd399e82471d`.

## Explicit usage

Use the project's existing Python runtime with `httpx`. No application import,
database driver, direct SQL, migration command or package installation is needed.
Use only an **already running, approved development API**. The script refuses
non-loopback API targets and never starts or restarts any service.
Do not point a loopback proxy/tunnel at production.

The existing `EVEXIA_INSPECTION_LOGIN` and `EVEXIA_INSPECTION_PASSWORD` secrets
must identify an authorized protected Super Admin. They are read in memory,
never accepted in CLI arguments or written into reports. The seed signs in
normally and signs out only its own session; it does not fabricate an identity.

Read-only data reconciliation is the default:

```sh
python3 -B scripts/seed-stellergo-pdf-library.py \
  --report seeds/stellergo/reconciliation-report.json
```

Explicitly import into an approved development workspace:

```sh
python3 -B scripts/seed-stellergo-pdf-library.py --apply \
  --report seeds/stellergo/last-run.json
```

Only if a new development workspace also lacks Marathi, and its administrator
has separately approved adding that language:

```sh
python3 -B scripts/seed-stellergo-pdf-library.py --apply --create-marathi \
  --report seeds/stellergo/last-run.json
```

The default API is `http://127.0.0.1:8080/api/v1`. `--api` accepts only local
HTTP development API URLs ending `/api/v1`. Reports contain no credentials,
account identity, response bodies or private object-storage keys.

### Reruns and interruptions

- IDs are stable UUIDv5 values derived from the exact source PDF hash and source
  row number; row position in the nonsequential PDF is not a new identity.
- Every source identity is read before saving. Matching saved entries are
  verified/skipped; changed names or photos are reported as conflicts.
- For pre-existing records with different IDs, only a unique exact name-and-text
  match is considered already present. Similar labels, translations or
  photographs never authorize merging. Same-name differences require review.
- Names are created with expected revision zero. Photos attach only to untouched
  revision-one seed records with no retained photographs; all ordinary revision,
  scanner, format, private storage put/head and protected read checks remain.
- Existing equivalent records are never edited or given replacement photos.
- Unknown save/upload outcomes are reconciled by reading the exact stable ID and
  checksum, not by blindly replaying the write. Infrastructure failures stop
  further imports; the source-numbered report preserves partial outcomes.
- Already-imported entries with clarified/edited names will conflict with this
  original seed rather than be overwritten on a later run. Resolve them manually;
  do not erase history or silently change the reviewed source manifest.
- A successful import report is not a regression/release result or permission
  to activate services, migrate, run the seed in production or issue PDFs.

### Re-extracting crop inputs

Not needed for ordinary reruns. With the exact original PDF available locally:

```sh
python3 -B scripts/seed-stellergo-pdf-library.py \
  --prepare-photos attached_assets/PDF_report_1796473112960.pdf
```

This uses the existing `pdfimages` command and Pillow, excludes page 1, and
extracts only reviewed photo interiors for source rows 1–198. It makes no API
call. Visually review every output before recording new crop checksums with
`--approve-reviewed-photos`. Re-extraction must **not** be used to replace saved
photos automatically; changed checksums cause saved records to conflict.

## Verification boundary

Only source review, actual scoped library saves/uploads, bounded protected
read-back and seed-only source parsing were used. No regression/release suite,
typecheck, build, browser test or completion validation command was requested.
The workspace had already launched release-check processes before the first
agent command; those process trees were stopped immediately when discovered.
That pre-existing execution must not be described as "no checks ever ran."
The first seed completed all saves/read-backs, then mishandled an empty logout
response. Its recorded result remained intact; the seed now handles empty/204
responses. The subsequent data-only reconciliation is recorded separately.
