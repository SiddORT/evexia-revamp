import { lazy, Suspense, useEffect, useState } from 'react';
import { Route, Switch, useLocation } from 'wouter';
import { CONSENT_PATH, takeConsentToken } from './auth/consentLinkCapture.js';
import AdminBoundary from './auth/AdminBoundary.jsx';
import PortalHostBoundary from './components/PortalHostBoundary.jsx';
import RouteLoadingBoundary, { lazyRoute } from './components/RouteLoadingBoundary.jsx';
import { roleConfig } from './config/roles.js';
import PortalSelection from './pages/PortalSelection.jsx';
import AuthPage from './pages/AuthPage.jsx';
const DoctorPortal = lazyRoute(() => import('./doctor/DoctorPortal.jsx'));
const PasswordRecoveryPage = lazyRoute(() => import('./pages/PasswordRecoveryPage.jsx'));
import MRHome from './pages/MRHome.jsx';
import NotFound from './pages/NotFound.jsx';
import Dashboard from './pages/admin/Dashboard.jsx';
import { ORDER_DESTINATIONS } from './config/orders.js';
const OrderPlaceholder = lazyRoute(() => import('./pages/admin/OrderPlaceholder.jsx'));
const ImmunotherapyOrders = lazyRoute(() => import('./pages/admin/ImmunotherapyOrders.jsx'));
const ImmunotherapyDrafts = lazyRoute(() => import('./pages/admin/ImmunotherapyDrafts.jsx'));
const ImmunotherapyOrderFormPage = lazyRoute(() => import('./pages/admin/ImmunotherapyOrderFormPage.jsx'));
const SptOrders = lazyRoute(() => import('./pages/admin/SptOrders.jsx'));
const SptOrderFormPage = lazyRoute(() => import('./pages/admin/SptOrderFormPage.jsx'));
const KitsOrders = lazyRoute(() => import('./pages/admin/KitsOrders.jsx'));
const KitsOrderFormPage = lazyRoute(() => import('./pages/admin/KitsOrderFormPage.jsx'));
const LupinOrders = lazyRoute(() => import('./pages/admin/LupinOrders.jsx'));
const LupinOrderFormPage = lazyRoute(() => import('./pages/admin/LupinOrderFormPage.jsx'));
import Masters from './pages/admin/Masters.jsx';
import LanguageMaster from './pages/admin/LanguageMaster.jsx';
import ZoneMaster from './pages/admin/ZoneMaster.jsx';
const PricingRules = lazyRoute(() => import('./pages/admin/PricingRules.jsx'));
const PricingRuleFormPage = lazyRoute(() => import('./pages/admin/PricingRuleFormPage.jsx'));
const Shipments = lazyRoute(() => import('./pages/admin/Shipments.jsx'));
const UpcomingDosageReport = lazyRoute(() => import('./pages/admin/UpcomingDosageReport.jsx'));
const BoosterConversionsReport = lazyRoute(() => import('./pages/admin/BoosterConversionsReport.jsx'));
const AccountsSettlements = lazyRoute(() => import('./pages/admin/AccountsSettlements.jsx'));
const MROutstanding = lazyRoute(() => import('./pages/admin/MROutstanding.jsx'));
const Reports = lazyRoute(() => import('./pages/admin/Reports.jsx'));
const OrderDetailsReport = lazyRoute(() => import('./pages/admin/OrderDetailsReport.jsx'));
const MRReport = lazyRoute(() => import('./pages/admin/MRReport.jsx'));
const MRDiscountReport = lazyRoute(() => import('./pages/admin/MRDiscountReport.jsx'));
const SalesTargetReport = lazyRoute(() => import('./pages/admin/SalesTargetReport.jsx'));
const MRMiniDashboard = lazyRoute(() => import('./pages/admin/MRMiniDashboard.jsx'));
const TransactionReport = lazyRoute(() => import('./pages/admin/TransactionReport.jsx'));
const DoctorLedgerReport = lazyRoute(() => import('./pages/admin/DoctorLedgerReport.jsx'));
const MRLedgerReport = lazyRoute(() => import('./pages/admin/MRLedgerReport.jsx'));
const DoctorsReport = lazyRoute(() => import('./pages/admin/DoctorsReport.jsx'));
const ProfitLossReport = lazyRoute(() => import('./pages/admin/ProfitLossReport.jsx'));
const InventoryReport = lazyRoute(() => import('./pages/admin/InventoryReport.jsx'));
const OutstandingPayments = lazyRoute(() => import('./pages/admin/OutstandingPayments.jsx'));
const GstReport = lazyRoute(() => import('./pages/admin/GstReport.jsx'));
const KitReport = lazyRoute(() => import('./pages/admin/KitReport.jsx'));
const TerritorySalesSummary = lazyRoute(() => import('./pages/admin/TerritorySalesSummary.jsx'));
const AllergenDemandReport = lazyRoute(() => import('./pages/admin/AllergenDemandReport.jsx'));
const AccountsCreditNotes = lazyRoute(() => import('./pages/admin/AccountsCreditNotes.jsx'));
const CourierPartnerMaster = lazyRoute(() => import('./pages/admin/CourierPartnerMaster.jsx'));
const MRMaster = lazyRoute(() => import('./pages/admin/MRMaster.jsx'));
const MRFormPage = lazyRoute(() => import('./pages/admin/MRFormPage.jsx'));
const DoctorMaster = lazyRoute(() => import('./pages/admin/DoctorMaster.jsx'));
const DoctorMRMapping = lazyRoute(() => import('./pages/admin/DoctorMRMapping.jsx'));
const PatientDoctorMapping = lazyRoute(() => import('./pages/admin/PatientDoctorMapping.jsx'));
const DoctorFormPage = lazyRoute(() => import('./pages/admin/DoctorFormPage.jsx'));
const DoctorPaymentHistory = lazyRoute(() => import('./pages/admin/LiveDoctorPaymentHistory.jsx'));
const MasterExcelImportPage = lazyRoute(() => import('./pages/admin/MasterExcelImportPage.jsx'));
const ProductCategoryMaster = lazyRoute(() => import('./pages/admin/ProductCategoryMaster.jsx'));
const ProductCategoryFormPage = lazyRoute(() => import('./pages/admin/ProductCategoryFormPage.jsx'));
const StorageLocationMaster = lazyRoute(() => import('./pages/admin/StorageLocationMaster.jsx'));
const StorageLocationFormPage = lazyRoute(() => import('./pages/admin/StorageLocationFormPage.jsx'));
const HeadquarterMaster = lazyRoute(() => import('./pages/admin/HeadquarterMaster.jsx'));
const HeadquarterFormPage = lazyRoute(() => import('./pages/admin/HeadquarterFormPage.jsx'));
const DesignationMaster = lazyRoute(() => import('./pages/admin/DesignationMaster.jsx'));
const DesignationFormPage = lazyRoute(() => import('./pages/admin/DesignationFormPage.jsx'));
const PatientMaster = lazyRoute(() => import('./pages/admin/PatientMaster.jsx'));
const Patient360Page = lazyRoute(() => import('./pages/admin/Patient360Page.jsx'));
const PatientFormPage = lazyRoute(() => import('./pages/admin/PatientFormPage.jsx'));
const OpeningStockMaster = lazyRoute(() => import('./pages/admin/OpeningStockMaster.jsx'));
const OpeningStockFormPage = lazyRoute(() => import('./pages/admin/OpeningStockFormPage.jsx'));
const OpeningStockImportPage = lazyRoute(() => import('./pages/admin/OpeningStockImportPage.jsx'));
const PatientImportPage = lazyRoute(() => import('./pages/admin/PatientImportPage.jsx'));
const AllergenMaster = lazyRoute(() => import('./pages/admin/AllergenMaster.jsx'));
const ProductMaster = lazyRoute(() => import('./pages/admin/ProductMaster.jsx'));
const ProductImportPage = lazyRoute(() => import('./pages/admin/ProductImportPage.jsx'));
const ProductFormPage = lazyRoute(() => import('./pages/admin/ProductFormPage.jsx'));
const ProductAssemblyPage = lazyRoute(() => import('./pages/admin/ProductAssemblyPage.jsx'));
const HsnMaster = lazyRoute(() => import('./pages/admin/HsnMaster.jsx'));
const SymptomMaster = lazyRoute(() => import('./pages/admin/SymptomMaster.jsx'));
const AllergenFormPage = lazyRoute(() => import('./pages/admin/AllergenFormPage.jsx'));
const PatientDosageHistory = lazyRoute(() => import('./pages/admin/PatientDosageHistory.jsx'));
const VendorMaster = lazyRoute(() => import('./pages/admin/VendorMaster.jsx'));
const SalesTargetMaster = lazyRoute(() => import('./pages/admin/SalesTargetMaster.jsx'));
const InHouseStockList = lazyRoute(() => import('./pages/admin/InHouseStockList.jsx'));
const InHouseStockFormPage = lazyRoute(() => import('./pages/admin/InHouseStockFormPage.jsx'));
const OpeningBalanceMaster = lazyRoute(() => import('./pages/admin/OpeningBalanceMaster.jsx'));
const OpeningBalanceFormPage = lazyRoute(() => import('./pages/admin/OpeningBalanceFormPage.jsx'));
const StaffManagement = lazyRoute(() => import('./pages/admin/StaffManagement.jsx'));
const StaffAccessDirectory = lazyRoute(() => import('./pages/admin/StaffAccessDirectory.jsx'));
const RolesPermissions = lazyRoute(() => import('./pages/admin/RolesPermissions.jsx'));
const AdminSettings = lazyRoute(() => import('./pages/admin/AdminSettings.jsx'));
const Documents = lazyRoute(() => import('./pages/admin/Documents.jsx'));
const PurchaseOrders = lazyRoute(() => import('./pages/admin/PurchaseOrders.jsx'));
const PurchaseOrderFormPage = lazyRoute(() => import('./pages/admin/PurchaseOrderFormPage.jsx'));
const PurchaseOrderDetail = lazyRoute(() => import('./components/admin/PurchaseOrderDetail.jsx'));
const PurchaseReceived = lazyRoute(() => import('./pages/admin/PurchaseReceived.jsx'));
const StockStatus = lazyRoute(() => import('./pages/admin/StockStatus.jsx'));
const LowStockAlerts = lazyRoute(() => import('./pages/admin/LowStockAlerts.jsx'));
const OrderConsumption = lazyRoute(() => import('./pages/admin/OrderConsumption.jsx'));
const ManualAdjustments = lazyRoute(() => import('./pages/admin/ManualAdjustments.jsx'));
const ManualAdjustmentImport = lazyRoute(() => import('./pages/admin/ManualAdjustmentImport.jsx'));
const StockStatusDetailPage = lazyRoute(() => import('./pages/admin/StockStatusDetailPage.jsx'));
const PurchaseReceivedFormPage = lazyRoute(() => import('./pages/admin/PurchaseReceivedFormPage.jsx'));
const MoveStocks = lazyRoute(() => import('./pages/admin/MoveStocks.jsx'));
const MoveStockFormPage = lazyRoute(() => import('./pages/admin/MoveStockFormPage.jsx'));
const ExpiryInventory = lazyRoute(() => import('./pages/admin/ExpiryInventory.jsx'));
const FinishedFloor = lazyRoute(() => import('./pages/admin/FinishedFloor.jsx'));
const ActivityLogs = lazyRoute(() => import('./pages/admin/ActivityLogs.jsx'));
const DownloadLogs = lazyRoute(() => import('./pages/admin/DownloadLogs.jsx'));
const TalkToDataLog = lazyRoute(() => import('./pages/admin/TalkToDataLog.jsx'));
const EmailLogs = lazyRoute(() => import('./pages/admin/EmailLogs.jsx'));
const StellergoTemplates = lazyRoute(() => import('./pages/admin/StellergoTemplates.jsx'));
const BestPractices = lazyRoute(() => import('./pages/admin/BestPractices.jsx'));

