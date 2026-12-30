import { getKnex } from '../../db.ts';
import type { AuthContext } from '../../auth.ts';
import { hasPlanFeature } from '../../../shared/planFeatures.ts';
import { normalizePhoneKey } from '../pricingEngine.ts';
import { AppError } from '../errors.ts';
import { assertTenantId } from './shared.ts';

export type UnifiedCrmSource = 'RESTAURANT' | 'HOTEL';

export interface UnifiedCrmRestaurantProfile {
  customerId: string;
  loyaltyPoints: number;
  visitsCount: number;
  totalSpentXof: number;
  creditBalanceXof: number;
  creditLimitXof: number;
  preferences: string;
}

export interface UnifiedCrmHotelProfile {
  guestId: string;
  vipTier: string;
  loyaltyTier: string;
  loyaltyPoints: number;
  staysCount: number;
  totalSpentXof: number;
  isBlacklisted: boolean;
  anonymized: boolean;
}

export interface UnifiedCrmContact {
  unifiedKey: string;
  fullName: string;
  phone: string;
  email: string;
  sources: UnifiedCrmSource[];
  restaurant: UnifiedCrmRestaurantProfile | null;
  hotel: UnifiedCrmHotelProfile | null;
  combinedLoyaltyPoints: number;
  combinedTotalSpentXof: number;
  combinedVisitsCount: number;
  vipTier: string;
  createdAt: string;
}

export interface UnifiedCrmSummary {
  totalContacts: number;
  restaurantOnlyCount: number;
  hotelOnlyCount: number;
  crossModuleCount: number;
  combinedRevenueXof: number;
  combinedLoyaltyPoints: number;
}

interface RawRestaurantCustomer {
  id: string;
  full_name: string;
  phone?: string | null;
  email?: string | null;
  loyalty_points?: number | string | null;
  visits_count?: number | string | null;
  total_spent_xof?: number | string | null;
  credit_balance_xof?: number | string | null;
  credit_limit_xof?: number | string | null;
  preferences?: string | null;
  created_at?: string | null;
}

interface RawHotelGuest {
  id: string;
  full_name: string;
  phone?: string | null;
  email?: string | null;
  vip_tier?: string | null;
  loyalty_tier?: string | null;
  loyalty_points?: number | string | null;
  blacklisted?: number | boolean | null;
  anonymized_at?: string | null;
  created_at?: string | null;
}

function buildMatchKeys(phone?: string | null, email?: string | null): string[] {
  const keys: string[] = [];
  const phoneKey = normalizePhoneKey(String(phone || ''));
  if (phoneKey.length >= 6) {
    keys.push(`phone:${phoneKey}`);
  }
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (cleanEmail && cleanEmail.includes('@')) {
    keys.push(`email:${cleanEmail}`);
  }
  return keys;
}

function rankVipTier(tier: string): number {
  switch (tier.toUpperCase()) {
    case 'PLATINUM':
      return 4;
    case 'VIP':
    case 'GOLD':
      return 3;
    case 'SILVER':
      return 2;
    default:
      return 1;
  }
}

