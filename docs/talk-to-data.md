# Talk to Data

A chat button at the bottom right of admin screens. Permitted users ask typed
questions about sales, orders, collections and dues, inventory and expiry, and
MR performance. It is read-only.

## Turning it on (VPS)

Add these to the `.env` file read by the backend container (see
`docker-compose.yml`), then recreate the backend container
(`docker compose up -d backend`). No code change or rebuild of the screens is
needed.

| Setting | Required | Meaning |
| --- | --- | --- |
| `TALK_TO_DATA_PROVIDER` | yes | `openai` or `anthropic` |
| `TALK_TO_DATA_API_KEY` | yes | The provider's API key. Server only. |
| `TALK_TO_DATA_MODEL` | no | Defaults: `gpt-6.1-sol` (OpenAI), `claude-sonnet-5-6` (Anthropic). Set a model your account can use. |
| `TALK_TO_DATA_TIMEOUT_SECONDS` | no | Whole-answer limit, 10–55, default 50. Kept below the web proxy's 60 seconds. |
| `TALK_TO_DATA_DAILY_LIMIT` | no | Questions per user in 24 hours, 1–1000, default 100. |

Also needed:

- Database revision `0164_talk_to_data`, applied by the normal release
  migration step. The backend's readiness check fails without it.
- Outbound HTTPS from the backend to `api.openai.com` or `api.anthropic.com`.
- The existing directory encryption keys. Chats are encrypted with them, so keep
  old keys for as long as the saved chats must stay readable. The directory key
  rotation tool does not re-encrypt chats.

Without both a provider and a key, the chat says it is unavailable and the
question box is disabled. To turn it off again, remove the key.

The provider bills the account that owns the key. The daily limit is per user,
not a spending cap; set spending limits with the provider.

## Who can use it

- Super Admin, and admin staff whose role has **Talk to Data > Use**. Never MRs
  or Doctors.
- Each answer also needs the matching permission: Dashboard (sales, orders,
  dues, MR ranking), Stock Status, Low Stock, or Disposal (expiry). Sales Target
  achievement is Super Admin only, like the report it comes from.
- If a permission is removed, earlier answers that used that data are hidden
  from the user.

## What leaves the system

The typed question, up to six earlier turns of the same chat, and the lookup
results: figures, MR names, Zone names and stock item details. Lookups never
include patient or doctor identities or anyone's contact details. Whatever a
user types is sent as written; the screen tells them not to type such details.

The AI never writes or runs database queries. The system runs a fixed set of
lookups built on the existing reports and calculates the figures. The AI writes
the wording, so check important figures against the linked screen, which is also
shown with the period and filters used.

## Chats and usage log

Users see only their own chats and can archive, restore and delete them.
Deleting hides a chat from its owner only. Super Admin opens **Talk to Data
Log** from the profile menu to see who asked what, the answers, lookups and
failures, including deleted chats. The operational data cleanup script removes
chats and the log together with other operational data.

## Checks

`EVEXIA_ELIGIBILITY_DISPOSABLE=approved-private-fixture sh scripts/test-api-foundation.sh tests/test_talk_to_data.py`

These use a simulated AI service. Real answer quality, the default model names
and each provider's live behaviour are unverified until a key is added.
