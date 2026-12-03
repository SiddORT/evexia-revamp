# Portal breadcrumb navigation — source inspection

## Delivery boundary

This is a presentation-only change to the existing EVEXIA Portal. Inspection
was limited to source, route declarations, existing permission/navigation
helpers and Git diffs. **No regression suites, release checks, completion
validation commands, build/type/lint commands, browser automation, screenshots,
HTTP requests or other runtime verification were run.** No services were
started/restarted, migrations applied, data written, deployments made or staged
features activated.

Consequently, compilation, actual navigation, keyboard focus, screen-reader
output, theme contrast, narrow-screen rendering, pending-save interception and
session-renewal behavior remain **runtime-unverified**. The findings below
describe source inspection, not passing automated or browser checks.

## Convention and source findings

- `components/navigation/breadcrumbRoutes.js` defines stable route labels.
  Raw route fragments, UUIDs and query values never become visible labels.
  Optional sidebar category groups are omitted consistently.
- Dashboard is the first segment and is the sole current segment on dashboards.
  Masters links to its mounted directory when permitted. Inventory, User
  Management, Accounts and Reports are organizational text, not invented links.
  Admin Orders has no index route; MR Orders links to `/mr/orders`.
- Each trail is a named navigation landmark with an ordered list. The last
  segment is noninteractive and has `aria-current="page"`. Separators are hidden
  from accessible names. Styles use the existing theme text tokens, underline
  links, provide visible keyboard focus and allow wrapping. Breadcrumbs do not
  print and do not participate in document/PDF generation.
- Admin ancestor links use existing `staffPathAllowed` rules; the Dashboard
  link additionally respects its read capability. Breadcrumbs grant nothing.
  MR and Doctor links are limited to their respective mounted workspaces.
- Saved names/numbers come from already-loaded authorized records. Pending
  reads show “Loading record…”; failed, missing or unavailable labels show
  “Record unavailable.” Master forms distinguish Add from Edit. Order edits
  include their saved-order ancestor; inline PO/receipt edit state is supplied
  by the page rather than guessed from query parameters.
- AdminLayout owns the Admin trail. MRWorkspace owns its trail and an
  account-keyed, route-scoped record-label publisher; shared order layouts still
  omit Admin chrome. DoctorPortal owns its trail except Add Patient, where the
  same component delegates navigation to the existing discard-confirmation
  behavior and blocks breadcrumb departures while saving.
- Links use Wouter and therefore remain subject to the existing document-capture
  navigation guard, including dirty, pending and unresolved-save interception.
  No session/authentication or permission implementation was changed. The
  existing renewal boundaries and editor keys/lifetimes remain in place.
- Settings supplies the label of its existing, permission-filtered active
  section, including the existing `low-stock` → `cron-jobs` alias. Its Settings
  ancestor returns to the mounted Settings root through guarded navigation.
- Superseded page-location eyebrows were removed, not hidden with broad CSS.
  Read-only audit, reference-library and report descriptions, upload-summary
  labels, ordinary descriptions, warnings, back actions and dialog eyebrows
  remain. No backend/service contract, import behavior, print/export renderer or
  business operation was changed. Product metadata retains only its already-read
  saved identity, never its unsaved name field.

## Mounted-route coverage

Sources: `src/App.jsx`, `mr/MRWorkspace.jsx`, `mr/LiveOrders.jsx`,
`doctor/DoctorPortal.jsx`, `pages/admin/MasterExcelImportPage.jsx`,
`components/admin/settingsSections.jsx` and the existing capability catalogue.
Paths below are relative to the Portal router, not new destinations.

### Admin masters

All these destinations receive Dashboard → Masters → the stable list label.
Only the child routes actually declared in App are included:

| Destination | Mounted child routes / terminal action |
| --- | --- |
| `/admin/masters` | Masters directory |
| `/admin/masters/zones` | list |
| `/admin/languages` | list |
| `/admin/masters/courier-partners` | list |
| `/admin/masters/mrs` | `/new` Add MR; `/:id` loaded name → Edit |
| `/admin/masters/doctors` | `/new` Add Doctor; `/:id` loaded name → Edit; `/:id/payments` loaded name → Payment History |
| `/admin/masters/doctor-mr-mapping` | mapping workspace |
| `/admin/masters/doctor-patient-mapping` | mapping workspace |
| `/admin/masters/product-categories` | `/new` Add Product Category; `/:id` loaded name → Edit |
| `/admin/masters/storage-locations` | `/new` Add Storage Location; `/:id` loaded name → Edit |
| `/admin/masters/headquarters` | `/new` Add Headquarter; `/:id` loaded name → Edit |
| `/admin/masters/designations` | `/new` Add Designation; `/:id` loaded name → Edit |
| `/admin/masters/patients` | `/new` Add Patient; `/import` Import; `/:id` loaded name → Edit; `/:id/dosage-history` loaded name → Dosage History |
| `/admin/masters/opening-stock` | `/new` Add Opening Stock; `/import` Import; `/:id/edit` loaded product name → Edit |
| `/admin/masters/products` | `/new` Add Product; `/assemble` Assemble Product; `/:id` loaded saved name → Edit |
| `/admin/masters/hsn` | list |
| `/admin/masters/allergens` | `/new` Add Allergen; `/:id` loaded name → Edit |
| `/admin/masters/vendors` | list |
| `/admin/masters/sales-targets` | list |
| `/admin/masters/opening-balances` | `/new` Add Opening Balance; `/:id` loaded Doctor name → Edit |

