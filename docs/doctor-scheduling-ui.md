# Doctor scheduling UI — source-only handoff

## Prepared UI changes

- The shared Doctor/MR calendar uses its available **component width**, not a
  desktop viewport assumption. At 960px of content width the calendar and
  selected-day agenda sit alongside each other; below that they stack.
  Doctor booking always follows them rather than becoming a third narrow column.
  Smaller calendar cells use status dots; form fields and appointment rows wrap.
- The heading includes concise IST guidance and one page Refresh action for the
  month and, for Doctors only, the bounded booking-options read.
- Only HTTP 503 with the existing `allergy_scheduling_unavailable` error code
  feeds the shared availability summary. It can describe either or both failed
  reads. Its explicit Retry retries only recognized failed reads, not successful
  independent content. Network, invalid-response, authentication, unexpected
  service and paging-change failures retain targeted recovery.
- Quiet dependent placeholders do not claim an empty calendar, empty agenda or
  absent Patient/MR eligibility. Eligibility guidance requires successful options.
  Loading uses explicit text rather than an indefinite skeleton-only panel.
- Same-month refresh retains previous appointments and details, labels them
  unverified and disables confirmation until the relevant read succeeds.
  Unloaded selected-day results are described as partial rather than empty.
  Retained options stay visible but disabled and marked unverified after failure.
  The independent successful read remains usable.
- Booking stays mounted. Refresh/retry does not reset form state, its frozen
  request/body, unresolved phase or saved result, and never invokes a mutation.
  Duplicate in-flight reads are synchronously guarded; month changes abort the
  prior month read and aborted results cannot replace the current month.
  Options still load only the Doctor's scoped 50-Patient page, with explicit
  further paging; month pages retain their 100-record bound.
- An uncertain MR confirmation stays blocked until a successful read actually
  returns that appointment. Refresh does not clear uncertainty on failure or
  when a record is absent from the loaded page. Confirmation and booking remain
  separate explicit actions with the existing role-bound transport.
- Calendar/List selection, date keyboard navigation, saved details, pagination,
  session handling and unsaved-navigation warnings remain in source.
  Focus outlines, selected/today distinctions and the session status announcement
  remain explicit. The session notice is outside the inert interaction region.

## Backend is not restored by this work

The development declaration inspected here still names
`0124_it_order_documents`. The prior diagnosis in
[Doctor scheduling failure repair](doctor-scheduling-failure-repair.md)
recorded missing scheduling tables/guards, email-purpose support and fixed
template assignments. Those catalog findings are **historical**, not a fresh
database observation.

Existing restoration **Task #1746** owns the separately approved operational
repair and is currently reported blocked awaiting input. Existing **Task #1747**
owns post-activation read-only confirmation. Neither was executed or duplicated
here. No contract, backend, schema, data, permissions, SMTP or delivery changes
were made by this UI task.

## Exactly what was inspected

Source inspection covered `AllergySchedule.jsx`, `BookingPanel.jsx`,
`scheduling.css`, `schedulingUtils.js`, the new `useScheduleOptions.js` hook,
the scheduling transport in `adminSession.js`, backend scheduling authorization,
readiness and read/mutation contracts, the scheduling exception response,
existing scheduling/diagnosis documentation, the development declaration and
the focused diff. Shared workspace card/header CSS was inspected for compatibility.

A read-only process listing showed existing API and Vite processes and no
matching release-check process at that instant. This task did not start, stop
or restart them. This is not evidence of their readiness, database revision,
prior execution or authenticated scheduling behavior.

No automated suites, regression/release checks, completion-validation commands
or wrappers, builds, typechecks, screenshots, browser/API probes, database queries,
service restoration, migrations, booking/confirmation writes, email sends or
deployment were performed. Runtime layout, keyboard/screen-reader behavior,
refresh races, session interruptions and successful activated reads remain
unverified. This handoff establishes prepared UI source, not restored scheduling
availability or passed runtime checks.