export async function listUnifiedCrmContacts(
  auth: AuthContext,
  options: { search?: string; source?: string; limit?: number } = {},
): Promise<{ summary: UnifiedCrmSummary; contacts: UnifiedCrmContact[] }> {
  const rid = auth.restaurantId;
  if (!rid) {
    throw new AppError(403, 'Contexte établissement requis.');
  }
  assertTenantId(rid);

  const canRestaurant =
    (auth.role === 'OWNER' || auth.permissions.includes('customers:read')) &&
    hasPlanFeature(auth.planFeatures, 'customers_loyalty');
  const canHotel =
    (auth.role === 'OWNER' || auth.permissions.includes('hotel:read')) &&
    hasPlanFeature(auth.planFeatures, 'hotel_pms');

  if (!canRestaurant && !canHotel) {
    throw new AppError(
      403,
      'Aucun module CRM (Restaurant ou Hôtel) n’est autorisé pour ce compte.',
    );
  }

  const kx = getKnex();
  const [restaurantRows, hotelRows, stayAggRows] = await Promise.all([
    canRestaurant
      ? ((kx('customers')
          .select(
            'id',
            'full_name',
            'phone',
            'email',
            'loyalty_points',
            'visits_count',
            'total_spent_xof',
            'credit_balance_xof',
            'credit_limit_xof',
            'preferences',
            'created_at',
          )
          .where('restaurant_id', rid)
          .orderBy('created_at', 'desc')) as Promise<RawRestaurantCustomer[]>)
      : Promise.resolve([]),
    canHotel
      ? ((kx('hotel_guests')
          .select(
            'id',
            'full_name',
            'phone',
            'email',
            'vip_tier',
            'loyalty_tier',
            'loyalty_points',
            'blacklisted',
            'anonymized_at',
            'created_at',
          )
          .where('restaurant_id', rid)
          .orderBy('created_at', 'desc')) as Promise<RawHotelGuest[]>)
      : Promise.resolve([]),
    canHotel
      ? ((kx('hotel_stays')
          .select('guest_id')
          .count<{ guest_id: string; stays_count: string | number; total_spent: string | number }[]>('id as stays_count')
          .sum('total_charges_xof as total_spent')
          .where('restaurant_id', rid)
          .whereNotNull('guest_id')
          .whereNot('status', 'CANCELLED')
          .groupBy('guest_id')) as unknown as Promise<
          Array<{
            guest_id: string;
            stays_count: string | number;
            total_spent: string | number;
          }>
        >)
      : Promise.resolve([]),
  ]);

  const staysByGuest = new Map<string, { count: number; totalSpent: number }>();
  for (const row of stayAggRows) {
    staysByGuest.set(String(row.guest_id), {
      count: Number(row.stays_count || 0),
      totalSpent: Math.round(Number(row.total_spent || 0)),
    });
  }

  const unifiedMap = new Map<string, UnifiedCrmContact>();
  const keyAliasMap = new Map<string, string>();

  const registerAliases = (primaryKey: string, keys: string[]) => {
    for (const k of keys) {
      if (!keyAliasMap.has(k)) {
        keyAliasMap.set(k, primaryKey);
      }
    }
  };

  for (const c of restaurantRows) {
    const matchKeys = buildMatchKeys(c.phone, c.email);
    const primaryKey =
      matchKeys.map((k) => keyAliasMap.get(k)).find(Boolean) ||
      matchKeys[0] ||
      `cust:${c.id}`;
    const existing = unifiedMap.get(primaryKey);
    const restoProfile: UnifiedCrmRestaurantProfile = {
      customerId: String(c.id),
      loyaltyPoints: Math.max(0, Math.round(Number(c.loyalty_points || 0))),
      visitsCount: Math.max(0, Math.round(Number(c.visits_count || 0))),
      totalSpentXof: Math.max(0, Math.round(Number(c.total_spent_xof || 0))),
      creditBalanceXof: Math.round(Number(c.credit_balance_xof || 0)),
      creditLimitXof: Math.max(0, Math.round(Number(c.credit_limit_xof || 0))),
      preferences: String(c.preferences || ''),
    };

    if (existing) {
      if (!existing.sources.includes('RESTAURANT')) {
        existing.sources.push('RESTAURANT');
      }
      if (!existing.restaurant) {
        existing.restaurant = restoProfile;
      } else {
        existing.restaurant.loyaltyPoints += restoProfile.loyaltyPoints;
        existing.restaurant.visitsCount += restoProfile.visitsCount;
        existing.restaurant.totalSpentXof += restoProfile.totalSpentXof;
        existing.restaurant.creditBalanceXof += restoProfile.creditBalanceXof;
      }
      if (!existing.phone && c.phone) existing.phone = String(c.phone);
      if (!existing.email && c.email) existing.email = String(c.email);
    } else {
      unifiedMap.set(primaryKey, {
        unifiedKey: primaryKey,
        fullName: String(c.full_name || '').trim() || 'Client',
        phone: String(c.phone || '').trim(),
        email: String(c.email || '').trim(),
        sources: ['RESTAURANT'],
        restaurant: restoProfile,
        hotel: null,
        combinedLoyaltyPoints: restoProfile.loyaltyPoints,
        combinedTotalSpentXof: restoProfile.totalSpentXof,
        combinedVisitsCount: restoProfile.visitsCount,
        vipTier: 'STANDARD',
        createdAt: String(c.created_at || ''),
      });
    }
    registerAliases(primaryKey, matchKeys);
  }

  for (const g of hotelRows) {
    const anonymized = Boolean(g.anonymized_at);
    const matchKeys = anonymized ? [] : buildMatchKeys(g.phone, g.email);
    const primaryKey =
      matchKeys.map((k) => keyAliasMap.get(k)).find(Boolean) ||
      matchKeys[0] ||
      `guest:${g.id}`;
    const agg = staysByGuest.get(String(g.id)) || { count: 0, totalSpent: 0 };
    const hotelProfile: UnifiedCrmHotelProfile = {
      guestId: String(g.id),
      vipTier: String(g.vip_tier || 'STANDARD').toUpperCase(),
      loyaltyTier: String(g.loyalty_tier || 'BRONZE').toUpperCase(),
      loyaltyPoints: Math.max(0, Math.round(Number(g.loyalty_points || 0))),
      staysCount: agg.count,
      totalSpentXof: agg.totalSpent,
      isBlacklisted: Boolean(g.blacklisted),
      anonymized,
    };

    const existing = unifiedMap.get(primaryKey);
    if (existing) {
      if (!existing.sources.includes('HOTEL')) {
        existing.sources.push('HOTEL');
      }
      if (!existing.hotel) {
        existing.hotel = hotelProfile;
      } else {
        existing.hotel.loyaltyPoints += hotelProfile.loyaltyPoints;
        existing.hotel.staysCount += hotelProfile.staysCount;
        existing.hotel.totalSpentXof += hotelProfile.totalSpentXof;
        existing.hotel.isBlacklisted =
          existing.hotel.isBlacklisted || hotelProfile.isBlacklisted;
        if (rankVipTier(hotelProfile.vipTier) > rankVipTier(existing.hotel.vipTier)) {
          existing.hotel.vipTier = hotelProfile.vipTier;
        }
      }
      if (!existing.phone && g.phone) existing.phone = String(g.phone);
      if (!existing.email && g.email) existing.email = String(g.email);
      if (rankVipTier(hotelProfile.vipTier) > rankVipTier(existing.vipTier)) {
        existing.vipTier = hotelProfile.vipTier;
      }
    } else {
      unifiedMap.set(primaryKey, {
        unifiedKey: primaryKey,
        fullName: String(g.full_name || '').trim() || 'Client hôtel',
        phone: String(g.phone || '').trim(),
        email: String(g.email || '').trim(),
        sources: ['HOTEL'],
        restaurant: null,
        hotel: hotelProfile,
        combinedLoyaltyPoints: hotelProfile.loyaltyPoints,
        combinedTotalSpentXof: hotelProfile.totalSpentXof,
        combinedVisitsCount: hotelProfile.staysCount,
        vipTier: hotelProfile.vipTier,
        createdAt: String(g.created_at || ''),
      });
    }
    registerAliases(primaryKey, matchKeys);
  }

  let contacts = Array.from(unifiedMap.values()).map((entry) => ({
    ...entry,
    combinedLoyaltyPoints:
      (entry.restaurant?.loyaltyPoints || 0) + (entry.hotel?.loyaltyPoints || 0),
    combinedTotalSpentXof:
      (entry.restaurant?.totalSpentXof || 0) + (entry.hotel?.totalSpentXof || 0),
    combinedVisitsCount:
      (entry.restaurant?.visitsCount || 0) + (entry.hotel?.staysCount || 0),
  }));

  const summary: UnifiedCrmSummary = {
    totalContacts: contacts.length,
    restaurantOnlyCount: contacts.filter(
      (c) => c.sources.length === 1 && c.sources[0] === 'RESTAURANT',
    ).length,
    hotelOnlyCount: contacts.filter(
      (c) => c.sources.length === 1 && c.sources[0] === 'HOTEL',
    ).length,
    crossModuleCount: contacts.filter((c) => c.sources.length === 2).length,
    combinedRevenueXof: contacts.reduce((acc, c) => acc + c.combinedTotalSpentXof, 0),
    combinedLoyaltyPoints: contacts.reduce((acc, c) => acc + c.combinedLoyaltyPoints, 0),
  };

  const sourceFilter = String(options.source || '').trim().toUpperCase();
  if (sourceFilter === 'RESTAURANT') {
    contacts = contacts.filter((c) => c.sources.includes('RESTAURANT'));
  } else if (sourceFilter === 'HOTEL') {
    contacts = contacts.filter((c) => c.sources.includes('HOTEL'));
  } else if (sourceFilter === 'BOTH') {
    contacts = contacts.filter((c) => c.sources.length === 2);
  }

  const search = String(options.search || '').trim().toLowerCase();
  if (search) {
    contacts = contacts.filter(
      (c) =>
        c.fullName.toLowerCase().includes(search) ||
        c.phone.toLowerCase().includes(search) ||
        c.email.toLowerCase().includes(search),
    );
  }

  contacts.sort((a, b) => b.combinedTotalSpentXof - a.combinedTotalSpentXof);

  const rawLimit = Number(options.limit);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(500, Math.round(rawLimit))) : 200;

  return {
    summary,
    contacts: contacts.slice(0, limit),
  };
}