`/admin/masters/import/:kind` dispatches to the existing master-specific page.
Explicit supported labels cover `zone`, `language`, `courier-partner`, `mr`,
`doctor`, `patient`, `product-category`, `storage-location`, `headquarter`,
`designation`, `allergen`, `vendor`, `sales-target`, `opening-balance` and
`product`. Each trail ends with its own master → Import. Unknown import kinds
show Import unavailable rather than interpreting the supplied fragment.
`pricing-rules` import points to the actual standalone Pricing Rules ancestor,
not an invented master list.

### Admin inventory

All receive Dashboard → Inventory → stable destination:

| Destination | Mounted children |
| --- | --- |
| `/admin/inventory/purchase-orders` | `/new` Add Purchase Order; `/:id` saved PO number; inline Edit |
| `/admin/inventory/purchase-received` | `/new` Add Receipt; `/:id` saved receipt number; inline Edit |
| `/admin/inventory/stock-status` | `/consumption` Order Consumption; `/:id` authorized loaded stock name |
| `/admin/inventory/low-stock-alerts` | list |
| `/admin/inventory/in-house-stock` | `/new` Add In-house Stock |
| `/admin/inventory/move-stocks` | `/new` Add Stock Movement |
| `/admin/inventory/expiring` | Expiring Stock |
| `/admin/inventory/expired` | Expired Stock |
| `/admin/inventory/disposal` | Disposal |
| `/admin/inventory/finished-floor` | Finished Floor |

### Shared order consumers

Both `/admin/orders/:kind` and `/mr/orders/:kind` cover the existing
`immunotherapy`, `kits-consumables`, `spt` and `lupin` families. Each has its
stable family label, `/new` Add Order, `/:id` saved number and `/:id/edit`
saved number → Edit. This includes the separate Immunotherapy summary, Kits
summary/editor, SPT shell and Lupin review/editor consumers, plus their
loading/denied/unavailable returns.

`/{admin|mr}/orders/drafts` and
`/{admin|mr}/orders/immunotherapy/drafts` identify Order Drafts without requiring
an Immunotherapy-list ancestor: drafts can span families and list grants differ.
Resuming a creator-private draft uses the existing `/new?draft=...` route and
retains Add Order context; the draft query ID is never a breadcrumb label.
ORDER_DESTINATIONS currently contains only the four implemented families; no
placeholder or legacy order destinations were added.

### Other Admin destinations

| Mounted route | Trail after Dashboard |
| --- | --- |
| `/admin` | Dashboard only |
| `/admin/staff` | User Management → Staff Management |
| `/admin/staff-access` | User Management → Staff Access |
| `/admin/roles-permissions` | User Management → Roles & Permissions |
| `/admin/pricing-rules` | Pricing Rules |
| `/admin/pricing-rules/new` | Pricing Rules → Add Pricing Rule |
| `/admin/pricing-rules/:id/edit` | Pricing Rules → loaded saved member names → Edit |
| `/admin/shipments` | Shipments |
| `/admin/accounts/settlements` | Accounts → Settlements |
| `/admin/accounts/credit-notes` | Accounts → Credit Notes |
| `/admin/mr-outstanding` | Reports → MR Outstanding |
| `/admin/documents` | Documents |
| `/admin/activity-logs` | Sessions & Activity Logs |
| `/admin/download-logs` | Download Logs |
| `/admin/email-logs` | Email Logs |
| `/admin/settings` | Settings → permitted active section |

Settings section labels come directly from its filtered catalogue rather than
URL fragments; this covers browser preferences, template choices and permitted
shared subsections without adding navigation or granting subsection access.

### MR-only destinations and redirects

- `/mr/home`: Dashboard.
- `/mr/doctors`: My Doctors; `/new`: Add Doctor; `/import`: Import;
  `/:id`: the loaded authorized Doctor name. The import continues to use its
  MR-only layout, never Admin chrome.
- `/mr/orders` and its existing `/new` chooser: Orders.
- `/mr/targets`: Targets; `/mr/accounts`: Accounts;
  `/mr/allergy-tests`: Allergy Tests Schedules; `/mr/settings`: Settings.
- Legacy `/mr/payments...` and nested `/mr/accounts/...` continue to redirect
  to Accounts. Unknown destinations retain existing not-found behavior.

### Doctor-only destinations and public exclusions

- `/doctor/home`: Dashboard.
- `/doctor/patients`: Patient Master; `/doctor/patients/new`: Add Patient.
- `/doctor/allergy-tests`: Schedule Allergy Test.
- Authenticated `/doctor` and unknown/legacy Doctor paths keep their existing
  Dashboard redirect. Fictional legacy modules remain unmounted.
- Public `/`, `/admin/login`, MR entry `/mr`, anonymous Doctor entry `/doctor`,
  `/forgot-password` and `/reset-password` are not wrapped in authenticated
  breadcrumb navigation. Existing host, role and session boundaries are intact.

## Deferred verification

Runtime checks require separate authorization. In particular, source inspection
does not establish actual keyboard/screen-reader behavior, responsive rendering,
browser support or interaction with dirty drafts, pending saves and session
renewal. No unrun checks are claimed to have passed.
