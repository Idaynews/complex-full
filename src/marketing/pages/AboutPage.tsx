import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ArrowRight, Lock, Server, Smartphone, WifiOff } from 'lucide-react';
import { MarketingLayout } from '../components/MarketingLayout';
import { SeoMeta } from '../components/SeoMeta';
import { ResilientImage } from '../../components/ResilientImage';

export function AboutPage() {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language.startsWith('en');

  const principles = [
    {
      icon: WifiOff,
      titleFr: 'Résilience terrain',
      titleEn: 'Field resilience',
      bodyFr:
        'Un service ne peut pas s’arrêter à cause d’une coupure internet. Notre coffre POS hors-ligne sécurise les ventes jusqu’au retour de la connexion.',
      bodyEn:
        'Service cannot halt when Wi-Fi drops. Our encrypted offline POS vault protects every sale until reconnection.',
    },
    {
      icon: Server,
      titleFr: 'Vérité côté serveur',
      titleEn: 'Server-side integrity',
      bodyFr:
        'Prix, remises, taxes TVA, stocks et clôtures de caisse sont recalculés côté serveur et consignés dans un journal d’audit horodaté.',
      bodyEn:
        'Prices, discounts, VAT, stocks, and register closes are verified server-side and logged with timestamps.',
    },
    {
      icon: Lock,
      titleFr: 'Fonds directs & rôles stricts',
      titleEn: 'Direct funds & strict RBAC',
      bodyFr:
        'Chaque établissement encaisse directement via ses propres canaux Wave, Orange Money, MTN MoMo ou espèces avec permissions par code PIN.',
      bodyEn:
        'Venues settle directly through their own Wave, Orange Money, MTN MoMo, or cash channels with PIN-gated roles.',
    },
    {
      icon: Smartphone,
      titleFr: 'Zéro matériel imposé',
      titleEn: 'No locked-in hardware',
      bodyFr:
        'Tablette Android, iPad, ordinateur ou smartphone : démarrez avec votre équipement actuel et connectez une imprimante thermique 80 mm quand vous le souhaitez.',
      bodyEn:
        'Android tablet, iPad, laptop, or phone: start with hardware you already own and pair an 80mm printer anytime.',
    },
  ];

  return (
    <MarketingLayout>
      <SeoMeta
        title={
          isEn
            ? 'About Resto’MAX – Built for West African Hospitality'
            : 'À propos de Resto’MAX – Conçu pour la restauration UEMOA'
        }
        description={
          isEn
            ? 'Discover the mission and engineering standards behind Resto’MAX, the all-in-one restaurant and hotel management platform built in FCFA.'
            : 'Découvrez la mission et les engagements techniques de Resto’MAX, la plateforme SaaS tout-en-un pour restaurants et hôtels en FCFA.'
        }
      />

      <section className="bg-[#0F172A] text-white border-b border-white/10 py-14 lg:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-6 space-y-4">
            <p className="text-xs font-semibold text-[#2E8A73]">
              {t('marketingPages.about.eyebrow')}
            </p>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-[1.1] text-balance">
              {t('marketingPages.about.title')}
            </h1>
            <p className="text-base text-slate-300 leading-relaxed max-w-xl">
              {t('marketingPages.about.intro')}
            </p>
          </div>
          <div className="lg:col-span-6 rounded-2xl overflow-hidden bg-[#1D2623] border border-white/15 h-[280px] sm:h-[340px]">
            <ResilientImage
              src="/src/assets/images/editorial_abidjan_bistro_1797162683836.jpg"
              alt={isEn ? 'Modern restaurant dining room in Abidjan' : 'Salle de restaurant moderne à Abidjan'}
              className="w-full h-full object-cover"
              fallbackTitle="Resto’MAX Abidjan"
            />
          </div>
        </div>
      </section>

      <section className="py-16 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-5 space-y-3">
            <p className="text-xs font-semibold text-[#1F6F5C]">
              {isEn ? 'Our vision' : 'Notre vision'}
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-[#1D2623] tracking-tight text-balance">
              {t('marketingPages.about.visionTitle')}
            </h2>
          </div>
          <div className="lg:col-span-7 space-y-5 text-sm sm:text-base text-[#526071] leading-relaxed">
            <p>{t('marketingPages.about.visionBody')}</p>
            <p>
              {isEn
                ? 'From neighborhood grill houses to boutique hotel-restaurants across Abidjan, Dakar, Cotonou, and Lomé, hospitality teams deserve reliable tools designed around real XOF payments, Mobile Money, intermittent connectivity, and SYSCOHADA accounting.'
                : 'Des maquis de quartier aux hôtels-restaurants d’Abidjan, Dakar, Cotonou ou Lomé, les équipes méritent un outil conçu autour des réalités locales : paiements en FCFA et Mobile Money, continuité réseau, comptabilité SYSCOHADA et facturation FNE.'}
            </p>
          </div>
        </div>
      </section>

      <section className="py-16 bg-[#F5F5F1]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
          <div>
            <h2 className="text-2xl font-extrabold text-[#1D2623] tracking-tight">
              {isEn ? 'Engineering & operational commitments' : 'Nos engagements techniques'}
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {principles.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.titleFr}
                  className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-7 flex items-start gap-4"
                >
                  <div className="w-10 h-10 rounded-lg bg-[#1D2623] text-[#1F6F5C] flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-[#1D2623]">
                      {isEn ? item.titleEn : item.titleFr}
                    </h3>
                    <p className="mt-2 text-sm text-[#526071] leading-relaxed">
                      {isEn ? item.bodyEn : item.bodyFr}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="bg-[#1D2623] text-white rounded-2xl p-8 sm:p-10 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
            <div>
              <h2 className="text-2xl font-extrabold tracking-tight">
                {isEn
                  ? 'Ready to modernize your restaurant service?'
                  : 'Prêt à structurer votre salle, votre cuisine et vos caisses ?'}
              </h2>
              <p className="text-sm text-slate-300 mt-1.5">
                {isEn
                  ? 'Start with a free trial or talk directly with our Abidjan team.'
                  : 'Créez votre compte d’essai en quelques minutes ou échangez avec notre équipe.'}
              </p>
            </div>
            <div className="flex flex-wrap gap-3 shrink-0">
              <Link
                to="/inscription"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-[#1F6F5C] hover:bg-[#185849] text-white text-sm font-semibold transition-colors whitespace-nowrap"
              >
                <span>{t('marketingPages.about.cta')}</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/contact"
                className="px-5 py-3 rounded-lg border border-white/25 hover:bg-white/10 text-white text-sm font-semibold transition-colors whitespace-nowrap"
              >
                {t('nav.contact')}
              </Link>
            </div>
          </div>
        </div>
      </section>
    </MarketingLayout>
  );
}
