# Portal business-text write coverage

## Delivery and verification boundary

This is a **source-inspected implementation, not runtime verification**. No tests,
builds, typechecks, regression/release commands, completion/release scripts,
browser/API probes, screenshots, preview automation, workflow starts/restarts,
migrations, deployments or activation were run for this change. Do not interpret
the inventory below as evidence that a screen or endpoint was exercised.

## Rule and implementation

For an explicitly submitted ordinary business-text field, a nonblank value must
contain a Unicode **letter or number**. `###`, `@#$%`, spaced punctuation,
symbols and emoji alone are rejected. `A&B`, `O'Neil`, `aa#%s`, `Flat #4`,
international-script text, and text with punctuation-only lines alongside
meaningful content pass this additional predicate. Existing field-specific
restrictions can still reject a value independently.

Existing personal-name rules remain letter-based. Fields without a pre-existing
personal-name requirement gain only the letter-or-number predicate, not a new
letter-only restriction.
The predicate does not trim, rewrite, filter keystrokes, delete punctuation,
normalize Unicode, add ASCII-only rules or evaluate individual lines.
Existing field-requiredness, whitespace transformations, length/control checks,
and multiline behavior remain owned by their original validators.

Client write helpers live in `src/services/masterValidation.js`; server helpers
live in `backend/app/schemas/master_validation.py`. Paths in the tables are
relative to `artifacts/evexia-portal/` or `artifacts/api-server/` respectively.
`BusinessWriteFields` is explicitly opted into by named write fields, not an HTTP
sanitizer or a key-name-based recursive string filter. Existing `MasterWriteFields`
name semantics remain in place. A business-text error contains constant guidance,
not the submitted value.

## Reachability and role boundaries

`src/App.jsx` mounts the Admin routes, `pages/MRHome.jsx` mounts
`mr/MRWorkspace.jsx`, and `doctor/DoctorPortal.jsx` mounts the Doctor workspace.
MR order routes use the shared live order forms through `mr/LiveOrders.jsx`.
Doctor Patient creation uses the shared `components/admin/PatientForm.jsx`.
Role grants and identity/owner checks are unchanged; a row below is not a grant
to a role that previously lacked the action.

## Masters, people, staff and roles

| Reachable form / business text | Client write validation | Authoritative create/edit boundary | Existing import path |
| --- | --- | --- | --- |
| `ZoneForm.jsx`: Zone name | Retained `masterNameError`; invalid name receives focus | `schemas/zones.py: ZoneFields/ZoneEdit`; `api/v1/zones.py` | `services/zone_transfer.py` review/commit retained |
| `LanguageMaster.jsx`: Language name | Retained shared name semantics through `serverLanguages.js` | `schemas/languages.py: LanguageFields/LanguageEdit` | `services/language_transfer.py` |
| `CourierPartnerMaster.jsx`: Courier name | Retained shared name semantics through `serverCouriers.js` | `schemas/couriers.py: CourierFields/CourierEdit` | `services/courier_transfer.py` |
| `DesignationFormPage.jsx`: name and optional short name | Retained shared validators through `serverDesignationValidation.js` | `schemas/designations.py: DesignationFields/DesignationEdit` | `services/designation_transfer.py` |
| `HeadquarterFormPage.jsx`: HQ and each Area name | Retained shared name validators | `schemas/headquarters.py: HeadquarterFields/HeadquarterAreaInput` | `services/headquarter_transfer.py`; HQ/Area aggregate unchanged |
| `MRForm.jsx` / `MRFormPage.jsx`: personal name and address lines, landmark, city, state, country | Existing personal-name check plus `serverMRs.js: validateMRValues` address checks | `schemas/mrs.py: MRFields/MRCreate/MREdit` | `services/mr_transfer.py`; MR/account/territory aggregate retained |
| `DoctorForm.jsx` / `DoctorFormPage.jsx`: personal name, qualification, clinic, address lines, landmark, city, state, country | Existing personal-name check plus explicit business fields in form validator | `schemas/doctors.py: DoctorFields/DoctorEdit` | `services/doctor_transfer.py` |
| `PatientForm.jsx` / `PatientFormPage.jsx`, including Doctor-owned creation: personal name and address lines, landmark, city, state, country | Existing personal-name check plus shared address-field list | `schemas/patients.py: PatientEnrollmentFields/PatientFields/PatientEdit`; Admin and Doctor patient endpoints | `services/patient_transfer.py`; Doctor has no new import capability |
| `VendorForm.jsx`: Vendor name, contact person's name, registered address | Existing name rules plus `vendorFields.js: vendorDraftErrors` address predicate | `schemas/vendors.py: VendorFields/VendorEdit` | `services/vendor_transfer.py` |
| `StorageLocationFormPage.jsx`: name, address, supplied city/state | Existing name rule plus explicit address checks; geography rules retained | `schemas/locations.py: LocationFields/LocationEdit` | `services/location_transfer.py` |
| `ProductCategoryFormPage.jsx`: name and optional description | Existing name rule plus `productCategoryValidation.js` description check | `schemas/product_categories.py: ProductCategoryFields/ProductCategoryEdit` | `services/product_category_transfer.py` |
| `AllergenFormPage.jsx`: Allergen name | Retained `serverAllergens.js: validateAllergen` master-name check | `schemas/allergens.py: AllergenFields/AllergenEdit` | `services/allergen_transfer.py` |
| `ProductFormPage.jsx`: product/combo name | Retained shared master-name validation | `schemas/products.py: ProductFields/ProductCreate/ProductEdit` | `services/product_transfer.py`; whole recipe retained |
| `StaffManagement.jsx`: Staff name | `services/staff.js: validateStaff`, accessible name error and existing first-invalid focus | `schemas/staff.py: StaffFields/StaffCreate/StaffEdit` | No live Staff import added |
| `RolesPermissions.jsx`: Role name and optional description | `rolePermissions.js`; description error association and targeted focus | `schemas/roles.py: RoleFields/RoleEdit` | No live Role import |
| `DoctorMRMapping.jsx` transfer/Area dialogs: reason | `doctorMapping/MappingParts.jsx: reasonError` | `schemas/doctors.py: DoctorBulk/DoctorAreaCorrection` | No mapping-reason import |
| `PatientDoctorMapping.jsx`: optional mapping/unmapping reason | `patientMapping/PatientMappingParts.jsx`; visible, associated guidance | `schemas/patients.py: PatientAssignmentInput` | No mapping-reason import |

