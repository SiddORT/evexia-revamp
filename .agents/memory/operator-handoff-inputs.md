---
name: Operator handoff inputs
description: Avoid repeated copy/edit failures while preserving independent target verification.
---
For user-run VPS incident work, prefer self-contained, no-edit command blocks
over asking the user to replace values inside indented Python. Retain a
private, uniquely named operator script when a multi-step procedure may need
follow-up changes.

**Why:** Editing placeholders in a long diagnostic block led to shell paste
errors and broken Python indentation, without obtaining the intended evidence.
Previously confirmed incident records already held an independent physical
database baseline, but continuity still needed explicit confirmation.

**How to apply:** Search existing operator incident records first. Confirm that
their target has not been recreated, restored or redirected before treating
them as expected values. Never derive expected identity from the connection
being investigated. Keep secret values out of commands shown in chat and
return only bounded, sanitized evidence. Prefer a staged result over assuming
that an operator's successful paste establishes live recovery.
