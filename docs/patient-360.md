# Connected Patient 360 — source-only handoff

## Delivered source, not runtime activation

Patient lists have an additive **View 360** action. The dedicated pages are
`/doctor/patients/:id/360` and `/admin/masters/patients/:id/360`.
Existing patient creation/editing, dosage history, episode listing/creation and
allergy-result journeys remain separate. There is no MR Patient 360 page.

The page uses connected FastAPI reads only, not browser-local records or samples.
It adds no storage tables, migrations, indexes, permissions, writes, exports,
uploads, diagnoses, treatment advice, notifications or patient login.

**No tests, regression/release checks, builds, typechecks, validation commands,
browser/manual runtime scenarios, screenshots, service/workflow starts/restarts,
database probes, migrations or deployments were performed.** Existing runtime
activation, schema/key availability and signed-in presentation are unverified.
Offline scoped OpenAPI export and direct Orval source generation were performed;
those commands neither run the app nor establish operational readiness.

## Authority matrix

Every endpoint revalidates the actor and Patient Master access before its
patient-dependent reads. Server projections, not browser filtering, enforce
these rules:

| Source | Doctor | Admin / saved-role staff |
| --- | --- | --- |
| Registration identity | Nondeleted patient currently assigned to the authenticated Doctor | Existing Patient Master read authority |
| Saved allergy measurements | Current assignment **and** original appointment Doctor/user participant | Restricted; no private table probe, count, timestamp or existence query |
| Original result PDFs | Same intersection; safely readable saved appointment report only | Restricted, irrespective of Patient Master or order grants |
| Episodes, symptoms, image references and trends | Current assignment **and** creating Doctor/user ownership | Restricted; no private source query or aggregate |
| Immunotherapy order history | Only existing Delivered SUB eligibility projection from the private episode workflow; no general order detail link | Existing independent Immunotherapy read authority and explicit saved patient ID |
| KIT history | Restricted | Existing KIT read authority and explicit saved patient ID |
| Lupin history | Restricted | Existing Lupin read authority and exact membership row |
| SPT history | Restricted | Existing SPT read authority and exact `master_patient_id` membership; exclude Draft |
| Shipment dates | Not part of Doctor eligibility projection | Independent existing Shipment read authority, in addition to family and Patient access |
| Other documents | No generic patient-file grant; only original appointment PDFs above | Independent Immunotherapy and Read Attachment authority; exact verified finalized prescription/patient/order links only |

Private restriction messages never imply that a record exists or does not exist.
Admin does not request result/episode sections at all; direct API calls to those
sections also return generic restrictions without querying their private sources.
MRs cannot acquire Patient Master authority through this endpoint.

An order for a Doctor or MR alone is not a patient order. Lupin/SPT multi-person
orders return only this patient's explicit membership, not other people or
financial fields. Separate SPT registrations are **never** joined by name.
Incomplete SPT drafts do not become shared patient history.

## Precise date meanings

- `registeredAt` is `PatientDirectory.created_at`, the authoritative Patient
  Master creation instant. The header uses the subscribed display date/time
  preferences and shows elapsed duration since that instant. It is labelled
  **System registration**, not clinical care.
- Clinical care-start date is **Not recorded**. Neither first order, earliest
  appointment, assignment nor episode supplies a substitute.
- Allergy appointment `scheduledAt` is a scheduled instant, not proof of test
  performance. `testRecordedAt` is the time Conducted status was explicitly
  saved, not an independently entered clinical test date; the UI distinguishes
  both and says the separate actual test date is not recorded.
- `resultsRecordedAt` is when the latest saved measurement version was recorded.
  Versions do not become separate tests; review/history presentation stays hidden.
- Report `recordedAt` is the saved report/file creation time, not a clinical
  report-submission event or date of testing.
- Episode graphs use each saved **occurrence date**, inclusive of selected
  bounds; creation timestamps appear separately in detail.
- Orders use their saved business order date. Shipment `actualDeliveryDate`
  and `shippedAt` come from the existing authorized Shipment projection.
  A missing value is **Date not recorded**; missing permission is explicitly
  restricted, not empty. The Doctor-only SUB projection does not expose these
  dates, and says so rather than fetching a broader order response.
- Delivery, even a saved actual date or Delivered state, is not administration.
  No later PDF implies that a report was submitted for an earlier order.

## Read composition and bounds

