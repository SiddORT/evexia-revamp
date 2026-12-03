# New-password length policy — source only

Newly chosen passwords use an 8-character minimum and the existing 128-character
maximum. This applies to MR provisioning and manual enrollment, staff initial
credentials, Doctor invitation setup, eligible account recovery, existing
password-change requests, and protected Super Admin bootstrap/fresh-install
validation. The trusted operator's MR account-creation prompt uses the same range.
Protected Super Admin recovery eligibility and tooling boundaries are unchanged;
this does not enable public recovery for that account.

Confirmation, optional blank-field server generation, exact whitespace handling,
hashing, password reuse checks, session revocation, rate limits and authorization
are unchanged. Existing passwords remain valid under the existing login rules;
no reset or account mutation is required. No password screens were added.

Eight is a manual minimum, not a generator length. The existing MR 15-character,
staff 12-character and other server-generated credential policies remain intact.

The committed OpenAPI document, generated validators and generated type comments
were narrowly edited by hand; no generator was run. Existing test labels and
message assertions were updated as source only.

Only source search, flow tracing and diff inspection were performed. No tests,
builds, typechecks, regression/release/completion-validation commands, browser/API
probes, screenshots, workflow/service starts or restarts, migrations, invitations,
emails, credential changes, deployment or automatic post-merge checks were run.
Runtime behavior has not been verified because checks were explicitly prohibited.
