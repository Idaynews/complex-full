import React from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../providers/AuthProvider';
import { getRoleLabel } from '../../utils/format';
import {
  getPlanFeatureDefinition,
  type PlanFeatureKey,
} from '../../shared/planFeatures';
import type { Permission } from '../../types';

export function ProtectedRoute({
  children,
  requireSuperAdmin = false,
  permission,
  anyPermissions,
  feature,
  anyFeatures,
}: {
  children: React.ReactNode;
  requireSuperAdmin?: boolean;
  permission?: Permission;
  anyPermissions?: Permission[];
  feature?: PlanFeatureKey;
  anyFeatures?: PlanFeatureKey[];
}) {
  const { t } = useTranslation();
  const { user, loading, can, hasFeature } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F5F5F1] flex items-center justify-center">
        <div className="text-sm font-medium text-[#5B6662]">
          {t('auth.loadingSpace')}
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/connexion" state={{ from: location.pathname }} replace />;
  }

  if (requireSuperAdmin && user.role !== 'SUPER_ADMIN') {
    return <Navigate to="/app" replace />;
  }

  if (!requireSuperAdmin && user.role === 'SUPER_ADMIN') {
    return <Navigate to="/superadmin" replace />;
  }

  if (
    user.role !== 'SUPER_ADMIN' &&
    Boolean(user.email) &&
    user.emailVerified === false
  ) {
    return (
      <Navigate
        to="/verifier-email"
        state={{ from: location.pathname }}
        replace
      />
    );
  }

  const missingSingle = Boolean(permission && !can(permission));
  const missingAny = Boolean(
    anyPermissions &&
      anyPermissions.length > 0 &&
      !anyPermissions.some((p) => can(p)),
  );

  if (missingSingle || missingAny) {
    return (
      <div className="p-8 bg-white rounded-xl border border-slate-200 max-w-lg mx-auto mt-12">
        <h2 className="text-lg font-bold text-[#1D2623]">
          {t('auth.restrictedTitle')}
        </h2>
        <p className="text-sm text-[#5B6662] mt-2">
          {t('auth.restrictedDesc', { role: getRoleLabel(user.role) })}
        </p>
      </div>
    );
  }

  const missingFeature = Boolean(feature && !hasFeature(feature));
  const missingAnyFeature = Boolean(
    anyFeatures &&
      anyFeatures.length > 0 &&
      !anyFeatures.some((f) => hasFeature(f)),
  );

  if (missingFeature || missingAnyFeature) {
    const labelList = feature
      ? getPlanFeatureDefinition(feature).label
      : (anyFeatures || []).map((f) => getPlanFeatureDefinition(f).label).join(' ou ');
    return (
      <div className="min-h-[60vh] flex items-center justify-center p-6">
        <div
          data-testid="plan-feature-locked-card"
          className="p-8 bg-white dark:bg-[#1D2623] rounded-2xl border border-slate-200 dark:border-white/10 max-w-lg w-full text-center space-y-4 shadow-sm"
        >
          <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-700/40 flex items-center justify-center mx-auto text-[#1F6F5C] dark:text-[#56C0A6]">
            <Lock className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h2 className="text-lg font-extrabold text-[#1D2623] dark:text-white">
              Option non incluse dans votre formule
            </h2>
            <p className="text-sm text-[#5B6662] dark:text-slate-300 leading-relaxed">
              La fonctionnalité <strong className="text-[#1D2623] dark:text-white">« {labelList} »</strong>{' '}
              n’est pas activée sur votre abonnement actuel
              {user.planName ? ` (${user.planName})` : ''}. Contactez le Super-Administrateur pour faire évoluer votre formule.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link
              to="/app"
              className="px-4 py-2 rounded-xl bg-[#1D2623] dark:bg-white/10 text-white text-xs font-bold hover:opacity-90"
            >
              Retour au tableau de bord
            </Link>
            {can('settings:read') && (
              <Link
                to="/app/subscription"
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/15 text-[#1D2623] dark:text-slate-200 text-xs font-bold hover:bg-slate-50 dark:hover:bg-white/5"
              >
                Consulter mon abonnement
              </Link>
            )}
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
