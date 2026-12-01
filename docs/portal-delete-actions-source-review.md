# Saved-record Delete actions: source-only review

## Scope

Saved-record deletion launch controls are omitted for all roles, including Super
Admin. This is presentation only: no records, backend endpoints, service deletion
methods, capability definitions, stored Delete grants or historical audit labels
were changed.

## Surfaces inspected

- Shared desktop/mobile action renderers for Zone, Headquarter, Designation,
  Storage Location, Vendor, Courier Partner, Language, Product Category,
  Allergen, Product, Sales Target, Opening Balance, MR, Doctor and Patient masters.
- Staff Management and both list/detail role administration toolbars.
- Purchase Order desktop rows, mobile cards, saved detail pages, pending-deletion
  recovery launchers and the former deletion-only dialog.
- Purchase Received detail actions and its separate save-outcome recovery.
- Communication sender configurations; shared Email and order-event SMS/WABA
  templates; legacy local SMS template presentation.
- Saved Role URL mappings, saved Invoice Details QR removal and saved HQ Area
  row removal. Unsaved/new area rows and already-removed conflict rows retain
  their draft cleanup control.
- MR Orders and Doctor Commerce item removal, plus portal-wide searches for
  Delete/Remove/Trash controls, handler names, confirmations and permission gates.

## Preserved controls

- Creation, editing, viewing and activation/deactivation.
- Role permission editing, including existing Delete grants.
- Order cancellation, financial reversals, session revocation and disposal.
- Draft order item/recipe/suborder membership edits, selected-file removal,
  selection chips, filters, unsaved additional-recipient/parameter rows and
  document preference resets. These edit a draft or choice; they are not
  standalone saved-record deletion actions.
- Read-only deletion history and read-only receipt outcome reconciliation.
  No pending retry journal is erased or automatically replayed.

Delete-only confirmation state/handlers and imports were removed from affected
pages. Mixed status confirmations retain their status behavior without a Delete
branch. Permission-dependent action groups/columns no longer render empty groups
where deleting was their only available action.

## Verification limits

Verification consisted exclusively of reading source, repository searches and
diff inspection. No tests, regression/release checks, builds, typechecks,
completion-validation commands, browser/API/runtime probes, previews, workflows,
service restarts, migrations, deployment or startup/post-merge automation were
run. Runtime behavior, compilation, keyboard/focus behavior and responsive
appearance remain **unverified**.
