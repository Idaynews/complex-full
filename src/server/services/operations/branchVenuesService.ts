import { generateId, withTransaction } from '../../db.ts';
import { runWithBypassRls, withTenantTransaction } from '../../knex.ts';
import { type AuthContext, recordAudit } from '../../auth.ts';
import { operationsRepository, OperationsRepository } from '../../repositories/operationsRepository.ts';
import { BaseService } from '../BaseService.ts';
import { AppError } from '../errors.ts';

import { createOrganizationEstablishment } from '../saasBillingService.ts';

export class BranchVenuesService extends BaseService<OperationsRepository> {
  constructor(repo = operationsRepository) {
    super(repo);
  }

  async createBranchVenue(auth: AuthContext, body: Record<string, unknown>) {
    return createOrganizationEstablishment(auth, body);
  }

  async getConsolidatedOverview(auth: AuthContext) {
    const venues = await runWithBypassRls(() =>
      withTransaction(async (trx) => {
        return (await trx('restaurant_members as rm')
          .join('restaurants as r', 'r.id', 'rm.restaurant_id')
          .select(
            'r.id as restaurantId',
            'r.name',
            'r.slug',
            'r.city',
            'r.status',
            'rm.role',
          )
          .where({
            'rm.user_id': auth.userId,
            'rm.status': 'ACTIVE',
          })
          .whereNull('r.deleted_at')
          .andWhereNot('r.status', 'DELETED')
          .whereIn('rm.role', ['OWNER', 'MANAGER'])
          .orderBy('rm.created_at', 'asc')) as Array<{
          restaurantId: string;
          name: string;
          slug: string;
          city: string;
          status: string;
          role: string;
        }>;
      }),
    );

    const perVenue: Array<{
      restaurantId: string;
      name: string;
      slug: string;
      city: string;
      status: string;
      role: string;
      totalRevenueXof: number;
      ordersCount: number;
      totalTables: number;
      occupiedTables: number;
      lowStocksCount: number;
    }> = [];

    for (const v of venues) {
      const metrics = await withTenantTransaction(v.restaurantId, async (trx) => {
        const rev = (await trx('orders')
          .where('restaurant_id', v.restaurantId)
          .andWhereNot('status', 'CANCELLED')
          .select(
            trx.raw('COALESCE(SUM(total_xof), 0) as "totalRevenueXof"'),
            trx.raw('COUNT(*) as "ordersCount"'),
          )
          .first()) as unknown as
          | { totalRevenueXof: number | string; ordersCount: number | string }
          | undefined;
        const tables = (await trx('dining_tables')
          .where('restaurant_id', v.restaurantId)
          .select(
            trx.raw('COUNT(*) as "totalTables"'),
            trx.raw(
              "SUM(CASE WHEN status = 'OCCUPIED' THEN 1 ELSE 0 END) as \"occupiedTables\"",
            ),
          )
          .first()) as unknown as
          | { totalTables: number | string; occupiedTables: number | string | null }
          | undefined;
        const lowStocks = (await trx('stocks')
          .where('restaurant_id', v.restaurantId)
          .whereNull('deleted_at')
          .whereRaw('quantity <= min_threshold')
          .count<{ c: number | string }>('* as c')
          .first()) as { c: number | string } | undefined;
        return {
          totalRevenueXof: Number(rev?.totalRevenueXof || 0),
          ordersCount: Number(rev?.ordersCount || 0),
          totalTables: Number(tables?.totalTables || 0),
          occupiedTables: Number(tables?.occupiedTables || 0),
          lowStocksCount: Number(lowStocks?.c || 0),
        };
      });
      perVenue.push({
        ...v,
        ...metrics,
      });
    }
    return {
      totals: {
        venuesCount: perVenue.length,
        totalRevenueXof: perVenue.reduce((s, v) => s + v.totalRevenueXof, 0),
        totalOrdersCount: perVenue.reduce((s, v) => s + v.ordersCount, 0),
        totalLowStocksCount: perVenue.reduce((s, v) => s + v.lowStocksCount, 0),
      },
      venues: perVenue,
    };
  }
}
