import { useTranslation } from 'react-i18next';

export type TabKey = 'overview' | 'clearing' | 'comms' | 'accounting' | 'plan';

export function defaultDateRange(): { from: string; to: string } {
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  const from = new Date(now.getTime() - 29 * 86_400_000).toISOString().slice(0, 10);
  return { from, to };
}

export function RevenueSplitBar({
  restaurantPct,
  hotelPct,
}: {
  restaurantPct: number;
  hotelPct: number;
}) {
  const { t } = useTranslation();
  const safeResto = Math.max(0, Math.min(100, restaurantPct));
  const safeHotel = Math.max(0, Math.min(100, hotelPct));
  const hasData = safeResto > 0 || safeHotel > 0;
  const restoWidth = hasData ? (safeResto / 100) * 600 : 300;
  const hotelWidth = hasData ? 600 - restoWidth : 300;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs font-semibold">
        <span className="text-[#1F6F5C] dark:text-[#56C0A6]">
          {t('complexDirection.splitBarResto', { pct: safeResto })}
        </span>
        <span className="text-[#2E8A73] dark:text-[#56C0A6]">
          {t('complexDirection.splitBarHotel', { pct: safeHotel })}
        </span>
      </div>
      <svg
        viewBox="0 0 600 18"
        className="w-full h-4 rounded-full overflow-hidden bg-[var(--rm-surface-soft)]"
        role="img"
        aria-label={t('complexDirection.splitBarAria', {
          resto: safeResto,
          hotel: safeHotel,
        })}
      >
        <rect
          x="0"
          y="0"
          width={restoWidth}
          height="18"
          fill={hasData ? '#1F6F5C' : '#5B6662'}
        />
        <rect
          x={restoWidth}
          y="0"
          width={hotelWidth}
          height="18"
          fill={hasData ? '#2E8A73' : '#94A3B8'}
        />
      </svg>
    </div>
  );
}

