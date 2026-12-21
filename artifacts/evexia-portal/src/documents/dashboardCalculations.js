// Authored reference only. Both the reader and PDF consume this exact content.
// Never populate this document from dashboard responses or business records.
export const dashboardCalculations = {
  title: 'Dashboard Calculations',
  revision: '30 November 2026',
  intro: 'A reference to the current MR and Super Admin dashboards, not a report of live values. All arithmetic examples are fictional. This guide describes saved-data rules; it does not change pricing, payments, permissions or historical records.',
  sections: [
    {
      id: 'reading', title: '1. How to read the figures',
      paragraphs: [
        'Financial year (FY) runs from 1 April through 31 March, inclusive. Q1 is April-June, Q2 July-September, Q3 October-December and Q4 January-March. Both boundary dates count. The default current FY follows the Asia/Kolkata business date.',
        'Saved ownership means the MR saved on the order, not the person viewing it, a current Doctor mapping or a display name. Order-date reporting uses the saved business order date, not creation time. Payment-date reporting uses the saved payment date, not the date verification occurred.',
        'A complete zero means the authorized saved evidence establishes no contribution. Unavailable means required evidence is missing, unreadable, inconsistent or cannot be read completely within safety limits. It is not zero. One unavailable family makes the combined metric unavailable; unrelated metrics can remain complete. Retry does not manufacture missing evidence.',
        'All four order families are configured. Total Sales, Gross Sales, Actual Sales, achievement, dashboard Due and ledger unpaid balance are different measures. They are not interchangeable and need not reconcile to a single number.',
      ],
    },
    {
      id: 'matrix', title: '2. Four-order formula and date-basis matrix',
      paragraphs: [
        'The matrix describes amounts BEFORE active credit deductions. Only Approved (displayed as In process), In process, Shipped and Delivered orders sell or achieve. Pending, Rejected, Draft and Returned do not sell or achieve. Financial obligations have a broader scope, described under Due.',
        'Policy formulas requiring separate components are definitions, not evidence that those components exist. The current IT snapshot cannot separately establish GST and discount: IT Total, Gross and achievement therefore remain unavailable when an eligible IT contribution is present. Lupin Total Sales, Gross, Actual and achievement use its saved final total. Never infer missing IT components from MRP, current rates, catalogue prices or a zero tax assumption.',
        'Fictional Total Sales example before active credits and SPT payments: saved IT taxable amount INR 13,523.82 + KIT Business Parking INR 8,000 + Lupin saved final total INR 2,700 = INR 24,223.82. Add eligible verified SPT payments, then subtract each applicable active credit once.',
      ],
      table: {
        columns: ['Family', 'Total Sales', 'Gross Sales', 'Actual Sales', 'Achievement', 'Date basis'],
        rows: [
          ['IT', 'Saved taxable amount; currently unavailable', 'Pre-discount order amount + GST - discount; currently unavailable', 'Verified allocations, all payment dates', 'Pre-discount order amount + GST - (2 x discount); currently unavailable', 'Saved order date; Actual selects orders by that date, then all-date verified allocations'],
          ['KIT', 'Saved Business Parking', 'Saved final invoice total', 'Verified allocations, all payment dates', 'Saved Business Parking, no discount deduction', 'Saved order date, including selection of orders for Actual'],
          ['SPT', 'Verified payment allocations', 'Verified payment allocations', 'Verified payment allocations', 'Verified payment allocations', 'Saved payment date, including allocations on older orders; active credits use their issue dates'],
          ['Lupin', 'Saved final total', 'Saved final total', 'Saved final total; no cash prerequisite', 'Saved final total; no cash prerequisite', 'Saved order date'],
        ],
      },
    },
    {
      id: 'credits', title: '3. Credits, returns, free Kits and dashboard Due',
      items: [
        { title: 'Active credits', text: 'Subtract each Active credit once from EACH applicable sales measure and achievement. Reverted notes do not count. IT/KIT/Lupin credits follow the original order date; SPT credits follow the saved credit issue date independently of payments. Credit-only SPT periods may be negative. Do not clamp net sales or achievement to zero. A credit is noncash, never a verified payment.' },
        { title: 'Returned orders', text: 'Returned orders contribute no sales or achievement, and their credits are not deducted again from those excluded sales. Their remaining payable obligations can still contribute Due. Shipping an order does not remove it from the dashboard.' },
        { title: 'Free KIT', text: 'A saved Free kit remains an operational order and counts in type/status totals and recent orders, but has no sales, achievement, Due or payment-balance contribution. Free KIT exclusion is based on the saved classification, not a guessed zero invoice. Ordinary chargeable Kits-to-MR remain in order counts and, where financially eligible, financial reporting.' },
        { title: 'Due Amount / Dashboard Due Amount', text: 'IT + KIT + SPT only; Lupin contributes zero by policy. Select non-Draft obligations by saved order date within the selected period. Include Confirmed/Saved/Pending-equivalent obligations where supported, Approved/In process, Shipped, Delivered and Returned; exclude rejected, voided and cancelled obligations. For each included order: saved payable - all-date VERIFIED allocations - active credits. This is unpaid plus unverified once. An unverified receipt is not subtracted here, and must not be added a second time. Missing payable, receipt or credit evidence makes Due unavailable.' },
      ],
      paragraphs: [
        'Fictional example: payable INR 1,000; verified allocations INR 300; unverified allocations INR 200; active credits INR 100. Ledger unpaid is 1,000 - 300 - 200 - 100 = INR 400. Dashboard Due is 1,000 - 300 - 100 = INR 600, equivalently 400 unpaid + 200 unverified. If Returned, sales are excluded but this Due obligation can remain.',
        'Fictional KIT example: Parking INR 1,200, final invoice INR 5,000, verified allocations INR 2,000 and active credit INR 200. Total Sales and achievement are each INR 1,000; Gross is INR 4,800; Actual is INR 1,800. Do not deduct the invoice discount again from Parking.',
        'Fictional policy-only IT example: if separately evidenced pre-discount amount were INR 1,000, GST INR 180 and discount INR 100, Gross would be INR 1,080 and achievement INR 980. This is NOT a calculation the current missing IT components can establish.',
        'Fictional SPT example: an older approved order has INR 500 verified with a saved payment date in Q2 and INR 100 Active credit issued in Q2. Q2 sales and achievement are INR 400 even if no order was placed in Q2. Its Due belongs to its original order-date period. A later verification of that payment still attributes it to the saved payment date.',
      ],
    },
    {
      id: 'mr', title: '4. MR dashboard - Overview cards and recent orders',
      items: [
        { title: 'Total Sales / Gross Sales / Actual Sales / Due Amount', text: 'Use the four-family matrix and credit/Due rules above for the signed-in MR only, over the chosen FY and Full year or quarter. Actual IT/KIT can change when an allocation outside that period becomes verified, because it uses all-date allocations for orders selected by order date. Family disclosures explain contributions and unavailable evidence.' },
        { title: 'Total Orders', text: 'Count each submitted non-Draft order saved to this MR with an inclusive order date in the selected period. Count orders, not patients, suborders, bottles or payment allocations. Include free Kits and Kits-to-MR. Approval is not required for operational counts.' },
        { title: 'Pending / In process / Shipped / Delivered / Rejected / Returned', text: 'Count those same selected-period orders by current saved status. Confirmed and Saved display as Pending; Approved displays as In process. Unsupported saved statuses make counts unavailable rather than being silently dropped.' },
        { title: 'Type breakdowns and shares', text: 'IT, KIT, SPT and Lupin are always represented, including zero counts. Each card uses its own total as denominator: type count / that card total x 100, rounded half-up to two decimals. For a zero total the displayed shares are 0.00%. Rounded shares can differ slightly from 100%.' },
        { title: 'Assigned Doctors', text: 'Current ordinary MR Doctor directory count: nondeleted Doctors currently owned by the signed-in MR, including inactive Doctors. Independent of the selected FY or quarter; historical order links do not add Doctors.' },
        { title: 'Assigned Patients', text: 'Current active, nondeleted Patient directory records with active underlying Patients assigned to this MR. A mapped Doctor must be active, nondeleted and currently owned by this MR. Intentionally unmapped Patients retain their assigned MR read count; this does not authorize new orders. Independent of FY/quarter.' },
        { title: 'Annual target', text: 'The compact annual card always uses the full chosen FY, not the quarter selected for overview orders. It displays saved target, achieved or known incomplete achievement, percentage and an over-target indicator. The Performance view explains its components.' },
        { title: 'Recent orders', text: 'Latest six submitted own orders in the selected order-date period, sorted by saved date descending with an identifier tie-break. Current saved status and Free kit classification are shown. This is not six latest payments or six achievement contributions.' },
      ],
    },
    {
      id: 'targets', title: '5. MR dashboard - Performance and target summaries',
      paragraphs: [
        'Annual and Q1-Q4 panels always cover the full selected FY and its four quarters, regardless of the Overview quarter selection. Achievement uses the shared four-family formula/date matrix and active credit rules, then adds saved historical Sales minus historical Returns for the relevant quarter(s). Annual history is the sum of all four quarters. History is a separate adjustment, not evidence of portal orders, receipts or monthly timing.',
        'Saved target comes only from the selected MR/FY target record when active. Annual uses its saved annual target; each quarter uses its own saved quarterly target. A missing, inactive or deleted target has no usable target value. Do not invent targets from sales or divide the annual target by four.',
        'Achievement percentage = complete combined achievement / positive active target x 100, rounded half-up to two decimals. It is unavailable for incomplete achievement, missing/inactive/deleted target, or a zero target. Known (incomplete) is only the known subtotal, not a complete achievement. Remaining = max(0, target - complete combined achievement) when a saved active target exists; otherwise unavailable. An active zero target can have Remaining zero while percentage is unavailable.',
        'Approved portal orders counts distinct contributing portal orders, not manual history or allocation rows. SPT can contribute through payment or credit events on older orders. Contribution percentages in related Targets details divide that order contribution by the positive active period target, not by total sales. Target progress text retains exact signed percentages including negative and over-100 values; visual bars are limited to 0-100%.',
        'Fictional example: portal achievement INR 8,000 plus quarterly historical Sales INR 3,000 minus historical Returns INR 1,000 gives INR 10,000. Against a saved active target INR 12,500, achievement is 80.00% and Remaining INR 2,500. A monthly portal-only chart would not include the INR 2,000 history net.',
      ],
      items: [
        { title: 'Monthly achievement sales', text: 'Twelve months of the full FY, using portal approved contributions only. IT/KIT/Lupin use order dates, SPT payment/credit issue dates. No quarterly manual history is allocated to months. Incomplete months are not plotted as zero; the table identifies known partial amounts and unavailable contributions. Positive and negative nets share a zero baseline.' },
        { title: 'Quarterly target vs achievement', text: 'Full FY saved quarterly targets compared with complete portal achievement plus each quarter historical net. Missing targets or incomplete achievement are not plotted; the table retains component/status detail and exact signed values.' },
        { title: 'Orders by type', text: 'Uses the Overview selected-period submitted order counts, NOT annual achievement or rupee proportions. Each share divides family orders by the selected Total Orders. An empty period has no distribution.' },
      ],
    },
    {
      id: 'payments', title: '6. MR dashboard - Doctor payments and limits',
      paragraphs: [
        'These summaries are CURRENT and ALL-DATE, not filtered by the FY/quarter controls. They are separate from the four dashboard financial cards. Only currently assigned ordinary Doctors and the signed-in MR own Doctor-linked orders are considered; MR-supply orders do not become Doctor balances. Search and paging do not change the underlying arithmetic.',
        'Payments received sums committed cash allocations once, Verified AND Not verified. It does not count credit notes as cash. Retained cash history can remain visible even where the order no longer represents an active obligation. Free Kits are excluded.',
        'Doctor Due amount here is ledger unpaid: saved payable minus ALL committed cash allocations minus active credits on applicable nonexcluded obligations, including Returned. This is different from dashboard Due, which subtracts only verified allocations and is IT/KIT/SPT-only. The Doctor payment view reads saved four-family history; Lupin saved final totals do not imply a new cash-entry permission.',
        'Pending pricing is not zero debt and is not automatically overdue. The row shows known Due plus a pending-pricing warning, and complete Due is unavailable. Unreadable or inconsistent financial evidence fails explicitly rather than being treated as pending pricing.',
        'Oldest unpaid age uses the earliest saved ORDER date among known positive unpaid obligations, compared with today in Asia/Kolkata. Days remaining = max(0, Doctor Days Limit - age); days overdue = max(0, age - limit). At age equal to the enabled limit, the row says Overdue even with zero days over. No unpaid orders means no deadline; zero days limit means no days restriction.',
        'Limits displays saved MR Payment Limit, saved MR Doctor Days Limit and the count of Doctors blocked by the overdue-days rule. Each zero independently disables that restriction; it does not prove a zero balance. Blocked Doctors are not a count of all Doctors with unpaid balances. Pending-pricing obligations are flagged, not counted as zero or overdue. Restriction-read failures are shown as unavailable, never assumed clear. This documentation does not change the separate order-placement enforcement rules.',
      ],
    },
    {
      id: 'direct', title: '7. MR dashboard - Reporting MRs',
      paragraphs: [
        'The MR tab appears only when saved direct reporting links exist. It covers nondeleted directly linked MRs whose Reporting Manager is this MR, with no staff-manager link, excluding self. Inactive linked MRs can appear with an Inactive label. It does not recursively include indirect reports or combine a team into the signed-in MR own cards.',
        'For each linked MR, Sales is their selected-period Total Sales under the shared matrix, net of active credits; achievement includes their selected-period quarterly history net; Target and Achieved percentage follow the same target-availability rules. Missing evidence stays unavailable per owner. Names/account labels identify the authorized direct report, but the view grants no access to their orders, Doctors, Patients or global Admin reporting.',
      ],
    },
    {
      id: 'admin', title: '8. Admin dashboard - Access and applied filters',
      paragraphs: [
        'The global dashboard requires its own saved Admin reporting grant; MRs retain only their own reporting scope. Reading this reference guide grants neither dashboard access nor impersonation authority. Documents is an Admin profile-menu reference, not an MR navigation change.',
        'Admin selects a full FY, MR, Current MR Zone, order type and current normalized status. Apply filters changes the report; editing controls alone does not. Applied chips describe the returned snapshot. All selections combine. A family outside the type selection is Not in scope, not a missing financial contribution.',
        'Order scope excludes Drafts and orders linked to deleted MRs, Doctors or master Patients. If any linked master Patient on a multi-patient SPT/Lupin order is deleted, the entire order is excluded, not prorated. Inactive nondeleted masters are not excluded just for inactivity. This reporting exclusion does not delete orders or payments and does not carry over to MR-self or ledger rules.',
        'Current MR Zone uses the saved order owner current saved Zone assignments, including legacy multi-Zone membership without duplicating orders. Changing an MR assignment can therefore change historical Zone reporting. It is not order-time geography, Doctor location or inferred headquarters coverage. Missing attribution is included only in All Zones. An MR filter still uses saved order ownership.',
        'Counts use saved order dates in the FY. SPT payment-date sales can exist even when no saved orders match the order-date scope. Financial values also respect the selected MR/Zone/type/current-status scope, but retain their distinct matrix dates and financial eligibility. A Pending or Returned filter can have counts and Due but no sales.',
      ],
    },
    {
      id: 'admin-cards', title: '9. Admin dashboard - Every card and summary',
      items: [
        { title: 'Total Sales / Gross Sales / Actual Sales / Dashboard Due Amount', text: 'Use the four-family matrix, single credit deduction, status eligibility and Due definitions, within applied Admin scope. Missing IT GST/discount evidence is not inferred. Lupin Total Sales, Gross, Actual and achievement use its saved final total. Unavailable family evidence prevents a complete combined field. These are not an export of account ledger balances.' },
        { title: 'Product Master records / Patients / Doctors / MRs', text: 'Ordinary nondeleted global directory totals, including active AND inactive records. Independent of all order filters, FY, MR and Zone. Products means Product Master records, not stock units, batches or allergens. These totals are not the MR Assigned Doctors/Patients cards.' },
        { title: 'Total Orders / Pending / In process / Shipped / Delivered / Rejected / Returned', text: 'Each order counts once under the Admin order-date and exclusion filters. Include free Kits and Kits-to-MR operationally. Status aliases are the same as MR counts. Each type disclosure divides that type count by that card own total, rounded half-up to two decimals; a zero total has 0.00% shares.' },
        { title: 'Sales by order type', text: 'Orders column uses order-date operational counts. Sales column is Total Sales, not Gross or receipts. Achieved uses the shared portal achievement matrix net of credits. The footer sums scoped configured families only. Unlike MR annual/quarter target summaries, this Admin achievement does NOT add manual historical Sales minus Returns; no Admin target percentage is implied.' },
        { title: 'MR outstanding - dashboard Due', text: 'Groups positive complete dashboard Due by saved MR owner, highest Due first, then saved name and identifier for ties. It is not ledger unpaid. Saved-name search narrows the list, not the financial cards; View more carries report scope. Incomplete Due or owner evidence prevents any partial ranking. Pagination does not change the aggregate.' },
        { title: 'Primary (saved PD) / Booster (saved B1-B8)', text: 'Counts saved Immunotherapy ORDERS under the applied order-date/filter/exclusion scope, not suborders, bottles or administered doses. PD is Primary; B1 through B8 is Booster. DD, blank and other values are unclassified, not inferred as either. These do not need sales approval beyond any selected status. Unreadable/conflicting evidence or a safety-limit failure makes the dosage cards unavailable.' },
        { title: 'Orders by type', text: 'Count and share of applied order-date Total Orders, not financial value. The Admin donut legend rounds count / total x 100 to one decimal; count-card disclosures use two decimals. A zero total has an empty ring and zero shares.' },
        { title: 'Monthly configured Total Sales', text: 'Full selected FY with other applied filters. IT/KIT/Lupin use saved order months; SPT uses payment months and credit issue months. This is Total Sales, not achievement, Gross or collection-date IT/KIT Actual. It excludes manual history. If any month is incomplete, the complete trend is not drawn; Table retains individual available amounts and marks unavailable months. Signed net values retain a zero baseline.' },
      ],
    },
    {
      id: 'snapshot', title: '10. Refresh, unavailable states and interpretation',
      paragraphs: [
        'Dashboard reads use authorized saved snapshots and bounded complete scans. A missing record on a paged view is not proof of zero. Safety limits, time budgets, decryption errors, unsupported status or inconsistent receipt/credit evidence can make a field or report unavailable. Narrow scope or retry where offered; do not fill gaps with estimates.',
        'On Admin, a same-scope refresh may retain the earlier snapshot with its original scope/as-of information if refresh fails; a changed-scope request does not relabel old amounts as new. MR feeds show loading/error/retry states; limits, Doctor payments and reporting availability are separate feeds and are not necessarily evaluated at exactly the same instant as the main dashboard.',
        'A changed payment verification, active/reverted credit, status, current MR Zone, master deletion, target or saved historical adjustment may change a later report without changing the original order date. This guide documents calculations only. It cannot prove receipt of cash, a clinical administration, a delivery or a missing historical financial component.',
      ],
    },
    {
      id: 'glossary', title: '11. Glossary',
      items: [
        { title: 'IT', text: 'Immunotherapy. Operational counts are orders, not the suborders or bottles within them.' },
        { title: 'KIT', text: 'Kits & Consumables (also displayed as Kit). Free kit is a saved, financially excluded classification.' },
        { title: 'SPT', text: 'The portal SPT order family. Its reporting sales and achievement use verified payment allocations and credit issue dates, not the invoice date.' },
        { title: 'Lupin', text: 'The portal Lupin order family. Its saved final total establishes Total Sales, Gross, Actual and achievement without a cash prerequisite. Active credits reduce each applicable measure once.' },
        { title: 'Verified payments', text: 'Committed saved cash allocations whose verification status is Verified. Not verified allocations count as received cash in Doctor payments but do not reduce dashboard Due or establish Actual Sales.' },
        { title: 'Active credits', text: 'Saved noncash credit notes currently Active, netted once per measure under its family date rule. Reverted notes do not contribute.' },
        { title: 'Parking', text: 'Saved KIT Business Parking, an independent business amount used for KIT Total Sales and achievement. It is not the invoice total, cash collected or a newly calculated discount.' },
        { title: 'Achievement', text: 'The approved family contribution matrix, net of active credits. MR target summaries additionally include saved quarterly historical Sales minus Returns; monthly portal and Admin achievement do not.' },
        { title: 'GST / taxable base / discount', text: 'Separate saved financial components where evidence exists. A final amount alone cannot establish their values. GST means Goods and Services Tax.' },
        { title: 'FY / PD / DD / Booster', text: 'FY is financial year; PD is saved Primary dosage evidence; DD has no approved Primary/Booster interpretation here; saved B1-B8 are Booster evidence, not proof of administration.' },
      ],
    },
  ],
};
