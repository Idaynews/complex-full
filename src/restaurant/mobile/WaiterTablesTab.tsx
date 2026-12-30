import { useTranslation } from 'react-i18next';
import { BellRing, CreditCard, UtensilsCrossed, X } from 'lucide-react';
import { formatFcfa } from '../../utils/format';
import type { DiningTable } from '../../types';

interface WaiterTablesTabProps {
  tables: DiningTable[];
  filteredTables: DiningTable[];
  zones: string[];
  selectedZone: string;
  onSelectZone: (zone: string) => void;
  tableStats: { free: number; occupied: number; reserved: number };
  totalAlertsBadge: number;
  currentUserId?: string;
  canWriteFloor: boolean;
  selectedTableSheet: DiningTable | null;
  onOpenTableSheet: (table: DiningTable | null) => void;
  onGoToAlerts: () => void;
  onStartOrderForTable: (table: DiningTable) => void;
  onPayTableActiveOrder: (table: DiningTable) => void;
  onUpdateTableStatus: (table: DiningTable, status: DiningTable['status']) => void;
}

export function WaiterTablesTab({
  tables,
  filteredTables,
  zones,
  selectedZone,
  onSelectZone,
  tableStats,
  totalAlertsBadge,
  currentUserId,
  canWriteFloor,
  selectedTableSheet,
  onOpenTableSheet,
  onGoToAlerts,
  onStartOrderForTable,
  onPayTableActiveOrder,
  onUpdateTableStatus,
}: WaiterTablesTabProps) {
  const { t } = useTranslation();

  return (
    <>
      <section data-testid="waiter-tab-tables" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-base font-extrabold">{t('uiMenus.waiterTables.title')}</h1>
            <p className="text-xs text-[var(--rm-ink-muted)] tabular-nums">
              {t('uiMenus.waiterTables.statsSummary', {
                free: tableStats.free,
                occupied: tableStats.occupied,
              })}
              {tableStats.reserved > 0
                ? t('uiMenus.waiterTables.statsReservedSuffix', {
                    reserved: tableStats.reserved,
                  })
                : ''}
            </p>
          </div>
          {totalAlertsBadge > 0 && (
            <button
              type="button"
              onClick={onGoToAlerts}
              className="min-h-[44px] px-3 rounded-xl bg-[#1F6F5C] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer tabular-nums"
            >
              <BellRing className="w-4 h-4" />
              <span>{t('uiMenus.waiterTables.alertsBadge', { count: totalAlertsBadge })}</span>
            </button>
          )}
        </div>

        {zones.length > 1 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => onSelectZone('ALL')}
              className={`min-h-[44px] px-4 rounded-xl text-xs font-bold shrink-0 cursor-pointer border transition-colors ${
                selectedZone === 'ALL'
                  ? 'bg-[#1D2623] dark:bg-[#1F6F5C] text-white border-transparent'
                  : 'bg-[var(--rm-surface)] text-[var(--rm-ink-muted)] border-[var(--rm-border)]'
              }`}
            >
              {t('uiMenus.waiterTables.allZones', { count: tables.length })}
            </button>
            {zones.map((zone) => (
              <button
                key={zone}
                type="button"
                onClick={() => onSelectZone(zone)}
                className={`min-h-[44px] px-4 rounded-xl text-xs font-bold shrink-0 cursor-pointer border transition-colors ${
                  selectedZone === zone
                    ? 'bg-[#1D2623] dark:bg-[#1F6F5C] text-white border-transparent'
                    : 'bg-[var(--rm-surface)] text-[var(--rm-ink-muted)] border-[var(--rm-border)]'
                }`}
              >
                {zone}
              </button>
            ))}
          </div>
        )}

        {filteredTables.length === 0 ? (
          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-8 text-center text-sm text-[var(--rm-ink-muted)]">
            {t('uiMenus.waiterTables.emptyZone')}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {filteredTables.map((tbl) => {
              const isOccupied = tbl.status === 'OCCUPIED';
              const isReserved = tbl.status === 'RESERVED';
              const isMine =
                tbl.assignedWaiterUserId &&
                tbl.assignedWaiterUserId === currentUserId;

              return (
                <button
                  key={tbl.id}
                  type="button"
                  data-testid={`mobile-table-card-${tbl.id}`}
                  onClick={() => onOpenTableSheet(tbl)}
                  className={`min-h-[112px] p-3.5 rounded-2xl border text-left flex flex-col justify-between transition-all active:scale-[0.98] cursor-pointer ${
                    isOccupied
                      ? 'border-[#1F6F5C]/60 bg-[var(--rm-accent-soft)]'
                      : isReserved
                        ? 'border-[#B8862B]/60 bg-amber-50/40 dark:bg-amber-950/20'
                        : 'border-[var(--rm-border)] bg-[var(--rm-surface)] hover:border-[#2E8A73]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 w-full">
                    <div className="min-w-0">
                      <p className="text-base font-extrabold truncate">
                        {tbl.label}
                      </p>
                      <p className="text-[11px] text-[var(--rm-ink-muted)] truncate tabular-nums">
                        {t('uiMenus.waiterTables.capacityShort', {
                          zone: tbl.zone,
                          count: tbl.capacity,
                        })}
                      </p>
                    </div>
                    <span
                      className={`text-[10px] font-extrabold uppercase tracking-wide px-1.5 py-0.5 rounded-md shrink-0 ${
                        isOccupied
                          ? 'bg-[#1F6F5C]/15 text-[#1F6F5C] dark:text-[#56C0A6]'
                          : isReserved
                            ? 'bg-[#B8862B]/15 text-[#B45309] dark:text-[#FBBF24]'
                            : 'bg-[#2E8A73]/15 text-[#23725E] dark:text-[#2DD4BF]'
                      }`}
                    >
                      {isOccupied
                        ? t('uiMenus.waiterTables.statusOccupied')
                        : isReserved
                          ? t('uiMenus.waiterTables.statusReserved')
                          : t('uiMenus.waiterTables.statusAvailable')}
                    </span>
                  </div>

                  <div className="pt-2 flex items-end justify-between gap-1 w-full">
                    <span
                      className={`text-[11px] truncate ${
                        isMine
                          ? 'font-bold text-[#2E8A73] dark:text-[#56C0A6]'
                          : 'text-[var(--rm-ink-muted)]'
                      }`}
                    >
                      {isMine
                        ? t('uiMenus.waiterTables.yourTable')
                        : tbl.assignedWaiterName || t('uiMenus.waiterTables.unassigned')}
                    </span>
                    {tbl.activeOrderTotalXof ? (
                      <span className="text-xs font-extrabold text-[var(--rm-ink)] tabular-nums shrink-0">
                        {formatFcfa(tbl.activeOrderTotalXof)}
                      </span>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {selectedTableSheet && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center"
          onClick={() => onOpenTableSheet(null)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[var(--rm-surface)] border-t sm:border border-[var(--rm-border)] p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1.5 bg-[var(--rm-border)] rounded-full mx-auto sm:hidden" />
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-extrabold">
                  {selectedTableSheet.label}
                </h2>
                <p className="text-xs text-[var(--rm-ink-muted)] tabular-nums">
                  {t('uiMenus.waiterTables.sheetMeta', {
                    zone: selectedTableSheet.zone,
                    count: selectedTableSheet.capacity,
                  })}
                  {selectedTableSheet.assignedWaiterName
                    ? ` · ${selectedTableSheet.assignedWaiterName}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenTableSheet(null)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[var(--rm-ink-muted)] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => onStartOrderForTable(selectedTableSheet)}
                className="w-full min-h-[48px] rounded-2xl bg-[#1F6F5C] hover:bg-[#185849] text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <UtensilsCrossed className="w-4 h-4" />
                <span>{t('uiMenus.waiterTables.takeOrder')}</span>
              </button>

              {selectedTableSheet.activeOrderTotalXof ? (
                <button
                  type="button"
                  onClick={() => onPayTableActiveOrder(selectedTableSheet)}
                  className="w-full min-h-[48px] rounded-2xl bg-[#1D2623] dark:bg-[#27332F] text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer tabular-nums"
                >
                  <CreditCard className="w-4 h-4" />
                  <span>
                    {t('uiMenus.waiterTables.collectPayment', {
                      amount: formatFcfa(selectedTableSheet.activeOrderTotalXof),
                    })}
                  </span>
                </button>
              ) : null}

              {canWriteFloor && (
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--rm-border-subtle)]">
                  {(
                    [
                      { status: 'AVAILABLE', label: t('uiMenus.waiterTables.statusAvailable') },
                      { status: 'OCCUPIED', label: t('uiMenus.waiterTables.statusOccupied') },
                      { status: 'RESERVED', label: t('uiMenus.waiterTables.statusReserved') },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.status}
                      type="button"
                      onClick={() =>
                        onUpdateTableStatus(selectedTableSheet, opt.status)
                      }
                      className={`min-h-[44px] rounded-xl border text-xs font-bold cursor-pointer ${
                        selectedTableSheet.status === opt.status
                          ? 'border-[#2E8A73] bg-[#2E8A73]/15 text-[#23725E] dark:text-[#2DD4BF]'
                          : 'border-[var(--rm-border)] text-[var(--rm-ink-muted)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
