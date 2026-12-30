import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import {
  BrowserRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom';
import { AlertTriangle, Download, Smartphone, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AuthProvider, useAuth } from './app/providers/AuthProvider';
import { ProtectedRoute } from './app/guards/ProtectedRoute';
import { ToastProvider, useToast } from './components/Toast';
import { ErrorBoundary, RouteErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PwaUnifiedInstallModal } from './components/MobilePwaInstallPrompt';
import {
  type BeforeInstallPromptEvent,
  detectAndroid,
  detectIOS,
  detectStandalone,
  markPwaAppInstalled,
  registerBeforeInstallPromptEvent,
} from './hooks/usePWAInstall';

// Immediate landing page shell
import { HomePage } from './marketing/pages/HomePage';

// Lazy-loaded Marketing Pages
const FeaturesPage = lazy(() =>
  import('./marketing/pages/FeaturesPage').then((m) => ({
    default: m.FeaturesPage,
  })),
);
const PricingPage = lazy(() =>
  import('./marketing/pages/PricingPage').then((m) => ({
    default: m.PricingPage,
  })),
);
const DemoPage = lazy(() =>
  import('./marketing/pages/DemoPage').then((m) => ({ default: m.DemoPage })),
);
const AboutPage = lazy(() =>
  import('./marketing/pages/AboutPage').then((m) => ({ default: m.AboutPage })),
);
const ContactPage = lazy(() =>
  import('./marketing/pages/ContactPage').then((m) => ({
    default: m.ContactPage,
  })),
);
const FaqPage = lazy(() =>
  import('./marketing/pages/FaqPage').then((m) => ({ default: m.FaqPage })),
);
const LegalPage = lazy(() =>
  import('./marketing/pages/LegalPage').then((m) => ({ default: m.LegalPage })),
);
const NotFoundPage = lazy(() =>
  import('./marketing/pages/NotFoundPage').then((m) => ({
    default: m.NotFoundPage,
  })),
);

// Lazy-loaded Auth Pages
const LoginPage = lazy(() =>
  import('./auth/LoginPage').then((m) => ({ default: m.LoginPage })),
);
const RegisterPage = lazy(() =>
  import('./auth/RegisterPage').then((m) => ({ default: m.RegisterPage })),
);
const ForgotPasswordPage = lazy(() =>
  import('./auth/ForgotPasswordPage').then((m) => ({
    default: m.ForgotPasswordPage,
  })),
);
const ResetPasswordPage = lazy(() =>
  import('./auth/ResetPasswordPage').then((m) => ({
    default: m.ResetPasswordPage,
  })),
);
const VerifyEmailPage = lazy(() =>
  import('./auth/VerifyEmailPage').then((m) => ({
    default: m.VerifyEmailPage,
  })),
);
const ActivateStaffPage = lazy(() =>
  import('./auth/ActivateStaffPage').then((m) => ({
    default: m.ActivateStaffPage,
  })),
);
const ActivateOwnerPage = lazy(() =>
  import('./auth/ActivateOwnerPage').then((m) => ({
    default: m.ActivateOwnerPage,
  })),
);
const ActivateFirstSuperAdminPage = lazy(() =>
  import('./auth/ActivateFirstSuperAdminPage').then((m) => ({
    default: m.ActivateFirstSuperAdminPage,
  })),
);

// Lazy-loaded Customer QR & Storefront Experience
const QrMenuPage = lazy(() =>
  import('./customer/QrMenuPage').then((m) => ({ default: m.QrMenuPage })),
);
const QrOrderTrackingPage = lazy(() =>
  import('./customer/QrOrderTrackingPage').then((m) => ({
    default: m.QrOrderTrackingPage,
  })),
);
const ClickCollectHubPage = lazy(() =>
  import('./customer/ClickCollectHubPage').then((m) => ({
    default: m.ClickCollectHubPage,
  })),
);
const StorefrontPage = lazy(() =>
  import('./customer/StorefrontPage').then((m) => ({
    default: m.StorefrontPage,
  })),
);
const StorefrontTrackingPage = lazy(() =>
  import('./customer/StorefrontTrackingPage').then((m) => ({
    default: m.StorefrontTrackingPage,
  })),
);
const PublicReviewsPage = lazy(() =>
  import('./customer/PublicReviewsPage').then((m) => ({
    default: m.PublicReviewsPage,
  })),
);
const PublicHotelBookingPage = lazy(() =>
  import('./customer/PublicHotelBookingPage').then((m) => ({
    default: m.PublicHotelBookingPage,
  })),
);
const PublicHotelRoomPage = lazy(() =>
  import('./customer/PublicHotelRoomPage').then((m) => ({
    default: m.PublicHotelRoomPage,
  })),
);

// Lazy-loaded Restaurant SaaS Modules
const OwnerDashboardPage = lazy(() =>
  import('./restaurant/dashboard/OwnerDashboardPage').then((m) => ({
    default: m.OwnerDashboardPage,
  })),
);
const PosPage = lazy(() =>
  import('./restaurant/pos/PosPage').then((m) => ({ default: m.PosPage })),
);
const OrdersPage = lazy(() =>
  import('./restaurant/orders/OrdersPage').then((m) => ({
    default: m.OrdersPage,
  })),
);
const FloorTablesPage = lazy(() =>
  import('./restaurant/floor/FloorTablesPage').then((m) => ({
    default: m.FloorTablesPage,
  })),
);
const KitchenKdsPage = lazy(() =>
  import('./restaurant/kitchen/KitchenKdsPage').then((m) => ({
    default: m.KitchenKdsPage,
  })),
);
const MenuCatalogPage = lazy(() =>
  import('./restaurant/menu/MenuCatalogPage').then((m) => ({
    default: m.MenuCatalogPage,
  })),
);
const StocksPage = lazy(() =>
  import('./restaurant/stocks/StocksPage').then((m) => ({
    default: m.StocksPage,
  })),
);
const StaffPage = lazy(() =>
  import('./restaurant/staff/StaffPage').then((m) => ({
    default: m.StaffPage,
  })),
);
const CustomersPage = lazy(() =>
  import('./restaurant/customers/CustomersPage').then((m) => ({
    default: m.CustomersPage,
  })),
);
const FinanceReportsPage = lazy(() =>
  import('./restaurant/finance/FinanceReportsPage').then((m) => ({
    default: m.FinanceReportsPage,
  })),
);
const ManagementWorkspacePage = lazy(() =>
  import('./restaurant/management/ManagementWorkspacePage').then((m) => ({
    default: m.ManagementWorkspacePage,
  })),
);
const SettingsPage = lazy(() =>
  import('./restaurant/settings/SettingsPage').then((m) => ({
    default: m.SettingsPage,
  })),
);
const WaiterMobilePage = lazy(() =>
  import('./restaurant/mobile/WaiterMobilePage').then((m) => ({
    default: m.WaiterMobilePage,
  })),
);
const KitchenTabletPage = lazy(() =>
  import('./restaurant/mobile/KitchenTabletPage').then((m) => ({
    default: m.KitchenTabletPage,
  })),
);
const MobileAppHubPage = lazy(() =>
  import('./restaurant/mobile/MobileAppHubPage').then((m) => ({
    default: m.MobileAppHubPage,
  })),
);
const HotelOverviewPage = lazy(() =>
  import('./restaurant/hotel/HotelOverviewPage').then((m) => ({
    default: m.HotelOverviewPage,
  })),
);
const HotelStaysPage = lazy(() =>
  import('./restaurant/hotel/HotelStaysPage').then((m) => ({
    default: m.HotelStaysPage,
  })),
);
const HotelRoomsPage = lazy(() =>
  import('./restaurant/hotel/HotelRoomsPage').then((m) => ({
    default: m.HotelRoomsPage,
  })),
);
const HotelHousekeepingPage = lazy(() =>
  import('./restaurant/hotel/HotelHousekeepingPage').then((m) => ({
    default: m.HotelHousekeepingPage,
  })),
);
const HotelFinancePage = lazy(() =>
  import('./restaurant/hotel/HotelFinancePage').then((m) => ({
    default: m.HotelFinancePage,
  })),
);
const ComplexDirectionPage = lazy(() =>
  import('./restaurant/hotel/ComplexDirectionPage').then((m) => ({
    default: m.ComplexDirectionPage,
  })),
);
const HotelStaffPage = lazy(() =>
  import('./restaurant/hotel/HotelStaffPage').then((m) => ({
    default: m.HotelStaffPage,
  })),
);
const HotelSettingsPage = lazy(() =>
  import('./restaurant/hotel/HotelSettingsPage').then((m) => ({
    default: m.HotelSettingsPage,
  })),
);
const HotelCalendarPage = lazy(() =>
  import('./restaurant/hotel/HotelCalendarPage').then((m) => ({
    default: m.HotelCalendarPage,
  })),
);
const HotelGuestsPage = lazy(() =>
  import('./restaurant/hotel/HotelGuestsPage').then((m) => ({
    default: m.HotelGuestsPage,
  })),
);
const HotelCashierPage = lazy(() =>
  import('./restaurant/hotel/HotelCashierPage').then((m) => ({
    default: m.HotelCashierPage,
  })),
);

// Lazy-loaded Super-admin Portal
const SuperAdminDashboardPage = lazy(() =>
  import('./superadmin/dashboard/SuperAdminDashboardPage').then((m) => ({
    default: m.SuperAdminDashboardPage,
  })),
);
const RestaurantsAdminPage = lazy(() =>
  import('./superadmin/restaurants/RestaurantsAdminPage').then((m) => ({
    default: m.RestaurantsAdminPage,
  })),
);
const PlansSubscriptionsPage = lazy(() =>
  import('./superadmin/subscriptions/PlansSubscriptionsPage').then((m) => ({
    default: m.PlansSubscriptionsPage,
  })),
);
const PlatformBillingPage = lazy(() =>
  import('./superadmin/billing/PlatformBillingPage').then((m) => ({
    default: m.PlatformBillingPage,
  })),
);
const PlatformUsersPage = lazy(() =>
  import('./superadmin/users/PlatformUsersPage').then((m) => ({
    default: m.PlatformUsersPage,
  })),
);
const SupportAdminPage = lazy(() =>
  import('./superadmin/support/SupportAdminPage').then((m) => ({
    default: m.SupportAdminPage,
  })),
);
const AuditLogPage = lazy(() =>
  import('./superadmin/audit/AuditLogPage').then((m) => ({
    default: m.AuditLogPage,
  })),
);
const ObservabilityPage = lazy(() =>
  import('./superadmin/observability/ObservabilityPage').then((m) => ({
    default: m.ObservabilityPage,
  })),
);
const PlatformDiagnosticPage = lazy(() =>
  import('./superadmin/diagnostic/PlatformDiagnosticPage').then((m) => ({
    default: m.PlatformDiagnosticPage,
  })),
);
const PlatformSettingsPage = lazy(() =>
  import('./superadmin/settings/PlatformSettingsPage').then((m) => ({
    default: m.PlatformSettingsPage,
  })),
);

function PageLoader() {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      aria-label={t('appShell.loadingAria')}
      className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-xs font-semibold text-[#5B6662]"
    >
      <div className="w-8 h-8 rounded-full border-2 border-[#1F6F5C]/25 border-t-[#1F6F5C] animate-spin" />
      <span>{t('appShell.loadingText')}</span>
    </div>
  );
}

function AppIndexRoute() {
  const { user, can } = useAuth();
  const isStandalone = detectStandalone();

  if (can('dashboard:read')) return <OwnerDashboardPage />;
  if (user?.role === 'KITCHEN_BAR') {
    return (
      <Navigate
        to={isStandalone ? '/app/mobile/kitchen' : '/app/kitchen'}
        replace
      />
    );
  }
  if (user?.role === 'WAITER') {
    return (
      <Navigate
        to={isStandalone ? '/app/mobile/waiter' : '/app/floor'}
        replace
      />
    );
  }
  if (user?.role === 'CASHIER') {
    return (
      <Navigate
        to={isStandalone ? '/app/mobile/waiter?tab=pay' : '/app/pos'}
        replace
      />
    );
  }
  return <Navigate to="/app/orders" replace />;
}

function MobileInstallFloatingTrigger({
  deferredPrompt,
  isInstalled,
  onTriggerInstall,
}: {
  deferredPrompt: BeforeInstallPromptEvent | null;
  isInstalled: boolean;
  onTriggerInstall: () => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const location = useLocation();
  const { notify } = useToast();
  const [menuOpen, setMenuOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('restomax_mobile_pwa_dismissed_v1') === 'true';
    } catch {
      return false;
    }
  });

  const isMobileUiRoute = location.pathname.startsWith('/app/mobile');
  const isCompactViewport =
    typeof window !== 'undefined' &&
    window.matchMedia('(max-width: 1023px)').matches;
  const isEmployeeMobileView =
    isMobileUiRoute ||
    (isCompactViewport &&
      ['/app/floor', '/app/pos', '/app/kitchen'].includes(location.pathname));
  const isAndroid = detectAndroid();
  const isIOS = detectIOS();
  const isInstallable = !!deferredPrompt;

  if (!isEmployeeMobileView || isInstalled || dismissed) {
    return null;
  }

  if (!isInstallable && !isAndroid && !isIOS) {
    return null;
  }

  const bottomOffsetClass =
    location.pathname === '/app/mobile/waiter'
      ? 'bottom-[124px] right-3'
      : 'bottom-5 right-4';

  const handleInstallAction = async () => {
    setMenuOpen(false);
    if (isInstallable) {
      const ok = await onTriggerInstall();
      if (ok) {
        notify(t('appShell.installStarted'), 'success');
      }
      return;
    }
    setGuideOpen(true);
  };

  const handleDismiss = () => {
    setMenuOpen(false);
    setDismissed(true);
    try {
      sessionStorage.setItem('restomax_mobile_pwa_dismissed_v1', 'true');
    } catch {
      // ignore storage errors
    }
  };

  return (
    <>
      <div
        data-testid="mobile-pwa-floating-install"
        className={`fixed ${bottomOffsetClass} z-40 flex flex-col items-end gap-2 no-print`}
      >
        {menuOpen && (
          <div
            role="menu"
            data-testid="mobile-floating-context-popover"
            className="w-64 rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] text-[var(--rm-ink)] shadow-2xl p-2 space-y-1"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => void handleInstallAction()}
              data-testid="mobile-floating-context-install-action"
              className="w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center gap-2.5 text-left hover:bg-[var(--rm-surface-muted)] cursor-pointer"
            >
              <Download className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6] shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-extrabold truncate">
                  {t('appShell.downloadApp')}
                </p>
                <p className="text-[10px] text-[var(--rm-ink-muted)] truncate">
                  {isInstallable
                    ? t('appShell.directInstallSub')
                    : t('appShell.mobilePlatformsSub')}
                </p>
              </div>
            </button>
            <Link
              to="/app/mobile"
              role="menuitem"
              onClick={() => setMenuOpen(false)}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center gap-2.5 text-left hover:bg-[var(--rm-surface-muted)]"
            >
              <Smartphone className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6] shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-extrabold truncate">
                  {t('appShell.chooseService')}
                </p>
                <p className="text-[10px] text-[var(--rm-ink-muted)] truncate">
                  {t('appShell.chooseServiceSub')}
                </p>
              </div>
            </Link>
          </div>
        )}

        <div className="flex items-center rounded-2xl bg-[#1D2623] dark:bg-[#1F6F5C] text-white shadow-xl border border-white/15 overflow-hidden">
          <button
            type="button"
            onClick={() => {
              if (isInstallable) {
                void handleInstallAction();
              } else {
                setMenuOpen((v) => !v);
              }
            }}
            data-testid="mobile-pwa-floating-install-btn"
            className="min-h-[44px] pl-3.5 pr-2.5 flex items-center gap-2 text-xs font-extrabold cursor-pointer active:scale-[0.98] transition-transform"
          >
            <Download className="w-4 h-4 text-[#2E8A73] dark:text-white shrink-0" />
            <span className="whitespace-nowrap">{t('appShell.downloadApp')}</span>
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            data-testid="mobile-pwa-floating-dismiss-btn"
            aria-label={t('appShell.hideInstallAria')}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center border-l border-white/15 hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {guideOpen && (
        <PwaUnifiedInstallModal
          appLabel="Resto’MAX Mobile"
          isAndroid={isAndroid}
          isIOS={isIOS}
          isInstallable={isInstallable}
          onNativeInstall={onTriggerInstall}
          onClose={() => setGuideOpen(false)}
        />
      )}
    </>
  );
}

