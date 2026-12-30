import { z } from 'zod';

export const optionalDateStr = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format de date invalide (attendu YYYY-MM-DD).')
  .or(z.literal(''))
  .optional();

export function isValidCalendarDateStr(datePart: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return false;
  const [y, m, d] = datePart.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export const strictExpenseDateStr = z
  .string()
  .trim()
  .refine((val) => {
    if (isValidCalendarDateStr(val)) return true;
    const match = val.match(
      /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-]\d{2}:\d{2})$/,
    );
    if (!match) return false;
    const [, datePart, hhStr, mmStr, ssStr] = match;
    if (!isValidCalendarDateStr(datePart)) return false;
    const hh = Number(hhStr);
    const mm = Number(mmStr);
    const ss = Number(ssStr);
    return (
      hh >= 0 &&
      hh <= 23 &&
      mm >= 0 &&
      mm <= 59 &&
      ss >= 0 &&
      ss <= 59 &&
      !Number.isNaN(Date.parse(val))
    );
  }, 'Format de date invalide (attendu YYYY-MM-DD ou horodatage ISO avec fuseau).');

export const paymentMethodEnum = z.enum([
  'CASH',
  'ORANGE_MONEY',
  'MTN_MOMO',
  'WAVE',
  'CARD',
]);

