import { Link } from 'react-router-dom';
import { BarChart3, BookOpen, Briefcase } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export function ManagementFinanceSwitchBar({
  active,
}: {
  active: 'management' | 'finance' | 'accounting';
}) {
  const { t } = useTranslation();
  return (
    <div
      data-testid="management-finance-switch"
      className="inline-flex flex-wrap p-1 rounded-xl bg-[var(--rm-surface)] border border-[var(--rm-border)] gap-1 mb-5"
    >
      <Link
        to="/app/gestion"
        data-testid="hub-switch-management"
        className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
          active === 'management'
            ? 'bg-[#1D2623] dark:bg-[#1F6F5C] text-white'
            : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
        }`}
      >
        <Briefcase className="w-3.5 h-3.5" />
        <span>{t('uiMenus.management.backOfficeSwitch')}</span>
      </Link>
      <Link
        to="/app/finance"
        data-testid="hub-switch-finance"
        className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
          active === 'finance'
            ? 'bg-[#1D2623] dark:bg-[#1F6F5C] text-white'
            : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
        }`}
      >
        <BarChart3 className="w-3.5 h-3.5" />
        <span>{t('uiMenus.management.financeSwitch')}</span>
      </Link>
      <Link
        to="/app/gestion/accounting"
        data-testid="hub-switch-accounting"
        className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
          active === 'accounting'
            ? 'bg-[#1D2623] dark:bg-[#2E8A73] text-white'
            : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
        }`}
      >
        <BookOpen className="w-3.5 h-3.5" />
        <span>{t('uiMenus.management.accountingSwitch')}</span>
      </Link>
    </div>
  );
}
