# Original preview Doctor refresh diagnosis

Bounded manual diagnosis in the original preview found three logged
`POST /auth/refresh` responses with HTTP 500 and these request references:

- `db9c68e0-cd63-4535-9c6f-a6be9c75a0cd`
- `eac11fe8-e352-4dbd-b4d9-60a964d781e2`
- `1ee9ce28-64d9-4308-91d8-a61716a4f661`

The existing middleware logs for those requests contained only
`unhandled_error`; they did not retain exception types. A separate bounded,
explicitly read-only invocation of the actual Doctor identity loader reproduced
SQLAlchemy `ProgrammingError`, driver `UndefinedColumn`, SQLSTATE `42703`.
The missing identifier was `doctor_directory.website_ciphertext`.
This is manual read-only reproduction evidence, not an exception trace captured
from those earlier HTTP requests.

The database reported `0136_allergy_consent_merge` and no website column.
The newly merged Doctor Website mapping made a full Doctor entity query require
the independently staged column. The existing refresh path calls this identity
loader before consuming/rotating the refresh credential.

The narrow repair defers only website ciphertext in the Doctor authentication
query, with raiseload enabled so accidental access fails explicitly. Website
is not authentication evidence. All existing account ownership, active/deleted
status, encrypted email correspondence, credential/session binding, reuse,
expiry, revocation, origin and session-rotation behavior remains unchanged.
No missing clinical data or website value is fabricated.

No release wrappers were running when inspected. Diagnosis collected no
credentials, cookie values, tokens, raw exception messages, SQL parameters,
Patient or Doctor contact values. No tests, builds, release/compatibility/
preflight checks, Project workflow, migrations, password resets or background
workers were run. Manual loader observations use read-only transactions and
rollback; no refresh credential was replayed by the operator.

The separately staged Website feature is not activated by this repair.
After the repair, the same bounded identity-loader invocation completed for a
linked active Doctor inside a read-only transaction, with website ciphertext
remaining unloaded. Only the managed preview-only API was reloaded; its listener
returned on port 8080 with lifespan workers off and supervised scanner running.
Signed-in browser refresh still needs confirmation from the existing session;
read-only identity loading alone does not exercise cookie rotation end to end.
