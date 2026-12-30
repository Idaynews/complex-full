import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { BedDouble, ChevronDown, Mail, Menu, Phone, QrCode, ShoppingBag, Truck, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { BrandLogo } from '../../components/BrandLogo';
import { LanguageSwitcher } from '../../components/LanguageSwitcher';

export function MarketingLayout({ children }: { children: React.ReactNode }) {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language.startsWith('en');
  const { pathname, hash } = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [liveMenuOpen, setLiveMenuOpen] = useState(false);
  const liveMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMobileOpen(false);
    setLiveMenuOpen(false);
    if (!hash) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [pathname, hash]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (liveMenuRef.current && !liveMenuRef.current.contains(e.target as Node)) {
        setLiveMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLiveMenuOpen(false);
        setMobileOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `relative py-1.5 text-sm font-medium transition-colors duration-150 whitespace-nowrap shrink-0 ${
      isActive
        ? 'text-[#1D2623] font-semibold after:absolute after:bottom-0 after:left-0 after:right-0 after:h-[2px] after:bg-[#1F6F5C]'
        : 'text-[#526071] hover:text-[#1D2623]'
    }`;

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F5F1] text-[#1D2623]">
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Clean single-line brand wordmark */}
          <Link
            to="/"
            className="whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1F6F5C] rounded-md"
          >
            <BrandLogo theme="light" />
          </Link>

          {/* Zone 2: Concise single-line SaaS navigation */}
          <nav
            aria-label={t('uiMenus.marketing.mainNavAria')}
            className="hidden md:flex items-center gap-6 lg:gap-7"
          >
            <NavLink to="/fonctionnalites" className={navLinkClass}>
              {t('nav.features')}
            </NavLink>
            <NavLink to="/tarifs" className={navLinkClass}>
              {t('nav.pricing')}
            </NavLink>
            <NavLink to="/demonstration" className={navLinkClass}>
              {t('nav.demo')}
            </NavLink>
            <NavLink to="/a-propos" className={navLinkClass}>
              {t('nav.about')}
            </NavLink>
            <NavLink to="/contact" className={navLinkClass}>
              {t('nav.contact')}
            </NavLink>
            <div ref={liveMenuRef} className="relative">
              <button
                type="button"
                aria-expanded={liveMenuOpen}
                onClick={() => setLiveMenuOpen((v) => !v)}
                className="inline-flex items-center gap-1 py-1.5 text-sm font-medium text-[#526071] hover:text-[#1D2623] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>{isEn ? 'Live demo' : 'Parcours client'}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-150 ${
                    liveMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {liveMenuOpen && (
                <div className="absolute right-0 top-full mt-2 w-64 rounded-xl bg-white border border-slate-200 shadow-lg p-2 z-50">
                  <p className="px-3 py-1.5 text-[11px] font-semibold text-[#5B6662]">
                    {isEn ? 'Experience guest flows' : 'Tester côté client'}
                  </p>
                  <Link
                    to="/q/sillage-table-01-v1"
                    className="flex items-start gap-2.5 px-3 py-2.5 rounded-lg hover:bg-[#F5F5F1] transition-colors"
                  >
                    <QrCode className="w-4 h-4 text-[#1F6F5C] shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-semibold text-[#1D2623]">
                        {isEn ? 'Table QR Menu' : 'Menu QR à table'}
                      </p>
                      <p className="text-[11px] text-[#5B6662]">
                        {isEn ? 'Order from Table T01' : 'Simuler la Table T01'}
                      </p>
                    </div>
                  </Link>
                  <Link
                    to="/commander"
                    className="flex items-start gap-2.5 px-3 py-2.5 rounded-lg hover:bg-[#F5F5F1] transition-colors"
                  >
                    <ShoppingBag className="w-4 h-4 text-[#185849] shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-semibold text-[#1D2623]">Click & Collect</p>
                      <p className="text-[11px] text-[#5B6662]">
                        {isEn ? 'Takeaway ordering flow' : 'Commande à emporter'}
                      </p>
                    </div>
                  </Link>
                  <Link
                    to="/commander?mode=delivery"
                    className="flex items-start gap-2.5 px-3 py-2.5 rounded-lg hover:bg-[#F5F5F1] transition-colors"
                  >
                    <Truck className="w-4 h-4 text-[#23725E] shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-semibold text-[#1D2623]">
                        {t('uiMenus.marketing.delivery')}
                      </p>
                      <p className="text-[11px] text-[#5B6662]">
                        {isEn ? 'Direct local delivery' : 'Livraison directe par zone'}
                      </p>
                    </div>
                  </Link>
                  <Link
                    to="/?chambre=1"
                    className="flex items-start gap-2.5 px-3 py-2.5 rounded-lg hover:bg-[#F5F5F1] transition-colors"
                  >
                    <BedDouble className="w-4 h-4 text-[#1B5B4B] shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-semibold text-[#1D2623]">
                        {isEn ? 'Book a hotel room' : 'Réserver une chambre'}
                      </p>
                      <p className="text-[11px] text-[#5B6662]">
                        {isEn ? 'Live room availability' : 'Disponibilités hôtel en direct'}
                      </p>
                    </div>
                  </Link>
                </div>
              )}
            </div>
          </nav>

          {/* Zone 3: Language, Login & single primary CTA */}
          <div className="hidden md:flex items-center gap-4 shrink-0">
            <LanguageSwitcher variant="light" />
            <Link
              to="/connexion"
              className="text-sm font-medium text-[#1D2623] hover:text-[#1F6F5C] transition-colors duration-150 whitespace-nowrap shrink-0"
            >
              {t('nav.login')}
            </Link>
            <Link
              to="/inscription"
              className="px-4 py-2 rounded-lg bg-[#1D2623] hover:bg-[#0F172A] text-white text-sm font-semibold transition-colors duration-150 whitespace-nowrap shrink-0"
            >
              {t('nav.tryApp')}
            </Link>
          </div>

          <div className="md:hidden flex items-center gap-2 shrink-0">
            <LanguageSwitcher variant="light" />
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#1D2623] hover:bg-slate-100 transition-colors cursor-pointer"
              aria-label={t('uiMenus.marketing.menuBtnAria')}
              aria-expanded={mobileOpen}
            >
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div className="md:hidden bg-white border-t border-slate-200 px-4 py-4 space-y-4">
            <div>
              <p className="text-[11px] font-semibold text-[#5B6662] mb-2">
                {isEn ? 'Platform' : 'Pour les restaurateurs'}
              </p>
              <nav className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm font-medium">
                <Link to="/fonctionnalites" className="py-2 text-[#1D2623] whitespace-nowrap">
                  {t('nav.features')}
                </Link>
                <Link to="/tarifs" className="py-2 text-[#1D2623] whitespace-nowrap">
                  {t('nav.pricing')}
                </Link>
                <Link to="/demonstration" className="py-2 text-[#1D2623] whitespace-nowrap">
                  {t('nav.demo')}
                </Link>
                <Link to="/a-propos" className="py-2 text-[#1D2623] whitespace-nowrap">
                  {t('nav.about')}
                </Link>
                <Link to="/faq" className="py-2 text-[#1D2623] whitespace-nowrap">
                  {t('nav.faq')}
                </Link>
                <Link to="/contact" className="py-2 text-[#1D2623] whitespace-nowrap">
                  {t('nav.contact')}
                </Link>
              </nav>
            </div>

            <div className="pt-3 border-t border-slate-200">
              <p className="text-[11px] font-semibold text-[#5B6662] mb-2">
                {isEn ? 'Guest demo flows' : 'Parcours client en direct'}
              </p>
              <div className="flex flex-wrap gap-2 text-xs font-semibold">
                <Link
                  to="/q/sillage-table-01-v1"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#F5F5F1] border border-slate-200 text-[#1D2623]"
                >
                  <QrCode className="w-3.5 h-3.5 text-[#1F6F5C]" />
                  <span>Menu QR</span>
                </Link>
                <Link
                  to="/commander"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#F5F5F1] border border-slate-200 text-[#1D2623]"
                >
                  <ShoppingBag className="w-3.5 h-3.5 text-[#185849]" />
                  <span>Click & Collect</span>
                </Link>
                <Link
                  to="/commander?mode=delivery"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#F5F5F1] border border-slate-200 text-[#1D2623]"
                >
                  <Truck className="w-3.5 h-3.5 text-[#23725E]" />
                  <span>{t('uiMenus.marketing.delivery')}</span>
                </Link>
                <Link
                  to="/?chambre=1"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#F5F5F1] border border-slate-200 text-[#1D2623]"
                >
                  <BedDouble className="w-3.5 h-3.5 text-[#1B5B4B]" />
                  <span>{isEn ? 'Book a room' : 'Chambres'}</span>
                </Link>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200 grid grid-cols-2 gap-2.5">
              <Link
                to="/connexion"
                className="text-center py-2.5 px-4 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-[#1D2623] whitespace-nowrap"
              >
                {t('nav.login')}
              </Link>
              <Link
                to="/inscription"
                className="text-center py-2.5 px-4 rounded-lg bg-[#1F6F5C] text-white text-sm font-semibold whitespace-nowrap"
              >
                {t('nav.tryApp')}
              </Link>
            </div>
          </div>
        )}
      </header>

      <main className="flex-1 pb-16 md:pb-0">{children}</main>

      {/* Mobile sticky quick-conversion bar (compact, <= 56px total height) */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 px-3 py-2 flex items-center gap-2">
        <Link
          to="/demonstration"
          className="flex-1 py-2 rounded-lg border border-slate-300 text-center text-xs font-semibold text-[#1D2623] whitespace-nowrap"
        >
          {isEn ? 'See demo' : 'Voir la démo'}
        </Link>
        <Link
          to="/inscription"
          className="flex-1 py-2 rounded-lg bg-[#1F6F5C] hover:bg-[#185849] text-center text-xs font-semibold text-white whitespace-nowrap"
        >
          {isEn ? 'Start free trial' : 'Essai gratuit'}
        </Link>
      </div>

      <footer className="bg-[#111926] text-slate-300 border-t border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-10">
            <div className="md:col-span-4 space-y-4">
              <BrandLogo theme="dark" />
              <p className="text-sm text-slate-400 leading-relaxed max-w-sm">
                {t('marketing.footerDesc')}
              </p>
              <div className="space-y-2 pt-2 text-xs text-slate-300">
                <a
                  href="mailto:contact@restomax.ci"
                  className="flex items-center gap-2 hover:text-white transition-colors"
                >
                  <Mail className="w-3.5 h-3.5 text-[#1F6F5C] shrink-0" />
                  <span>contact@restomax.ci</span>
                </a>
                <p className="flex items-center gap-2 text-slate-400">
                  <Phone className="w-3.5 h-3.5 text-[#2E8A73] shrink-0" />
                  <span>{isEn ? 'Abidjan · Mon–Sat 08:00–19:00 GMT' : 'Abidjan · Lun–Sam 08h00–19h00 GMT'}</span>
                </p>
              </div>
            </div>

            <div className="md:col-span-2">
              <h3 className="text-xs font-semibold text-slate-400 mb-4">
                {t('marketing.productCol')}
              </h3>
              <ul className="space-y-2.5 text-sm text-slate-300">
                <li>
                  <Link to="/fonctionnalites" className="hover:text-white transition-colors">
                    {t('nav.features')}
                  </Link>
                </li>
                <li>
                  <Link to="/tarifs" className="hover:text-white transition-colors">
                    {t('marketing.pricingOffers')}
                  </Link>
                </li>
                <li>
                  <Link to="/demonstration" className="hover:text-white transition-colors">
                    {t('marketing.guidedDemo')}
                  </Link>
                </li>
                <li>
                  <Link to="/commander" className="hover:text-white transition-colors">
                    Click & Collect
                  </Link>
                </li>
                <li>
                  <Link to="/commander?mode=delivery" className="hover:text-white transition-colors">
                    {t('uiMenus.marketing.orderDelivery')}
                  </Link>
                </li>
                <li>
                  <Link to="/q/sillage-table-01-v1" className="hover:text-white transition-colors">
                    {t('marketing.testQrMenu')}
                  </Link>
                </li>
                <li>
                  <Link to="/?chambre=1" className="hover:text-white transition-colors">
                    {isEn ? 'Book a room' : 'Réserver une chambre'}
                  </Link>
                </li>
              </ul>
            </div>

            <div className="md:col-span-2">
              <h3 className="text-xs font-semibold text-slate-400 mb-4">
                {isEn ? 'By venue type' : 'Métiers'}
              </h3>
              <ul className="space-y-2.5 text-sm text-slate-300">
                <li>
                  <Link to="/fonctionnalites?tab=service" className="hover:text-white transition-colors">
                    {isEn ? 'Restaurants & Bistros' : 'Restaurants & Bistrots'}
                  </Link>
                </li>
                <li>
                  <Link to="/fonctionnalites?tab=kitchen" className="hover:text-white transition-colors">
                    {isEn ? 'Bars & Lounges' : 'Maquis, Bars & Lounges'}
                  </Link>
                </li>
                <li>
                  <Link to="/fonctionnalites?tab=hotel" className="hover:text-white transition-colors">
                    {isEn ? 'Hotel-Restaurants (PMS)' : 'Hôtels-Restaurants (PMS)'}
                  </Link>
                </li>
                <li>
                  <Link to="/fonctionnalites?tab=finance" className="hover:text-white transition-colors">
                    {isEn ? 'Multi-site Groups' : 'Groupes multi-sites'}
                  </Link>
                </li>
              </ul>
            </div>

            <div className="md:col-span-2">
              <h3 className="text-xs font-semibold text-slate-400 mb-4">
                {t('marketing.companyCol')}
              </h3>
              <ul className="space-y-2.5 text-sm text-slate-300">
                <li>
                  <Link to="/a-propos" className="hover:text-white transition-colors">
                    {t('nav.about')}
                  </Link>
                </li>
                <li>
                  <Link to="/faq" className="hover:text-white transition-colors">
                    {t('marketing.faqLong')}
                  </Link>
                </li>
                <li>
                  <Link to="/contact" className="hover:text-white transition-colors">
                    {t('marketing.salesContact')}
                  </Link>
                </li>
                <li>
                  <Link to="/connexion" className="hover:text-white transition-colors">
                    {t('marketing.saasAccess')}
                  </Link>
                </li>
              </ul>
            </div>

            <div className="md:col-span-2">
              <h3 className="text-xs font-semibold text-slate-400 mb-4">
                {t('marketing.legalCol')}
              </h3>
              <ul className="space-y-2.5 text-sm text-slate-300">
                <li>
                  <Link to="/mentions-legales" className="hover:text-white transition-colors">
                    {t('marketing.legalNotice')}
                  </Link>
                </li>
                <li>
                  <Link to="/confidentialite" className="hover:text-white transition-colors">
                    {t('marketing.privacy')}
                  </Link>
                </li>
                <li>
                  <Link to="/cgu" className="hover:text-white transition-colors">
                    {t('marketing.tos')}
                  </Link>
                </li>
                <li>
                  <Link to="/cgv" className="hover:text-white transition-colors">
                    {t('marketing.termsOfSale')}
                  </Link>
                </li>
                <li>
                  <Link to="/cookies" className="hover:text-white transition-colors">
                    {t('marketing.cookies')}
                  </Link>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-14 pt-8 border-t border-white/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-400">
            <p>{t('marketing.copyright', { year: new Date().getFullYear() })}</p>
            <p>{t('marketing.footerBottomMeta')}</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
