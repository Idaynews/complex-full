import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Compass, Home, LayoutDashboard, LifeBuoy } from 'lucide-react';
import { MarketingLayout } from '../components/MarketingLayout';
import { useAuth } from '../../app/providers/AuthProvider';

export function NotFoundPage() {
  const { i18n } = useTranslation();
  const { user } = useAuth();
  const isEn = i18n.language?.startsWith('en');

  useEffect(() => {
    const prevTitle = document.title;
    document.title = isEn
      ? '404 — Page not found | Resto’MAX'
      : '404 — Page introuvable | Resto’MAX';

    let robotsMeta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    const createdMeta = !robotsMeta;
    const prevRobotsContent = robotsMeta?.getAttribute('content') ?? null;

    if (!robotsMeta) {
      robotsMeta = document.createElement('meta');
      robotsMeta.name = 'robots';
      document.head.appendChild(robotsMeta);
    }
    robotsMeta.content = 'noindex, nofollow';

    return () => {
      document.title = prevTitle;
      if (createdMeta) {
        robotsMeta?.remove();
      } else if (prevRobotsContent !== null) {
        robotsMeta?.setAttribute('content', prevRobotsContent);
      } else {
        robotsMeta?.removeAttribute('content');
      }
    };
  }, [isEn]);

  const dashboardHref =
    user?.role === 'SUPER_ADMIN' ? '/superadmin' : '/app';

  return (
    <MarketingLayout>
      <section className="py-20 sm:py-28">
        <div className="max-w-2xl mx-auto px-4 sm:px-6 text-center space-y-6">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-[#1D2623] text-[#1F6F5C] shadow-sm mx-auto">
            <Compass className="w-8 h-8" />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-extrabold uppercase tracking-widest text-[#1F6F5C]">
              {isEn ? 'Error 404' : 'Erreur 404'}
            </p>
            <h1 className="text-3xl sm:text-4xl font-extrabold text-[#1D2623] tracking-tight">
              {isEn ? 'This page could not be found' : 'Cette page est introuvable'}
            </h1>
            <p className="text-sm sm:text-base text-[#5B6662] leading-relaxed max-w-lg mx-auto">
              {isEn
                ? 'The address may have been moved, mistyped, or is no longer available.'
                : 'L’adresse saisie a peut-être été déplacée, mal orthographiée ou n’est plus disponible.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            {user ? (
              <Link
                to={dashboardHref}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#1F6F5C] text-white text-sm font-semibold hover:bg-[#185849] transition-colors"
              >
                <LayoutDashboard className="w-4 h-4" />
                <span>{isEn ? 'Back to dashboard' : 'Retour au tableau de bord'}</span>
              </Link>
            ) : (
              <Link
                to="/"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#1F6F5C] text-white text-sm font-semibold hover:bg-[#185849] transition-colors"
              >
                <Home className="w-4 h-4" />
                <span>{isEn ? 'Back to home' : 'Retour à l’accueil'}</span>
              </Link>
            )}

            <button
              type="button"
              onClick={() => window.history.back()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-white border border-slate-200 text-[#1D2623] text-sm font-semibold hover:border-[#1F6F5C] transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{isEn ? 'Previous page' : 'Page précédente'}</span>
            </button>
          </div>

          <div className="pt-8 border-t border-slate-200 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs font-semibold text-[#5B6662]">
            <Link to="/fonctionnalites" className="hover:text-[#1F6F5C] transition-colors">
              {isEn ? 'Features' : 'Fonctionnalités'}
            </Link>
            <Link to="/tarifs" className="hover:text-[#1F6F5C] transition-colors">
              {isEn ? 'Pricing' : 'Tarifs'}
            </Link>
            <Link to="/commander" className="hover:text-[#1F6F5C] transition-colors">
              Click &amp; Collect
            </Link>
            <Link
              to="/contact"
              className="inline-flex items-center gap-1.5 hover:text-[#1F6F5C] transition-colors"
            >
              <LifeBuoy className="w-3.5 h-3.5 text-[#2E8A73]" />
              <span>{isEn ? 'Contact support' : 'Contacter le support'}</span>
            </Link>
          </div>
        </div>
      </section>
    </MarketingLayout>
  );
}
