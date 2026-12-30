import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Receipt,
  AlertTriangle,
  X,
} from 'lucide-react';
import { RestaurantLayout } from '../RestaurantLayout';
import { useAuth } from '../../app/providers/AuthProvider';
import { apiFetch } from '../../services/api';
import { useToast } from '../../components/Toast';
import { LoadErrorBanner } from '../../components/LoadErrorBanner';
import { SaasOrganizationPanel } from './SaasOrganizationPanel';
import { sanitizeExternalHref } from '../../utils/safeUrl';
import {
  formatDateFr,
  formatDateTimeFr,
  formatFcfa,
} from '../../utils/format';
import {
  PLAN_FEATURE_CATALOG,
  normalizePlanFeatureFlags,
  type PlanFeatureFlags,
} from '../../shared/planFeatures';
import type { PaymentMethod, Plan, PlatformInvoice } from '../../types';

interface SubscriptionPortalPayload {
  currentSubscription: {
    id: string;
    planId: string;
    billingCycle: 'MONTHLY' | 'YEARLY';
    status: string;
    trialEndsAt: string | null;
    currentPeriodStart: string;
    currentPeriodEnd: string;
    autoRenew: boolean;
    preferredPaymentMethod: Exclude<PaymentMethod, 'CASH'>;
    planName: string;
    planCode: string;
    priceMonthlyXof: number;
    priceYearlyXof: number;
    maxTables: number;
    maxStaff: number;
    maxMenuItems: number;
    featureFlags?: PlanFeatureFlags;
  } | null;
  canChangePlan?: boolean;
  usage: {
    tablesCount: number;
    staffCount: number;
    menuItemsCount: number;
  };
  plans: Plan[];
  invoices: Array<
    PlatformInvoice & {
      paymentToken?: string;
      checkoutUrl?: string;
      billingCycle?: string;
      isRenewal?: boolean;
    }
  >;
  paymentGatewayStatus: {
    configured: boolean;
    mode: 'TEST' | 'LIVE';
    provider?: string;
  };
  organization?: Record<string, unknown> | null;
  establishments?: Array<{ id: string; name: string; city?: string; status: string }>;
  effectiveSubscription?: Record<string, unknown>;
  quotaChecks?: Record<string, unknown>;
  notifications?: Array<Record<string, unknown>>;
  transactions?: Array<Record<string, unknown>>;
  providers?: Array<Record<string, unknown>>;
}

interface CheckoutApiResult {
  status: 'PAID' | 'PENDING_PAYMENT' | 'CANCELLED';
  providerMode: 'GATEWAY_API' | 'SANDBOX_SIMULATION';
  provider?: string;
  invoiceId: string;
  invoiceNumber: string;
  paymentToken: string;
  checkoutUrl: string | null;
  planName: string;
  billingCycle: 'MONTHLY' | 'YEARLY';
  amountXof: number;
}

const PAYMENT_CHANNEL_IDS: Array<Exclude<PaymentMethod, 'CASH'>> = [
  'WAVE',
  'ORANGE_MONEY',
  'MTN_MOMO',
  'CARD',
];

