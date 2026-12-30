import { Fragment, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Info, Minus, ShieldCheck } from 'lucide-react';
import { MarketingLayout } from '../components/MarketingLayout';
import { SeoMeta } from '../components/SeoMeta';
import { apiFetch } from '../../services/api';
import {
  PLAN_FEATURE_CATALOG,
  PLAN_FEATURE_CATEGORY_LABELS,
  type PlanFeatureDefinition,
} from '../../shared/planFeatures';
import type { Plan } from '../../types';
import { formatFcfa } from '../../utils/format';

const CATEGORY_ORDER: Array<PlanFeatureDefinition['category']> = [
  'service',
  'catalog',
  'finance',
  'platform',
];

export function PricingPage() {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language.startsWith('en');
  const [plans, setPlans] = useState<Plan[]>([]);
  const [cycle, setCycle] = useState<'MONTHLY' | 'YEARLY'>('MONTHLY');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ plans: Plan[] }>('/api/public/plans')
      .then((res) => setPlans((res.plans || []).filter((p) => p.active !== false)))
      .catch(() => setPlans([]))
      .finally(() => setLoading(false));
  }, []);

  const maxSavingsPct = useMemo(() => {
    let best = 0;
    for (const plan of plans) {
      const fullYear = plan.priceMonthlyXof * 12;
      if (fullYear > 0 && plan.priceYearlyXof > 0 && plan.priceYearlyXof < fullYear) {
        const pct = Math.round(((fullYear - plan.priceYearlyXof) / fullYear) * 100);
        if (pct > best) best = pct;
      }
    }
    return best;
  }, [plans]);

  const gridColsClass =
    plans.length >= 4
      ? 'md:grid-cols-2 lg:grid-cols-4'
      : 'md:grid-cols-3';

  return (
    <MarketingLayout>
      <SeoMeta
        title={
          isEn
            ? 'Pricing in FCFA – Plans for Restaurants & Hotels | Resto’MAX'
            : 'Tarifs en FCFA – Offres Restaurant & Hôtel | Resto’MAX'
        }
        description={
          isEn
            ? 'Transparent FCFA plans with no hidden fees. Compare POS, KDS, QR menu, stocks, FNE invoicing, multi-site, and hotel PMS features across every tier.'
            : 'Offres transparentes en FCFA sans frais cachés. Comparez POS, KDS, menu QR, stocks, FNE, multi-sites et module hôtel PMS selon votre taille.'
        }
      />

      <section className="bg-[#0F172A] text-white border-b border-white/10 py-14 lg:py-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <p className="text-xs font-semibold text-[#2E8A73]">
            {isEn ? 'Transparent FCFA pricing' : 'Tarification claire en FCFA'}
          </p>
          <h1 className="mt-2 text-3xl sm:text-4xl font-extrabold tracking-tight text-balance">
            {t('marketingPages.pricing.title')}
          </h1>
          <p className="mt-3 text-slate-300 max-w-2xl mx-auto text-sm sm:text-base">
            {t('marketingPages.pricing.subtitle')}
          </p>

          <div className="mt-7 inline-flex items-center p-1 rounded-xl bg-white/10 border border-white/15">
            <button
              type="button"
              onClick={() => setCycle('MONTHLY')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                cycle === 'MONTHLY'
                  ? 'bg-white text-[#1D2623]'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {t('marketingPages.pricing.monthlyBtn')}
            </button>
            <button
              type="button"
              onClick={() => setCycle('YEARLY')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                cycle === 'YEARLY'
                  ? 'bg-[#1F6F5C] text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {t('marketingPages.pricing.yearlyBtn')}
              {maxSavingsPct > 0 ? ` (−${maxSavingsPct} %)` : ''}
            </button>
          </div>
        </div>
      </section>

      <section className="py-14 bg-[#F5F5F1]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-16">
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-96 rounded-2xl bg-white border border-slate-200 animate-pulse"
                />
              ))}
            </div>
          ) : (
            <div className={`grid grid-cols-1 ${gridColsClass} gap-6 items-stretch`}>
              {plans.map((plan) => {
                const price =
                  cycle === 'MONTHLY'
                    ? plan.priceMonthlyXof
                    : plan.priceYearlyXof;
                const fullYear = plan.priceMonthlyXof * 12;
                const savingXof = Math.max(0, fullYear - plan.priceYearlyXof);

                return (
                  <div
                    key={plan.id}
                    className={`rounded-2xl p-7 flex flex-col justify-between border ${
                      plan.isFeatured
                        ? 'bg-[#1D2623] text-white border-[#1D2623]'
                        : 'bg-white text-[#1D2623] border-slate-200'
                    }`}
                  >
                    <div>
                      <div className="flex items-baseline justify-between gap-2">
                        <h2 className="text-xl font-bold">{plan.name}</h2>
                        {plan.isFeatured && (
                          <span className="text-xs font-semibold text-[#1F6F5C]">
                            {t('marketingPages.pricing.recommended')}
                          </span>
                        )}
                      </div>
                      <p
                        className={`mt-2 text-sm ${
                          plan.isFeatured ? 'text-slate-300' : 'text-[#5B6662]'
                        }`}
                      >
                        {plan.tagline}
                      </p>

                      <div className="mt-6 pb-6 border-b border-current/10">
                        <p className="text-3xl font-extrabold tabular-nums">
                          {formatFcfa(price)}
                        </p>
                        <p
                          className={`text-xs mt-1 tabular-nums ${
                            plan.isFeatured ? 'text-slate-400' : 'text-[#5B6662]'
                          }`}
                        >
                          {cycle === 'MONTHLY'
                            ? t('marketingPages.pricing.perMonth')
                            : t('marketingPages.pricing.perYear')}{' '}
                          · {t('marketingPages.pricing.trialDaysMeta', { days: plan.trialDays })}
                        </p>
                        {cycle === 'YEARLY' && savingXof > 0 && (
                          <p className="text-xs font-semibold text-[#2E8A73] mt-1 tabular-nums">
                            {isEn
                              ? `Save ${formatFcfa(savingXof)} per year`
                              : `Économisez ${formatFcfa(savingXof)} / an`}
                          </p>
                        )}
                      </div>

                      <div className="mt-5 grid grid-cols-3 gap-2 text-xs pb-5 border-b border-current/10">
                        <div>
                          <p className="opacity-70">{t('marketingPages.pricing.tablesLabel')}</p>
                          <p className="font-bold tabular-nums mt-0.5">{plan.maxTables}</p>
                        </div>
                        <div>
                          <p className="opacity-70">{t('marketingPages.pricing.staffLabel')}</p>
                          <p className="font-bold tabular-nums mt-0.5">{plan.maxStaff}</p>
                        </div>
                        <div>
                          <p className="opacity-70">{t('marketingPages.pricing.itemsLabel')}</p>
                          <p className="font-bold tabular-nums mt-0.5">{plan.maxMenuItems}</p>
                        </div>
                      </div>

                      <ul className="mt-5 space-y-2.5 text-sm">
                        {plan.features.map((feat) => (
                          <li key={feat} className="flex items-start gap-2.5">
                            <Check className="w-4 h-4 text-[#2E8A73] shrink-0 mt-0.5" />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <Link
                      to={`/inscription?plan=${plan.code}`}
                      className={`mt-8 w-full py-3 rounded-lg text-center text-sm font-semibold transition-colors ${
                        plan.isFeatured
                          ? 'bg-[#1F6F5C] hover:bg-[#185849] text-white'
                          : 'bg-[#1D2623] hover:bg-[#27332F] text-white'
                      }`}
                    >
                      {t('marketingPages.pricing.startWithPlan', { name: plan.name })}
                    </Link>
                  </div>
                );
              })}
            </div>
          )}

          {/* Line-by-line Feature Comparison Matrix */}
          {!loading && plans.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-6 py-5 border-b border-slate-200">
                <h2 className="text-xl font-bold text-[#1D2623]">
                  {isEn ? 'Compare every module' : 'Comparatif détaillé des modules'}
                </h2>
                <p className="text-xs text-[#5B6662] mt-1">
                  {isEn
                    ? 'Features dynamically synchronized with platform subscription flags.'
                    : 'Tableau synchronisé avec les fonctionnalités réellement actives sur chaque formule.'}
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left min-w-[640px]">
                  <thead className="bg-[#F5F5F1] border-b border-slate-200 text-xs font-semibold text-[#526071]">
                    <tr>
                      <th className="py-3.5 px-6">{isEn ? 'Module' : 'Fonctionnalité'}</th>
                      {plans.map((plan) => (
                        <th key={plan.id} className="py-3.5 px-4 text-center whitespace-nowrap">
                          {plan.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {CATEGORY_ORDER.map((cat) => {
                      const items = PLAN_FEATURE_CATALOG.filter((f) => f.category === cat);
                      if (items.length === 0) return null;
                      return (
                        <Fragment key={`cat-group-${cat}`}>
                          <tr className="bg-slate-50/70">
                            <td
                              colSpan={plans.length + 1}
                              className="py-2.5 px-6 text-xs font-bold text-[#1D2623]"
                            >
                              {PLAN_FEATURE_CATEGORY_LABELS[cat]}
                            </td>
                          </tr>
                          {items.map((def) => (
                            <tr key={def.key} className="hover:bg-slate-50/50">
                              <td className="py-3 px-6">
                                <p className="font-medium text-[#1D2623]">{def.shortLabel}</p>
                                <p className="text-xs text-[#5B6662]">{def.description}</p>
                              </td>
                              {plans.map((plan) => {
                                const enabled = Boolean(plan.featureFlags?.[def.key]);
                                return (
                                  <td key={`${plan.id}-${def.key}`} className="py-3 px-4 text-center">
                                    {enabled ? (
                                      <Check
                                        className="w-4 h-4 text-[#23725E] mx-auto"
                                        aria-label="Inclus"
                                      />
                                    ) : (
                                      <Minus
                                        className="w-4 h-4 text-slate-300 mx-auto"
                                        aria-label="Non inclus"
                                      />
                                    )}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Reassurance & Custom Quote Band */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-6 sm:p-7 flex items-start gap-4">
              <ShieldCheck className="w-6 h-6 text-[#23725E] shrink-0 mt-0.5" />
              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-[#1D2623]">
                  {isEn
                    ? 'Direct onboarding & data migration'
                    : 'Mise en service accompagnée & sans engagement'}
                </h3>
                <p className="text-sm text-[#526071] leading-relaxed">
                  {isEn
                    ? 'Change plans anytime as your tables or branches grow. Our team helps import your menu, configure QR stands, and train cashiers.'
                    : 'Changez de formule à tout moment selon votre nombre de tables ou d’établissements. Nous accompagnons l’import de votre carte, vos QR codes et la prise en main par l’équipe.'}
                </p>
              </div>
            </div>
            <div className="lg:col-span-5 bg-[#1D2623] text-white rounded-2xl p-6 sm:p-7 flex flex-col justify-between gap-4">
              <div>
                <h3 className="text-base font-bold">
                  {isEn ? 'Multi-site group or hotel?' : 'Groupe multi-sites ou hôtel ?'}
                </h3>
                <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                  {isEn
                    ? 'Let’s size your venues, thermal printers, and PMS setup together.'
                    : 'Dimensionnons vos établissements, imprimantes thermiques et module PMS ensemble.'}
                </p>
              </div>
              <Link
                to="/contact?topic=hotel"
                className="inline-flex items-center gap-2 text-xs font-semibold text-[#1F6F5C] hover:text-white transition-colors"
              >
                <span>{isEn ? 'Request a tailored quote' : 'Parler à un conseiller'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>

          <p className="text-xs text-[#5B6662] flex items-center gap-2 justify-center text-center">
            <Info className="w-3.5 h-3.5 shrink-0" />
            <span>
              {t('marketingPages.pricing.demoNoticeTitle')}{' '}
              {t('marketingPages.pricing.demoNoticeBody')}
            </span>
          </p>
        </div>
      </section>
    </MarketingLayout>
  );
}