The Zone source already validates explicit create/edit and both import stages.
No runtime Zone defect, historical bypass, or provenance of a screenshot record
has been established. Mixed `aa#%s` is not banned by this work.

Master import review and commit still instantiate the relevant write contracts.
Business errors therefore enter their existing row-review errors, and commit
revalidates through those contracts. The `services/import_review.py` eligible
selection, digest/selection binding, explicit valid-entry/skip-invalid
confirmation, whole aggregate rules and re-review behavior are unchanged.
No old all-or-nothing master import logic was reinstated.

## Sales orders and their shared MR variants

| Form / field | Client write validation | Server write / import authority |
| --- | --- | --- |
| `ImmunotherapyOrderFormPage.jsx`: remarks, including explicit draft save | `serverImmunotherapy.js: orderErrors`; explicit draft predicate | `ImmInput/ImmWrite`; draft service; `ImmImportEntry.values` |
| Same form: inline Patient registration name/address | Field-specific local name/address errors; focus uses the existing registration field IDs | `PatientFields`, also used by `/patient-registration`; ordinary Patient import remains separate |
| `KitsOrderFormPage.jsx` and `KitsOrderEditor.jsx`: remarks, Other recipient name and each address line/landmark/country/state/city | `serverKits.js: kitsBusinessErrors`; fields are revealed even for an inactive Other draft needing correction, without changing the selected shipping destination | `KitsInput/KitsWrite/KitsUpdate`; write-only recipient/address subclasses; draft service; `KitsImportEntry.values` |
| `LupinOrderFormPage.jsx`: remarks, including explicit draft save | Explicit remarks check before upload/save; existing draft and uncertainty guards remain | `LupinInput/LupinWrite/LupinUpdate`; draft service; `LupinImportEntry.values` |
| `SptOrderFormPage.jsx`: remarks, including Draft | `serverSpt.js: validateOrder` | `SptInput/SptWrite`; `SptImportEntry.values` |
| Same form: inline registration name | Local letter-or-number predicate and existing field focus/error | `SptRegistration` |
| `components/orders/OrderApproval.jsx`: optional approval note and required rejection reason | Named textareas, associated constant guidance, focus on invalid field | `OrderApproval/OrderApprovalNote/OrderRejection`; new action content is validated independently of old order remarks |

