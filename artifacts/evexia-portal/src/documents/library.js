import { dashboardCalculations } from './dashboardCalculations.js';
import { downloadDashboardCalculations, viewDashboardCalculations } from '../services/dashboardCalculationsPdf.js';

// Only available, authored documents belong here. No business-record reads.
export const documents = Object.freeze([
  Object.freeze({
    id: 'dashboard-calculations',
    title: dashboardCalculations.title,
    revision: dashboardCalculations.revision,
    description: 'A reference to MR and Super Admin dashboard figures, formulas, date rules and fictional examples.',
    pdf: Object.freeze({ view: viewDashboardCalculations, download: downloadDashboardCalculations }),
  }),
]);
