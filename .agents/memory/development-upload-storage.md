---
name: Development upload storage
description: User-approved local storage boundary and a ClamAV download diagnostic caveat.
---

For now, the user wants uploads stored in S3-compatible folders inside the project,
not in App Storage.

**Why:** The user explicitly said, “we have to store in s3 compatible folders in
the project folder for now.”

**How to apply:** Preserve backend-neutral object keys and private local storage;
do not interpret this as permission to move existing upload bytes to a cloud bucket.

The earlier proposed MR/patient folder layout is superseded for new
Immunotherapy orders and IT-0003 by the approved order-owned document namespace.
See [Immunotherapy order documents](immunotherapy-order-document-policy.md).
Other historical objects remain untouched.

**Why:** The user explicitly rejected permanent patient/shared ownership and
approved consolidated folders only for new orders and IT-0003.

**How to apply:** Keep the private configured provider/root; do not treat a
folder-organization change as approval for cloud migration or historical sweeps.

Verify the multipart request boundary separately from storage and scanner health.

**Why:** Dynamically parsed multipart requests can fail despite healthy startup,
storage round trips and real malware scans when the runtime parser dependency is
missing.

**How to apply:** Include a focused multipart parsing check; mocked storage or
direct storage/scanner probes do not establish that the upload endpoint works.

Use the official `freshclam` updater to establish whether virus definitions can
be downloaded; a generic `curl -I` request is not conclusive.

**Why:** The official database URL returned HTTP 403 to a generic HEAD request,
but `freshclam` successfully downloaded and validated the signed databases.

**How to apply:** Diagnose failures through the actual updater before considering
mirrors, and never substitute empty databases or fake clean scan results.
