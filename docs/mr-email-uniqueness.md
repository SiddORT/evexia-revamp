# MR creation email uniqueness

New MR creation and create-only imports compare a nonblank email against saved
MR directory emails, MR accounts and their retained identifier reservations,
and Doctor contact emails. Comparison trims surrounding whitespace and ignores
case. Inactive and retained/deleted directory records participate. Historical
duplicates are not repaired or rewritten. Doctor writes and MR editing retain
their existing policies.

The same lookup runs before interactive credential preparation and again inside
the existing serialized creation transaction. Imports use it during both review
and commit. Existing account namespace/reservation safeguards still run.
Conflicts return `mr_email_duplicate`, mapped to the Email ID field and Identity
& contact tab without discarding the draft.

The Add MR form checks syntactically valid, nonempty candidates after 450 ms or
on blur. Changes cancel pending work and invalidate old results immediately.
Known conflicts block submission; failed checks do not imply availability.
Saving always performs the authoritative lookup. Blank email is still allowed
when the existing phone-or-email requirement is satisfied. Edit MR makes no
advisory request, so existing self-emails and historical overlaps remain editable.

`POST /api/v1/admin/mrs/email-availability` requires MR Add permission both at the
route and in the service. It accepts only an email, with no exclusion parameter,
and returns only `{ "available": boolean }`. Candidate emails stay out of URLs;
responses are not cached. Directory comparison decrypts only email values in
bounded batches, with no new plaintext storage or equality index. If a scan
exceeds 10,000 rows per directory, its five-second shared work budget, or cannot
decrypt/read all required data, it fails explicitly rather than returning
available. Existing account reservations outside MR remain independently enforced
by the account-identifier policy.

## Verification boundary

This delivery is source-only. Scoped source/diff inspection, syntax parsing and
offline endpoint-only contract/client generation are allowed. No regression or
release suites, completion-validation commands, browser/runtime checks, managed
workflow starts/restarts, migrations, synthetic live-record creation or
production activation were run. Runtime request timing, concurrency, persistence,
visual presentation and screen-reader behavior remain unverified.

Regenerate just this endpoint without invoking checks:

```sh
python3 -B scripts/export-api-contract.py --scope mr-email
cd lib/api-spec
pnpm exec orval --config mr-email.orval.config.ts
```

The standard package `codegen` command chains typechecks; it was not used.
