import crypto from 'node:crypto';
import type { Knex } from 'knex';
import type { AuthContext } from '../../auth.ts';
import { hasPermission } from '../../rbac.ts';
import { withTransaction } from '../../knex.ts';
import { AppError } from '../errors.ts';
import { assertTenantId } from './shared.ts';
import { assertValidStayDates } from './hotelStayStateMachine.ts';
import type { HotelPriceQuote as SharedHotelPriceQuote, HotelRateModifierType } from '../../../shared/hotel.ts';

export const HOTEL_CURRENCY = 'XOF' as const;
export const HOTEL_ROUNDING_POLICY = 'HALF_UP_INT_XOF' as const;
export const CITY_TAX_LINE_PREFIX = 'Taxe de séjour — ';
export const MAX_MANUAL_DISCOUNT_PERCENT = 100;

/**
 * Deterministic HALF_UP integer rounding for XOF amounts.
 * Always rounds exact `.5` away from zero and normalizes `-0` to `0`.
 */
export function roundXof(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const sign = value < 0 ? -1 : 1;
  const rounded = sign * Math.floor(Math.abs(value) + 0.5);
  return Object.is(rounded, -0) ? 0 : rounded;
}

export interface AppliedPricingRule {
  id: string;
  name: string;
  ruleType: 'SEASON' | 'WEEKEND' | 'LONG_STAY' | 'PROMO' | 'COMPANY';
  modifierType: HotelRateModifierType;
  modifierValue: number;
  amountXof: number;
  impactXof: number;
  promoCode?: string;
}

export interface NightlyRateBreakdown {
  date: string;
  baseRateXof: number;
  finalRateXof: number;
  appliedRuleNames: string[];
}

export interface HotelPriceQuote extends SharedHotelPriceQuote {
  currency: typeof HOTEL_CURRENCY;
  roundingPolicy: typeof HOTEL_ROUNDING_POLICY;
  roomTypeId: string;
  roomTypeName: string;
  checkInDate: string;
  checkOutDate: string;
  nights: number;
  nightsCount: number;
  baseNightlyRateXof: number;
  subtotalXof: number;
  baseSubtotalXof: number;
  surchargeXof: number;
  rulesDiscountXof: number;
  companyDiscountXof: number;
  manualDiscountXof: number;
  manualDiscountReason: string;
  discountXof: number;
  overrideNightlyRateXof: number | null;
  roomTotalXof: number;
  effectiveNightlyRateXof: number;
  avgNightlyRateXof: number;
  vatRatePercent: number;
  htAmountXof: number;
  vatAmountXof: number;
  cityTaxPerNightXof: number;
  cityTaxTotalXof: number;
  totalXof: number;
  grandTotalXof: number;
  promoCode: string;
  companyId: string | null;
  companyName: string | null;
  appliedRules: AppliedPricingRule[];
  nightlyBreakdown: NightlyRateBreakdown[];
  computedAt: string;
  snapshotJson: string;
}

export interface ComputeStayPriceQuoteInput {
  roomTypeId: string;
  checkInDate: string;
  checkOutDate: string;
  promoCode?: string | null;
  companyId?: string | null;
  overrideNightlyRateXof?: number | null;
  manualDiscountXof?: number | null;
  manualDiscountReason?: string | null;
}

