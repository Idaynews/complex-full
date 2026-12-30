import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  CheckCircle2,
  MapPin,
  MessageSquare,
  Moon,
  Star,
  Sun,
  UtensilsCrossed,
} from 'lucide-react';
import { useRestaurantTheme } from '../app/hooks/useRestaurantTheme';
import { apiFetch } from '../services/api';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { useToast } from '../components/Toast';
import { formatDateTimeFr } from '../utils/format';
import { ServiceRatingForm, type ServiceRatingPayload } from './ServiceRatingForm';

interface PublicReviewItem {
  id: string;
  orderNumber: string;
  tableLabel: string;
  customerName: string;
  rating: number;
  serviceRating: number;
  foodRating: number;
  speedRating: number;
  waiterName: string;
  channel: string;
  comment: string;
  reply: string;
  createdAt: string;
}

interface PublicReviewsContextPayload {
  restaurant: {
    id: string;
    name: string;
    slug: string;
    city: string;
    address: string;
    openingHours: string;
  };
  ratingSummary: {
    total: number;
    avgRating: number;
    avgServiceRating: number;
    avgFoodRating: number;
    avgSpeedRating: number;
    breakdown: Record<number, number>;
  };
  waiters: string[];
  recentReviews: PublicReviewItem[];
}

export function PublicReviewsPage() {
  const { t } = useTranslation();
  const { slug } = useParams<{ slug: string }>();
  const { theme, toggleTheme } = useRestaurantTheme();
  const { notify } = useToast();

  const [data, setData] = useState<PublicReviewsContextPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tableLabel, setTableLabel] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedThanks, setSubmittedThanks] = useState(false);

  const formatPublicChannel = (channel?: string): string => {
    switch (channel) {
      case 'QR_SERVICE':
        return t('publicReviews.chQrService');
      case 'STOREFRONT_SERVICE':
        return t('publicReviews.chStorefrontService');
      case 'STOREFRONT_ORDER':
        return t('publicReviews.chStorefrontOrder');
      case 'PUBLIC_LINK':
        return t('publicReviews.chPublicLink');
      case 'QR_ORDER':
      default:
        return t('publicReviews.chQrOrder');
    }
  };

  const load = useCallback(() => {
    if (!slug) return;
    setLoading(true);
    apiFetch<PublicReviewsContextPayload>(
      `/api/public/reviews/${encodeURIComponent(slug)}`,
    )
      .then((res) => {
        setData(res);
        setError(null);
      })
      .catch((err) => {
        setError(
          err instanceof Error
            ? err.message
            : t('publicReviews.notFound'),
        );
      })
      .finally(() => setLoading(false));
  }, [slug, t]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSubmit = async (payload: ServiceRatingPayload) => {
    if (!slug || submitting) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        ratingSummary: PublicReviewsContextPayload['ratingSummary'];
        recentReviews: PublicReviewItem[];
      }>(`/api/public/reviews/${encodeURIComponent(slug)}`, {
        method: 'POST',
        body: JSON.stringify({
          ...payload,
          tableLabel: tableLabel.trim() || t('publicReviews.defaultTableLabel'),
        }),
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              ratingSummary: res.ratingSummary,
              recentReviews: res.recentReviews,
            }
          : prev,
      );
      setSubmittedThanks(true);
      setTableLabel('');
      notify(t('publicReviews.submitSuccess'), 'success');
    } catch (err) {
      notify(
        err instanceof Error
          ? err.message
          : t('publicReviews.submitError'),
        'error',
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--rm-canvas)] flex items-center justify-center p-6 text-sm text-[var(--rm-ink-muted)]">
        {t('publicReviews.loading')}
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-[var(--rm-canvas)] flex items-center justify-center p-6">
        <div className="bg-[var(--rm-surface)] rounded-2xl border border-[var(--rm-border)] max-w-md w-full p-7 text-center space-y-3">
          <UtensilsCrossed className="w-8 h-8 text-[#C24B4B] mx-auto" />
          <h1 className="text-lg font-bold text-[var(--rm-ink)]">
            {t('publicReviews.unavailableTitle')}
          </h1>
          <p className="text-sm text-[var(--rm-ink-muted)]">{error}</p>
          <Link
            to="/"
            className="inline-flex px-4 py-2 rounded-xl bg-[#1D2623] text-white text-xs font-semibold"
          >
            {t('publicReviews.backHome')}
          </Link>
        </div>
      </div>
    );
  }

  const rs = data.ratingSummary;

  return (
    <div
      data-testid="public-reviews-page"
      className="min-h-screen bg-[var(--rm-canvas)] text-[var(--rm-ink)] pb-16 transition-colors"
    >
      <header className="sticky top-0 z-30 bg-[#1D2623] dark:bg-[#0F172A] border-b border-white/10 text-white px-4 py-3.5 shadow-sm">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-base font-extrabold truncate">
              {data.restaurant.name}{t('publicReviews.headerSuffix')}
            </h1>
            <p className="text-xs text-slate-300 truncate flex items-center gap-1.5">
              <MapPin className="w-3 h-3 text-[#1F6F5C] dark:text-[#56C0A6] shrink-0" />
              <span>
                {data.restaurant.address || data.restaurant.city}
                {data.restaurant.openingHours
                  ? ` · ${data.restaurant.openingHours}`
                  : ''}
              </span>
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link
              to={`/c/${encodeURIComponent(data.restaurant.slug)}`}
              className="hidden sm:inline-flex px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white"
            >
              {t('publicReviews.viewMenu')}
            </Link>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={t('publicReviews.toggleTheme')}
              className="p-2 rounded-lg text-slate-200 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6]" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>
            <LanguageSwitcher variant="dark" />
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 pt-6 space-y-6">
        {/* Global Rating Summary */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="bg-[var(--rm-surface)] rounded-2xl border border-[var(--rm-border)] p-5 flex flex-col justify-between">
            <p className="text-xs font-semibold text-[var(--rm-ink-muted)]">
              {t('publicReviews.globalRating')}
            </p>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-3xl font-extrabold text-[var(--rm-ink)] tabular-nums">
                {rs.total > 0 ? rs.avgRating.toFixed(1) : '—'}
              </span>
              <span className="text-xs text-[var(--rm-ink-muted)]">
                {t('publicReviews.outOfFiveCount', { count: rs.total })}
              </span>
            </div>
            <div className="mt-2 flex gap-1">
              {[1, 2, 3, 4, 5].map((s) => (
                <Star
                  key={s}
                  className={`w-4 h-4 ${
                    s <= Math.round(rs.avgRating)
                      ? 'text-[#1F6F5C] dark:text-[#56C0A6] fill-[#1F6F5C]'
                      : 'text-[var(--rm-border)]'
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="bg-[var(--rm-surface)] rounded-2xl border border-[var(--rm-border)] p-5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--rm-ink-muted)]">{t('publicReviews.serviceLabel')}</span>
              <span className="font-extrabold text-[#2E8A73] dark:text-[#56C0A6] tabular-nums">
                {rs.total > 0 ? `${rs.avgServiceRating.toFixed(1)}/5` : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--rm-ink-muted)]">{t('publicReviews.foodLabel')}</span>
              <span className="font-extrabold text-[#1F6F5C] dark:text-[#56C0A6] tabular-nums">
                {rs.total > 0 ? `${rs.avgFoodRating.toFixed(1)}/5` : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--rm-ink-muted)]">{t('publicReviews.speedLabel')}</span>
              <span className="font-extrabold text-[var(--rm-ink)] tabular-nums">
                {rs.total > 0 ? `${rs.avgSpeedRating.toFixed(1)}/5` : '—'}
              </span>
            </div>
          </div>

          <div className="md:col-span-2 bg-[var(--rm-surface)] rounded-2xl border border-[var(--rm-border)] p-5 space-y-1.5">
            {[5, 4, 3, 2, 1].map((star) => {
              const count = rs.breakdown?.[star] || 0;
              const pct = rs.total > 0 ? Math.round((count / rs.total) * 100) : 0;
              return (
                <div key={star} className="flex items-center gap-2 text-xs">
                  <span className="w-7 font-bold text-[var(--rm-ink)] tabular-nums">
                    {star}★
                  </span>
                  <div className="flex-1 h-2.5 rounded-full bg-[var(--rm-surface-muted)] overflow-hidden">
                    <div
                      className="h-full bg-[#1F6F5C] rounded-full"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="w-8 text-right text-[var(--rm-ink-muted)] tabular-nums">
                    {count}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Form + Recent Published Reviews */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-5 bg-[var(--rm-surface)] rounded-2xl border border-[var(--rm-border)] p-5 space-y-4">
            <div>
              <h2 className="text-base font-bold text-[var(--rm-ink)] flex items-center gap-2">
                <Star className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6] fill-[#1F6F5C]" />
                <span>{t('publicReviews.rateTitle')}</span>
              </h2>
              <p className="text-xs text-[var(--rm-ink-muted)] mt-0.5">
                {t('publicReviews.rateDesc')}
              </p>
            </div>

            {submittedThanks && (
              <div className="rounded-xl border border-[#2E8A73]/40 bg-[#2E8A73]/10 p-3 flex items-start gap-2.5 text-xs">
                <CheckCircle2 className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-bold text-[var(--rm-ink)]">
                    {t('publicReviews.thanksTitle')}
                  </p>
                  <button
                    type="button"
                    onClick={() => setSubmittedThanks(false)}
                    className="text-[#2E8A73] dark:text-[#56C0A6] font-semibold hover:underline cursor-pointer"
                  >
                    {t('publicReviews.addAnother')}
                  </button>
                </div>
              </div>
            )}

            {!submittedThanks && (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
                    {t('publicReviews.tableLabel')}
                  </label>
                  <input
                    type="text"
                    maxLength={40}
                    placeholder={t('publicReviews.tablePlaceholder')}
                    value={tableLabel}
                    onChange={(e) => setTableLabel(e.target.value)}
                    data-testid="public-reviews-table-input"
                    className="w-full px-3 py-2 rounded-xl border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-xs text-[var(--rm-ink)]"
                  />
                </div>
                <ServiceRatingForm
                  waiters={data.waiters}
                  askCustomerName
                  submitting={submitting}
                  submitLabel={t('publicReviews.submitLabel')}
                  testIdPrefix="public-service"
                  onSubmit={handleSubmit}
                />
              </div>
            )}
          </section>

          <section className="lg:col-span-7 bg-[var(--rm-surface)] rounded-2xl border border-[var(--rm-border)] overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--rm-border)] flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--rm-ink)] flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
                <span>{t('publicReviews.recentTitle', { count: data.recentReviews.length })}</span>
              </h2>
            </div>

            {data.recentReviews.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <MessageSquare className="w-6 h-6 text-[var(--rm-ink-muted)] mx-auto" />
                <p className="text-xs text-[var(--rm-ink-muted)]">
                  {t('publicReviews.empty')}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[var(--rm-border-subtle)]">
                {data.recentReviews.map((rev) => (
                  <article key={rev.id} className="p-5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex gap-0.5">
                          {[1, 2, 3, 4, 5].map((s) => (
                            <Star
                              key={s}
                              className={`w-3.5 h-3.5 ${
                                s <= rev.rating
                                  ? 'text-[#1F6F5C] dark:text-[#56C0A6] fill-[#1F6F5C]'
                                  : 'text-[var(--rm-border)]'
                              }`}
                            />
                          ))}
                        </div>
                        <span className="text-xs font-bold text-[var(--rm-ink)]">
                          {rev.customerName || t('publicReviews.customerFallback')}
                        </span>
                        <span className="text-[11px] text-[var(--rm-ink-muted)]">
                          {formatPublicChannel(rev.channel)}
                          {rev.tableLabel ? ` · ${rev.tableLabel}` : ''}
                          {rev.waiterName ? t('publicReviews.waiterPrefix', { name: rev.waiterName }) : ''}
                        </span>
                      </div>
                      <span className="text-[11px] text-[var(--rm-ink-muted)] tabular-nums">
                        {formatDateTimeFr(rev.createdAt)}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-4 text-[11px] text-[var(--rm-ink-muted)] tabular-nums">
                      <span>
                        {t('publicReviews.serviceShort')}{' '}
                        <strong className="text-[var(--rm-ink)]">{rev.serviceRating}/5</strong>
                      </span>
                      <span>
                        {t('publicReviews.foodShort')}{' '}
                        <strong className="text-[var(--rm-ink)]">{rev.foodRating}/5</strong>
                      </span>
                      <span>
                        {t('publicReviews.speedShort')}{' '}
                        <strong className="text-[var(--rm-ink)]">{rev.speedRating}/5</strong>
                      </span>
                    </div>

                    {rev.comment && (
                      <p className="text-xs text-[var(--rm-ink)] leading-relaxed">
                        {rev.comment}
                      </p>
                    )}

                    {rev.reply && (
                      <div className="p-3 rounded-xl bg-[var(--rm-surface-muted)] border border-[var(--rm-border)] text-xs">
                        <span className="font-bold text-[#2E8A73] dark:text-[#56C0A6]">
                          {t('publicReviews.replyFrom', { name: data.restaurant.name })}
                        </span>
                        <span className="text-[var(--rm-ink)]">{rev.reply}</span>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
