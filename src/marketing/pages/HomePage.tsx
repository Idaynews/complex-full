import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  BedDouble,
  Building2,
  CalendarCheck,
  Minus,
  Plus,
  QrCode,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Truck,
  WifiOff,
} from 'lucide-react';
import { MotionConfig, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { MarketingLayout } from '../components/MarketingLayout';
import { SeoMeta } from '../components/SeoMeta';
import { InteractiveProductShowcase } from '../components/InteractiveProductShowcase';
import { PublicReservationModal } from '../components/PublicReservationModal';
import { PublicRoomReservationModal } from '../components/PublicRoomReservationModal';
import { ResilientImage } from '../../components/ResilientImage';
import { apiFetch } from '../../services/api';
import { formatFcfa } from '../../utils/format';
import type { Plan } from '../../types';

type GuestDishCategory = 'all' | 'mains' | 'drinks';
type DailyVolumeId = 'small' | 'medium' | 'high';
type ChannelMixId = 'floor' | 'omnichannel' | 'hotel';

const GUEST_DISHES = [
  {
    id: 'capitaine',
    category: 'mains' as const,
    nameFr: 'Capitaine braisé & attiéké',
    nameEn: 'Grilled sea bass & attiéké',
    price: 8500,
    prep: '18 min',
    img: '/src/assets/images/dish_capitaine_attieke_1795030466633.jpg',
  },
  {
    id: 'poulet',
    category: 'mains' as const,
    nameFr: 'Poulet braisé au feu de bois',
    nameEn: 'Wood-fired smoked chicken',
    price: 7000,
    prep: '15 min',
    img: '/src/assets/images/dish_poulet_braise_1795030475827.jpg',
  },
  {
    id: 'bissap',
    category: 'drinks' as const,
    nameFr: 'Bissap signature au gingembre',
    nameEn: 'Signature ginger hibiscus',
    price: 2500,
    prep: '3 min',
    img: '/src/assets/images/drink_bissap_signature_1795030467101.jpg',
  },
];

export function HomePage() {
  const { i18n, t } = useTranslation();
  const isEn = i18n.language.startsWith('en');
  const [searchParams] = useSearchParams();
  const [reservationOpen, setReservationOpen] = useState(false);
  const [roomReservationOpen, setRoomReservationOpen] = useState(false);
  const [dishFilter, setDishFilter] = useState<GuestDishCategory>('all');
  const [simCart, setSimCart] = useState<Record<string, number>>({ capitaine: 1 });
  const [dailyVolume, setDailyVolume] = useState<DailyVolumeId>('medium');
  const [channelMix, setChannelMix] = useState<ChannelMixId>('omnichannel');
  const [plans, setPlans] = useState<Plan[]>([]);

  useEffect(() => {
    if (searchParams.get('reserver') === '1') {
      setReservationOpen(true);
    }
    if (searchParams.get('chambre') === '1') {
      setRoomReservationOpen(true);
    }
  }, [searchParams]);

  useEffect(() => {
    let active = true;
    apiFetch<{ plans: Plan[] }>('/api/public/plans')
      .then((res) => {
        if (active && Array.isArray(res.plans)) {
          setPlans(res.plans.filter((p) => p.active !== false));
        }
      })
      .catch(() => {
        if (active) setPlans([]);
      });
    return () => {
      active = false;
    };
  }, []);

  const visibleDishes =
    dishFilter === 'all'
      ? GUEST_DISHES
      : GUEST_DISHES.filter((d) => d.category === dishFilter);

  const adjustSimDish = (id: string, delta: number) => {
    setSimCart((prev) => ({
      ...prev,
      [id]: Math.max(0, (prev[id] || 0) + delta),
    }));
  };

  const simItemCount = Object.values(simCart).reduce((acc, qty) => acc + qty, 0);
  const simTotalXof = GUEST_DISHES.reduce(
    (sum, dish) => sum + (simCart[dish.id] || 0) * dish.price,
    0,
  );

  const estimator = useMemo(() => {
    const covers = dailyVolume === 'small' ? 35 : dailyVolume === 'medium' ? 85 : 180;
    const stations = channelMix === 'hotel' ? 5 : channelMix === 'omnichannel' ? 4 : 2;
    const minutesSaved = Math.round(
      covers * (channelMix === 'hotel' ? 0.72 : channelMix === 'omnichannel' ? 0.65 : 0.45),
    );
    const desiredCode =
      channelMix === 'hotel' || dailyVolume === 'high'
        ? 'PREMIUM'
        : dailyVolume === 'small' && channelMix === 'floor'
          ? 'ESSENTIEL'
          : 'PROFESSIONNEL';

    const matchedPlan =
      plans.find((p) => p.code.toUpperCase() === desiredCode) ||
      plans.find((p) => p.code.toUpperCase().includes(desiredCode.slice(0, 3))) ||
      plans[0] ||
      null;

    const yearlySavings = matchedPlan
      ? Math.max(0, matchedPlan.priceMonthlyXof * 12 - matchedPlan.priceYearlyXof)
      : 0;

    return {
      covers,
      stations,
      minutesSaved,
      desiredCode,
      matchedPlan,
      yearlySavings,
      fallbackLabel:
        desiredCode === 'ESSENTIEL'
          ? isEn
            ? 'Essentiel · Dining & Counter'
            : 'Formule Essentiel · Salle & Caisse'
          : desiredCode === 'PREMIUM'
            ? isEn
              ? 'Premium · Multi-site, FNE & Hotel PMS'
              : 'Formule Premium · Multi-sites, FNE & Hôtel PMS'
            : isEn
              ? 'Professionnel · POS, KDS & QR Ordering'
              : 'Formule Professionnel · Caisse, KDS & QR',
    };
  }, [channelMix, dailyVolume, isEn, plans]);

  const venuePlaybooks = isEn
    ? [
        {
          index: '01',
          venue: 'Grill & Casual Dining',
          focus: 'High-speed counter & wood-fired kitchen',
          detail:
            'Split orders automatically between hot grill and cold bar, accept Wave + cash side by side, and keep taking tickets during Wi-Fi drops.',
          linkTo: '/fonctionnalites?tab=service',
        },
        {
          index: '02',
          venue: 'Brasserie & Lounge',
          focus: 'Terrace QR ordering & table management',
          detail:
            'Guests scan tabletop QR codes for extra rounds while servers track live table status, transfers, and split bills by item or equal share.',
          linkTo: '/fonctionnalites?tab=omnichannel',
        },
        {
          index: '03',
          venue: 'Hotel-Restaurant (PMS)',
          focus: 'Rooms, stays & direct room-charge',
          detail:
            'Manage room inventory, check-in/out, housekeeping notes, and charge dining or room-service bills straight to the guest folio.',
          linkTo: '/fonctionnalites?tab=hotel',
        },
        {
          index: '04',
          venue: 'Multi-site Groups',
          focus: 'Consolidated oversight across venues',
          detail:
            'Switch between locations in one click without reloading, enforce role-based PIN permissions, and audit every register close in FCFA.',
          linkTo: '/fonctionnalites?tab=finance',
        },
      ]
    : [
        {
          index: '01',
          venue: 'Maquis, Braisé & Comptoir',
          focus: 'Cadence rapide et zéro bon égaré',
          detail:
            'Routage automatique entre grillade/cuisine et bar, encaissement Wave + espèces en une fois, et continuité hors-ligne si la connexion coupe.',
          linkTo: '/fonctionnalites?tab=service',
        },
        {
          index: '02',
          venue: 'Brasserie, Café & Lounge',
          focus: 'Terrasse, QR code et addition partagée',
          detail:
            'Les clients commandent une tournée supplémentaire via QR code à table tandis que la salle gère transferts, divisions par articles et parts égales.',
          linkTo: '/fonctionnalites?tab=omnichannel',
        },
        {
          index: '03',
          venue: 'Hôtel-Restaurant (PMS intégré)',
          focus: 'Chambres, séjours & imputation folio',
          detail:
            'Suivi des chambres (occupée, propre, ménage, maintenance), check-in/out et imputation directe des additions restaurant sur la note de chambre.',
          linkTo: '/fonctionnalites?tab=hotel',
        },
        {
          index: '04',
          venue: 'Groupes & Multi-sites',
          focus: 'Pilotage consolidé en FCFA',
          detail:
            'Basculez entre vos établissements sans rechargement, séparez les droits par code PIN et tracez chaque clôture de caisse, remise et facture FNE.',
          linkTo: '/fonctionnalites?tab=finance',
        },
      ];

  return (
    <MotionConfig reducedMotion="user">
      <MarketingLayout>
        <SeoMeta
          title={
            isEn
              ? 'Resto’MAX – Restaurant & Hotel-Restaurant SaaS in FCFA'
              : 'Resto’MAX – Logiciel SaaS restaurant & hôtel en FCFA'
          }
          description={
            isEn
              ? 'Run POS, offline register, kitchen/bar KDS, table QR menus, stock recipes, FNE invoicing, and hotel PMS from one unified platform built for West Africa.'
              : 'Pilotez caisse POS hors-ligne, KDS cuisine/bar, menu QR, stocks, fiches techniques, FNE et module hôtel PMS depuis une seule plateforme en FCFA.'
          }
        />

        {/* Band 1: Focused High-Contrast Hero */}
        <section className="bg-[#0F172A] text-white border-b border-white/10">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-14 lg:pt-16 lg:pb-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                className="lg:col-span-6 flex flex-col justify-center"
              >
                <p className="text-xs font-semibold text-[#2E8A73] mb-3">
                  {t('marketing.landing.heroKicker')}
                </p>

                <h1 className="text-[clamp(2.25rem,4.2vw,3.6rem)] font-extrabold text-white tracking-[-0.03em] leading-[1.06] text-balance">
                  {isEn ? (
                    <>
                      One platform to run your{' '}
                      <span className="text-[#1F6F5C]">restaurant</span>, kitchen, and
                      register in FCFA.
                    </>
                  ) : (
                    <>
                      Un seul outil pour piloter votre{' '}
                      <span className="text-[#1F6F5C]">restaurant</span>, votre cuisine et
                      vos encaissements.
                    </>
                  )}
                </h1>

                <p className="mt-5 text-base sm:text-[17px] text-slate-300 leading-[1.6] max-w-xl">
                  {isEn
                    ? 'POS counter with offline continuity, live KDS kitchen/bar screens, QR table ordering, recipe-linked stock control, FNE invoicing, and integrated hotel PMS.'
                    : 'Caisse POS avec mode hors-ligne, écrans KDS cuisine & bar, menu QR à table, stocks liés aux recettes, facturation FNE et module hôtel PMS intégré.'}
                </p>

                <div className="mt-8 flex flex-wrap items-center gap-5">
                  <Link
                    to="/inscription"
                    className="group inline-flex items-center gap-2.5 px-6 py-3.5 rounded-lg bg-[#1F6F5C] hover:bg-[#185849] text-white font-semibold text-sm transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>{t('marketing.landing.heroPrimaryCta')}</span>
                    <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                  <Link
                    to="/demonstration"
                    className="inline-flex items-center gap-2 text-sm font-semibold text-slate-200 hover:text-[#1F6F5C] transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>{isEn ? 'Explore live demo' : 'Explorer la démo interactive'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>

                {/* Unboxed compatibility / trust markers */}
                <div className="mt-10 pt-6 border-t border-white/10">
                  <p className="text-xs text-slate-400">
                    {isEn ? 'Built for West Africa (UEMOA)' : 'Pensé pour la Côte d’Ivoire & la zone UEMOA'}
                  </p>
                  <p className="mt-2 text-xs font-semibold text-slate-200 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                    <span>Wave</span>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span>Orange Money</span>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span>MTN MoMo</span>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span>{isEn ? 'Certified FNE' : 'Facturation FNE'}</span>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span>{isEn ? 'Offline POS' : 'POS hors-ligne'}</span>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span>{isEn ? 'Hotel PMS' : 'Hôtel PMS'}</span>
                  </p>
                </div>
              </motion.div>

              <motion.div
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: 0.05, ease: [0.16, 1, 0.3, 1] }}
                className="lg:col-span-6 flex flex-col"
              >
                <div className="relative flex-1 min-h-[360px] lg:min-h-[440px] rounded-2xl overflow-hidden bg-[#1D2623] border border-white/15">
                  <ResilientImage
                    src="/src/assets/images/editorial_abidjan_bistro_1797162683836.jpg"
                    alt={t('marketing.heroImgAlt')}
                    className="w-full h-full object-cover"
                    fallbackTitle="Resto’MAX"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0B111E]/90 via-[#0B111E]/25 to-transparent pointer-events-none" />
                  <div className="absolute bottom-5 left-5 right-5 grid grid-cols-3 gap-4 pt-4 border-t border-white/15">
                    <div>
                      <p className="font-mono text-lg sm:text-xl font-extrabold text-white tabular-nums">
                        {isEn ? '6 roles' : '6 rôles'}
                      </p>
                      <p className="text-[11px] text-slate-300 mt-0.5">
                        {isEn ? 'Waiter to owner' : 'Serveur au gérant'}
                      </p>
                    </div>
                    <div>
                      <p className="font-mono text-lg sm:text-xl font-extrabold text-[#2E8A73] tabular-nums">
                        17 modules
                      </p>
                      <p className="text-[11px] text-slate-300 mt-0.5">
                        {isEn ? 'POS, KDS, QR & PMS' : 'POS, KDS, QR & PMS'}
                      </p>
                    </div>
                    <div>
                      <p className="font-mono text-lg sm:text-xl font-extrabold text-[#1F6F5C] tabular-nums">
                        FCFA
                      </p>
                      <p className="text-[11px] text-slate-300 mt-0.5">
                        {isEn ? 'Server-verified math' : 'Totaux vérifiés'}
                      </p>
                    </div>
                  </div>
                </div>
              </motion.div>
            </div>
          </div>
        </section>

        {/* Quiet Single-Row Guest Shortcuts (preserves E2E data-testids without sticky chrome) */}
        <section className="bg-white border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs font-semibold text-[#526071]">
              {isEn
                ? 'Want to experience the customer journey right now?'
                : 'Testez immédiatement le parcours client sur l’établissement de démonstration :'}
            </p>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Link
                to="/commander"
                data-testid="open-click-collect-btn"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#F5F5F1] border border-slate-200 hover:border-[#1F6F5C] text-xs font-semibold text-[#1D2623] transition-colors whitespace-nowrap"
              >
                <ShoppingBag className="w-3.5 h-3.5 text-[#185849]" />
                <span>{t('marketing.landing.guestClickCollect')}</span>
              </Link>
              <Link
                to="/commander?mode=delivery"
                data-testid="open-delivery-btn"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#F5F5F1] border border-slate-200 hover:border-[#23725E] text-xs font-semibold text-[#1D2623] transition-colors whitespace-nowrap"
              >
                <Truck className="w-3.5 h-3.5 text-[#1B5B4B]" />
                <span>{t('marketing.landing.guestDelivery')}</span>
              </Link>
              <button
                type="button"
                onClick={() => setReservationOpen(true)}
                data-testid="open-reservation-modal-btn"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1D2623] hover:bg-[#0F172A] text-xs font-semibold text-white transition-colors whitespace-nowrap cursor-pointer"
              >
                <CalendarCheck className="w-3.5 h-3.5 text-[#1F6F5C]" />
                <span>{t('marketing.landing.guestReserve')}</span>
              </button>
              <button
                type="button"
                onClick={() => setRoomReservationOpen(true)}
                data-testid="open-room-reservation-btn"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1B5B4B] hover:bg-[#23725E] text-xs font-semibold text-white transition-colors whitespace-nowrap cursor-pointer"
              >
                <BedDouble className="w-3.5 h-3.5 text-white" />
                <span>{isEn ? 'Book a room' : 'Réserver une chambre'}</span>
              </button>
            </div>
          </div>
        </section>

        {/* Band 2: Interactive Connected 4-Station Service Flow */}
        <InteractiveProductShowcase />

        {/* Band 3: Omnichannel QR Menu & Click & Collect */}
        <section id="omnichannel" className="bg-[#111926] text-white py-20 lg:py-24">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-14 items-center">
              <div className="lg:col-span-5 space-y-6">
                <p className="text-xs font-semibold text-[#1F6F5C]">
                  {t('marketing.landing.omnichannelEyebrow')}
                </p>
                <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-[1.12] text-balance">
                  {t('marketing.landing.omnichannelTitle')}
                </h2>
                <p className="text-slate-300 text-base leading-relaxed">
                  {t('marketing.landing.omnichannelDesc')}
                </p>

                <div className="pt-2 space-y-4 border-t border-white/10">
                  <div className="flex items-start gap-3 pt-3">
                    <QrCode className="w-5 h-5 text-[#1F6F5C] shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-bold text-white">
                        {isEn ? 'Fixed Table QR Menu' : 'Menu QR fixe à table'}
                      </p>
                      <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                        {isEn
                          ? 'Guests order extra rounds directly from their seat without waiting.'
                          : 'Vos convives ajoutent boissons et desserts sans attendre la disponibilité du serveur.'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <ShoppingBag className="w-5 h-5 text-[#2E8A73] shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-bold text-white">
                        {isEn ? 'Click & Collect & Local Delivery' : 'Click & Collect & Livraison'}
                      </p>
                      <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                        {isEn
                          ? 'Accept online orders settled directly to your restaurant account.'
                          : 'Recevez des commandes à emporter ou à livrer avec paiement Mobile Money direct.'}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="pt-2 flex flex-wrap items-center gap-5">
                  <Link
                    to="/q/sillage-table-01-v1"
                    className="group inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-[#1F6F5C] hover:bg-[#185849] text-white text-sm font-semibold transition-colors whitespace-nowrap"
                  >
                    <span>{t('marketing.mod2Cta')}</span>
                    <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                  <Link
                    to="/commander"
                    className="text-sm font-semibold text-slate-200 hover:text-white underline underline-offset-4 whitespace-nowrap"
                  >
                    {isEn ? 'Open Click & Collect' : 'Voir le Click & Collect'}
                  </Link>
                </div>
              </div>

              <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-12 gap-5 items-stretch">
                <div className="sm:col-span-5 rounded-2xl overflow-hidden bg-[#1D2623] border border-white/10 min-h-[260px]">
                  <ResilientImage
                    src="/src/assets/images/qr_table_terrace_1797162681080.jpg"
                    alt={isEn ? 'Table QR stand in terrace' : 'Chevalet QR code et boisson bissap en terrasse'}
                    className="w-full h-full object-cover"
                    fallbackTitle="Menu QR"
                  />
                </div>

                <div className="sm:col-span-7 rounded-2xl bg-[#1D2623] border border-white/10 p-5 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
                      <div>
                        <p className="text-xs font-mono text-[#2E8A73]">
                          {isEn ? 'Table T01 · Terrace' : 'Table T01 · Terrasse'}
                        </p>
                        <p className="text-sm font-bold text-white mt-0.5">
                          Le Sillage Lagune
                        </p>
                      </div>
                      <div className="inline-flex rounded-lg bg-white/6 p-0.5 text-xs font-semibold">
                        {(
                          [
                            { id: 'all', label: isEn ? 'All' : 'Tout' },
                            { id: 'mains', label: isEn ? 'Mains' : 'Plats' },
                            { id: 'drinks', label: isEn ? 'Drinks' : 'Boissons' },
                          ] as const
                        ).map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setDishFilter(tab.id)}
                            className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                              dishFilter === tab.id
                                ? 'bg-[#1F6F5C] text-white'
                                : 'text-slate-300 hover:text-white'
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="mt-4 space-y-3">
                      {visibleDishes.map((dish) => {
                        const qty = simCart[dish.id] || 0;
                        return (
                          <div
                            key={dish.id}
                            className="flex items-center gap-3 p-2.5 rounded-xl bg-white/[0.04] border border-white/8"
                          >
                            <div className="w-14 h-14 rounded-lg overflow-hidden shrink-0 bg-[#111926]">
                              <ResilientImage
                                src={dish.img}
                                alt={isEn ? dish.nameEn : dish.nameFr}
                                className="w-full h-full object-cover"
                                fallbackTitle={dish.nameFr}
                              />
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-bold text-white truncate">
                                {isEn ? dish.nameEn : dish.nameFr}
                              </p>
                              <p className="text-xs text-slate-400 truncate mt-0.5">
                                {dish.prep} ·{' '}
                                <span className="font-mono font-semibold text-[#1F6F5C] tabular-nums">
                                  {dish.price.toLocaleString('fr-FR')} FCFA
                                </span>
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {qty > 0 && (
                                <button
                                  type="button"
                                  aria-label={isEn ? 'Remove one' : 'Retirer'}
                                  onClick={() => adjustSimDish(dish.id, -1)}
                                  className="w-7 h-7 rounded-md bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
                                >
                                  <Minus className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {qty > 0 && (
                                <span className="w-5 text-center font-mono text-xs font-bold tabular-nums text-white">
                                  {qty}
                                </span>
                              )}
                              <button
                                type="button"
                                aria-label={isEn ? 'Add to preview order' : 'Ajouter à la simulation'}
                                onClick={() => adjustSimDish(dish.id, 1)}
                                className="w-7 h-7 rounded-md bg-[#1F6F5C] hover:bg-[#185849] text-white flex items-center justify-center transition-colors cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs">
                      <p className="text-slate-400">
                        {simItemCount > 0
                          ? isEn
                            ? `${simItemCount} item(s) in preview`
                            : `${simItemCount} article(s) sélectionnés`
                          : isEn
                            ? 'Tap + to test live ordering'
                            : 'Cliquez sur + pour simuler une commande'}
                      </p>
                      <p className="font-mono text-sm font-bold text-white tabular-nums mt-0.5">
                        {simTotalXof.toLocaleString('fr-FR')} FCFA
                      </p>
                    </div>
                    <Link
                      to="/q/sillage-table-01-v1"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2E8A73] hover:bg-[#23725E] text-[#111926] font-bold text-xs transition-colors whitespace-nowrap shrink-0"
                    >
                      <span>{isEn ? 'Open live QR menu' : 'Ouvrir le menu QR réel'}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Band 4: Hotel-Restaurant PMS & Multi-site Control (New Editorial Band) */}
        <section className="py-20 lg:py-24 bg-white border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
              <div className="lg:col-span-7 rounded-2xl overflow-hidden bg-[#1D2623] min-h-[300px]">
                <ResilientImage
                  src="/src/assets/images/hotel_restaurant_lounge_1798039238165.jpg"
                  alt={isEn ? 'Contemporary boutique hotel reception and dining lounge' : 'Réception et lounge d’hôtel-restaurant contemporain à Abidjan'}
                  className="w-full h-full object-cover"
                  fallbackTitle="Hotel PMS"
                />
              </div>
              <div className="lg:col-span-5 flex flex-col justify-center space-y-5">
                <p className="inline-flex items-center gap-2 text-xs font-semibold text-[#1B5B4B]">
                  <BedDouble className="w-4 h-4" />
                  <span>{isEn ? 'Integrated Hotel PMS' : 'Module Hôtel-Restaurant (PMS)'}</span>
                </p>
                <h2 className="text-3xl font-extrabold text-[#1D2623] tracking-tight leading-[1.15] text-balance">
                  {isEn
                    ? 'Connect dining bills directly to hotel rooms.'
                    : 'Reliez directement votre restaurant à vos chambres.'}
                </h2>
                <p className="text-sm sm:text-base text-[#526071] leading-relaxed">
                  {isEn
                    ? 'Manage room types, guest stays, check-in/out, and housekeeping notes alongside your POS. Cashiers can charge any dining or room-service ticket straight to an occupied room folio.'
                    : 'Gérez types de chambres, séjours, arrivées/départs et statut ménage dans la même interface que la caisse. Vos équipes imputent une addition restaurant ou un room service sur la chambre occupée en un clic.'}
                </p>
                <div className="pt-2 flex flex-wrap items-center gap-5">
                  <button
                    type="button"
                    onClick={() => setRoomReservationOpen(true)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#1B5B4B] hover:bg-[#23725E] text-white text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <BedDouble className="w-4 h-4" />
                    <span>{isEn ? 'Book a room live' : 'Réserver une chambre'}</span>
                  </button>
                  <Link
                    to="/fonctionnalites?tab=hotel"
                    className="inline-flex items-center gap-2 text-sm font-semibold text-[#1D2623] hover:text-[#1F6F5C] transition-colors whitespace-nowrap"
                  >
                    <span>{isEn ? 'Discover the Hotel PMS module' : 'Découvrir le module Hôtel PMS'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch pt-8 border-t border-slate-200">
              <div className="lg:col-span-5 flex flex-col justify-center space-y-5 order-2 lg:order-1">
                <p className="inline-flex items-center gap-2 text-xs font-semibold text-[#185849]">
                  <Building2 className="w-4 h-4" />
                  <span>{isEn ? 'Multi-site & Executive View' : 'Multi-sites & Pilotage gérant'}</span>
                </p>
                <h2 className="text-3xl font-extrabold text-[#1D2623] tracking-tight leading-[1.15] text-balance">
                  {isEn
                    ? 'Oversee revenue, margins, and teams across every venue.'
                    : 'Pilotez vos marges, caisses et équipes sans ressaisie.'}
                </h2>
                <p className="text-sm sm:text-base text-[#526071] leading-relaxed">
                  {isEn
                    ? 'Switch between branches instantly, compare daily sales, review critical stock alerts, and export SYSCOHADA-ready accounting summaries in seconds.'
                    : 'Basculez entre vos points de vente en un instant, surveillez les stocks critiques avant le coup de feu et exportez vos écritures comptables SYSCOHADA et journaux FNE.'}
                </p>
                <div className="pt-2">
                  <Link
                    to="/demonstration"
                    className="inline-flex items-center gap-2 text-sm font-semibold text-[#1D2623] hover:text-[#1F6F5C] transition-colors"
                  >
                    <span>{isEn ? 'Try the owner dashboard demo' : 'Voir le tableau de bord gérant'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              </div>
              <div className="lg:col-span-7 rounded-2xl overflow-hidden bg-[#1D2623] min-h-[300px] order-1 lg:order-2">
                <ResilientImage
                  src="/src/assets/images/owner_tablet_operations_1798039238732.jpg"
                  alt={isEn ? 'Restaurant owner reviewing daily sales on tablet' : 'Gérante de restaurant consultant ses ventes du jour sur tablette'}
                  className="w-full h-full object-cover"
                  fallbackTitle="Pilotage multi-sites"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Band 5: Live Plan-Connected Estimator + Venue Use Cases */}
        <section id="impact" className="py-20 lg:py-24 bg-[#F5F5F1]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-20">
            {/* Live Plan-Connected Volume Estimator */}
            <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-6 space-y-5">
                <div>
                  <p className="text-xs font-semibold text-[#185849]">
                    {isEn ? 'Configuration sizing' : 'Dimensionnement rapide'}
                  </p>
                  <h2 className="text-2xl sm:text-3xl font-extrabold text-[#1D2623] tracking-tight mt-1 text-balance">
                    {isEn
                      ? 'Find the right plan for your service volume'
                      : 'Trouvez l’offre adaptée à votre établissement'}
                  </h2>
                </div>

                <div className="space-y-4">
                  <div>
                    <p className="text-xs font-semibold text-[#526071] mb-2">
                      {isEn ? 'Daily covers' : 'Couverts par jour'}
                    </p>
                    <div className="inline-flex flex-wrap gap-1.5 p-1 rounded-xl bg-[#F5F5F1] border border-slate-200">
                      {(
                        [
                          { id: 'small', label: isEn ? '20–50 / day' : '20–50 / jour' },
                          { id: 'medium', label: isEn ? '50–120 / day' : '50–120 / jour' },
                          { id: 'high', label: isEn ? '120+ / day' : '120+ / jour' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setDailyVolume(opt.id)}
                          className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                            dailyVolume === opt.id
                              ? 'bg-[#1D2623] text-white'
                              : 'text-[#526071] hover:text-[#1D2623]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-[#526071] mb-2">
                      {isEn ? 'Active setup' : 'Activité & canaux'}
                    </p>
                    <div className="inline-flex flex-wrap gap-1.5 p-1 rounded-xl bg-[#F5F5F1] border border-slate-200">
                      {(
                        [
                          { id: 'floor', label: isEn ? 'Dining + Counter' : 'Salle + Comptoir' },
                          { id: 'omnichannel', label: isEn ? 'Dining + QR + Delivery' : 'Salle + QR + Livraison' },
                          { id: 'hotel', label: isEn ? 'Hotel-Restaurant (PMS)' : 'Hôtel-Restaurant / Multi-sites' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setChannelMix(opt.id)}
                          className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                            channelMix === opt.id
                              ? 'bg-[#1F6F5C] text-white'
                              : 'text-[#526071] hover:text-[#1D2623]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-6 bg-[#1D2623] text-white rounded-xl p-6 sm:p-8 flex flex-col justify-between gap-6">
                <div className="grid grid-cols-2 gap-6">
                  <div>
                    <p className="text-xs text-slate-400">
                      {isEn ? 'Estimated rush time saved' : 'Temps gagné par jour'}
                    </p>
                    <p className="font-mono text-3xl font-extrabold text-[#1F6F5C] tabular-nums mt-1">
                      {estimator.minutesSaved} min
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-400">
                      {isEn ? 'Synced stations' : 'Postes synchronisés'}
                    </p>
                    <p className="font-mono text-3xl font-extrabold text-[#2E8A73] tabular-nums mt-1">
                      {estimator.stations} {isEn ? 'posts' : 'postes'}
                    </p>
                  </div>
                </div>

                <div className="pt-5 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <p className="text-xs text-slate-400">
                      {isEn ? 'Recommended offer' : 'Offre recommandée'}
                    </p>
                    <p className="text-base font-bold text-white mt-0.5">
                      {estimator.matchedPlan ? estimator.matchedPlan.name : estimator.fallbackLabel}
                    </p>
                    {estimator.matchedPlan && (
                      <p className="text-xs text-slate-300 mt-1 tabular-nums">
                        {formatFcfa(estimator.matchedPlan.priceMonthlyXof)} / {isEn ? 'mo' : 'mois'}
                        {estimator.yearlySavings > 0
                          ? ` · ${formatFcfa(estimator.yearlySavings)} ${isEn ? 'saved/yr' : 'économisés / an'}`
                          : ''}
                      </p>
                    )}
                  </div>
                  <Link
                    to={
                      estimator.matchedPlan
                        ? `/inscription?plan=${estimator.matchedPlan.code}`
                        : '/tarifs'
                    }
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#1F6F5C] hover:bg-[#185849] text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>
                      {estimator.matchedPlan
                        ? isEn
                          ? `Start ${estimator.matchedPlan.name}`
                          : `Essayer ${estimator.matchedPlan.name}`
                        : t('marketing.pricingOffers')}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            </div>

            {/* Venue Playbooks (replaces fake demo testimonials) */}
            <div>
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-8 border-b border-slate-200">
                <div>
                  <h2 className="text-3xl font-extrabold text-[#1D2623] tracking-tight">
                    {isEn ? 'Built for every hospitality format' : 'Pensé pour chaque format d’établissement'}
                  </h2>
                  <p className="text-sm text-[#526071] mt-2 max-w-xl">
                    {isEn
                      ? 'Configure only the modules your team needs today, then unlock KDS, FNE, multi-site, or hotel PMS as you grow.'
                      : 'Activez uniquement les modules utiles à votre salle aujourd’hui, puis ouvrez KDS, FNE, multi-sites ou hôtel PMS selon votre croissance.'}
                  </p>
                </div>
                <Link
                  to="/fonctionnalites"
                  className="inline-flex items-center gap-2 text-sm font-semibold text-[#1D2623] hover:text-[#185849] transition-colors whitespace-nowrap shrink-0"
                >
                  <span>{isEn ? 'Compare all modules' : 'Voir tous les modules'}</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>

              <div className="mt-10 grid grid-cols-1 md:grid-cols-2 gap-6">
                {venuePlaybooks.map((item) => (
                  <Link
                    key={item.index}
                    to={item.linkTo}
                    className="group bg-white rounded-2xl border border-slate-200 hover:border-[#1F6F5C] p-6 sm:p-7 flex flex-col justify-between transition-colors"
                  >
                    <div>
                      <p className="text-xs font-semibold text-[#1F6F5C] tabular-nums">
                        {item.index}. {item.focus}
                      </p>
                      <h3 className="text-xl font-bold text-[#1D2623] mt-2">
                        {item.venue}
                      </h3>
                      <p className="text-sm text-[#526071] mt-2.5 leading-relaxed">
                        {item.detail}
                      </p>
                    </div>
                    <span className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D2623] group-hover:text-[#1F6F5C] transition-colors">
                      <span>{isEn ? 'Explore workflow' : 'Voir le parcours'}</span>
                      <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </Link>
                ))}
              </div>

              {/* Quiet 3-column Hardware & Reliability Guarantees */}
              <div className="mt-14 pt-10 border-t border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-8">
                <div className="flex items-start gap-3.5">
                  <Smartphone className="w-5 h-5 text-[#185849] shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-bold text-[#1D2623]">
                      {isEn ? 'Works on existing hardware' : 'Compatible avec vos tablettes & PC'}
                    </h3>
                    <p className="text-xs text-[#526071] mt-1 leading-relaxed">
                      {isEn
                        ? 'Run POS and kitchen displays from any Android tablet, iPad, or desktop browser.'
                        : 'Aucune caisse propriétaire imposée : lancez le service sur tablette, PC ou mobile.'}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3.5">
                  <WifiOff className="w-5 h-5 text-[#1B5B4B] shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-bold text-[#1D2623]">
                      {isEn ? 'Offline POS vault' : 'Coffre POS hors-ligne chiffré'}
                    </h3>
                    <p className="text-xs text-[#526071] mt-1 leading-relaxed">
                      {isEn
                        ? 'Keep taking orders if Wi-Fi drops; queued tickets sync safely when back online.'
                        : 'Continuez l’encaissement et la prise de commande même si la connexion flanche.'}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3.5">
                  <ShieldCheck className="w-5 h-5 text-[#1D2623] shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-bold text-[#1D2623]">
                      {isEn ? 'Server-verified accounting' : 'Calculs & totaux sécurisés serveur'}
                    </h3>
                    <p className="text-xs text-[#526071] mt-1 leading-relaxed">
                      {isEn
                        ? 'Every discount, VAT line, and cash register close is logged with full traceability.'
                        : 'Remises, TVA paramétrable et clôture de caisse tracées sans manipulation possible.'}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Closing Editorial CTA */}
        <section className="bg-[#1D2623] text-white py-20 lg:py-24 border-t border-white/10">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
            <div className="max-w-xl">
              <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-balance">
                {t('marketing.landing.closingHeadline')}
              </h2>
              <p className="mt-3 text-slate-300 text-base leading-relaxed">
                {t('marketing.landing.closingDesc')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4 shrink-0">
              <Link
                to="/inscription"
                className="group inline-flex items-center gap-2 px-6 py-3.5 rounded-lg bg-[#1F6F5C] hover:bg-[#185849] text-white font-semibold text-sm transition-colors whitespace-nowrap"
              >
                <span>{t('marketing.ctaCreate')}</span>
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
              </Link>
              <Link
                to="/contact"
                className="px-6 py-3.5 rounded-lg border border-white/25 hover:bg-white/10 text-white font-semibold text-sm transition-colors whitespace-nowrap"
              >
                {t('marketing.ctaContact')}
              </Link>
            </div>
          </div>
        </section>

        <PublicReservationModal
          open={reservationOpen}
          onClose={() => setReservationOpen(false)}
        />
        <PublicRoomReservationModal
          open={roomReservationOpen}
          onClose={() => setRoomReservationOpen(false)}
        />
      </MarketingLayout>
    </MotionConfig>
  );
}