function addDaysIso(isoDate: string, days: number): string {
  const dt = new Date(`${isoDate}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function getIsoWeekday(isoDate: string): number {
  const dt = new Date(`${isoDate}T00:00:00.000Z`);
  return dt.getUTCDay(); // 0 = Sun, 5 = Fri, 6 = Sat
}

function parseDaysOfWeek(raw: unknown): number[] {
  if (Array.isArray(raw)) {
    return raw.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
      }
    } catch {
      return [];
    }
  }
  return [];
}

function computeRuleDelta(baseAmount: number, modifierType: string, modifierValue: number): number {
  if (modifierType === 'PERCENT') {
    return roundXof((baseAmount * modifierValue) / 100);
  }
  return roundXof(modifierValue);
}

function newFolioId(): string {
  return `hfi_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

function assertCanOverridePricing(
  actor: AuthContext | undefined,
  overrideNightlyRateXof: number | null,
  manualDiscountXof: number,
): void {
  const wantsOverride = overrideNightlyRateXof !== null || manualDiscountXof > 0;
  if (!wantsOverride) return;
  if (!actor || !hasPermission(actor.permissions, 'hotel:manage')) {
    throw new AppError(
      403,
      'Droit hotel:manage requis pour modifier le tarif nuitée ou appliquer une remise manuelle.',
    );
  }
}

export async function computeStayPriceQuoteInTrx(
  trx: Knex.Transaction,
  rid: string,
  input: ComputeStayPriceQuoteInput,
  options: { actor?: AuthContext; enforceOverrideRbac?: boolean } = {},
): Promise<HotelPriceQuote> {
  assertTenantId(rid);
  const nights = assertValidStayDates(input.checkInDate, input.checkOutDate);

  const overrideRate =
    input.overrideNightlyRateXof !== undefined && input.overrideNightlyRateXof !== null
      ? roundXof(Number(input.overrideNightlyRateXof))
      : null;
  if (overrideRate !== null && overrideRate < 0) {
    throw new AppError(400, 'Le tarif nuitée dérogatoire ne peut pas être négatif.');
  }

  const manualDiscount =
    input.manualDiscountXof !== undefined && input.manualDiscountXof !== null
      ? roundXof(Number(input.manualDiscountXof))
      : 0;
  if (manualDiscount < 0) {
    throw new AppError(400, 'La remise manuelle ne peut pas être négative.');
  }

  if (options.enforceOverrideRbac !== false) {
    assertCanOverridePricing(options.actor, overrideRate, manualDiscount);
  }

  const roomType = (await trx('hotel_room_types')
    .where({ id: input.roomTypeId, restaurant_id: rid })
    .first()) as Record<string, unknown> | undefined;
  if (!roomType) {
    throw new AppError(404, 'Type de chambre introuvable pour cet établissement.');
  }

  const settingsRow = (await trx('hotel_settings')
    .where({ restaurant_id: rid })
    .first()) as Record<string, unknown> | undefined;

  const vatRatePercent = settingsRow ? Math.max(0, Number(settingsRow.vat_rate_percent ?? 18)) : 18;
  const cityTaxPerNightXof = settingsRow
    ? Math.max(0, roundXof(Number(settingsRow.city_tax_per_night_xof ?? 0)))
    : 0;

  const baseNightlyRateXof =
    overrideRate !== null
      ? overrideRate
      : Math.max(0, roundXof(Number(roomType.base_rate_xof || 0)));

  const cleanPromo = String(input.promoCode || '').trim().toUpperCase();
  const cleanCompanyId = input.companyId ? String(input.companyId).trim() : null;
  const cleanManualReason = String(input.manualDiscountReason || '').trim().slice(0, 200);

  let companyRow: Record<string, unknown> | undefined;
  if (cleanCompanyId) {
    companyRow = (await trx('hotel_companies')
      .where({ id: cleanCompanyId, restaurant_id: rid })
      .andWhere('active', '!=', 0)
      .first()) as Record<string, unknown> | undefined;
    if (!companyRow) {
      throw new AppError(404, 'Compte entreprise introuvable ou inactif.');
    }
  }

  // Load active pricing rules for this tenant (exact 0006_hotel_suite schema)
  const rulesRows = (await trx('hotel_rate_rules')
    .where({ restaurant_id: rid })
    .andWhere('active', '!=', 0)
    .andWhere((qb) => {
      qb.whereNull('room_type_id').orWhere('room_type_id', input.roomTypeId);
    })
    .orderBy('created_at', 'asc')) as Array<Record<string, unknown>>;

  const seasonRules = rulesRows.filter((r) => String(r.rule_type) === 'SEASON');
  const weekendRules = rulesRows.filter((r) => String(r.rule_type) === 'WEEKEND');
  const longStayRules = rulesRows.filter((r) => String(r.rule_type) === 'LONG_STAY');
  const promoRules = cleanPromo
    ? rulesRows.filter(
        (r) =>
          String(r.rule_type) === 'PROMO' &&
          String(r.promo_code || '').trim().toUpperCase() === cleanPromo,
      )
    : [];

  const ruleImpacts = new Map<string, AppliedPricingRule>();
  const addRuleImpact = (rule: Record<string, unknown>, impactXof: number) => {
    const id = String(rule.id);
    const existing = ruleImpacts.get(id);
    if (existing) {
      existing.impactXof += impactXof;
      existing.amountXof += impactXof;
    } else {
      const modifierType = (
        String(rule.modifier_type || 'PERCENT') === 'PERCENT' ? 'PERCENT' : 'FIXED_DELTA'
      ) as HotelRateModifierType;
      ruleImpacts.set(id, {
        id,
        name: String(rule.name || rule.rule_type),
        ruleType: String(rule.rule_type) as AppliedPricingRule['ruleType'],
        modifierType,
        modifierValue: Number(rule.modifier_value || 0),
        amountXof: impactXof,
        impactXof,
        promoCode: rule.promo_code ? String(rule.promo_code).trim().toUpperCase() : undefined,
      });
    }
  };

  let baseSubtotalXof = 0;
  let totalSurchargeXof = 0;
  let totalRulesDiscountXof = 0;
  const nightlyBreakdown: NightlyRateBreakdown[] = [];

  for (let i = 0; i < nights; i += 1) {
    const nightDate = addDaysIso(input.checkInDate, i);
    const dow = getIsoWeekday(nightDate); // 0=Sun, 5=Fri, 6=Sat

    let nightRate = baseNightlyRateXof;
    baseSubtotalXof += baseNightlyRateXof;
    const nightRuleNames: string[] = [];

    if (overrideRate === null) {
      // SEASON rules matching date range (first matching active season rule)
      for (const rule of seasonRules) {
        const start = rule.start_date ? String(rule.start_date) : '';
        const end = rule.end_date ? String(rule.end_date) : '';
        if (start && nightDate < start) continue;
        if (end && nightDate > end) continue;
        const delta = computeRuleDelta(
          baseNightlyRateXof,
          String(rule.modifier_type || 'PERCENT'),
          Number(rule.modifier_value || 0),
        );
        if (delta !== 0) {
          if (delta > 0) {
            nightRate += delta;
            totalSurchargeXof += delta;
            addRuleImpact(rule, delta);
          } else {
            const disc = Math.min(nightRate, Math.abs(delta));
            nightRate -= disc;
            totalRulesDiscountXof += disc;
            addRuleImpact(rule, -disc);
          }
          nightRuleNames.push(String(rule.name || 'Saison'));
        }
        break;
      }

      // WEEKEND rules (uses days_of_week_json if provided, otherwise Fri/Sat = [5, 6])
      for (const rule of weekendRules) {
        const start = rule.start_date ? String(rule.start_date) : '';
        const end = rule.end_date ? String(rule.end_date) : '';
        if (start && nightDate < start) continue;
        if (end && nightDate > end) continue;
        const days = parseDaysOfWeek(rule.days_of_week_json);
        const matchesDay = days.length > 0 ? days.includes(dow) : dow === 5 || dow === 6;
        if (!matchesDay) continue;
        const delta = computeRuleDelta(
          baseNightlyRateXof,
          String(rule.modifier_type || 'PERCENT'),
          Number(rule.modifier_value || 0),
        );
        if (delta !== 0) {
          if (delta > 0) {
            nightRate += delta;
            totalSurchargeXof += delta;
            addRuleImpact(rule, delta);
          } else {
            const disc = Math.min(nightRate, Math.abs(delta));
            nightRate -= disc;
            totalRulesDiscountXof += disc;
            addRuleImpact(rule, -disc);
          }
          nightRuleNames.push(String(rule.name || 'Week-end'));
        }
        break;
      }
    }

    nightlyBreakdown.push({
      date: nightDate,
      baseRateXof: baseNightlyRateXof,
      finalRateXof: nightRate,
      appliedRuleNames: nightRuleNames,
    });
  }

  let runningRoomSubtotal = Math.max(0, baseSubtotalXof + totalSurchargeXof - totalRulesDiscountXof);

  // LONG_STAY rule (stay-level)
  if (overrideRate === null) {
    for (const rule of longStayRules) {
      const minNights = Math.max(1, Number(rule.min_nights || 1));
      if (nights < minNights) continue;
      const start = rule.start_date ? String(rule.start_date) : '';
      const end = rule.end_date ? String(rule.end_date) : '';
      if (start && input.checkInDate < start) continue;
      if (end && input.checkInDate > end) continue;
      const delta = computeRuleDelta(
        runningRoomSubtotal,
        String(rule.modifier_type || 'PERCENT'),
        Number(rule.modifier_value || 0),
      );
      if (delta !== 0) {
        if (delta > 0) {
          totalSurchargeXof += delta;
          runningRoomSubtotal += delta;
          addRuleImpact(rule, delta);
        } else {
          const disc = Math.min(runningRoomSubtotal, Math.abs(delta));
          totalRulesDiscountXof += disc;
          runningRoomSubtotal -= disc;
          addRuleImpact(rule, -disc);
        }
      }
      break;
    }
  }

  // PROMO rule (stay-level)
  if (cleanPromo && promoRules.length > 0) {
    const rule = promoRules[0];
    const start = rule.start_date ? String(rule.start_date) : '';
    const end = rule.end_date ? String(rule.end_date) : '';
    const minNights = Math.max(0, Number(rule.min_nights || 0));
    const dateValid =
      (!start || input.checkInDate >= start) && (!end || input.checkInDate <= end);
    if (dateValid && nights >= minNights) {
      const delta = computeRuleDelta(
        runningRoomSubtotal,
        String(rule.modifier_type || 'PERCENT'),
        Number(rule.modifier_value || 0),
      );
      if (delta !== 0) {
        if (delta > 0) {
          totalSurchargeXof += delta;
          runningRoomSubtotal += delta;
          addRuleImpact(rule, delta);
        } else {
          const disc = Math.min(runningRoomSubtotal, Math.abs(delta));
          totalRulesDiscountXof += disc;
          runningRoomSubtotal -= disc;
          addRuleImpact(rule, -disc);
        }
      }
    }
  }

  // COMPANY negotiated rates & contract discount (stay-level)
  let companyDiscountXof = 0;
  let companyName: string | null = null;
  if (companyRow) {
    companyName = String(companyRow.name || '');
    let discountPct = Math.max(0, Math.min(100, Number(companyRow.discount_percent || 0)));
    let negotiatedRateEntry: { roomTypeId: string; negotiatedRateXof: number; minNights?: number } | null = null;
    let contractRef = String(companyRow.contract_reference || '').trim();

    if (await trx.schema.hasTable('hotel_company_contracts')) {
      const activeContracts = (await trx('hotel_company_contracts')
        .where({ restaurant_id: rid, company_id: String(companyRow.id), status: 'ACTIVE' })
        .andWhere('start_date', '<=', input.checkInDate)
        .andWhere('end_date', '>=', input.checkInDate)
        .orderBy('created_at', 'desc')) as Array<Record<string, unknown>>;

      for (const ct of activeContracts) {
        const ctDisc = Math.max(0, Math.min(100, Number(ct.discount_percent || 0)));
        if (ctDisc > discountPct) {
          discountPct = ctDisc;
          contractRef = String(ct.reference || contractRef).trim();
        }
        try {
          const parsedRates = JSON.parse(String(ct.negotiated_rates_json || '[]'));
          if (Array.isArray(parsedRates)) {
            const match = parsedRates.find(
              (r) =>
                r &&
                String(r.roomTypeId || '') === input.roomTypeId &&
                nights >= Math.max(1, Number(r.minNights || 1)),
            );
            if (match && Number(match.negotiatedRateXof) >= 0) {
              negotiatedRateEntry = {
                roomTypeId: String(match.roomTypeId),
                negotiatedRateXof: roundXof(Number(match.negotiatedRateXof)),
                minNights: match.minNights ? Number(match.minNights) : undefined,
              };
              contractRef = String(ct.reference || contractRef).trim();
              break;
            }
          }
        } catch {
          // Ignore malformed JSON gracefully
        }
      }
    }

    if (!negotiatedRateEntry && companyRow.negotiated_rates_json) {
      try {
        const parsedCompRates = JSON.parse(String(companyRow.negotiated_rates_json || '[]'));
        if (Array.isArray(parsedCompRates)) {
          const match = parsedCompRates.find(
            (r) =>
              r &&
              String(r.roomTypeId || '') === input.roomTypeId &&
              nights >= Math.max(1, Number(r.minNights || 1)),
          );
          if (match && Number(match.negotiatedRateXof) >= 0) {
            negotiatedRateEntry = {
              roomTypeId: String(match.roomTypeId),
              negotiatedRateXof: roundXof(Number(match.negotiatedRateXof)),
              minNights: match.minNights ? Number(match.minNights) : undefined,
            };
          }
        }
      } catch {
        // Ignore malformed JSON gracefully
      }
    }

    if (overrideRate === null && negotiatedRateEntry !== null) {
      const targetTotal = Math.max(0, negotiatedRateEntry.negotiatedRateXof * nights);
      if (targetTotal < runningRoomSubtotal) {
        companyDiscountXof = runningRoomSubtotal - targetTotal;
        runningRoomSubtotal = targetTotal;
        ruleImpacts.set(`company_${String(companyRow.id)}`, {
          id: String(companyRow.id),
          name: `Tarif négocié — ${companyName}${contractRef ? ` (${contractRef})` : ''}`,
          ruleType: 'COMPANY',
          modifierType: 'FIXED_DELTA',
          modifierValue: -companyDiscountXof,
          amountXof: -companyDiscountXof,
          impactXof: -companyDiscountXof,
        });
      }
    } else if (discountPct > 0) {
      companyDiscountXof = Math.min(
        runningRoomSubtotal,
        roundXof((runningRoomSubtotal * discountPct) / 100),
      );
      runningRoomSubtotal -= companyDiscountXof;
      ruleImpacts.set(`company_${String(companyRow.id)}`, {
        id: String(companyRow.id),
        name: `Tarif société — ${companyName}${contractRef ? ` (${contractRef})` : ''}`,
        ruleType: 'COMPANY',
        modifierType: 'PERCENT',
        modifierValue: -discountPct,
        amountXof: -companyDiscountXof,
        impactXof: -companyDiscountXof,
      });
    }
  }

  // Enforce discount cap on manual discount
  const preDiscountGross = baseSubtotalXof + totalSurchargeXof;
  const maxAllowedManual = Math.min(
    runningRoomSubtotal,
    roundXof((preDiscountGross * MAX_MANUAL_DISCOUNT_PERCENT) / 100),
  );
  if (manualDiscount > maxAllowedManual) {
    throw new AppError(
      400,
      `La remise manuelle (${manualDiscount} XOF) dépasse le plafond autorisé (${maxAllowedManual} XOF).`,
    );
  }

  const roomTotalXof = Math.max(0, runningRoomSubtotal - manualDiscount);
  const totalDiscountXof = totalRulesDiscountXof + companyDiscountXof + manualDiscount;
  const effectiveNightlyRateXof = nights > 0 ? roundXof(roomTotalXof / nights) : roomTotalXof;

  // VAT-inclusive exact partition: htAmountXof + vatAmountXof === roomTotalXof
  const totalXof = roomTotalXof;
  const htAmountXof =
    vatRatePercent > 0 ? roundXof(totalXof / (1 + vatRatePercent / 100)) : totalXof;
  const vatAmountXof = totalXof - htAmountXof;

  // City tax is strictly outside the VAT base
  const cityTaxTotalXof = roundXof(cityTaxPerNightXof * nights);
  const grandTotalXof = totalXof + cityTaxTotalXof;

  const appliedRules = Array.from(ruleImpacts.values());
  const computedAt = new Date().toISOString();

  const quoteWithoutSnapshot = {
    currency: HOTEL_CURRENCY,
    roundingPolicy: HOTEL_ROUNDING_POLICY,
    roomTypeId: String(roomType.id),
    roomTypeName: String(roomType.name || ''),
    checkInDate: input.checkInDate,
    checkOutDate: input.checkOutDate,
    nights,
    nightsCount: nights,
    baseNightlyRateXof,
    subtotalXof: baseSubtotalXof,
    baseSubtotalXof,
    surchargeXof: totalSurchargeXof,
    rulesDiscountXof: totalRulesDiscountXof,
    companyDiscountXof,
    manualDiscountXof: manualDiscount,
    manualDiscountReason: cleanManualReason,
    discountXof: totalDiscountXof,
    overrideNightlyRateXof: overrideRate,
    roomTotalXof,
    effectiveNightlyRateXof,
    avgNightlyRateXof: effectiveNightlyRateXof,
    vatRatePercent,
    htAmountXof,
    vatAmountXof,
    cityTaxPerNightXof,
    cityTaxTotalXof,
    totalXof,
    grandTotalXof,
    promoCode: cleanPromo,
    companyId: cleanCompanyId,
    companyName,
    appliedRules,
    nightlyBreakdown,
    computedAt,
  };

  return {
    ...quoteWithoutSnapshot,
    snapshotJson: JSON.stringify(quoteWithoutSnapshot),
  };
}

export async function calculateServerPriceQuote(
  rid: string,
  input: ComputeStayPriceQuoteInput,
  actor?: AuthContext,
): Promise<HotelPriceQuote> {
  assertTenantId(rid);
  return withTransaction((trx) =>
    computeStayPriceQuoteInTrx(trx, rid, input, {
      actor,
      enforceOverrideRbac: true,
    }),
  );
}

export function buildPricingColumnValues(quote: HotelPriceQuote) {
  return {
    nights_count: quote.nights,
    nightly_rate_xof: quote.effectiveNightlyRateXof,
    discount_xof: quote.discountXof,
    base_subtotal_xof: quote.baseSubtotalXof,
    surcharge_xof: quote.surchargeXof,
    room_total_xof: quote.roomTotalXof,
    city_tax_total_xof: quote.cityTaxTotalXof,
    vat_rate_percent: quote.vatRatePercent,
    vat_amount_xof: quote.vatAmountXof,
    pricing_snapshot_json: quote.snapshotJson,
  };
}

/**
 * Synchronizes ROOM_NIGHT and CITY_TAX folio lines for a stay so that
 * SUM(total_xof) matches the certified server quote to the exact XOF (zero rounding drift).
 */
export async function syncStayPricingFolioLines(
  trx: Knex.Transaction,
  rid: string,
  stayId: string,
  quote: HotelPriceQuote,
  roomNumber: string,
  postedByUserId: string | null,
  now: string,
): Promise<void> {
  await trx('hotel_folio_items')
    .where({ restaurant_id: rid, stay_id: stayId, category: 'ROOM_NIGHT' })
    .delete();
  await trx('hotel_folio_items')
    .where({ restaurant_id: rid, stay_id: stayId, category: 'CITY_TAX' })
    .delete();
  await trx('hotel_folio_items')
    .where({ restaurant_id: rid, stay_id: stayId })
    .andWhere('description', 'like', `${CITY_TAX_LINE_PREFIX}%`)
    .delete();

  const roomDescription = `Chambre ${roomNumber} (${quote.nights} nuit${quote.nights > 1 ? 's' : ''}${
    quote.promoCode ? ` · promo ${quote.promoCode}` : ''
  })`;
  await trx('hotel_folio_items').insert({
    id: newFolioId(),
    restaurant_id: rid,
    stay_id: stayId,
    category: 'ROOM_NIGHT',
    description: roomDescription,
    quantity: quote.nights,
    unit_price_xof: quote.effectiveNightlyRateXof,
    total_xof: quote.roomTotalXof,
    linked_order_id: null,
    posted_by_user_id: postedByUserId,
    created_at: now,
  });

  if (quote.cityTaxTotalXof > 0) {
    await trx('hotel_folio_items').insert({
      id: newFolioId(),
      restaurant_id: rid,
      stay_id: stayId,
      category: 'CITY_TAX',
      description: `${CITY_TAX_LINE_PREFIX}${quote.nights} nuit${quote.nights > 1 ? 's' : ''} × ${quote.cityTaxPerNightXof} XOF`,
      quantity: quote.nights,
      unit_price_xof: quote.cityTaxPerNightXof,
      total_xof: quote.cityTaxTotalXof,
      linked_order_id: null,
      posted_by_user_id: postedByUserId,
      created_at: now,
    });
  }
}
