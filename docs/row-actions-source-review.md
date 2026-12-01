# Listing row action consolidation

## Review boundary

This change was inspected from source only. No regression suites, release
checks, builds, browser checks, executable validation, workflow wrappers,
service restarts, or deployments were run. The behavior below describes the
rendering and handler paths reviewed, not runtime test results.

## Counting rule

Each caller supplies only actions permitted for that specific saved row.
Four or more entries produce one Actions dropdown; zero through three remain
inline. Disabled entries still count. An Immunotherapy Documents trigger is
one entry, with its original choices presented as a submenu when consolidated.
Saved-record Delete/Remove actions are not included.

## Integrated listing renderers

| Listing | Controls considered | Responsive/shared coverage |
| --- | --- | --- |
| Immunotherapy orders | View, eligible Edit, eligible IRN, eligible cancellation, eligible Documents | Same renderer for staff and MR; MR-hidden actions are not counted |
| Kits & Consumables | View, eligible Edit (excluding Free KIT), eligible IRN, eligible cancellation | Shared staff/MR renderer |
| SPT orders | View, eligible Edit/Resume draft, eligible IRN, eligible cancellation | Shared staff/MR renderer |
| Lupin orders | View, eligible Edit, eligible IRN, eligible cancellation | Shared staff/MR renderer |
| Purchase orders | Three rendered document controls, View record, eligible Create PR, eligible Edit, eligible View receipts | Desktop rows and mobile cards use the same renderer |
| Purchase received | View record plus three rendered document controls | Desktop rows and mobile cards use the same renderer |
| MR Master | Invite when protected, Doctors, eligible Edit, eligible status toggle, protected Reset password | Desktop rows and mobile cards |
| Doctor Master | Protected Invite and Payment history, eligible Edit, verification toggle and status toggle | Desktop rows and mobile cards |
| Product Master | View, rendered Edit, protected Assemble, rendered status toggle | Common responsive table |
| Stock Status | View, eligible Ledger, eligible Consumption, protected non-combo Manual adjustment | Common responsive table; navigation state retained |

Kits, SPT and Lupin previously separated cancellation into its own column.
For rows with four controls, that cell no longer duplicates cancellation:
all four entries are in Actions. For rows with at most three controls, the
original separate cancellation cell and inline Actions presentation remain.
The column is retained because a single page can contain both kinds of row.

## Inspected groups left unchanged

- Zone, Headquarter, Allergen, Product Category, HSN, Storage Location, Vendor,
  Courier Partner, Designation, Language and Opening Balance: at most two
  controls in each existing action group.
- Patient: at most three (Dosage History, Edit, status).
- Staff: at most three in the Actions group; View and Invite cannot occur
  together under the existing protected/edit capability relationship. The
  separate status switch is not an Actions-group redesign.
- Sales Target and Pricing Rule combination details: at most three controls.
- Doctor MR Mapping and Patient Doctor Mapping: at most three; Map and
  Change/Unmap are mutually exclusive.
- Shipments: View plus at most two status-specific controls.
- Opening Stock, In-house Stock, Move Stocks, Finished Floor, expiry/disposal,
  Low Stock Alerts, settlements, credit notes and activity/history listings:
  no existing Actions group exceeds three controls.
- Document-centre cards and Settings/editor/header/filter/bulk toolbars are
  not listing-row Actions groups and were not redesigned.

## Handler and focus source review

- Real Wouter links remain links, retaining destination, link behavior,
  saved navigation state and existing action test identifiers.
- Existing Radix primitives provide menu keyboard navigation, typeahead,
  Escape/outside dismissal and collision handling. Root and submenu content
  are portalled outside scrollable tables and carry both portal theme flags.
- Button handlers are dispatched from menu close-focus handling, after
  focusing the persistent Actions trigger. IRN/cancellation receive that
  trigger instead of a menu item that will be removed.
- Invitation state and procurement document/history state remain mounted
  outside the menu. Invitation dialogs explicitly receive their persistent
  return-focus reference. Existing dialogs and document generators retain
  their confirmation, authorization, pending, retry and unknown-outcome logic.
- Immunotherapy document selection returns the stable row trigger reference
  to the existing label/template dialogs; it does not activate any new output.
- Existing document retry/error notices remain outside the action menu.

Runtime keyboard, focus, permission/status-transition and layout behavior
remain unverified, as requested.