The five section GETs under `/api/v1/patient-360/{patient_id}/` are `identity`, `results`,
`reports`, `episodes` and `orders`. All responses are private/no-store.
Pages contain 25 entries; offsets are bounded to 1,000,000.
Each section has its own loading/error/empty/restricted/unavailable presentation,
explicit retry for failed reads and pagination. Tabs remount to read fresh data.
Pagination retains Previous even if a source shrinks beyond the current offset.

Identity succeeds before any subordinate section mounts. Patient/actor/role
changes unmount the previous state; nonauthenticated states hide and discard
the read-only view. Abort controllers and session-bound transport checks discard
late responses, including PDF reads. No sensitive shared or local-storage cache
is introduced.

Allergy results count/page original-participant appointments with saved result
evidence, selecting only the latest version per appointment. The latest-version
subquery is itself participant/patient scoped. Result metadata never scans
months or an entire directory. Original PDFs are separately paged, only `ready`
reports, delivered through the existing participant-protected source reader and
pixel-only private PDF viewer, not public file URLs or a new download workflow.
The additional patient-scoped report-source GET revalidates current assignment
and exact appointment/patient membership under the graph lock, then delegates
to that original participant/integrity/storage reader. It never relies on a
previously loaded identity card to authorize a later PDF read after reassignment.

The exact existing Histamine rule is reused: for positive Wheal x, only x−1,
x−2 and x−3 match, without rounding or broad threshold intervals. All saved
results remain available; catalogue blank entries never count as completed
patient tests. These are recorded findings/rule matches, not allergy diagnoses,
severity grades or treatment recommendations.

The episode service reuses existing ownership predicates, capability readiness
and immutable record decryption, preserving the repaired listing. Because
occurrence dates are encrypted, it reads a complete authorized set capped at
2,000 lifetime episodes, then selects an inclusive period of at most 366 days.
If that complete source exceeds the cap, the section rejects explicitly with
no partial counts or misleading graph. Both graph aggregates cover the complete
selected period, **not** the current 25-entry detail page. Frequency columns
include zero-count days; accessible text and table equivalents accompany them.
The symptom timeline pages full-period date/name aggregates independently,
avoiding an unbounded date-by-symptom matrix. Exact saved wording is retained;
custom symptoms are not silently merged through today's master.

**Structured triggers are not recorded.** No trigger fields were verified in
the current episode schema. Symptoms, positive test matches, notes and shipment
events are not reinterpreted as triggers; no NLP or causal clustering is run.

Admin order reads authorize the family before count/decryption/page projection,
and follow the existing policy/financial/identity lock order. Only narrow
nonfinancial fields leave composition. Doctor Delivered SUB reads reuse
`episodes.it_choices` with its default behavior unchanged; composition opts out
of its internal commit to retain locks through outward validation.
Only saved SUB identifiers are shown. Families with no saved line identifier
say **Line identifier not recorded** rather than inventing one.

Original result PDFs and prescriptions are distinct document types. Prescriptions
retain their saved media type (PDF/image), source order and creation timestamp.
KIT/Lupin order-wide attachments are not assumed to be clinical reports for
every member of the order. No broad attachment search or filename disclosure is
added. Where an explicit clinical report/order association is absent, Orders
says **Not linked**; prescriptions are not described as submitted results.

## Source inventory and prerequisites

- API: new `api/v1/patient360.py`, `schemas/patient360.py` and
  `services/patient360.py`; exact Doctor GET allowlist and router registration.
- Reuse: existing directory authorization/crypto, private episode records and
  Delivered SUB eligibility, original-participant allergy readers/ranking/source
  custody, order-family authorization/projections and Shipment projection.
- Portal: `components/patient360/`, Admin wrapper, Doctor/Admin routes and list
  actions, breadcrumbs, narrowly scoped memory-token transport and staff route
  permission match. Shared EVEXIA styles and date preferences remain authoritative.
- Contract: isolated `patient360.orval.config.ts`, scoped exporter mode and
  dedicated generated client/schema modules. Unrelated OpenAPI path/schema
  values were retained; no broad client regeneration was used.

Actual use requires the existing directory encryption phase, saved identity
permissions, participating source schemas/retention guards and decryption keys,
and existing private report storage. Missing or broken prerequisites produce
unavailable/failed states, never local fallback or claims of no history.
No prerequisite was activated, restored or verified here. Any later runtime
verification or operational activation requires separate approval; this handoff
is source completion only.