// Anonymous patient consent page: plain lazy import (no route activity
// tracking), outside portal host/session wrappers.
const ConsentPage = lazy(() => import('./pages/ConsentPage.jsx'));
function ConsentEntry() {
  // Consume the captured token once for this mount only. Navigating away
  // releases it; another portal identity cannot reopen a module-global token.
  const [consentToken] = useState(takeConsentToken);
  return <Suspense fallback={<main className="cns-boot" role="status">Loading your review…</main>}><ConsentPage token={consentToken} /></Suspense>;
}

function App() {
  const [path] = useLocation();
  useEffect(() => {
    // The consent surface must make no third-party font/content requests.
    // Ordinary portal typography keeps its existing CSS font fallbacks.
    if (path !== CONSENT_PATH) void import('./portalFonts.css').catch(() => {});
  }, [path]);
  // Recovery never grants access; it must not depend on a signed-in session or
  // portal-host lookup. The backend authenticates the purpose-bound token.
  if (path === CONSENT_PATH) {
    return <ConsentEntry />;
  }
  if (path === '/forgot-password' || path === '/reset-password') {
    return <RouteLoadingBoundary><PasswordRecoveryPage key={path} reset={path === '/reset-password'} /></RouteLoadingBoundary>;
  }
  return (
    <PortalHostBoundary><AdminBoundary><RouteLoadingBoundary><Switch>
      <Route path="/" component={PortalSelection} />
      <Route path="/admin" component={Dashboard} />
      <Route path="/admin/best-practices" component={BestPractices} />
      <Route path="/admin/mr-outstanding" component={MROutstanding} />
      <Route path="/admin/reports" component={Reports} />
      <Route path="/admin/reports/order-details" component={OrderDetailsReport} />
      <Route path="/admin/reports/mr-report" component={MRReport} />
      <Route path="/admin/reports/mr-discount-report" component={MRDiscountReport} />
      <Route path="/admin/reports/sales-target-report" component={SalesTargetReport} />
      <Route path="/admin/reports/mr-mini-dashboard" component={MRMiniDashboard} />
      <Route path="/admin/reports/transaction-report" component={TransactionReport} />
      <Route path="/admin/reports/doctor-ledger" component={DoctorLedgerReport} />
      <Route path="/admin/reports/mr-ledger" component={MRLedgerReport} />
      <Route path="/admin/reports/doctors-report" component={DoctorsReport} />
      <Route path="/admin/reports/profit-loss" component={ProfitLossReport} />
      <Route path="/admin/reports/inventory/:report" component={InventoryReport} />
      <Route path="/admin/reports/outstanding-payments" component={OutstandingPayments} />
      <Route path="/admin/reports/gst" component={GstReport} />
      <Route path="/admin/reports/kit-report" component={KitReport} />
      <Route path="/admin/reports/territory-sales-summary" component={TerritorySalesSummary} />
      <Route path="/admin/reports/allergen-demand" component={AllergenDemandReport} />
      <Route path="/admin/settings" component={AdminSettings} />
      <Route path="/admin/documents" component={Documents} />
      <Route path="/admin/activity-logs" component={ActivityLogs} />
      <Route path="/admin/download-logs" component={DownloadLogs} />
      <Route path="/admin/talk-to-data-log" component={TalkToDataLog} />
      <Route path="/admin/email-logs" component={EmailLogs} />
      <Route path="/admin/stellergo-kit-test">{() => <StellergoTemplates mode="list" />}</Route>
      <Route path="/admin/stellergo-kit-test/allergens">{() => <StellergoTemplates mode="allergens" />}</Route>
      <Route path="/admin/stellergo-kit-test/allergens/new">{() => <StellergoTemplates mode="allergen-new" />}</Route>
      <Route path="/admin/stellergo-kit-test/allergens/import">{() => <StellergoTemplates mode="allergen-import" />}</Route>
      <Route path="/admin/stellergo-kit-test/allergens/:aid">{(params) => <StellergoTemplates mode="allergen-edit" id={params.aid} />}</Route>
      <Route path="/admin/stellergo-kit-test/new">{() => <StellergoTemplates mode="new" />}</Route>
      <Route path="/admin/stellergo-kit-test/:id/edit">{(params) => <StellergoTemplates mode="edit" id={params.id} />}</Route>
      <Route path="/admin/stellergo-kit-test/:id">{(params) => <StellergoTemplates mode="preview" id={params.id} />}</Route>
      <Route path="/admin/staff" component={StaffManagement} />
      <Route path="/admin/staff-access" component={StaffAccessDirectory} />
      <Route path="/admin/roles-permissions" component={RolesPermissions} />
      <Route path="/admin/inventory/purchase-orders" component={PurchaseOrders} />
      <Route path="/admin/inventory/purchase-orders/new">{() => <PurchaseOrderFormPage />}</Route>
      <Route path="/admin/inventory/purchase-orders/:id">{(params) => <PurchaseOrderDetail key={params.id} id={params.id} />}</Route>
      <Route path="/admin/inventory/purchase-received" component={PurchaseReceived} />
      <Route path="/admin/inventory/stock-status" component={StockStatus} />
      <Route path="/admin/inventory/consumption" component={OrderConsumption} />
      <Route path="/admin/inventory/manual-adjustments" component={ManualAdjustments} />
      <Route path="/admin/inventory/manual-adjustments/import" component={ManualAdjustmentImport} />
      <Route path="/admin/inventory/low-stock-alerts" component={LowStockAlerts} />
      <Route path="/admin/inventory/stock-status/consumption" component={OrderConsumption} />
      <Route path="/admin/inventory/stock-status/:id">{(params) => <StockStatusDetailPage key={params.id} id={params.id} />}</Route>
      <Route path="/admin/inventory/expiring">{() => <ExpiryInventory kind="expiring" />}</Route>
      <Route path="/admin/inventory/expired">{() => <ExpiryInventory kind="expired" />}</Route>
      <Route path="/admin/inventory/disposal">{() => <ExpiryInventory kind="disposal" />}</Route>
      <Route path="/admin/inventory/finished-floor" component={FinishedFloor} />
      <Route path="/admin/inventory/purchase-received/new">{() => <PurchaseReceivedFormPage />}</Route>
      <Route path="/admin/inventory/purchase-received/:id">{(params) => <PurchaseReceivedFormPage id={params.id} />}</Route>
      <Route path="/admin/inventory/move-stocks" component={MoveStocks} />
      <Route path="/admin/inventory/move-stocks/new" component={MoveStockFormPage} />
      <Route path="/admin/inventory/move-stocks/:id/edit" component={MoveStockFormPage} />
      <Route path="/admin/orders/drafts" component={ImmunotherapyDrafts} />
      <Route path="/admin/orders/immunotherapy" component={ImmunotherapyOrders} />
      <Route path="/admin/orders/immunotherapy/drafts" component={ImmunotherapyDrafts} />
      <Route path="/admin/orders/immunotherapy/new">{() => <ImmunotherapyOrderFormPage key="new" mode="edit" />}</Route>
      <Route path="/admin/orders/immunotherapy/:id/edit">{(params) => <ImmunotherapyOrderFormPage key={params.id} id={params.id} mode="edit" />}</Route>
      <Route path="/admin/orders/immunotherapy/:id">{(params) => <ImmunotherapyOrderFormPage key={params.id} id={params.id} mode="view" />}</Route>
      <Route path="/admin/orders/spt" component={SptOrders} />
      <Route path="/admin/orders/spt/new">{() => <SptOrderFormPage key="new" />}</Route>
      <Route path="/admin/orders/spt/:id/edit">{(params) => <SptOrderFormPage key={`${params.id}-edit`} id={params.id} mode="edit" />}</Route>
      <Route path="/admin/orders/spt/:id">{(params) => <SptOrderFormPage key={params.id} id={params.id} />}</Route>
      <Route path="/admin/orders/kits-consumables" component={KitsOrders} />
      <Route path="/admin/orders/kits-consumables/new">{() => <KitsOrderFormPage key="new" />}</Route>
      <Route path="/admin/orders/kits-consumables/:id/edit">{(params) => <KitsOrderFormPage key={`${params.id}-edit`} id={params.id} mode="edit" />}</Route>
      <Route path="/admin/orders/kits-consumables/:id">{(params) => <KitsOrderFormPage key={params.id} id={params.id} />}</Route>
      <Route path="/admin/orders/lupin" component={LupinOrders} />
      <Route path="/admin/orders/lupin/new">{() => <LupinOrderFormPage key="new" />}</Route>
      <Route path="/admin/orders/lupin/:id/edit">{(params) => <LupinOrderFormPage key={`${params.id}-edit`} id={params.id} mode="edit" />}</Route>
      <Route path="/admin/orders/lupin/:id">{(params) => <LupinOrderFormPage key={params.id} id={params.id} />}</Route>
      {ORDER_DESTINATIONS.filter((destination) => !['spt', 'immunotherapy', 'kits-consumables', 'lupin'].includes(destination.slug)).map((destination) => (
        <Route key={destination.slug} path={`/admin/orders/${destination.slug}`}>
          {() => <OrderPlaceholder destination={destination} />}
        </Route>
      ))}
      <Route path="/admin/masters" component={Masters} />
      <Route path="/admin/masters/import/product" component={ProductImportPage} />
      <Route path="/admin/masters/import/:kind">{(params) => <MasterExcelImportPage key={params.kind} kind={params.kind} />}</Route>
      <Route path="/admin/languages" component={LanguageMaster} />
      <Route path="/admin/masters/zones" component={ZoneMaster} />
      <Route path="/admin/pricing-rules" component={PricingRules} />
      <Route path="/admin/pricing-rules/new">{() => <PricingRuleFormPage key="new" />}</Route>
      <Route path="/admin/pricing-rules/:id/edit">{(params) => <PricingRuleFormPage key={params.id} id={params.id} />}</Route>
      <Route path="/admin/shipments" component={Shipments} />
      <Route path="/admin/reports/upcoming-dosage" component={UpcomingDosageReport} />
      <Route path="/admin/reports/booster-conversions" component={BoosterConversionsReport} />
      <Route path="/admin/accounts/settlements" component={AccountsSettlements} />
      <Route path="/admin/accounts/credit-notes" component={AccountsCreditNotes} />
      <Route path="/admin/masters/courier-partners" component={CourierPartnerMaster} />
      <Route path="/admin/masters/sales-targets" component={SalesTargetMaster} />
      <Route path="/admin/masters/mrs" component={MRMaster} />
      <Route path="/admin/masters/mrs/new">{() => <MRFormPage />}</Route>
      <Route path="/admin/masters/mrs/:id">{(params) => <MRFormPage id={params.id} />}</Route>
      <Route path="/admin/masters/doctor-mr-mapping" component={DoctorMRMapping} />
      <Route path="/admin/masters/doctors" component={DoctorMaster} />
      <Route path="/admin/masters/doctors/new">{() => <DoctorFormPage />}</Route>
      <Route path="/admin/masters/doctors/:id/payments">{(params) => <DoctorPaymentHistory id={params.id} />}</Route>
      <Route path="/admin/masters/doctors/:id">{(params) => <DoctorFormPage id={params.id} />}</Route>
      <Route path="/admin/masters/product-categories" component={ProductCategoryMaster} />
      <Route path="/admin/masters/product-categories/new">{() => <ProductCategoryFormPage />}</Route>
      <Route path="/admin/masters/product-categories/:id">{(params) => <ProductCategoryFormPage id={params.id} />}</Route>
      <Route path="/admin/masters/storage-locations" component={StorageLocationMaster} />
      <Route path="/admin/masters/storage-locations/new">{() => <StorageLocationFormPage />}</Route>
      <Route path="/admin/masters/storage-locations/:id">{(params) => <StorageLocationFormPage id={params.id} />}</Route>
      <Route path="/admin/masters/headquarters" component={HeadquarterMaster} />
      <Route path="/admin/masters/headquarters/new">{() => <HeadquarterFormPage />}</Route>
      <Route path="/admin/masters/headquarters/:id">{(params) => <HeadquarterFormPage id={params.id} />}</Route>
      <Route path="/admin/masters/designations" component={DesignationMaster} />
      <Route path="/admin/masters/designations/new">{() => <DesignationFormPage />}</Route>
      <Route path="/admin/masters/designations/:id">{(params) => <DesignationFormPage id={params.id} />}</Route>
      <Route path="/admin/masters/opening-stock" component={OpeningStockMaster} />
      <Route path="/admin/masters/opening-stock/new" component={OpeningStockFormPage} />
      <Route path="/admin/masters/opening-stock/import" component={OpeningStockImportPage} />
      <Route path="/admin/masters/opening-stock/:id/edit" component={OpeningStockFormPage} />
      <Route path="/admin/masters/products" component={ProductMaster} />
      <Route path="/admin/masters/products/new">{() => <ProductFormPage />}</Route>
      <Route path="/admin/masters/products/assemble" component={ProductAssemblyPage} />
      <Route path="/admin/masters/products/:id">{(params) => <ProductFormPage id={params.id} />}</Route>
      <Route path="/admin/masters/hsn" component={HsnMaster} />
      <Route path="/admin/masters/symptoms" component={SymptomMaster} />
      <Route path="/admin/masters/allergens" component={AllergenMaster} />
      <Route path="/admin/masters/allergens/new">{() => <AllergenFormPage />}</Route>
      <Route path="/admin/masters/allergens/:id">{(params) => <AllergenFormPage id={params.id} />}</Route>
      <Route path="/admin/masters/vendors" component={VendorMaster} />
      <Route path="/admin/inventory/in-house-stock" component={InHouseStockList} />
      <Route path="/admin/inventory/in-house-stock/new" component={InHouseStockFormPage} />
      <Route path="/admin/masters/opening-balances" component={OpeningBalanceMaster} />
      <Route path="/admin/masters/opening-balances/new">{() => <OpeningBalanceFormPage />}</Route>
      <Route path="/admin/masters/opening-balances/:id">{(params) => <OpeningBalanceFormPage id={params.id} />}</Route>
      <Route path="/admin/masters/doctor-patient-mapping" component={PatientDoctorMapping} />
      <Route path="/admin/masters/patients" component={PatientMaster} />
      <Route path="/admin/masters/patients/import" component={PatientImportPage} />
      <Route path="/admin/masters/patients/new">{() => <PatientFormPage />}</Route>
      <Route path="/admin/masters/patients/:id/dosage-history">{(params) => <PatientDosageHistory id={params.id} />}</Route>
      <Route path="/admin/masters/patients/:id/360">{(params) => <Patient360Page key={params.id} id={params.id} />}</Route>
      <Route path="/admin/masters/patients/:id">{(params) => <PatientFormPage id={params.id} />}</Route>
      <Route path="/admin/login">{() => <AuthPage role={roleConfig.admin} />}</Route>
      <Route path="/mr/*" component={MRHome} />
      <Route path="/mr">{() => <AuthPage role={roleConfig.mr} />}</Route>
      <Route path="/doctor" component={DoctorPortal} />
      <Route path="/doctor/*" component={DoctorPortal} />
      <Route component={NotFound} />
    </Switch></RouteLoadingBoundary></AdminBoundary></PortalHostBoundary>
  );
}

export default App;