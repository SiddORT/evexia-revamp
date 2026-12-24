import { Search } from 'lucide-react';
import OrderListingFilters from './OrderListingFilters.jsx';
import './ReportLayout.css';

/* Shared heading, toolbar and table pieces for the Reports screens. */

// DataTable passes the index across pages when it is given rowOffset.
export const serialColumn = { key: 'sr', label: 'Sr No.', render: (_row, index) => index + 1 };

export function ReportHeading({ title, children }) {
  return <div className="admin-page-head">
    <div><h1>{title}</h1></div>
    {children && <div className="report-actions">{children}</div>}
  </div>;
}

export function ReportFilters({ search, onSearchChange, searchLabel, searchPlaceholder, searchTestId, searchMaxLength = 100, children, ...toolbar }) {
  return <OrderListingFilters compactToolbar {...toolbar}
    search={<label className="admin-search report-search"><Search size={15} aria-hidden="true" /><input type="search" maxLength={searchMaxLength} value={search} onChange={(event) => onSearchChange(event.target.value)} aria-label={searchLabel} placeholder={searchPlaceholder} data-testid={searchTestId} /></label>}>
    {children}
  </OrderListingFilters>;
}
