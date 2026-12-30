import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight,
  BedDouble,
  Building2,
  ChefHat,
  CreditCard,
  QrCode,
  TrendingUp,
} from 'lucide-react';
import { MarketingLayout } from '../components/MarketingLayout';
import { SeoMeta } from '../components/SeoMeta';
import { ResilientImage } from '../../components/ResilientImage';

type FeatureTabId = 'service' | 'kitchen' | 'omnichannel' | 'finance' | 'hotel';

interface FeatureGroup {
  id: FeatureTabId;
  labelFr: string;
  labelEn: string;
  icon: typeof CreditCard;
  eyebrowFr: string;
  eyebrowEn: string;
  titleFr: string;
  titleEn: string;
  descFr: string;
  descEn: string;
  img: string;
  altFr: string;
  altEn: string;
  ctaTo: string;
  ctaFr: string;
  ctaEn: string;
  capabilities: Array<{
    titleFr: string;
    titleEn: string;
    descFr: string;
    descEn: string;
  }>;
}

const FEATURE_GROUPS: FeatureGroup[] = [
  {
    id: 'service',
    labelFr: 'Salle & Caisse POS',
    labelEn: 'Floor & POS',
    icon: CreditCard,
    eyebrowFr: 'Opérations au comptoir & en salle',
    eyebrowEn: 'Counter & dining room operations',
    titleFr: 'Encaissez vite, même sans connexion internet.',
    titleEn: 'Fast checkout with built-in offline continuity.',
    descFr:
      'Plan de salle en temps réel, prise de commande tactile, division d’addition, coupures FCFA rapides et coffre hors-ligne chiffré pour ne jamais interrompre un service.',
    descEn:
      'Real-time floor plan, touch ordering, split checks, quick XOF denominations, and encrypted offline storage so peak service never stops.',
    img: '/src/assets/images/showcase_pos_counter_1795030467222.jpg',
    altFr: 'Caisse tactile POS Resto’MAX au comptoir',
    altEn: 'Resto’MAX POS counter checkout',
    ctaTo: '/demonstration',
    ctaFr: 'Tester le parcours caisse',
    ctaEn: 'Try POS demo flow',
    capabilities: [
      {
        titleFr: 'Plan de salle interactif',
        titleEn: 'Interactive floor map',
        descFr: 'Suivez les tables libres, occupées ou réservées, transférez ou fusionnez les tickets en deux gestes.',
        descEn: 'Track available, occupied, or reserved tables and transfer or merge bills effortlessly.',
      },
      {
        titleFr: 'Paiements mixtes & Mobile Money',
        titleEn: 'Split & Mobile Money checkout',
        descFr: 'Wave, Orange Money, MTN MoMo, carte ou espèces combinés avec calcul automatique de la monnaie à rendre.',
        descEn: 'Combine Wave, Orange Money, MTN MoMo, card, and cash with instant change calculation.',
      },
      {
        titleFr: 'Partage par articles ou parts égales',
        titleEn: 'Split by item or equal share',
        descFr: 'Encaissez un groupe de convives chacun sa part sans ressaisie manuelle.',
        descEn: 'Settle group tables individually without manual recalculations.',
      },
      {
        titleFr: 'Coffre POS hors-ligne chiffré',
        titleEn: 'Encrypted offline POS vault',
        descFr: 'Enregistrez vos tickets pendant une coupure réseau et resynchronisez automatiquement au retour du Wi-Fi.',
        descEn: 'Queue tickets safely during network outages and sync back automatically.',
      },
    ],
  },
  {
    id: 'kitchen',
    labelFr: 'Cuisine & Bar KDS',
    labelEn: 'Kitchen & Bar KDS',
    icon: ChefHat,
    eyebrowFr: 'Synchronisation passe chaude & bar',
    eyebrowEn: 'Hot pass & bar synchronization',
    titleFr: 'Fini les bons papier perdus aux heures de pointe.',
    titleEn: 'No more misplaced paper tickets during dinner rush.',
    descFr:
      'Chaque commande est ventilée automatiquement entre l’écran Cuisine et l’écran Bar avec chronomètre d’attente, alerte sonore, impression thermique 80 mm et annulation 5 secondes.',
    descEn:
      'Every order routes automatically to dedicated Kitchen and Bar screens with prep timers, sound chimes, 80mm thermal printing, and 5-second undo.',
    img: '/src/assets/images/kitchen_pass_service_1797162683974.jpg',
    altFr: 'Équipe en cuisine devant la passe avec suivi KDS',
    altEn: 'Kitchen pass team managing live KDS orders',
    ctaTo: '/demonstration',
    ctaFr: 'Voir l’écran cuisine',
    ctaEn: 'Preview kitchen screen',
    capabilities: [
      {
        titleFr: 'Regroupement intelligent',
        titleEn: 'Smart ticket grouping',
        descFr: 'Affichez les bons par urgence (temps écoulé), par table, par zone ou individuellement.',
        descEn: 'Group orders by urgency, table, floor zone, or individual ticket.',
      },
      {
        titleFr: 'Mode plein écran tablette & sonnerie',
        titleEn: 'Tablet fullscreen & audio alerts',
        descFr: 'Pensé pour les tablettes de cuisine avec carillon paramétrable à chaque nouveau bon.',
        descEn: 'Designed for mounted kitchen tablets with optional new-order chimes.',
      },
      {
        titleFr: 'Annulation rapide 5 secondes',
        titleEn: '5-second batch undo',
        descFr: 'Corrigez immédiatement une validation accidentelle sans bloquer la file.',
        descEn: 'Instantly revert accidental bumps without disrupting prep flow.',
      },
      {
        titleFr: 'Notifications instantanées aux serveurs',
        titleEn: 'Instant waiter notifications',
        descFr: 'Dès qu’un plat est prêt, la salle est alertée pour servir chaud.',
        descEn: 'Notify floor staff the second a dish hits the pass.',
      },
    ],
  },
  {
    id: 'omnichannel',
    labelFr: 'Client, QR & Livraison',
    labelEn: 'Guest, QR & Delivery',
    icon: QrCode,
    eyebrowFr: 'Expérience client directe',
    eyebrowEn: 'Direct guest experience',
    titleFr: 'Multipliez les commandes sans commission tierce.',
    titleEn: 'Grow direct orders without third-party commissions.',
    descFr:
      'Menu QR fixe à table, Click & Collect, zones de livraison, réservations en ligne, programme de fidélité et avis clients reliés directement à votre caisse.',
    descEn:
      'Tabletop QR menus, Click & Collect, delivery zones, online reservations, loyalty points, and verified guest reviews linked directly to your POS.',
    img: '/src/assets/images/qr_guest_scan_1797279798161.jpg',
    altFr: 'Client scannant le menu QR code depuis sa table',
    altEn: 'Guest scanning table QR code menu',
    ctaTo: '/q/sillage-table-01-v1',
    ctaFr: 'Ouvrir un menu QR en direct',
    ctaEn: 'Open live QR menu',
    capabilities: [
      {
        titleFr: 'Menu QR synchronisé aux stocks',
        titleEn: 'Stock-synced table QR menu',
        descFr: 'Un plat en rupture disparaît automatiquement de la carte client sans intervention manuelle.',
        descEn: 'Sold-out items hide automatically from guest menus in real time.',
      },
      {
        titleFr: 'Click & Collect & Livraison locale',
        titleEn: 'Click & Collect & local delivery',
        descFr: 'Créneaux de retrait, frais par quartier et suivi de commande sur mobile.',
        descEn: 'Pickup slots, neighborhood delivery fees, and mobile order tracking.',
      },
      {
        titleFr: 'Réservations & rappels WhatsApp',
        titleEn: 'Reservations & WhatsApp updates',
        descFr: 'Prise de réservation publique, acomptes et confirmations automatiques.',
        descEn: 'Public booking widget, deposits, and automated confirmations.',
      },
      {
        titleFr: 'CRM clients & avis vérifiés',
        titleEn: 'Guest CRM & service reviews',
        descFr: 'Cumul de points fidélité et alertes en cas d’avis inférieur ou égal à 3★.',
        descEn: 'Loyalty point balances and owner alerts for reviews rated 3★ or lower.',
      },
    ],
  },
  {
    id: 'finance',
    labelFr: 'Stocks, Marges & Finance',
    labelEn: 'Stock, Margins & Finance',
    icon: TrendingUp,
    eyebrowFr: 'Contrôle de gestion & conformité',
    eyebrowEn: 'Financial control & compliance',
    titleFr: 'Maîtrisez vos coûts matière, votre TVA et vos clôtures.',
    titleEn: 'Control food costs, VAT, and daily register closes.',
    descFr:
      'Déduction automatique des ingrédients via fiches techniques, bons fournisseurs, comptabilité SYSCOHADA, facturation B2B / FNE et exports CSV instantanés.',
    descEn:
      'Automatic recipe-based ingredient deduction, supplier purchase orders, SYSCOHADA exports, B2B/FNE invoicing, and cash audit trails.',
    img: '/src/assets/images/owner_tablet_operations_1798039238732.jpg',
    altFr: 'Propriétaire analysant les marges et ventes sur tablette',
    altEn: 'Owner reviewing sales and margins on tablet',
    ctaTo: '/tarifs',
    ctaFr: 'Comparer les offres finance',
    ctaEn: 'Compare finance plans',
    capabilities: [
      {
        titleFr: 'Fiches techniques & alertes seuil',
        titleEn: 'Recipe BOM & low-stock alerts',
        descFr: 'Chaque vente déduit vos matières premières et déclenche une alerte avant rupture.',
        descEn: 'Every sale deducts raw ingredients and warns before stockouts.',
      },
      {
        titleFr: 'Comptabilité SYSCOHADA & dépenses',
        titleEn: 'SYSCOHADA ledger & expenses',
        descFr: 'Suivi de trésorerie, fournisseurs, pertes et exports comptables prêts pour l’expert.',
        descEn: 'Cash flow, suppliers, wastage logs, and accountant-ready exports.',
      },
      {
        titleFr: 'Facturation B2B & certification FNE',
        titleEn: 'B2B invoicing & FNE compliance',
        descFr: 'Devis, proformas, factures entreprises et certification fiscale intégrée.',
        descEn: 'Proformas, corporate invoices, and certified fiscal stamping.',
      },
      {
        titleFr: 'Équipe, pointage PIN & paie',
        titleEn: 'Staff shifts, PIN login & payroll',
        descFr: 'Plannings, pointage par code PIN personnel et fiches de paie mensuelles.',
        descEn: 'Shift schedules, personal PIN sign-in, and monthly payroll slips.',
      },
    ],
  },
  {
    id: 'hotel',
    labelFr: 'Hôtel PMS & Multi-sites',
    labelEn: 'Hotel PMS & Multi-site',
    icon: BedDouble,
    eyebrowFr: 'Hôtellerie & groupes multi-établissements',
    eyebrowEn: 'Hospitality & multi-venue groups',
    titleFr: 'Un seul écosystème pour vos chambres et vos points de vente.',
    titleEn: 'One unified platform for rooms and every venue.',
    descFr:
      'Module PMS hôtelier intégré (chambres, séjours, check-in/out, ménage, folio) et pilotage multi-sites avec bascule d’établissement sans rechargement.',
    descEn:
      'Built-in hotel PMS (rooms, stays, check-in/out, housekeeping, folio) alongside reload-free multi-site switching.',
    img: '/src/assets/images/hotel_restaurant_lounge_1798039238165.jpg',
    altFr: 'Réception et lounge d’hôtel-restaurant contemporain',
    altEn: 'Contemporary boutique hotel lobby and dining lounge',
    ctaTo: '/contact?topic=hotel',
    ctaFr: 'Demander un devis Hôtel / Multi-sites',
    ctaEn: 'Request Hotel / Multi-site quote',
    capabilities: [
      {
        titleFr: 'Gestion des chambres & ménage',
        titleEn: 'Room status & housekeeping',
        descFr: 'Suivez les chambres disponibles, occupées, à nettoyer ou en maintenance en direct.',
        descEn: 'Track available, occupied, dirty, cleaning, and maintenance rooms live.',
      },
      {
        titleFr: 'Imputation restaurant sur chambre',
        titleEn: 'Direct POS room-charge',
        descFr: 'Transférez toute addition de salle ou room service sur le folio d’une chambre occupée.',
        descEn: 'Post restaurant and room-service bills directly onto occupied guest folios.',
      },
      {
        titleFr: 'Séjours, tarifs & check-out consolidé',
        titleEn: 'Stays, rates & unified checkout',
        descFr: 'Une facture finale claire regroupant hébergement, extras et consommations.',
        descEn: 'Single unified checkout bill combining accommodation and dining extras.',
      },
      {
        titleFr: 'Bascule multi-sites instantanée',
        titleEn: 'Instant multi-site switching',
        descFr: 'Pilotez plusieurs restaurants ou filiales depuis le même compte propriétaire.',
        descEn: 'Manage multiple venues or branches from one single owner account.',
      },
    ],
  },
];