Live CSV/XLSX adapters `immunotherapyTransfers.js`, `kitsTransfers.js`,
`lupinTransfers.js`, and `sptTransfers.js` identify these symbol-only fields in
their existing per-row review failures. Server review and commit both use the
same input schemas. Existing **atomic order-import** behavior, current-version
requirements, review token, update confirmation and request identity are retained;
this is distinct from the eligible-subset master import contract above.
Informational person/snapshot JSON is not rewritten or promoted to master data.

Explicit incomplete drafts remain incomplete: blank clinical/reference/numeric
fields are not made mandatory. `services/order_drafts.py` checks only authored
remarks and Kits recipient business content in its kind-specific, structurally
bounded draft-save path. Technical/retry journals and unsaved editor recovery
snapshots are not treated as completed business records or filtered during typing.

## Procurement, stock, financial and scheduling actions

| Form / fields | Client / authoritative write | Import and specialized accounting |
| --- | --- | --- |
| `PurchaseOrderFormPage.jsx` | No additional ordinary business prose: supplier/location are references, rates/quantity/tax/dates typed, concentration technical | Existing PO review/create/edit schemas and snapshot/retry contracts retained; no new import |
| `PurchaseReceivedFormPage.jsx`: Other receiver name | `serverPurchaseReceived.js: validateDraftPR`; `schemas/purchase_received.py: PRInput/PRCreate/PREdit` | Batch identifier, expiry, quantities and generated batch policy remain typed; no new import |
| `MoveStockFormPage.jsx`: Other delivery person's name | Local validation/focus; `schemas/inventory.py: MoveInput/MoveCreate` | Exact lot/reference/quantity/dilution rules retained; no import |
| `InHouseStockFormPage.jsx`: notes and actual-cost source | Local business-field errors; `schemas/in_house_stock.py: ReserveInput/ReserveCreate`, `expiry.py: ActualCost` | Concentration/unit/batch are technical/reference values, cost is exact money; no import |
| `StockAdjustment.jsx`: reason | Local reason error/focus; `schemas/inventory_ledger.py: AdjustmentInput/AdjustmentCreate` | Batch number is a reference, quantities and correction identity retain existing contracts; no import |
| `ExpiryInventory.jsx`: disposal/early flush reason and cost provenance | Local errors/focus; `schemas/expiry.py: DisposalInput/DisposalCreate/CostInput` | Existing review, journals, exact cost and disposal ledger remain unchanged; no import |
| `FinishedDisposalAction.jsx`: reason | Local associated error/focus; `schemas/finished.py: FinishedAction/FinishedCommit` | Same shared disposal authority; no ingredient restoration or new automation |
| `ProductAssemblyPage.jsx` | Saved-product selection, counts, lots, prices, dates and batch references only | No ordinary new prose; existing assembly authority retained |
| `OpeningStockFormPage.jsx` / `OpeningStockImportPage.jsx` | Product/location/source identities, quantity, unit rate and expiry only | Existing `opening_stock.py` and `opening_stock_transfer.py`; no newly authored ordinary prose; existing eligible review/commit unchanged |
| `SalesTargetForm.jsx`, `OpeningBalanceFormPage.jsx` | Saved relationships, financial years, amounts and status only | Existing `sales_target_transfer.py` / `opening_balance_transfer.py` unchanged |
| Accounts `TransactionDialog.jsx`, `CreditNoteDialog.jsx`, settlements/reversal | Dates, payment mode, allocation amounts, bank/transaction reference or exact invoice reference | Existing `settlements.py` / `credit_notes.py` own reference and monetary formats; no new prose or import |
| `Shipments.jsx` | Courier reference, tracking reference, expected/actual delivery dates | `shipments.py` owns tracking reference syntax; not a business name |
| Order IRN, cancellation, Free kit and Kits Parking actions | IRN/acknowledgment/date, disposition choice, classification confirmation or exact amount | Existing dedicated schemas; no reason/prose input added; saved explanatory reasons are read-only |
| `components/scheduling/BookingPanel.jsx` and allergy schedule confirmation, Doctor and MR | Saved Patient/MR references, date/time and confirmation only | `schemas/allergy_schedules.py`; venue/people are saved authoritative data, not newly authored fields or invitations to repair legacy records |

## Settings and operational metadata

