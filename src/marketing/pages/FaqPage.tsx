import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, ChevronDown, Search } from 'lucide-react';
import { MarketingLayout } from '../components/MarketingLayout';
import { SeoMeta } from '../components/SeoMeta';

type FaqCategory = 'ALL' | 'POS' | 'PAYMENTS' | 'PRICING' | 'SECURITY';

const CATEGORIES: Array<{ id: FaqCategory; labelFr: string; labelEn: string }> = [
  { id: 'ALL', labelFr: 'Toutes', labelEn: 'All' },
  { id: 'POS', labelFr: 'Caisse & Hors-ligne', labelEn: 'POS & Offline' },
  { id: 'PAYMENTS', labelFr: 'Paiements & FNE', labelEn: 'Payments & FNE' },
  { id: 'PRICING', labelFr: 'Tarifs & Essai', labelEn: 'Pricing & Trial' },
  { id: 'SECURITY', labelFr: 'Sécurité & Équipe', labelEn: 'Security & Staff' },
];

function inferCategory(q: string, a: string): Exclude<FaqCategory, 'ALL'> {
  const hay = `${q} ${a}`.toLowerCase();
  if (/wave|orange|momo|fne|paiement|payment|tva|vat|facture/.test(hay)) {
    return 'PAYMENTS';
  }
  if (/tarif|prix|essai|abonnement|plan|price|trial|fcfa/.test(hay)) {
    return 'PRICING';
  }
  if (/sécur|secur|donné|pin|rôle|role|audit|data/.test(hay)) {
    return 'SECURITY';
  }
  return 'POS';
}

export function FaqPage() {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language.startsWith('en');
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [category, setCategory] = useState<FaqCategory>('ALL');

  const rawItems = t('marketingPages.faq.items', {
    returnObjects: true,
  }) as Array<{ q: string; a: string }>;

  const items = useMemo(
    () =>
      (Array.isArray(rawItems) ? rawItems : []).map((item) => ({
        ...item,
        category: inferCategory(item.q, item.a),
      })),
    [rawItems],
  );

  const filtered = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (category !== 'ALL' && item.category !== category) return false;
      if (!needle) return true;
      return (
        item.q.toLowerCase().includes(needle) ||
        item.a.toLowerCase().includes(needle)
      );
    });
  }, [category, items, searchQuery]);

  const faqJsonLd = useMemo(
    () => ({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: items.map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: {
          '@type': 'Answer',
          text: item.a,
        },
      })),
    }),
    [items],
  );

  return (
    <MarketingLayout>
      <SeoMeta
        title={
          isEn
            ? 'Frequently Asked Questions | Resto’MAX'
            : 'Questions fréquentes (FAQ) | Resto’MAX'
        }
        description={
          isEn
            ? 'Find answers about offline POS, Wave and Orange Money payments, FNE invoicing, pricing in FCFA, hardware compatibility, and security.'
            : 'Toutes les réponses sur la caisse hors-ligne, Wave/Orange Money, la facturation FNE, les tarifs en FCFA, le matériel et la sécurité.'
        }
        jsonLd={items.length > 0 ? faqJsonLd : null}
        jsonLdId="rm-faq-jsonld"
      />

      <section className="bg-[#0F172A] text-white border-b border-white/10 py-14 lg:py-16">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <p className="text-xs font-semibold text-[#2E8A73]">
            {t('marketingPages.faq.eyebrow')}
          </p>
          <h1 className="mt-2 text-3xl sm:text-4xl font-extrabold tracking-tight text-balance">
            {t('marketingPages.faq.title')}
          </h1>

          <div className="mt-6 relative max-w-xl">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                isEn
                  ? 'Search a question (Wave, offline, FNE, printer...)'
                  : 'Rechercher une question (Wave, hors-ligne, FNE, imprimante…)'
              }
              className="w-full pl-10 pr-4 py-3 rounded-xl bg-white/10 border border-white/15 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1F6F5C]"
            />
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {CATEGORIES.map((cat) => {
              const active = category === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategory(cat.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#1F6F5C] text-white'
                      : 'bg-white/8 text-slate-300 hover:bg-white/15'
                  }`}
                >
                  {isEn ? cat.labelEn : cat.labelFr}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <section className="py-14 bg-[#F5F5F1]">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          {filtered.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
              <p className="text-sm font-semibold text-[#1D2623]">
                {isEn
                  ? 'No matching question found.'
                  : 'Aucune question ne correspond à votre recherche.'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setCategory('ALL');
                }}
                className="text-xs font-semibold text-[#1F6F5C] hover:underline cursor-pointer"
              >
                {isEn ? 'Reset filters' : 'Réinitialiser les filtres'}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {filtered.map((item, idx) => {
                const isOpen = openKey === item.q || (openKey === null && idx === 0);
                return (
                  <div
                    key={item.q}
                    className="bg-white rounded-xl border border-slate-200 overflow-hidden"
                  >
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenKey(isOpen ? '__closed__' : item.q)}
                      className="w-full px-6 py-4 flex items-center justify-between gap-4 text-left font-semibold text-[#1D2623] text-sm sm:text-base cursor-pointer"
                    >
                      <span>{item.q}</span>
                      <ChevronDown
                        className={`w-4 h-4 shrink-0 text-[#5B6662] transition-transform ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="px-6 pb-5 text-sm text-[#5B6662] leading-relaxed border-t border-slate-100 pt-3">
                        {item.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="bg-[#1D2623] text-white rounded-2xl p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div>
              <h2 className="text-lg font-bold">
                {isEn ? 'Still have a question?' : 'Vous avez une question spécifique ?'}
              </h2>
              <p className="text-xs text-slate-300 mt-1">
                {isEn
                  ? 'Our team responds within 24 business hours.'
                  : 'Notre équipe vous répond sous 24 h ouvrées.'}
              </p>
            </div>
            <Link
              to="/contact"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#1F6F5C] hover:bg-[#185849] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <span>{isEn ? 'Contact us' : 'Contacter l’équipe'}</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </section>
    </MarketingLayout>
  );
}
