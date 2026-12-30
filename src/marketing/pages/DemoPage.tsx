import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  ChefHat,
  CreditCard,
  LayoutDashboard,
  QrCode,
  ShoppingBag,
} from 'lucide-react';
import { MarketingLayout } from '../components/MarketingLayout';
import { SeoMeta } from '../components/SeoMeta';
import { apiFetch } from '../../services/api';
import { useToast } from '../../components/Toast';

const DEMO_ROLES = [
  {
    id: 'owner',
    icon: LayoutDashboard,
    titleFr: 'Propriétaire & Pilotage',
    titleEn: 'Owner & Analytics',
    account: 'proprietaire@lesillage.ci',
    descFr: 'Tableau de bord en onglets, marges, stocks, facturation FNE et module Hôtel PMS.',
    descEn: 'Tabbed dashboard, margins, stocks, FNE invoicing, and Hotel PMS module.',
    to: '/connexion',
    ctaFr: 'Ouvrir en mode Gérant',
    ctaEn: 'Launch Owner view',
  },
  {
    id: 'pos',
    icon: CreditCard,
    titleFr: 'Caisse POS tactile',
    titleEn: 'Touch POS Register',
    account: 'caisse@lesillage.ci',
    descFr: 'Plan de salle, paiements mixtes Wave/espèces, coupures FCFA rapides et calcul de monnaie.',
    descEn: 'Floor map, split Wave/cash checkout, quick XOF denominations, and change calculator.',
    to: '/connexion',
    ctaFr: 'Ouvrir en mode Caisse',
    ctaEn: 'Launch POS view',
  },
  {
    id: 'kds',
    icon: ChefHat,
    titleFr: 'Cuisine & Bar (KDS)',
    titleEn: 'Kitchen & Bar (KDS)',
    account: 'cuisine@lesillage.ci',
    descFr: 'Bons chronométrés par poste, mode plein écran tablette, carillon sonore et annulation 5s.',
    descEn: 'Timed station tickets, tablet fullscreen mode, audio chime, and 5s undo bar.',
    to: '/connexion',
    ctaFr: 'Ouvrir en mode Cuisine',
    ctaEn: 'Launch KDS view',
  },
  {
    id: 'qr',
    icon: QrCode,
    titleFr: 'Menu QR à table (client)',
    titleEn: 'Guest Table QR Menu',
    account: null,
    descFr: 'Parcours sans inscription : scannez la table T01, ajoutez des plats et suivez la commande.',
    descEn: 'No login required: browse table T01, customize dishes, and track live status.',
    to: '/q/sillage-table-01-v1',
    ctaFr: 'Tester la Table T01',
    ctaEn: 'Open Table T01',
  },
  {
    id: 'cc',
    icon: ShoppingBag,
    titleFr: 'Click & Collect / Livraison',
    titleEn: 'Click & Collect / Delivery',
    account: null,
    descFr: 'Commande à emporter ou en livraison avec sélection de zone et créneau de retrait.',
    descEn: 'Takeaway or delivery checkout with zone fees and pickup slot selection.',
    to: '/commander',
    ctaFr: 'Tester la commande en ligne',
    ctaEn: 'Open online ordering',
  },
];

const UEMOA_CITIES = [
  'Abidjan',
  'Yamoussoukro',
  'Bouaké',
  'San-Pédro',
  'Grand-Bassam',
  'Dakar',
  'Cotonou',
  'Lomé',
  'Ouagadougou',
  'Bamako',
];

