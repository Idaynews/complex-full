import { useTranslation } from 'react-i18next';
import { Printer } from 'lucide-react';
import { formatDateTimeFr, formatFcfa } from '../../utils/format';
import type { CashRegisterSession } from '../../types';

interface FinanceZReportsTabProps {
  registerState: {
    activeSession: CashRegisterSession | null;
    zReports: CashRegisterSession[];
  } | null;
}

export function FinanceZReportsTab({ registerState }: FinanceZReportsTabProps) {
  const { t } = useTranslation();

  return (
    <div className="space-y-5" data-testid="finance-z-reports-panel">
      <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-[var(--rm-ink-muted)]">
            {t('uiMenus.financeZReports.registerStatus')}
          </p>
          {registerState?.activeSession ? (
            <p className="text-sm font-bold text-[#2E8A73] dark:text-[#56C0A6] mt-0.5">
              {t('uiMenus.financeZReports.openSummary', {
                name: registerState.activeSession.openedByName,
                float: formatFcfa(registerState.activeSession.openingFloatXof),
                date: formatDateTimeFr(registerState.activeSession.openedAt),
              })}
            </p>
          ) : (
            <p className="text-sm font-bold text-[var(--rm-ink)] mt-0.5">
              {t('uiMenus.financeZReports.noActiveSession')}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--rm-border)] text-xs font-semibold text-[var(--rm-ink)] cursor-pointer"
        >
          <Printer className="w-3.5 h-3.5" />
          <span>{t('uiMenus.financeZReports.printBtn')}</span>
        </button>
      </div>

      <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] overflow-hidden">
        {!registerState || registerState.zReports.length === 0 ? (
          <p className="p-8 text-center text-xs text-[var(--rm-ink-muted)]">
            {t('uiMenus.financeZReports.empty')}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--rm-surface-muted)] text-[var(--rm-ink-muted)]">
                <tr>
                  <th className="px-4 py-3 font-semibold">{t('uiMenus.financeZReports.colNumber')}</th>
                  <th className="px-4 py-3 font-semibold">{t('uiMenus.financeZReports.colClosedBy')}</th>
                  <th className="px-4 py-3 font-semibold text-right">{t('uiMenus.financeZReports.colSales')}</th>
                  <th className="px-4 py-3 font-semibold text-right">
                    {t('uiMenus.financeZReports.colCountedCash')}
                  </th>
                  <th className="px-4 py-3 font-semibold text-right">
                    {t('uiMenus.financeZReports.colMobileMoney')}
                  </th>
                  <th className="px-4 py-3 font-semibold text-right">{t('uiMenus.financeZReports.colCard')}</th>
                  <th className="px-4 py-3 font-semibold text-right">{t('uiMenus.financeZReports.colVariance')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--rm-border-subtle)] tabular-nums">
                {registerState.zReports.map((z) => (
                  <tr key={z.id}>
                    <td className="px-4 py-3 font-mono font-bold text-[var(--rm-ink)]">
                      <div>{z.zNumber}</div>
                      <div className="text-[10px] font-sans font-normal text-[var(--rm-ink-muted)]">
                        {z.closedAt ? formatDateTimeFr(z.closedAt) : '—'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-[var(--rm-ink)]">
                      {z.closedByName || z.openedByName}
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-[var(--rm-ink)]">
                      {formatFcfa(z.totalSalesXof)}
                    </td>
                    <td className="px-4 py-3 text-right text-[var(--rm-ink)]">
                      {formatFcfa(z.countedCashXof)}
                      <span className="block text-[10px] text-[var(--rm-ink-muted)]">
                        {t('uiMenus.financeZReports.expectedPrefix')}
                        {formatFcfa(z.expectedCashXof)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right text-[var(--rm-ink)]">
                      {formatFcfa(z.countedMobileXof)}
                    </td>
                    <td className="px-4 py-3 text-right text-[var(--rm-ink)]">
                      {formatFcfa(z.countedCardXof)}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-bold ${
                        z.varianceXof < 0
                          ? 'text-[#C24B4B]'
                          : z.varianceXof > 0
                            ? 'text-[#2E8A73] dark:text-[#56C0A6]'
                            : 'text-[var(--rm-ink)]'
                      }`}
                    >
                      {formatFcfa(z.varianceXof)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