| Form / fields | Client / server or local persistence authority | Explicit exceptions |
| --- | --- | --- |
| `InvoiceDetailsSettings.jsx`: company name, address, bank name, account holder, branch, declaration and terms | `serverInvoiceSettings.js: validateDetails`; `InvoiceSettingsWrite.details: InvoiceDetailsWrite`; existing history and uncertain-save flow retained | Email/website retain format validators. Customer-care/payment contact, licenses, GSTIN, PAN, account number, IFSC, UPI ID and QR retain contact/reference/file semantics. Multiline terms/declaration are evaluated as a whole |
| `CommunicationForm.jsx`: configuration name, provider label, sender/from display name | Local field errors/focus and `validateConfiguration`; `CommunicationInput/CommunicationEdit` checks explicit `values` entries | Username/credentials, host, endpoint, port/TLS, sender/provider IDs, DLT IDs, phone and API version retain specialized contracts |
| `MessageTemplateEditor.jsx`: name and description | `validateMessageTemplate` on save; email `EmailTemplateInput/Create/Edit`; SMS `saveMessageTemplate` before existing Web Lock/freshness/persistence boundary | Subject, HTML/text alternatives, SMS body, tokens and provider/DLT template identifier are authored technical template/source content, not business names. HTML file import remains inert source assistance |
| `OrderEventTemplates.jsx`: template display name | Local associated error/focus; `OrderNotificationTemplateInput/Edit` | Subject/HTML/text, placeholders, parameter mapping, language/provider template codes, event/channel and enablement retain existing semantics; no delivery activation/replay |
| `stellergo/StellergoEditor.jsx`: name, printed heading, all three language texts per row | Per-field/per-cell local checks; `StellergoSave` metadata and explicit row-translation checks | These are printed blank-form business labels, not code editors. Photo IDs/files and selected language IDs remain typed. `StellergoItem` read contracts stay permissive for old content |
| `InviteAccountButton.jsx`: deleted-Staff-email release reason | Associated local guidance/focus; `DeletedStaffReleaseConfirmation.reason` | Confirmation token, account identifiers, recipient and actual authentication/recovery inputs are not filtered. No invitation is triggered by validation |
| Remaining Settings: appearance, date/time, PO/PR/invoice/label template selection, pricing/extract/combination/tariff/GST/HSN policy, low-stock schedule/recipients, Free kit caps, role URLs/domain verification, batch-number prefix | Enumerated choices, numeric/rate/quantity values, saved IDs, schedules, email, hostname/DNS challenges or technical numbering prefix only | No new blanket business-text predicate on technical formats, previews or sample-only configuration; existing dedicated contracts and activation gates retained |

## Historical reads and independent actions

- Existing master response `master_read` exclusions are retained. New Staff,
  Role, email-template, notification-template, Lupin and Kits read subclasses
  explicitly skip the new business predicate. Kits historical recipients use the
  original read shape; invoice views/history use `InvoiceDetails`, not the new
  write subtype. Reserve and adjustment snapshots explicitly mark historical reads.
- Client Role/Staff response parsers are not made stricter. Communication snapshot
  parsing and browser-local message-template record parsing explicitly use their
  read mode, preserving legacy symbol-only metadata.
- Approval eligibility, approval execution and resubmission reconstruct existing
  saved order inputs. Those **internal historical reconstructions only** receive
  `context={"historical_business_text": True}`. This skips only the new prose
  predicate, including nested Kits prose, not clinical, pricing, ownership,
  attachment or stock validation. Request bodies cannot opt into that context.
  Newly supplied action notes still pass their own ordinary write validation.
- No cleanup, renaming, deletion, migration, saved-value normalization or export
  rewrite is performed. Explicit content edits use current write validation;
  status/access/permission/shipping/payment/cancellation actions retain their
  dedicated contracts and do not force unrelated historical repairs.

## Deliberate exclusions and remaining uncertainty

Authentication, passwords, secrets, verification/recovery tokens, search/filter
queries, IDs/codes/business references, emails/phones/URLs, dates/numbers/rates,
clinical notation/concentrations/units, filenames/file bytes and technical
template/source editors keep their original semantics. A punctuation-only
technical prefix or externally supplied reference is not newly reinterpreted as
a human business name. This is not a universal “all strings” policy.

The old `mr/Orders.jsx`, `mr/Payments.jsx`, browser-demo directory/order stores,
`pages/admin/DoctorPaymentHistory.jsx`, and mockup sandbox are not authoritative
entry surfaces in the current route graph. MR uses `LiveOrders` and live Accounts;
Admin Doctor history routes to `LiveDoctorPaymentHistory.jsx`. Their demo
persistence is not expanded or modified. Imported legacy modules still used for
pure formatting/calculation do not make their obsolete mutation APIs reachable.

Source inspection cannot establish cross-browser focus/rendering behavior,
actual request validation outcomes, Unicode-runtime parity or that every live
deployment runs this revision. Those remain unverified. No runtime claim is made.