export function DemoPage() {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language.startsWith('en');
  const { notify } = useToast();
  const [selectedRole, setSelectedRole] = useState('owner');
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    restaurantName: '',
    city: 'Abidjan',
    venueType: 'Restaurant / Bistrot',
    message: '',
    website: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const activeRole = DEMO_ROLES.find((r) => r.id === selectedRole) || DEMO_ROLES[0];
  const ActiveIcon = activeRole.icon;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload = {
        fullName: form.fullName,
        email: form.email,
        phone: form.phone,
        restaurantName: form.restaurantName,
        city: form.city,
        message: form.message
          ? `[${form.venueType}] ${form.message}`
          : `[${form.venueType}] Demande de démonstration guidée`,
        website: form.website,
      };
      await apiFetch('/api/public/demo-requests', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setSubmitted(true);
      notify(t('marketingPages.demo.submittedToast'), 'success');
    } catch (err) {
      notify(
        err instanceof Error
          ? err.message
          : t('marketingPages.demo.submitErrorToast'),
        'error',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <MarketingLayout>
      <SeoMeta
        title={
          isEn
            ? 'Interactive Demo & Walkthrough | Resto’MAX'
            : 'Démonstration interactive | Resto’MAX'
        }
        description={
          isEn
            ? 'Launch Resto’MAX in Owner, POS Cashier, Kitchen KDS, or Guest QR mode—or book a guided walkthrough for your restaurant or hotel.'
            : 'Testez Resto’MAX selon votre rôle (Gérant, Caisse POS, Cuisine KDS, Menu QR, Click & Collect) ou demandez une présentation guidée.'
        }
      />

      <section className="bg-[#0F172A] text-white border-b border-white/10 py-14 lg:py-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <p className="text-xs font-semibold text-[#2E8A73]">
            {t('marketingPages.demo.eyebrow')}
          </p>
          <h1 className="mt-2 text-3xl sm:text-4xl font-extrabold tracking-tight text-balance">
            {isEn
              ? 'Explore Resto’MAX by role in two minutes.'
              : 'Explorez Resto’MAX selon votre rôle en deux minutes.'}
          </h1>
          <p className="mt-3 text-slate-300 max-w-2xl text-sm sm:text-base">
            {t('marketingPages.demo.subtitle')}
          </p>
        </div>
      </section>

      <section className="py-14 bg-[#F5F5F1]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          {/* Interactive Role Launcher */}
          <div className="lg:col-span-7 space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {DEMO_ROLES.map((role) => {
                const Icon = role.icon;
                const active = role.id === selectedRole;
                return (
                  <button
                    key={role.id}
                    type="button"
                    onClick={() => setSelectedRole(role.id)}
                    className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#1D2623] text-white border-[#1D2623]'
                        : 'bg-white text-[#1D2623] border-slate-200 hover:border-[#1F6F5C]'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 ${active ? 'text-[#1F6F5C]' : 'text-[#526071]'}`}
                    />
                    <p className="mt-2.5 text-xs font-bold">
                      {isEn ? role.titleEn : role.titleFr}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-7 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div className="w-11 h-11 rounded-xl bg-[#1D2623] text-[#1F6F5C] flex items-center justify-center shrink-0">
                  <ActiveIcon className="w-5 h-5" />
                </div>
                {activeRole.account && (
                  <div className="text-right text-xs">
                    <p className="text-[#5B6662]">
                      {isEn ? 'Demo login' : 'Identifiant démo'}
                    </p>
                    <p className="font-mono font-semibold text-[#1D2623]">
                      {activeRole.account}
                    </p>
                  </div>
                )}
              </div>

              <div>
                <h2 className="text-xl font-bold text-[#1D2623]">
                  {isEn ? activeRole.titleEn : activeRole.titleFr}
                </h2>
                <p className="text-sm text-[#5B6662] leading-relaxed mt-2">
                  {isEn ? activeRole.descEn : activeRole.descFr}
                </p>
              </div>

              {activeRole.account && (
                <div className="rounded-xl bg-[#F5F5F1] border border-slate-200 px-4 py-3 text-xs text-[#526071] flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span>
                    {isEn ? 'Password' : 'Mot de passe'} :{' '}
                    <strong className="font-mono text-[#1D2623]">RestoMax2026!</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    PIN : <strong className="font-mono text-[#1D2623]">1234</strong>
                  </span>
                </div>
              )}

              <div className="pt-1 flex flex-wrap items-center gap-3">
                <Link
                  to={activeRole.to}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#1F6F5C] hover:bg-[#185849] text-white text-sm font-semibold transition-colors"
                >
                  <span>{isEn ? activeRole.ctaEn : activeRole.ctaFr}</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <Link
                  to="/inscription"
                  className="text-xs font-semibold text-[#1D2623] hover:text-[#1F6F5C] transition-colors"
                >
                  {isEn ? 'Or create your own venue' : 'Ou créer votre établissement'}
                </Link>
              </div>
            </div>
          </div>

          {/* Guided Walkthrough Request Form */}
          <div className="lg:col-span-5">
            <div className="bg-white rounded-2xl border border-slate-200 p-7">
              <h2 className="text-lg font-bold text-[#1D2623]">
                {t('marketingPages.demo.formTitle')}
              </h2>
              <p className="text-xs text-[#5B6662] mt-1">
                {t('marketingPages.demo.formSubtitle')}
              </p>

              {submitted ? (
                <div className="mt-6 p-6 rounded-xl bg-[#F5F5F1] border border-slate-200 text-center space-y-2">
                  <CheckCircle2 className="w-8 h-8 text-[#2E8A73] mx-auto" />
                  <p className="font-semibold text-[#1D2623] text-sm">
                    {t('marketingPages.demo.submittedTitle')}
                  </p>
                  <p className="text-xs text-[#5B6662]">
                    {t('marketingPages.demo.submittedDesc')}
                  </p>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="mt-5 space-y-4">
                  <input
                    type="text"
                    name="website"
                    value={form.website}
                    onChange={(e) => setForm({ ...form, website: e.target.value })}
                    className="hidden"
                    tabIndex={-1}
                    autoComplete="off"
                  />
                  <div>
                    <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                      {t('marketingPages.demo.fullNameLabel')}
                    </label>
                    <input
                      required
                      type="text"
                      value={form.fullName}
                      onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F6F5C]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                      {t('marketingPages.demo.restaurantNameLabel')}
                    </label>
                    <input
                      required
                      type="text"
                      value={form.restaurantName}
                      onChange={(e) =>
                        setForm({ ...form, restaurantName: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F6F5C]"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                        {isEn ? 'Venue type' : 'Type d’établissement'}
                      </label>
                      <select
                        value={form.venueType}
                        onChange={(e) => setForm({ ...form, venueType: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#1F6F5C]"
                      >
                        <option>Restaurant / Bistrot</option>
                        <option>Maquis / Braisé</option>
                        <option>Bar / Lounge</option>
                        <option>Hôtel-Restaurant (PMS)</option>
                        <option>Groupe multi-sites</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                        {isEn ? 'City' : 'Ville'}
                      </label>
                      <select
                        value={form.city}
                        onChange={(e) => setForm({ ...form, city: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#1F6F5C]"
                      >
                        {UEMOA_CITIES.map((city) => (
                          <option key={city} value={city}>
                            {city}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                        {t('marketingPages.demo.emailLabel')}
                      </label>
                      <input
                        required
                        type="email"
                        value={form.email}
                        onChange={(e) => setForm({ ...form, email: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F6F5C]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                        {t('marketingPages.demo.phoneLabel')}
                      </label>
                      <input
                        type="tel"
                        value={form.phone}
                        onChange={(e) => setForm({ ...form, phone: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F6F5C]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                      {t('marketingPages.demo.needsLabel')}
                    </label>
                    <textarea
                      rows={3}
                      value={form.message}
                      onChange={(e) => setForm({ ...form, message: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F6F5C]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-2.5 rounded-lg bg-[#1F6F5C] hover:bg-[#185849] text-white font-semibold text-sm transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {submitting
                      ? t('marketingPages.demo.submittingBtn')
                      : t('marketingPages.demo.submitBtn')}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </section>
    </MarketingLayout>
  );
}
