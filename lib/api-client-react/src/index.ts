export * from "./generated/api";
export * from "./irn-correction";
export * as DoctorAccessApi from "./doctor-access-generated/access";
export * as DoctorAccessTypes from "./doctor-access-generated/access.schemas";
export * from "./generated/api.schemas";
export { getHealthCheck as healthCheck } from "./generated/api";
export * from "./pricing-groups-generated/groups";
export * as pricingControls from "./pricing-controls-generated/controls";
export * as pricingControlTypes from "./pricing-controls-generated/controls.schemas";
export * as pricingTransferApi from "./pricing-transfer-generated/transfer";
export * as pricingTransferTypes from "./pricing-transfer-generated/transfer.schemas";
export type {
  CombinationSavedGroup,
  CombinationSavedGroupPage,
  CombinationSavedGroupDetails,
  CombinationSavedCategory,
  CombinationSavedCategories,
} from "./pricing-groups-generated/groups.schemas";
export { setBaseUrl, setAuthTokenGetter } from "./custom-fetch";
export * as adminDashboardApi from "./admin-dashboard-generated/dashboard";
export * as adminDashboardTypes from "./admin-dashboard-generated/dashboard.schemas";
export * as orderConsumptionApi from "./order-consumption-generated/consumption";
export * as orderConsumptionTypes from "./order-consumption-generated/consumption.schemas";
export * as doctorPatientsApi from "./doctor-patients-generated/patients";
export type { DoctorPatient, DoctorPatientPage, ListDoctorAssignedPatientsParams } from "./doctor-patients-generated/types";
export type { AuthTokenGetter } from "./custom-fetch";
export * as extractBulkApi from "./extract-bulk-generated/bulk";
export * as mrEmailApi from "./mr-email-generated/email";
export * as doctorInvitationApi from "./doctor-invitation-generated/invitation";
export * as orderCancellationApi from "./generated/orderCancellation";
export * as stellergoApi from "./stellergo-generated/templates";
export * as allergyResultsApi from "./allergy-results-generated/results";
export * as doctorEpisodesApi from "./doctor-episodes-generated/episodes";
export * as patient360Api from "./patient360-generated/patient360";
export type { P360Identity, P360Findings, P360Episodes, P360Orders, P360Reports } from "./patient360-generated/types";
export type { MREmailCandidate, MREmailAvailability } from "./mr-email-generated/email.schemas";
export type { ImmExtractSelection, ImmExtractTarget, ImmExtractBulkWrite, ImmExtractBulkView } from "./extract-bulk-generated/bulk.schemas";
// Dashboard endpoints and types are included in the canonical generated API.
// Re-exporting their older split copy creates ambiguous exports and stale shapes.
export { mrDirectReportAvailability, mrDirectReportPerformance, mrDirectReportOrders } from "./mr-dashboard-generated/dashboard";
export type { MRDirectReportAvailability, MRDirectReportPage, MRDirectReportPerformance, MrDirectReportPerformanceParams, MRDirectReportOrder, MRDirectReportOrderPage, MrDirectReportOrdersParams } from "./mr-dashboard-generated/dashboard.schemas";
