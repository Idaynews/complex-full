import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { LoadErrorBanner } from '../LoadErrorBanner';
import { TableSkeleton } from '../LoadingSkeletons';

export interface DataTableColumn<T> {
  id: string;
  header: string;
  align?: 'left' | 'right' | 'center';
  className?: string;
  sortable?: boolean;
  sortValue?: (row: T) => string | number;
  render: (row: T) => React.ReactNode;
}

export function DataTable<T>({
  data,
  columns,
  rowKey,
  loading = false,
  error = null,
  onRetry,
  emptyTitle,
  emptyDescription,
  emptyAction,
  pageSize = 15,
  onRowClick,
  testId,
}: {
  data: T[];
  columns: DataTableColumn<T>[];
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
  pageSize?: number;
  onRowClick?: (row: T) => void;
  testId?: string;
}) {
  const { t, i18n } = useTranslation();
  const [page, setPage] = useState(1);
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const resolvedEmptyTitle = emptyTitle ?? t('uiShared.dataTable.emptyTitle');

  const sortedData = useMemo(() => {
    if (!sortCol) return data;
    const col = columns.find((c) => c.id === sortCol);
    if (!col || !col.sortValue) return data;
    const copy = [...data];
    const locale = i18n.language?.startsWith('en') ? 'en' : 'fr';
    copy.sort((a, b) => {
      const av = col.sortValue!(a);
      const bv = col.sortValue!(b);
      if (typeof av === 'number' && typeof bv === 'number') {
        return sortDir === 'asc' ? av - bv : bv - av;
      }
      return sortDir === 'asc'
        ? String(av).localeCompare(String(bv), locale)
        : String(bv).localeCompare(String(av), locale);
    });
    return copy;
  }, [columns, data, i18n.language, sortCol, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sortedData.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = sortedData.slice((safePage - 1) * pageSize, safePage * pageSize);

  const toggleSort = (colId: string) => {
    if (sortCol !== colId) {
      setSortCol(colId);
      setSortDir('asc');
    } else if (sortDir === 'asc') {
      setSortDir('desc');
    } else {
      setSortCol(null);
    }
    setPage(1);
  };

  if (error) {
    return <LoadErrorBanner message={error} onRetry={onRetry} />;
  }

  if (loading) {
    return (
      <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4">
        <TableSkeleton rows={Math.min(pageSize, 6)} columns={Math.min(columns.length, 5)} />
      </div>
    );
  }

  if (data.length === 0) {
    return (
      <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-6 py-12 text-center space-y-2">
        <p className="text-sm font-semibold text-[var(--rm-ink)]">{resolvedEmptyTitle}</p>
        {emptyDescription && (
          <p className="text-xs text-[var(--rm-ink-muted)] max-w-md mx-auto">
            {emptyDescription}
          </p>
        )}
        {emptyAction && <div className="pt-2">{emptyAction}</div>}
      </div>
    );
  }

  return (
    <div
      data-testid={testId}
      className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] overflow-hidden"
    >
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[var(--rm-border)] bg-[var(--rm-surface-muted)]">
              {columns.map((col) => {
                const isSorted = sortCol === col.id;
                const alignClass =
                  col.align === 'right'
                    ? 'text-right'
                    : col.align === 'center'
                      ? 'text-center'
                      : 'text-left';
                return (
                  <th
                    key={col.id}
                    scope="col"
                    className={`px-3.5 py-2.5 text-[11px] font-semibold text-[var(--rm-ink-muted)] whitespace-nowrap ${alignClass} ${col.className || ''}`}
                  >
                    {col.sortable && col.sortValue ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(col.id)}
                        className={`inline-flex items-center gap-1 hover:text-[var(--rm-ink)] cursor-pointer ${
                          col.align === 'right' ? 'flex-row-reverse' : ''
                        }`}
                      >
                        <span>{col.header}</span>
                        {isSorted ? (
                          sortDir === 'asc' ? (
                            <ArrowUp className="w-3 h-3 text-[var(--rm-accent)]" />
                          ) : (
                            <ArrowDown className="w-3 h-3 text-[var(--rm-accent)]" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 opacity-45" />
                        )}
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--rm-border-subtle)]">
            {pageRows.map((row) => (
              <tr
                key={rowKey(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={`transition-colors hover:bg-[var(--rm-surface-hover)] ${
                  onRowClick ? 'cursor-pointer' : ''
                }`}
              >
                {columns.map((col) => {
                  const alignClass =
                    col.align === 'right'
                      ? 'text-right tabular-nums'
                      : col.align === 'center'
                        ? 'text-center'
                        : 'text-left';
                  return (
                    <td
                      key={col.id}
                      className={`px-3.5 py-2.5 text-[var(--rm-ink)] ${alignClass} ${col.className || ''}`}
                    >
                      {col.render(row)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="px-4 py-2.5 border-t border-[var(--rm-border-subtle)] bg-[var(--rm-surface-muted)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--rm-ink-muted)]">
          <span className="tabular-nums">
            {t('uiShared.dataTable.rangeOf', {
              from: (safePage - 1) * pageSize + 1,
              to: Math.min(safePage * pageSize, sortedData.length),
            })}
            <strong className="text-[var(--rm-ink)]">{sortedData.length}</strong>
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label={t('uiShared.dataTable.prevAria')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t('uiShared.dataTable.prevShort')}</span>
            </button>
            <span className="px-2 font-mono text-[11px] font-medium text-[var(--rm-ink)] tabular-nums">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              aria-label={t('uiShared.dataTable.nextAria')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              <span className="hidden sm:inline">{t('uiShared.dataTable.nextShort')}</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