export function FeaturesPage() {
  const { i18n } = useTranslation();
  const isEn = i18n.language.startsWith('en');
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab') as FeatureTabId | null;
  const validTab = FEATURE_GROUPS.some((g) => g.id === tabParam) ? tabParam! : 'service';
  const [activeTab, setActiveTab] = useState<FeatureTabId>(validTab);

  useEffect(() => {
    if (tabParam && FEATURE_GROUPS.some((g) => g.id === tabParam)) {
      setActiveTab(tabParam);
    }
  }, [tabParam]);

  const handleSelectTab = (id: FeatureTabId) => {
    setActiveTab(id);
    setSearchParams({ tab: id }, { replace: true });
  };

  const current = FEATURE_GROUPS.find((g) => g.id === activeTab) || FEATURE_GROUPS[0];

  return (
    <MarketingLayout>
      <SeoMeta
        title={
          isEn
            ? 'Features – POS, KDS, QR Menu, Stocks & Hotel PMS | Resto’MAX'
            : 'Fonctionnalités – POS, KDS, QR, Stocks & Hôtel PMS | Resto’MAX'
        }
        description={
          isEn
            ? 'Explore every Resto’MAX module: offline POS register, kitchen/bar KDS, table QR ordering, stock recipes, SYSCOHADA accounting, FNE invoicing, and hotel PMS.'
            : 'Découvrez tous les modules Resto’MAX : caisse POS hors-ligne, KDS cuisine/bar, menu QR, stocks, fiches techniques, SYSCOHADA, FNE et module hôtel PMS.'
        }
      />

      <section className="bg-[#0F172A] text-white border-b border-white/10 py-14 lg:py-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <p className="text-xs font-semibold text-[#2E8A73]">
            {isEn ? 'All modules in one platform' : 'Une seule plateforme modulaire'}
          </p>
          <h1 className="mt-2 text-3xl sm:text-4xl font-extrabold tracking-tight max-w-3xl text-balance">
            {isEn
              ? 'Built for every team, from the kitchen pass to the executive desk.'
              : 'Conçu pour chaque poste, de la passe cuisine au bureau de direction.'}
          </h1>
          <p className="mt-4 text-slate-300 max-w-2xl text-base leading-relaxed">
            {isEn
              ? 'Select a workflow below to inspect real features across dining, kitchen, delivery, finance, and hotel operations.'
              : 'Sélectionnez un métier ci-dessous pour explorer les fonctionnalités en salle, en cuisine, en livraison, en finance et en hôtellerie.'}
          </p>

          <div
            role="tablist"
            aria-label={isEn ? 'Feature categories' : 'Catégories de fonctionnalités'}
            className="mt-8 flex flex-wrap gap-2"
          >
            {FEATURE_GROUPS.map((grp) => {
              const Icon = grp.icon;
              const active = grp.id === activeTab;
              return (
                <button
                  key={grp.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleSelectTab(grp.id)}
                  className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[#1F6F5C] text-white'
                      : 'bg-white/8 text-slate-200 hover:bg-white/14'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{isEn ? grp.labelEn : grp.labelFr}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Active Category Editorial Spotlight */}
      <section className="py-16 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-6 rounded-2xl overflow-hidden bg-[#1D2623] min-h-[300px]">
              <ResilientImage
                src={current.img}
                alt={isEn ? current.altEn : current.altFr}
                className="w-full h-full object-cover"
                fallbackTitle={isEn ? current.labelEn : current.labelFr}
              />
            </div>

            <div className="lg:col-span-6 flex flex-col justify-center space-y-5">
              <p className="text-xs font-semibold text-[#1F6F5C]">
                {isEn ? current.eyebrowEn : current.eyebrowFr}
              </p>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-[#1D2623] tracking-tight leading-[1.15] text-balance">
                {isEn ? current.titleEn : current.titleFr}
              </h2>
              <p className="text-sm sm:text-base text-[#526071] leading-relaxed">
                {isEn ? current.descEn : current.descFr}
              </p>
              <div className="pt-2 flex flex-wrap items-center gap-4">
                <Link
                  to={current.ctaTo}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#1D2623] hover:bg-[#0F172A] text-white text-sm font-semibold transition-colors"
                >
                  <span>{isEn ? current.ctaEn : current.ctaFr}</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
                {current.id === 'hotel' && (
                  <Link
                    to="/?chambre=1"
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#1B5B4B] hover:bg-[#23725E] text-white text-sm font-semibold transition-colors"
                  >
                    <BedDouble className="w-4 h-4" />
                    <span>{isEn ? 'Test room booking' : 'Tester la réservation de chambre'}</span>
                  </Link>
                )}
                <Link
                  to="/inscription"
                  className="text-sm font-semibold text-[#185849] hover:text-[#9A3412] transition-colors"
                >
                  {isEn ? 'Start free trial' : 'Démarrer un essai'}
                </Link>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-6 border-t border-slate-200">
            {current.capabilities.map((cap, idx) => (
              <div key={cap.titleFr} className="space-y-1.5">
                <p className="text-xs font-mono font-semibold text-[#1B5B4B]">
                  0{idx + 1}.
                </p>
                <h3 className="text-base font-bold text-[#1D2623]">
                  {isEn ? cap.titleEn : cap.titleFr}
                </h3>
                <p className="text-sm text-[#526071] leading-relaxed">
                  {isEn ? cap.descEn : cap.descFr}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Complete Compact Overview Matrix */}
      <section className="py-16 bg-[#F5F5F1]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
            <div>
              <h2 className="text-2xl font-extrabold text-[#1D2623] tracking-tight">
                {isEn ? 'Jump to another area' : 'Explorer les autres domaines'}
              </h2>
              <p className="text-sm text-[#526071] mt-1">
                {isEn
                  ? 'Every module shares the same live database and server-verified calculations.'
                  : 'Tous les modules partagent la même base temps réel et des calculs sécurisés côté serveur.'}
              </p>
            </div>
            <Link
              to="/tarifs"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#1D2623] hover:text-[#1F6F5C] whitespace-nowrap"
            >
              <Building2 className="w-4 h-4 text-[#1F6F5C]" />
              <span>{isEn ? 'Compare plans & limits' : 'Comparer les formules & plafonds'}</span>
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {FEATURE_GROUPS.map((grp) => {
              const Icon = grp.icon;
              const isCurrent = grp.id === activeTab;
              return (
                <button
                  key={grp.id}
                  type="button"
                  onClick={() => {
                    handleSelectTab(grp.id);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className={`text-left p-5 rounded-xl border transition-colors cursor-pointer ${
                    isCurrent
                      ? 'bg-[#1D2623] text-white border-[#1D2623]'
                      : 'bg-white text-[#1D2623] border-slate-200 hover:border-[#1F6F5C]'
                  }`}
                >
                  <Icon
                    className={`w-5 h-5 ${isCurrent ? 'text-[#1F6F5C]' : 'text-[#526071]'}`}
                  />
                  <p className="mt-3 text-sm font-bold">
                    {isEn ? grp.labelEn : grp.labelFr}
                  </p>
                  <p
                    className={`mt-1 text-xs line-clamp-2 ${
                      isCurrent ? 'text-slate-300' : 'text-[#526071]'
                    }`}
                  >
                    {isEn ? grp.eyebrowEn : grp.eyebrowFr}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </section>
    </MarketingLayout>
  );
}
