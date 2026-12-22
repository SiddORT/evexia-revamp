---
name: Import validation labels
description: Keep import lookup failures specific to the field being validated.
---

An import resolver must report the import field it is validating. Reusing another transfer's resolver or error text can make a correct lookup failure appear to concern a field absent from the current template.

**Why:** Doctor Assigned MR lookup had reused MR Reporting Manager validation, so ambiguous Doctor assignments were reported as a missing or ambiguous Reporting Manager.

**How to apply:** When import fields reference the same underlying record type, keep lookup semantics consistent where appropriate but scope resolver errors to the importing field and transfer.