export default function App() {
  const { t } = useTranslation();
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() =>
    detectStandalone(),
  );
  const [gmpQuotaMessage, setGmpQuotaMessage] = useState<string | null>(null);

  useEffect(() => {
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      registerBeforeInstallPromptEvent(e);
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      markPwaAppInstalled();
      setDeferredPrompt(null);
      setIsInstalled(true);
    };

    const handleGmpQuotaExceeded = (e: Event) => {
      const detail = (e as CustomEvent<{ message?: string }>).detail;
      setGmpQuotaMessage(detail?.message || t('appShell.mapsQuotaFallback'));
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('gmp-quota-exceeded', handleGmpQuotaExceeded);
    return () => {
      window.removeEventListener(
        'beforeinstallprompt',
        handleBeforeInstallPrompt,
      );
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('gmp-quota-exceeded', handleGmpQuotaExceeded);
    };
  }, [t]);

  const handleTriggerInstall = useCallback(async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      markPwaAppInstalled();
      setDeferredPrompt(null);
      setIsInstalled(true);
      return true;
    }
    return false;
  }, [deferredPrompt]);

  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <RouteErrorBoundary>
              {gmpQuotaMessage && (
                <div
                  role="alert"
                  data-testid="gmp-quota-banner"
                  className="sticky top-0 z-[60] bg-[#1D2623] text-white border-b border-[#1F6F5C]/40 px-4 py-2.5 text-xs flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <AlertTriangle className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6] shrink-0" />
                    <span className="font-medium truncate">{gmpQuotaMessage}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setGmpQuotaMessage(null)}
                    aria-label={t('appShell.closeMapsAlertAria')}
                    className="p-1 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white shrink-0 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
              <Suspense fallback={<PageLoader />}>
                <Routes>
                  {/* Public Showcase Routes */}
                  <Route path="/" element={<HomePage />} />
                  <Route path="/fonctionnalites" element={<FeaturesPage />} />
                  <Route path="/tarifs" element={<PricingPage />} />
                  <Route path="/demonstration" element={<DemoPage />} />
                  <Route path="/a-propos" element={<AboutPage />} />
                  <Route path="/contact" element={<ContactPage />} />
                  <Route path="/faq" element={<FaqPage />} />
                  <Route
                    path="/mentions-legales"
                    element={<LegalPage doc="mentions" />}
                  />
                  <Route
                    path="/confidentialite"
                    element={<LegalPage doc="confidentialite" />}
                  />
                  <Route path="/cgu" element={<LegalPage doc="cgu" />} />
                  <Route path="/cgv" element={<LegalPage doc="cgv" />} />
                  <Route
                    path="/cookies"
                    element={<LegalPage doc="cookies" />}
                  />

                  {/* Auth Routes */}
                  <Route path="/connexion" element={<LoginPage />} />
                  <Route path="/inscription" element={<RegisterPage />} />
                  <Route
                    path="/mot-de-passe-oublie"
                    element={<ForgotPasswordPage />}
                  />
                  <Route
                    path="/reinitialiser-mot-de-passe"
                    element={<ResetPasswordPage />}
                  />
                  <Route path="/verifier-email" element={<VerifyEmailPage />} />
                  <Route
                    path="/activer-compte"
                    element={<ActivateStaffPage />}
                  />
                  <Route
                    path="/activer-proprietaire"
                    element={<ActivateOwnerPage />}
                  />
                  <Route
                    path="/activation-proprietaire"
                    element={<ActivateOwnerPage />}
                  />
                  <Route
                    path="/activer-premier-super-admin"
                    element={<ActivateFirstSuperAdminPage />}
                  />
                  <Route
                    path="/activation-super-admin"
                    element={<ActivateFirstSuperAdminPage />}
                  />
                  <Route
                    path="/activer-super-admin"
                    element={<ActivateFirstSuperAdminPage />}
                  />

                  {/* Guest Mobile-First QR & Storefront Routes */}
                  <Route path="/q/:token" element={<QrMenuPage />} />
                  <Route
                    path="/q/:token/suivi"
                    element={<QrOrderTrackingPage />}
                  />
                  <Route
                    path="/q/:token/suivi/:orderId"
                    element={<QrOrderTrackingPage />}
                  />
                  <Route path="/commander" element={<ClickCollectHubPage />} />
                  <Route
                    path="/click-et-collect"
                    element={<ClickCollectHubPage />}
                  />
                  <Route path="/click-collect" element={<ClickCollectHubPage />} />
                  <Route path="/c/:slug" element={<StorefrontPage />} />
                  <Route
                    path="/c/:slug/suivi/:orderId"
                    element={<StorefrontTrackingPage />}
                  />
                  <Route path="/avis/:slug" element={<PublicReviewsPage />} />
                  <Route path="/hotel/:slug" element={<PublicHotelBookingPage />} />
                  <Route
                    path="/hotel/:slug/room/:roomNumber"
                    element={<PublicHotelRoomPage />}
                  />

                  {/* Restaurant SaaS Space */}
                  <Route
                    path="/app"
                    element={
                      <ProtectedRoute>
                        <AppIndexRoute />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/pos"
                    element={
                      <ProtectedRoute permission="pos:use" feature="pos">
                        <PosPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/orders"
                    element={
                      <ProtectedRoute permission="orders:read" feature="orders">
                        <OrdersPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/floor"
                    element={
                      <ProtectedRoute
                        permission="floor:read"
                        anyFeatures={['tables_floor', 'qr_menu']}
                      >
                        <FloorTablesPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/kitchen"
                    element={
                      <ProtectedRoute permission="kitchen:read" feature="kds">
                        <KitchenKdsPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/mobile"
                    element={
                      <ProtectedRoute>
                        <MobileAppHubPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/mobile/waiter"
                    element={
                      <ProtectedRoute permission="pos:use" feature="pos">
                        <WaiterMobilePage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/mobile/kitchen"
                    element={
                      <ProtectedRoute permission="kitchen:read" feature="kds">
                        <KitchenTabletPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/menu"
                    element={
                      <ProtectedRoute permission="menu:read">
                        <MenuCatalogPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/stocks"
                    element={
                      <ProtectedRoute
                        permission="stocks:read"
                        feature="stocks_recipes"
                      >
                        <StocksPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/staff"
                    element={
                      <ProtectedRoute permission="staff:read">
                        <StaffPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/customers"
                    element={
                      <ProtectedRoute
                        anyPermissions={['customers:read', 'reservations:read']}
                        anyFeatures={['customers_loyalty', 'reservations']}
                      >
                        <CustomersPage defaultTab="customers" />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/reviews"
                    element={
                      <ProtectedRoute
                        permission="customers:read"
                        feature="customers_loyalty"
                      >
                        <CustomersPage defaultTab="reviews" />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/reservations"
                    element={
                      <ProtectedRoute
                        permission="reservations:read"
                        feature="reservations"
                      >
                        <CustomersPage defaultTab="reservations" />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/qr"
                    element={
                      <ProtectedRoute permission="qr:read" feature="qr_menu">
                        <Navigate to="/app/floor?tab=qr" replace />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/gestion"
                    element={
                      <ProtectedRoute
                        permission="finance:read"
                        feature="finance_accounting"
                      >
                        <ManagementWorkspacePage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/gestion/:section"
                    element={
                      <ProtectedRoute
                        permission="finance:read"
                        feature="finance_accounting"
                      >
                        <ManagementWorkspacePage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/finance"
                    element={
                      <ProtectedRoute
                        permission="finance:read"
                        feature="finance_accounting"
                      >
                        <FinanceReportsPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/subscription"
                    element={
                      <ProtectedRoute permission="settings:read">
                        <SettingsPage defaultTab="subscription" />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/diagnostic"
                    element={
                      <ProtectedRoute permission="settings:read">
                        <SettingsPage defaultTab="diagnostic" />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/settings"
                    element={
                      <ProtectedRoute permission="settings:read">
                        <SettingsPage defaultTab="general" />
                      </ProtectedRoute>
                    }
                  />

                  {/* Hotel PMS Space */}
                  <Route
                    path="/app/hotel"
                    element={
                      <ProtectedRoute permission="hotel:read" feature="hotel_pms">
                        <HotelOverviewPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/hotel/stays"
                    element={
                      <ProtectedRoute permission="hotel:read" feature="hotel_pms">
                        <HotelStaysPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/hotel/cashier"
                    element={
                      <ProtectedRoute permission="hotel:read" feature="hotel_pms">
                        <HotelCashierPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/hotel/calendar"
                    element={
                      <ProtectedRoute permission="hotel:read" feature="hotel_pms">
                        <HotelCalendarPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/hotel/guests"
                    element={
                      <ProtectedRoute permission="hotel:read" feature="hotel_pms">
                        <HotelGuestsPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/hotel/rooms"
                    element={
                      <ProtectedRoute permission="hotel:read" feature="hotel_pms">
                        <HotelRoomsPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/hotel/housekeeping"
                    element={
                      <ProtectedRoute permission="hotel:read" feature="hotel_pms">
                        <HotelHousekeepingPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/hotel/direction"
                    element={
                      <ProtectedRoute permission="finance:read" feature="hotel_pms">
                        <ComplexDirectionPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/hotel/finance"
                    element={
                      <ProtectedRoute permission="finance:read" feature="hotel_pms">
                        <HotelFinancePage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/hotel/staff"
                    element={
                      <ProtectedRoute permission="staff:read" feature="hotel_pms">
                        <HotelStaffPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/app/hotel/settings"
                    element={
                      <ProtectedRoute permission="settings:read" feature="hotel_pms">
                        <HotelSettingsPage />
                      </ProtectedRoute>
                    }
                  />

                  {/* Super-admin Portal */}
                  <Route
                    path="/superadmin"
                    element={
                      <ProtectedRoute requireSuperAdmin>
                        <SuperAdminDashboardPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/superadmin/restaurants"
                    element={
                      <ProtectedRoute requireSuperAdmin>
                        <RestaurantsAdminPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/superadmin/subscriptions"
                    element={
                      <ProtectedRoute requireSuperAdmin>
                        <PlansSubscriptionsPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/superadmin/billing"
                    element={
                      <ProtectedRoute requireSuperAdmin>
                        <PlatformBillingPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/superadmin/users"
                    element={
                      <ProtectedRoute requireSuperAdmin>
                        <PlatformUsersPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/superadmin/support"
                    element={
                      <ProtectedRoute requireSuperAdmin>
                        <SupportAdminPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/superadmin/audit"
                    element={
                      <ProtectedRoute requireSuperAdmin>
                        <AuditLogPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/superadmin/observability"
                    element={
                      <ProtectedRoute requireSuperAdmin>
                        <ObservabilityPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/superadmin/diagnostic"
                    element={
                      <ProtectedRoute requireSuperAdmin>
                        <PlatformDiagnosticPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/superadmin/settings"
                    element={
                      <ProtectedRoute requireSuperAdmin>
                        <PlatformSettingsPage />
                      </ProtectedRoute>
                    }
                  />

                  <Route path="*" element={<NotFoundPage />} />
                </Routes>
              </Suspense>
              <MobileInstallFloatingTrigger
                deferredPrompt={deferredPrompt}
                isInstalled={isInstalled}
                onTriggerInstall={handleTriggerInstall}
              />
              <OfflineIndicator />
            </RouteErrorBoundary>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