export function SubscriptionPage({ embedded = false }: { embedded?: boolean }) {
  const { t } = useTranslation();
  const { can } = useAuth();
  const canWriteSubscription = can('settings:write');
  const { notify } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [portal, setPortal] = useState<SubscriptionPortalPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [billingCycle, setBillingCycle] = useState<'MONTHLY' | 'YEARLY'>('MONTHLY');
  const [paymentMethod, setPaymentMethod] =
    useState<Exclude<PaymentMethod, 'CASH'>>('WAVE');
  const [submittingCheckout, setSubmittingCheckout] = useState(false);
  const [renewingNow, setRenewingNow] = useState(false);
  const [togglingAutoRenew, setTogglingAutoRenew] = useState(false);
  const [verifyingInvoiceId, setVerifyingInvoiceId] = useState<string | null>(null);
  const [reconcilingInvoiceId, setReconcilingInvoiceId] = useState<string | null>(null);
  const [pendingGateway, setPendingGateway] = useState<CheckoutApiResult | null>(
    null,
  );

  const loadPortal = useCallback(() => {
    setLoading(true);
    setLoadError(null);
    apiFetch<SubscriptionPortalPayload>('/api/restaurant/subscription')
      .then((res) => {
        setPortal(res);
        if (res.currentSubscription) {
          setBillingCycle(res.currentSubscription.billingCycle || 'MONTHLY');
          setPaymentMethod(
            res.currentSubscription.preferredPaymentMethod || 'WAVE',
          );
          setSelectedPlanId(res.currentSubscription.planId);
        } else if (res.plans[0]) {
          setSelectedPlanId((prev) => prev || res.plans[0].id);
        }
      })
      .catch((err) => {
        setLoadError(
          err instanceof Error
            ? err.message
            : t('subscriptionPage.errLoad'),
        );
      })
      .finally(() => setLoading(false));
  }, [t]);

  useEffect(() => {
    loadPortal();
  }, [loadPortal]);

  // Verify payment gateway return callback automatically if query param is present
  useEffect(() => {
    const gatewayStatus = searchParams.get('payment_status');
    const invoiceParam = searchParams.get('invoice');
    if (gatewayStatus === 'return' && invoiceParam) {
      setVerifyingInvoiceId(invoiceParam);
      apiFetch<{ status: string; invoiceNumber?: string; message?: string }>(
        '/api/restaurant/subscription/verify',
        {
          method: 'POST',
          body: JSON.stringify({ invoiceId: invoiceParam }),
        },
      )
        .then((res) => {
          if (res.status === 'PAID') {
            notify(
              t('subscriptionPage.toastVerifyPaid', { invoice: res.invoiceNumber || '' }),
              'success',
            );
            setPendingGateway(null);
            loadPortal();
          } else {
            notify(res.message || t('subscriptionPage.toastVerifyPending'), 'info');
          }
        })
        .catch((err) => {
          notify(
            err instanceof Error
              ? err.message
              : t('subscriptionPage.errVerifyAuto'),
            'error',
          );
        })
        .finally(() => {
          setVerifyingInvoiceId(null);
          setSearchParams({}, { replace: true });
        });
    } else if (gatewayStatus === 'cancel') {
      notify(t('subscriptionPage.toastCancelGateway'), 'info');
      setSearchParams({}, { replace: true });
    }
  }, [loadPortal, notify, searchParams, setSearchParams, t]);

  const handleToggleAutoRenew = async () => {
    if (!portal?.currentSubscription) return;
    const nextVal = !portal.currentSubscription.autoRenew;
    setTogglingAutoRenew(true);
    try {
      await apiFetch('/api/restaurant/subscription/auto-renew', {
        method: 'PATCH',
        body: JSON.stringify({
          autoRenew: nextVal,
          preferredPaymentMethod: paymentMethod,
        }),
      });
      notify(
        nextVal
          ? t('subscriptionPage.toastAutoRenewOn')
          : t('subscriptionPage.toastAutoRenewOff'),
        'success',
      );
      loadPortal();
    } catch (err) {
      notify(
        err instanceof Error ? err.message : t('subscriptionPage.errAutoRenew'),
        'error',
      );
    } finally {
      setTogglingAutoRenew(false);
    }
  };

  const handleCheckout = async () => {
    const planIdToRenew = portal?.currentSubscription?.planId || selectedPlanId;
    if (!planIdToRenew) return;
    setSubmittingCheckout(true);
    try {
      const res = await apiFetch<CheckoutApiResult>(
        '/api/restaurant/subscription/checkout',
        {
          method: 'POST',
          body: JSON.stringify({
            planId: planIdToRenew,
            billingCycle,
            paymentMethod,
            autoRenew: portal?.currentSubscription?.autoRenew ?? true,
          }),
        },
      );
      if (res.status === 'PENDING_PAYMENT' && res.checkoutUrl) {
        setPendingGateway(res);
        notify(
          t('subscriptionPage.toastCheckoutPending', { invoice: res.invoiceNumber }),
          'info',
        );
      } else {
        setPendingGateway(null);
        notify(
          t('subscriptionPage.toastCheckoutPaid', {
            plan: res.planName,
            invoice: res.invoiceNumber,
            amount: formatFcfa(res.amountXof),
          }),
          'success',
        );
      }
      loadPortal();
    } catch (err) {
      notify(
        err instanceof Error ? err.message : t('subscriptionPage.errCheckout'),
        'error',
      );
    } finally {
      setSubmittingCheckout(false);
    }
  };

  const handleRenewNow = async () => {
    setRenewingNow(true);
    try {
      const res = await apiFetch<CheckoutApiResult>(
        '/api/restaurant/subscription/renew-now',
        {
          method: 'POST',
          body: JSON.stringify({ paymentMethod }),
        },
      );
      if (res.status === 'PENDING_PAYMENT' && res.checkoutUrl) {
        setPendingGateway(res);
        notify(
          t('subscriptionPage.toastRenewPending', { invoice: res.invoiceNumber }),
          'info',
        );
      } else {
        notify(
          t('subscriptionPage.toastRenewPaid', { invoice: res.invoiceNumber }),
          'success',
        );
      }
      loadPortal();
    } catch (err) {
      notify(
        err instanceof Error ? err.message : t('subscriptionPage.errRenew'),
        'error',
      );
    } finally {
      setRenewingNow(false);
    }
  };

  const handleVerifyInvoice = async (invoiceId: string) => {
    setVerifyingInvoiceId(invoiceId);
    try {
      const res = await apiFetch<{
        status: string;
        invoiceNumber?: string;
        message?: string;
      }>('/api/restaurant/subscription/verify', {
        method: 'POST',
        body: JSON.stringify({ invoiceId }),
      });
      if (res.status === 'PAID') {
        notify(
          t('subscriptionPage.toastVerified', { invoice: res.invoiceNumber || '' }),
          'success',
        );
        setPendingGateway(null);
        loadPortal();
      } else {
        notify(
          res.message || t('subscriptionPage.toastStillPending'),
          'info',
        );
      }
    } catch (err) {
      notify(
        err instanceof Error ? err.message : t('subscriptionPage.errVerify'),
        'error',
      );
    } finally {
      setVerifyingInvoiceId(null);
    }
  };

  const handleReconcileInvoice = async (invoiceId: string) => {
    setReconcilingInvoiceId(invoiceId);
    try {
      const res = await apiFetch<{
        status?: string;
        invoiceStatus?: string;
        invoiceNumber?: string;
        message?: string;
      }>(`/api/restaurant/subscription/invoices/${invoiceId}/reconcile`, {
        method: 'POST',
      });
      const resolvedStatus = res.status || res.invoiceStatus || '';
      if (resolvedStatus === 'PAID') {
        notify(
          t('subscriptionPage.toastReconciled', { invoice: res.invoiceNumber || '' }),
          'success',
        );
        setPendingGateway(null);
      } else {
        notify(
          res.message || t('subscriptionPage.toastReconcilePending'),
          'info',
        );
      }
      loadPortal();
    } catch (err) {
      notify(
        err instanceof Error ? err.message : t('subscriptionPage.errReconcile'),
        'error',
      );
    } finally {
      setReconcilingInvoiceId(null);
    }
  };

  const currentSub = portal?.currentSubscription || null;
  const activePlanId = currentSub?.planId || selectedPlanId;
  const selectedPlan =
    portal?.plans.find((p) => p.id === activePlanId) || null;
  const currentPlanFlags = currentSub
    ? normalizePlanFeatureFlags(
        currentSub.featureFlags ?? selectedPlan?.featureFlags,
        currentSub.planCode,
      )
    : null;
  const selectedAmountXof = selectedPlan
    ? billingCycle === 'YEARLY'
      ? selectedPlan.priceYearlyXof
      : selectedPlan.priceMonthlyXof
    : 0;

  const daysRemaining = currentSub
    ? Math.max(
        0,
        Math.ceil(
          (new Date(currentSub.currentPeriodEnd).getTime() - Date.now()) /
            86_400_000,
        ),
      )
    : 0;

  const content = (
    <>
      {loadError && !portal ? (
        <LoadErrorBanner message={loadError} onRetry={loadPortal} />
      ) : loading && !portal ? (
        <div className="p-8 rounded-2xl bg-[var(--rm-surface)] border border-[var(--rm-border)] text-sm text-[var(--rm-ink-muted)]">
          {t('subscriptionPage.loading')}
        </div>
      ) : portal ? (
        <div className="space-y-6">
          {loadError && <LoadErrorBanner message={loadError} onRetry={loadPortal} />}
          {/* Active Subscription Overview + Usage Quotas */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-[#1D2623] text-white rounded-2xl p-6 space-y-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#1F6F5C] dark:text-[#56C0A6]">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{t('subscriptionPage.badgeTitle')}</span>
                  </div>
                  <h2 className="mt-1.5 text-2xl font-extrabold">
                    {t('subscriptionPage.planTitle', {
                      name: currentSub?.planName || t('subscriptionPage.defaultPlanName'),
                    })}
                  </h2>
                  <p className="text-xs text-slate-300 mt-1">
                    {t('subscriptionPage.billingCyclePrefix', {
                      cycle:
                        currentSub?.billingCycle === 'YEARLY'
                          ? t('subscriptionPage.cycleYearlyAdj')
                          : t('subscriptionPage.cycleMonthlyAdj'),
                    })}
                    <span className="font-semibold text-white">
                      {currentSub
                        ? formatDateFr(currentSub.currentPeriodEnd)
                        : '—'}
                    </span>
                  </p>
                </div>

                <div className="text-right">
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                      currentSub?.status === 'ACTIVE'
                        ? 'bg-[#2E8A73]/20 text-[#5EEAD4]'
                        : currentSub?.status === 'TRIAL'
                          ? 'bg-[#1F6F5C]/20 text-[#FFB07A]'
                          : 'bg-rose-500/20 text-rose-200'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>
                      {currentSub?.status === 'ACTIVE'
                        ? t('subscriptionPage.statusActive')
                        : currentSub?.status === 'TRIAL'
                          ? t('subscriptionPage.statusTrial')
                          : t('subscriptionPage.statusRenewalNeeded')}
                    </span>
                  </span>
                  <p className="mt-2 text-xs text-slate-300 tabular-nums">
                    {t(
                      daysRemaining > 1
                        ? 'subscriptionPage.daysRemainingOther'
                        : 'subscriptionPage.daysRemainingOne',
                      { count: daysRemaining },
                    )}
                  </p>
                </div>
              </div>

              {/* Auto-renewal & quick renew bar */}
              <div className="p-4 rounded-xl bg-white/5 border border-white/10 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <p className="text-xs font-bold text-white flex items-center gap-2">
                    <RefreshCw className="w-3.5 h-3.5 text-[#1F6F5C] dark:text-[#56C0A6]" />
                    <span>{t('subscriptionPage.autoRenewTitle')}</span>
                  </p>
                  <p className="text-[11px] text-slate-300">
                    {t('subscriptionPage.savedMethod')}{' '}
                    <span className="font-semibold text-white">
                      {currentSub?.preferredPaymentMethod || paymentMethod}
                    </span>{' '}
                    ·{' '}
                    {currentSub?.autoRenew
                      ? t('subscriptionPage.autoRenewActiveDesc')
                      : t('subscriptionPage.autoRenewManualDesc')}
                  </p>
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    data-testid="toggle-autorenew-btn"
                    disabled={!canWriteSubscription || togglingAutoRenew || !currentSub}
                    onClick={() => void handleToggleAutoRenew()}
                    className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                      currentSub?.autoRenew
                        ? 'bg-[#2E8A73] text-[#0F172A] hover:bg-[#2DD4BF]'
                        : 'bg-white/15 text-white hover:bg-white/25'
                    }`}
                  >
                    {currentSub?.autoRenew ? t('subscriptionPage.autoRenewOn') : t('subscriptionPage.autoRenewOff')}
                  </button>

                  <button
                    type="button"
                    data-testid="renew-now-btn"
                    disabled={!canWriteSubscription || renewingNow || !currentSub}
                    onClick={() => void handleRenewNow()}
                    className="px-3.5 py-2 rounded-lg bg-[#1F6F5C] hover:bg-[#185849] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {renewingNow ? t('subscriptionPage.processing') : t('subscriptionPage.renewNow')}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300 pt-1">
                <span className="inline-flex items-center gap-1.5">
                  <CalendarClock className="w-3.5 h-3.5 text-[#1F6F5C] dark:text-[#56C0A6]" />
                  <span>
                    {t('subscriptionPage.gatewayLabel')}{' '}
                    {portal.paymentGatewayStatus.configured
                      ? t('subscriptionPage.gatewayConnected', {
                          provider: portal.paymentGatewayStatus.provider || 'UNIVERSAL_API',
                          mode: portal.paymentGatewayStatus.mode,
                        })
                      : t('subscriptionPage.gatewaySandbox')}
                  </span>
                </span>
                <span className="tabular-nums font-semibold text-white">
                  {t('subscriptionPage.currentPrice')}{' '}
                  {currentSub
                    ? formatFcfa(
                        currentSub.billingCycle === 'YEARLY'
                          ? currentSub.priceYearlyXof
                          : currentSub.priceMonthlyXof,
                      )
                    : '—'}
                </span>
              </div>
            </div>

            {/* Quota meters */}
            <div className="lg:col-span-5 bg-[var(--rm-surface)] rounded-2xl border border-[var(--rm-border)] p-6 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-[var(--rm-ink)]">
                  {t('subscriptionPage.quotasTitle')}
                </h3>
                <p className="text-xs text-[var(--rm-ink-muted)]">
                  {t('subscriptionPage.quotasSubtitle')}
                </p>
              </div>

              {(
                [
                  {
                    label: t('subscriptionPage.quotaTables'),
                    used: portal.usage.tablesCount,
                    max: currentSub?.maxTables || 15,
                  },
                  {
                    label: t('subscriptionPage.quotaStaff'),
                    used: portal.usage.staffCount,
                    max: currentSub?.maxStaff || 6,
                  },
                  {
                    label: t('subscriptionPage.quotaMenuItems'),
                    used: portal.usage.menuItemsCount,
                    max: currentSub?.maxMenuItems || 80,
                  },
                ] as const
              ).map((q) => {
                const pct = Math.min(100, Math.round((q.used / Math.max(1, q.max)) * 100));
                const high = pct >= 85;
                return (
                  <div key={q.label} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[var(--rm-ink)]">
                        {q.label}
                      </span>
                      <span className="tabular-nums font-bold text-[var(--rm-ink-muted)]">
                        {q.used} / {q.max}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[var(--rm-surface-muted)] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          high ? 'bg-[#1F6F5C]' : 'bg-[#2E8A73]'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Pending gateway external checkout banner */}
          {(() => {
            const safePendingCheckoutUrl = sanitizeExternalHref(
              pendingGateway?.checkoutUrl,
            );
            if (!pendingGateway || !safePendingCheckoutUrl) return null;
            return (
              <div className="p-5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-sm font-bold text-amber-900 dark:text-amber-200 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4" />
                    <span>
                      {t('subscriptionPage.pendingBannerTitle', {
                        invoice: pendingGateway.invoiceNumber,
                        amount: formatFcfa(pendingGateway.amountXof),
                      })}
                    </span>
                  </p>
                  <p className="text-xs text-amber-800 dark:text-amber-300">
                    {t('subscriptionPage.pendingBannerDesc')}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={safePendingCheckoutUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1F6F5C] hover:bg-[#185849] text-white text-xs font-bold"
                  >
                    <span>{t('subscriptionPage.completePayment')}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  <button
                    type="button"
                    disabled={
                      !canWriteSubscription ||
                      verifyingInvoiceId === pendingGateway.invoiceId
                    }
                    onClick={() => void handleVerifyInvoice(pendingGateway.invoiceId)}
                    className="px-4 py-2 rounded-lg bg-[#1D2623] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {verifyingInvoiceId === pendingGateway.invoiceId
                      ? t('subscriptionPage.verifying')
                      : t('subscriptionPage.verifyPayment')}
                  </button>
                </div>
              </div>
            );
          })()}

          {/* Included vs excluded features on current subscription */}
          {currentPlanFlags && (
            <div
              data-testid="current-plan-features-card"
              className="bg-[var(--rm-surface)] rounded-2xl border border-[var(--rm-border)] p-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-[var(--rm-ink)]">
                    {t('subscriptionPage.featuresTitle', { name: currentSub?.planName || '' })}
                  </h3>
                  <p className="text-xs text-[var(--rm-ink-muted)]">
                    {t('subscriptionPage.featuresSubtitle')}
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                    currentPlanFlags.multi_site
                      ? 'bg-[#2E8A73]/15 text-[#2E8A73] dark:text-[#56C0A6]'
                      : 'bg-slate-100 dark:bg-white/10 text-[var(--rm-ink-muted)]'
                  }`}
                >
                  <Building2 className="w-3.5 h-3.5" />
                  <span>
                    {currentPlanFlags.multi_site
                      ? t('subscriptionPage.multiSiteOn')
                      : t('subscriptionPage.multiSiteOff')}
                  </span>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                {PLAN_FEATURE_CATALOG.map((feat) => {
                  const enabled = Boolean(currentPlanFlags[feat.key]);
                  return (
                    <div
                      key={feat.key}
                      className={`flex items-start gap-2.5 rounded-xl border p-3 ${
                        enabled
                          ? 'border-[#2E8A73]/40 bg-[#2E8A73]/5 text-[var(--rm-ink)]'
                          : 'border-[var(--rm-border)] bg-[var(--rm-surface-muted)]/40 text-[var(--rm-ink-muted)] opacity-75'
                      }`}
                    >
                      {enabled ? (
                        <Check className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6] shrink-0 mt-0.5" />
                      ) : (
                        <X className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <p className="font-semibold leading-tight">{feat.label}</p>
                        <p className="text-[11px] opacity-80 mt-0.5 leading-snug">
                          {enabled ? t('subscriptionPage.included') : t('subscriptionPage.notIncluded')}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Read-only plan comparison + renewal of current plan */}
          <div className="bg-[var(--rm-surface)] rounded-2xl border border-[var(--rm-border)] p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-[var(--rm-ink)] flex items-center gap-2">
                  <Lock className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6]" />
                  <span>{t('subscriptionPage.plansTitle')}</span>
                </h3>
                <p className="text-xs text-[var(--rm-ink-muted)]">
                  {t('subscriptionPage.plansSubtitle')}
                </p>
              </div>

              <div className="inline-flex rounded-xl border border-[var(--rm-border)] p-1 bg-[var(--rm-surface-muted)]">
                <button
                  type="button"
                  onClick={() => setBillingCycle('MONTHLY')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                    billingCycle === 'MONTHLY'
                      ? 'bg-[#1D2623] dark:bg-[#1F6F5C] text-white'
                      : 'text-[var(--rm-ink-muted)]'
                  }`}
                >
                  {t('subscriptionPage.monthly')}
                </button>
                <button
                  type="button"
                  onClick={() => setBillingCycle('YEARLY')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                    billingCycle === 'YEARLY'
                      ? 'bg-[#1D2623] dark:bg-[#1F6F5C] text-white'
                      : 'text-[var(--rm-ink-muted)]'
                  }`}
                >
                  {t('subscriptionPage.yearlyDiscount')}
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-amber-300/70 dark:border-amber-700/50 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
              <Lock className="w-4 h-4 shrink-0 mt-0.5 text-[#1F6F5C] dark:text-[#56C0A6]" />
              <span>
                {t('subscriptionPage.upgradeNoticePrefix')}
                <strong>{t('subscriptionPage.upgradeNoticeBold')}</strong>
                {t('subscriptionPage.upgradeNoticeSuffix')}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {portal.plans.map((plan) => {
                const isCurrent = currentSub?.planId === plan.id;
                const planFlags = normalizePlanFeatureFlags(
                  plan.featureFlags,
                  plan.code,
                );
                const price =
                  billingCycle === 'YEARLY'
                    ? plan.priceYearlyXof
                    : plan.priceMonthlyXof;
                const monthlyEquivalent =
                  billingCycle === 'YEARLY'
                    ? Math.round(plan.priceYearlyXof / 12)
                    : plan.priceMonthlyXof;

                return (
                  <div
                    key={plan.id}
                    data-testid={`plan-card-${plan.code}`}
                    className={`rounded-2xl border p-5 text-left flex flex-col justify-between gap-4 ${
                      isCurrent
                        ? 'border-[#2E8A73] ring-2 ring-[#2E8A73]/25 bg-[#2E8A73]/5'
                        : 'border-[var(--rm-border)] bg-[var(--rm-surface-muted)]/20 opacity-85'
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-extrabold text-[var(--rm-ink)]">
                          {plan.name}
                        </span>
                        {isCurrent ? (
                          <span className="px-2 py-0.5 rounded-full bg-[#2E8A73]/15 text-[#2E8A73] dark:text-[#56C0A6] text-[10px] font-bold">
                            {t('subscriptionPage.currentPlanBadge')}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-200/70 dark:bg-white/10 text-[var(--rm-ink-muted)] text-[10px] font-bold">
                            <Lock className="w-2.5 h-2.5" />
                            <span>{t('subscriptionPage.onRequestBadge')}</span>
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-[var(--rm-ink-muted)]">
                        {plan.tagline}
                      </p>

                      <div>
                        <p className="text-2xl font-extrabold text-[var(--rm-ink)] tabular-nums">
                          {formatFcfa(price)}
                          <span className="text-xs font-medium text-[var(--rm-ink-muted)]">
                            /{billingCycle === 'YEARLY' ? t('subscriptionPage.perYear') : t('subscriptionPage.perMonth')}
                          </span>
                        </p>
                        {billingCycle === 'YEARLY' && (
                          <p className="text-[11px] text-[#2E8A73] dark:text-[#56C0A6] font-semibold tabular-nums">
                            {t('subscriptionPage.monthlyEquivalent', { amount: formatFcfa(monthlyEquivalent) })}
                          </p>
                        )}
                      </div>

                      <ul className="space-y-1.5 pt-2 border-t border-[var(--rm-border-subtle)] text-xs text-[var(--rm-ink)]">
                        {PLAN_FEATURE_CATALOG.filter(
                          (feat) => planFlags[feat.key],
                        )
                          .slice(0, 6)
                          .map((feat) => (
                            <li key={feat.key} className="flex items-start gap-2">
                              <Check className="w-3.5 h-3.5 text-[#2E8A73] dark:text-[#56C0A6] shrink-0 mt-0.5" />
                              <span>{feat.label}</span>
                            </li>
                          ))}
                      </ul>
                    </div>

                    <div className="pt-2 flex items-center justify-between text-xs font-bold">
                      <span className="text-[var(--rm-ink-muted)]">
                        {t('subscriptionPage.planLimits', { tables: plan.maxTables, staff: plan.maxStaff })}
                      </span>
                      {isCurrent ? (
                        <span className="text-[#2E8A73] dark:text-[#56C0A6] inline-flex items-center gap-1">
                          <CheckCircle2 className="w-4 h-4" />
                          <span>{t('subscriptionPage.statusActive')}</span>
                        </span>
                      ) : (
                        <span className="text-[var(--rm-ink-muted)] inline-flex items-center gap-1">
                          <Building2 className="w-3.5 h-3.5" />
                          <span>{planFlags.multi_site ? t('subscriptionPage.multiSite') : t('subscriptionPage.monoSite')}</span>
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Payment Channel Selector & Renewal Action for Current Plan */}
            <div className="pt-4 border-t border-[var(--rm-border-subtle)] grid grid-cols-1 lg:grid-cols-12 gap-5 items-end">
              <div className="lg:col-span-8 space-y-2">
                <label className="block text-xs font-bold text-[var(--rm-ink)]">
                  {t('subscriptionPage.paymentChannelLabel')}
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {PAYMENT_CHANNEL_IDS.map((chId) => (
                    <button
                      key={chId}
                      type="button"
                      onClick={() => setPaymentMethod(chId)}
                      className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                        paymentMethod === chId
                          ? 'border-[#1D2623] dark:border-[#3BA38A] bg-[#1D2623] dark:bg-[#1F6F5C] text-white'
                          : 'border-[var(--rm-border)] text-[var(--rm-ink)] hover:border-[#1F6F5C]/50'
                      }`}
                    >
                      <p className="text-xs font-bold">{t(`subscriptionPage.channels.${chId}.label`)}</p>
                      <p
                        className={`text-[10px] mt-0.5 ${
                          paymentMethod === chId
                            ? 'text-white/80'
                            : 'text-[var(--rm-ink-muted)]'
                        }`}
                      >
                        {t(`subscriptionPage.channels.${chId}.sublabel`)}
                      </p>
                    </button>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-4 flex flex-col gap-2">
                <button
                  type="button"
                  data-testid="subscription-payment-checkout-btn"
                  disabled={!canWriteSubscription || submittingCheckout || !activePlanId}
                  onClick={() => void handleCheckout()}
                  className="w-full py-3 px-4 rounded-xl bg-[#1F6F5C] hover:bg-[#185849] text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <CreditCard className="w-4 h-4" />
                  <span>
                    {submittingCheckout
                      ? t('subscriptionPage.initializingPayment')
                      : t('subscriptionPage.renewAction', {
                          plan: selectedPlan?.name || '',
                          amount: formatFcfa(selectedAmountXof),
                        })}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* SaaS Invoices History */}
          <div className="bg-[var(--rm-surface)] rounded-2xl border border-[var(--rm-border)] p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-bold text-[var(--rm-ink)] flex items-center gap-2">
                <Receipt className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6]" />
                <span>{t('subscriptionPage.invoicesTitle')}</span>
              </h3>
              <span className="text-xs text-[var(--rm-ink-muted)] tabular-nums">
                {t('subscriptionPage.invoicesCount', { count: portal.invoices.length })}
              </span>
            </div>

            {portal.invoices.length === 0 ? (
              <p className="text-xs text-[var(--rm-ink-muted)]">
                {t('subscriptionPage.noInvoices')}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--rm-border)] text-[var(--rm-ink-muted)]">
                      <th className="py-2.5 pr-3 font-semibold">{t('subscriptionPage.colInvoiceNum')}</th>
                      <th className="py-2.5 pr-3 font-semibold">{t('subscriptionPage.colDate')}</th>
                      <th className="py-2.5 pr-3 font-semibold">{t('subscriptionPage.colType')}</th>
                      <th className="py-2.5 pr-3 font-semibold">{t('subscriptionPage.colChannel')}</th>
                      <th className="py-2.5 pr-3 font-semibold">{t('subscriptionPage.colAmount')}</th>
                      <th className="py-2.5 pr-3 font-semibold">{t('subscriptionPage.colStatus')}</th>
                      <th className="py-2.5 font-semibold text-right">{t('subscriptionPage.colAction')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--rm-border-subtle)]">
                    {portal.invoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className="py-3 pr-3 font-mono font-bold text-[var(--rm-ink)]">
                          {inv.invoiceNumber}
                        </td>
                        <td className="py-3 pr-3 text-[var(--rm-ink-muted)]">
                          {formatDateTimeFr(inv.createdAt)}
                        </td>
                        <td className="py-3 pr-3 text-[var(--rm-ink)]">
                          {inv.isRenewal ? t('subscriptionPage.typeRenewal') : t('subscriptionPage.typeSubscription')}{' '}
                          {inv.billingCycle === 'YEARLY' ? t('subscriptionPage.cycleYearlyTag') : t('subscriptionPage.cycleMonthlyTag')}
                        </td>
                        <td className="py-3 pr-3 text-[var(--rm-ink)]">
                          {inv.paymentMethod} ·{' '}
                          <span className="text-[11px] text-[var(--rm-ink-muted)]">
                            {inv.mode}
                          </span>
                        </td>
                        <td className="py-3 pr-3 font-bold tabular-nums text-[var(--rm-ink)]">
                          {formatFcfa(inv.amountXof)}
                        </td>
                        <td className="py-3 pr-3">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              inv.status === 'PAID'
                                ? 'bg-[#2E8A73]/15 text-[#2E8A73] dark:text-[#56C0A6]'
                                : 'bg-amber-500/15 text-amber-600'
                            }`}
                          >
                            {inv.status}
                          </span>
                        </td>
                        <td className="py-3 text-right">
                          {inv.status === 'PENDING' || inv.status === 'FAILED' ? (
                            <div className="inline-flex items-center gap-2">
                              {inv.status === 'PENDING' && (() => {
                                const safeInvCheckoutUrl = sanitizeExternalHref(inv.checkoutUrl);
                                return safeInvCheckoutUrl ? (
                                  <a
                                    href={safeInvCheckoutUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[#1F6F5C] dark:text-[#56C0A6] font-semibold hover:underline"
                                  >
                                    {t('subscriptionPage.pay')}
                                  </a>
                                ) : null;
                              })()}
                              {inv.status === 'PENDING' && (
                                <button
                                  type="button"
                                  disabled={!canWriteSubscription || verifyingInvoiceId === inv.id}
                                  onClick={() => void handleVerifyInvoice(inv.id)}
                                  className="text-[var(--rm-ink)] font-semibold hover:underline cursor-pointer disabled:opacity-50"
                                >
                                  {verifyingInvoiceId === inv.id
                                    ? t('subscriptionPage.verifyShort')
                                    : t('subscriptionPage.verify')}
                                </button>
                              )}
                              <button
                                type="button"
                                data-testid={`client-reconcile-invoice-${inv.id}`}
                                disabled={!canWriteSubscription || reconcilingInvoiceId === inv.id}
                                onClick={() => void handleReconcileInvoice(inv.id)}
                                className="text-[#23725E] dark:text-[#56C0A6] font-semibold hover:underline cursor-pointer disabled:opacity-50"
                              >
                                {reconcilingInvoiceId === inv.id
                                  ? t('subscriptionPage.reconciling')
                                  : t('subscriptionPage.reconcile')}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => window.print()}
                              className="text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] font-semibold cursor-pointer"
                            >
                              {t('subscriptionPage.print')}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <SaasOrganizationPanel
            portal={portal as unknown as Parameters<typeof SaasOrganizationPanel>[0]['portal']}
            canWrite={canWriteSubscription}
            onRefresh={loadPortal}
          />
        </div>
      ) : null}
    </>
  );

  if (embedded) {
    return content;
  }

  return <RestaurantLayout title={t('subscriptionPage.pageTitle')}>{content}</RestaurantLayout>;
}
