---
name: MR and Patient workbook hyperlink scope
description: MR- and Patient-only approval for inert email and web hyperlink metadata, not spreadsheet dependencies.
---

MR and Patient XLSX imports may ignore standard worksheet email/web hyperlink
metadata (`mailto:`, `http:`, `https:`) and read literal cells only. This
permission does not extend to other master imports, formula cached values,
external workbook dependencies or arbitrary relationships.

**Why:** Ordinary Excel-generated email and web hyperlinks triggered false-positive
external-link rejections during MR and Patient `.xlsx` uploads.

**How to apply:** Keep the exception explicitly opt-in for MR and Patient imports
only and never fetch, execute, or store link targets. Preserve exact monetary
input, signed non-saving review and explicit create-only confirmation.
