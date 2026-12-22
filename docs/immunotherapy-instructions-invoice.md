# Immunotherapy instructions and invoice

The user approved the two Settings → Templates samples for live use. Both are
opened from an order's Documents menu, produced on demand and not retained.
Both require a saved approval and an In process, Shipped, Delivered or Returned
order (the listing menu itself appears on In process orders only).

| Document | Who | Content |
| --- | --- | --- |
| Instructions | Protected Super Admin | Fixed sheet; every saved SUB dose must be `DD` |
| Invoice | Protected Super Admin and the owning MR (contacts masked) | Saved order and saved Invoice Details |

## Instructions asset

`backend/app/assets/immunotherapy-instructions-dd.pdf` is printed from the
Settings component. After changing that template run
`node scripts/build-immunotherapy-instructions-pdf.mjs` and commit the PDF.

## Invoice sources

- Number: the order's saved invoice reference. Date: saved approval date (IST).
- Lines: one per saved SUB (historical orders: per saved group or rated item).
- GST, discount and totals: the saved pricing breakdown, never recalculated. It
  must exist and match the lines, otherwise the invoice is refused.
- HSN is not saved on Immunotherapy orders, so the column prints `-`. Tax is
  labelled GST without a rate or IGST/CGST/SGST split, which are not inferred.
- Supply date and transport come from the saved shipment, else `-`.
- Company name and address are required. Other blank details are omitted. Saved
  declaration and terms replace the template's wording when present.
- The signature area is blank.
