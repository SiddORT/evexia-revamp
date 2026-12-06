# Saved Stellergo preview: scoped verification

## Scope and method

Run `node artifacts/evexia-portal/tests/stellergo-preview.isolated.mjs`.
The test bundles the actual preview, summary inspector, document renderer,
template-response validation and bundled-font loader. Chromium runs offline:
requests are intercepted, the API/session boundary is synthetic, and the shell
reproduces the real header/workspace/content and breadcrumb CSS structure.
The real Super Admin shell's authentication, notification and activity behavior
is not exercised. No listener, service startup/restart, migration, seed, shared
record mutation, retained PDF upload or PDF generation is performed.

The fixture has 198 immutable saved rows, three languages (English, Marathi,
Bengali), including a row with all three translations blank, a long saved name,
and 198 distinct saved photo references. Each request has a simulated 20 ms
delay and returns the same small synthetic PNG; decoding and A4 canvas capture
are real. This isolates the serial-round-trip bottleneck, not real storage,
bandwidth, large-image decode costs or production latency.

Before merging, the test compares against the original renderer and font loader
read from Git HEAD. After merging, it omits the historical comparison if HEAD
already contains the bounded worker pool; current-state assertions still run.
Generated screenshots stay in ignored `generated-artifacts/stellergo-preview`.

## Observed result

A representative completed scoped run in this workspace:

| Measurement | Original serial | Updated |
| --- | ---: | ---: |
| First visible cover | 5,107 ms (only final result published) | 95 ms |
| First table page | 5,107 ms (only final result published) | 203 ms |
| Complete 19-page preparation | 5,107 ms | 2,306 ms |
| Maximum concurrent photo requests/decodes | 1 | 4 |

Every one of the 19 captured A4 page images was byte-for-byte identical to the
original renderer, including row ordering, photographs and blank language/result
cells. The unchanged PDF and print paths consume that same complete page array.
This comparison does not claim an emitted PDF or physical print was tested.
Progressive objects were rejected by the PDF renderer before any PDF was built.

## Checks passed

- Cover and first table page appear while complete-document actions remain disabled.
- Four-worker bound; operation-local repeated-photo deduplication (198 rows
  sharing a photo required one fetch/decode); original per-row 80 MiB byte cap.
- Retryable photo-request and decode failures, explicit preparation retry,
  sibling cancellation, drained requests, released object URLs and font faces.
- Identity invalidation rejects preparation; version selection remains usable
  while photos load; switching versions and unmounting stop old work.
- One displayed page image; Previous/Next plus Left/Right and Home/End navigation.
- Saved details start closed; explicit inspection mounts ten rows at a time;
  the final eight rows are reachable. Blank translations display as blank,
  without fallback translation or library reads.
- No outer horizontal or vertical overflow at 1920×1080, 1366×768,
  1280×720, 1024×768, 800×600 and 390×844, with saved details closed and open.
  Loading and error states also fit the laptop fixture. The narrow-screen
  inspector expands over the page instead of consuming its remaining height.
- Ready-version branch retrieves only the retained PDF, offers no generation,
  issues no snapshot photo requests, and bounds the native viewer.
- Zero fixture API writes and zero PDF generations; no browser JavaScript errors.
- Service syntax checks and `git diff --check`.

## Not verified

- Real authenticated saved-version loading or private-storage/network timings.
  No authorized existing session was used and no service was started to obtain one.
- The supplied screenshot's exact dimensions were not available as an image in
  this task; 1920×1080 and ordinary laptop sizes were measured instead.
- Native PDF page navigation, printer dialogs and PDF viewer behavior in other
  browsers. The retained-file fixture checks the branch and geometry with an
  inert PDF blob, not a real historical file.
- Large real photographic images, slow live connections, or a full release
  regression run. Broad release/completion-validation workflows and managed
  service restarts were explicitly outside this task.

The app-preview screenshot reached the public EVEXIA entry page only. It did
not verify the signed-in preview; rendered preview evidence is synthetic.
