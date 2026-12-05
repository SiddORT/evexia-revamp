---
name: MR workbook hyperlink scope
description: MR-only approval for inert email and web hyperlink metadata, not spreadsheet dependencies.
---

MR XLSX imports may ignore standard worksheet email/web hyperlink metadata and
read literal cells only. This permission does not extend to other master imports,
formula cached values, external workbook dependencies or arbitrary relationships.

**Why:** Ordinary Excel-generated email hyperlinks were identified as a plausible
false-positive path from the screenshot's combined formula/external-link error;
the actual failing workbook was not supplied.

**How to apply:** Keep the exception explicitly MR-only and never fetch or import
link targets. Preserve exact monetary input, signed non-saving review and explicit
create-only confirmation. Do not claim the unseen workbook was reproduced.
