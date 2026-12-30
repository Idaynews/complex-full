import { withTenantTransaction } from '../knex.ts';
import { type AuthContext, recordAudit } from '../auth.ts';
import { AppError } from './errors.ts';
import type { Permission } from '../../types/index.ts';
import type { PlanFeatureKey } from '../../shared/planFeatures.ts';

export type WorkspaceSearchCategory =
  | 'stays'
  | 'guests'
  | 'rooms'
  | 'companies'
  | 'orders'
  | 'reservations'
  | 'menu'
  | 'stocks'
  | 'customers'
  | 'staff';

export interface WorkspaceSearchResultItem {
  id: string;
  category: WorkspaceSearchCategory;
  categoryLabel: string;
  title: string;
  subtitle: string;
  status?: string;
  to: string;
}

export interface WorkspaceSearchResponse {
  query: string;
  total: number;
  results: WorkspaceSearchResultItem[];
}

export type WorkspaceExportEntity =
  | 'stays'
  | 'guests'
  | 'orders'
  | 'stocks'
  | 'staff'
  | 'reservations'
  | 'invoices'
  | 'audit-logs';

export interface WorkspaceExportFilters {
  search?: string;
  status?: string;
  from?: string;
  to?: string;
}

export interface WorkspaceActivityMetric {
  id: string;
  label: string;
  value: number;
  tone: 'neutral' | 'accent' | 'warning' | 'danger' | 'success';
  to: string;
}

export interface WorkspaceActivityLogItem {
  id: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  actorEmail: string;
  actorRole: string;
  createdAt: string;
}

export interface WorkspaceActivitySummary {
  role: string;
  generatedAt: string;
  metrics: WorkspaceActivityMetric[];
  recentActivity: WorkspaceActivityLogItem[];
  canReadAudit: boolean;
}

function hasPerm(auth: AuthContext, permission: Permission): boolean {
  if (auth.role === 'SUPER_ADMIN') return true;
  if (Array.isArray(auth.permissions)) {
    return auth.permissions.includes(permission);
  }
  return false;
}

function hasPlanFeature(auth: AuthContext, feature: PlanFeatureKey): boolean {
  if (auth.role === 'SUPER_ADMIN') return true;
  const features = (auth as unknown as { planFeatures?: Record<string, boolean> }).planFeatures;
  if (!features) return false;
  return Boolean(features[feature]);
}

function assertTenant(auth: AuthContext): string {
  const rid = auth.restaurantId;
  if (!rid) {
    throw new AppError(400, 'Aucun établissement actif sélectionné.');
  }
  return rid;
}

export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  // Neutralize spreadsheet formula injection including leading whitespace/control chars
  const safe = /^[\s\u0000-\u001F]*[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r;]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildCsvDocument(headers: string[], rows: Array<Array<unknown>>): string {
  const lines = [
    headers.map(escapeCsvCell).join(';'),
    ...rows.map((row) => row.map(escapeCsvCell).join(';')),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}

function normalizeIsoDate(input?: string): string | null {
  if (!input) return null;
  const trimmed = input.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  return null;
}

function likePattern(query: string): string {
  const escaped = query.trim().toLowerCase().replace(/[%_\\]/g, '\\$&');
  return `%${escaped}%`;
}

export async function globalWorkspaceSearch(
  auth: AuthContext,
  rawQuery: string,
  options?: { limit?: number },
): Promise<WorkspaceSearchResponse> {
  const rid = assertTenant(auth);
  const query = (rawQuery || '').trim().slice(0, 80);
  if (query.length < 2) {
    return { query, total: 0, results: [] };
  }

  const maxTotal = Math.min(Math.max(Number(options?.limit) || 24, 5), 50);
  const perEntity = 5;
  const pattern = likePattern(query);
  const results: WorkspaceSearchResultItem[] = [];

  await withTenantTransaction(rid, async (trx) => {
    const canHotel = hasPerm(auth, 'hotel:read') && hasPlanFeature(auth, 'hotel_pms');

    if (canHotel) {
      const stays = await trx('hotel_stays')
        .where({ restaurant_id: rid })
        .andWhere((qb) => {
          qb.whereRaw('LOWER(reference) LIKE ? ESCAPE \'\\\'', [pattern])
            .orWhereRaw('LOWER(guest_name) LIKE ? ESCAPE \'\\\'', [pattern])
            .orWhereRaw('LOWER(guest_phone) LIKE ? ESCAPE \'\\\'', [pattern])
            .orWhereRaw('LOWER(guest_email) LIKE ? ESCAPE \'\\\'', [pattern]);
        })
        .select('id', 'reference', 'guest_name', 'check_in_date', 'check_out_date', 'status')
        .orderBy('created_at', 'desc')
        .limit(perEntity);

      for (const s of stays) {
        results.push({
          id: `stay:${s.id}`,
          category: 'stays',
          categoryLabel: 'Séjours',
          title: `${s.reference} — ${s.guest_name}`,
          subtitle: `${s.check_in_date} → ${s.check_out_date}`,
          status: s.status,
          to: `/app/hotel/stays?search=${encodeURIComponent(s.reference)}`,
        });
      }

      // Strictly exclude sensitive identity document numbers from global search
      const guests = await trx('hotel_guests')
        .where({ restaurant_id: rid })
        .andWhere((qb) => {
          qb.whereRaw('LOWER(full_name) LIKE ? ESCAPE \'\\\'', [pattern])
            .orWhereRaw('LOWER(phone) LIKE ? ESCAPE \'\\\'', [pattern])
            .orWhereRaw('LOWER(email) LIKE ? ESCAPE \'\\\'', [pattern]);
        })
        .select('id', 'full_name', 'phone', 'email', 'vip_status', 'blacklisted')
        .orderBy('updated_at', 'desc')
        .limit(perEntity);

      for (const g of guests) {
        const flags: string[] = [];
        if (g.vip_status) flags.push('VIP');
        if (g.blacklisted) flags.push('LISTE NOIRE');
        results.push({
          id: `guest:${g.id}`,
          category: 'guests',
          categoryLabel: 'Clients CRM',
          title: g.full_name,
          subtitle: [g.phone, g.email].filter(Boolean).join(' · ') || 'Fiche client hôtel',
          status: flags.length > 0 ? flags.join(' · ') : undefined,
          to: `/app/hotel/guests?search=${encodeURIComponent(g.full_name)}`,
        });
      }

      const rooms = await trx('hotel_rooms')
        .where({ restaurant_id: rid, active: 1 })
        .andWhere((qb) => {
          qb.whereRaw('LOWER(number) LIKE ? ESCAPE \'\\\'', [pattern]).orWhereRaw(
            'LOWER(floor) LIKE ? ESCAPE \'\\\'',
            [pattern],
          );
        })
        .select('id', 'number', 'floor', 'status')
        .orderBy('number', 'asc')
        .limit(perEntity);

      for (const r of rooms) {
        results.push({
          id: `room:${r.id}`,
          category: 'rooms',
          categoryLabel: 'Chambres',
          title: `Chambre ${r.number}`,
          subtitle: `Étage ${r.floor}`,
          status: r.status,
          to: `/app/hotel/rooms?room=${encodeURIComponent(r.number)}`,
        });
      }

      const companies = await trx('hotel_companies')
        .where({ restaurant_id: rid })
        .andWhere((qb) => {
          qb.whereRaw('LOWER(name) LIKE ? ESCAPE \'\\\'', [pattern])
            .orWhereRaw('LOWER(contact_name) LIKE ? ESCAPE \'\\\'', [pattern])
            .orWhereRaw('LOWER(email) LIKE ? ESCAPE \'\\\'', [pattern]);
        })
        .select('id', 'name', 'contact_name', 'email', 'active')
        .orderBy('name', 'asc')
        .limit(perEntity);

      for (const c of companies) {
        results.push({
          id: `company:${c.id}`,
          category: 'companies',
          categoryLabel: 'Entreprises',
          title: c.name,
          subtitle: [c.contact_name, c.email].filter(Boolean).join(' · ') || 'Compte corporate',
          status: c.active ? 'ACTIF' : 'INACTIF',
          to: `/app/hotel/guests?tab=companies`,
        });
      }
    }

    if (hasPerm(auth, 'orders:read') && hasPlanFeature(auth, 'orders')) {
      const orders = await trx('orders')
        .where({ restaurant_id: rid })
        .andWhere((qb) => {
          qb.whereRaw('LOWER(order_number) LIKE ? ESCAPE \'\\\'', [pattern])
            .orWhereRaw('LOWER(customer_name) LIKE ? ESCAPE \'\\\'', [pattern])
            .orWhereRaw('LOWER(customer_phone) LIKE ? ESCAPE \'\\\'', [pattern]);
        })
        .select('id', 'order_number', 'customer_name', 'order_type', 'status', 'total_xof')
        .orderBy('created_at', 'desc')
        .limit(perEntity);

      for (const o of orders) {
        results.push({
          id: `order:${o.id}`,
          category: 'orders',
          categoryLabel: 'Commandes',
          title: `${o.order_number} — ${o.customer_name || 'Client'}`,
          subtitle: `${Number(o.total_xof || 0).toLocaleString('fr-FR')} FCFA · ${o.order_type}`,
          status: o.status,
          to: `/app/orders?search=${encodeURIComponent(o.order_number)}`,
        });
      }
    }

    if (hasPerm(auth, 'reservations:read') && hasPlanFeature(auth, 'reservations')) {
      const reservations = await trx('reservations')
        .where({ restaurant_id: rid })
        .andWhere((qb) => {
          qb.whereRaw('LOWER(customer_name) LIKE ? ESCAPE \'\\\'', [pattern])
            .orWhereRaw('LOWER(customer_phone) LIKE ? ESCAPE \'\\\'', [pattern])
            .orWhereRaw('LOWER(customer_email) LIKE ? ESCAPE \'\\\'', [pattern]);
        })
        .select('id', 'customer_name', 'party_size', 'reserved_at', 'status')
        .orderBy('reserved_at', 'desc')
        .limit(perEntity);

      for (const r of reservations) {
        results.push({
          id: `reservation:${r.id}`,
          category: 'reservations',
          categoryLabel: 'Réservations',
          title: `${r.customer_name} (${r.party_size} pers.)`,
          subtitle: String(r.reserved_at || '').slice(0, 16).replace('T', ' '),
          status: r.status,
          to: `/app/reservations`,
        });
      }
    }

    if (hasPerm(auth, 'menu:read')) {
      const menuItems = await trx('menu_items')
        .where({ restaurant_id: rid })
        .whereNull('deleted_at')
        .andWhere((qb) => {
          qb.whereRaw('LOWER(name) LIKE ? ESCAPE \'\\\'', [pattern]).orWhereRaw(
            'LOWER(description) LIKE ? ESCAPE \'\\\'',
            [pattern],
          );
        })
        .select('id', 'name', 'price_xof', 'available')
        .orderBy('name', 'asc')
        .limit(perEntity);

      for (const m of menuItems) {
        results.push({
          id: `menu:${m.id}`,
          category: 'menu',
          categoryLabel: 'Carte & Menu',
          title: m.name,
          subtitle: `${Number(m.price_xof || 0).toLocaleString('fr-FR')} FCFA`,
          status: m.available ? 'DISPO' : 'RUPTURE',
          to: `/app/menu`,
        });
      }
    }

    if (hasPerm(auth, 'stocks:read') && hasPlanFeature(auth, 'stocks_recipes')) {
      const stocks = await trx('stocks')
        .where({ restaurant_id: rid })
        .whereNull('deleted_at')
        .andWhere((qb) => {
          qb.whereRaw('LOWER(name) LIKE ? ESCAPE \'\\\'', [pattern]).orWhereRaw(
            'LOWER(supplier_name) LIKE ? ESCAPE \'\\\'',
            [pattern],
          );
        })
        .select('id', 'name', 'quantity', 'min_threshold', 'unit')
        .orderBy('name', 'asc')
        .limit(perEntity);

      for (const st of stocks) {
        const isLow = Number(st.quantity) <= Number(st.min_threshold);
        results.push({
          id: `stock:${st.id}`,
          category: 'stocks',
          categoryLabel: 'Stocks',
          title: st.name,
          subtitle: `${st.quantity} ${st.unit} (seuil ${st.min_threshold})`,
          status: isLow ? 'ALERTE' : 'OK',
          to: `/app/stocks`,
        });
      }
    }

    if (hasPerm(auth, 'customers:read') && hasPlanFeature(auth, 'customers_loyalty')) {
      const customers = await trx('customers')
        .where({ restaurant_id: rid })
        .andWhere((qb) => {
          qb.whereRaw('LOWER(full_name) LIKE ? ESCAPE \'\\\'', [pattern])
            .orWhereRaw('LOWER(phone) LIKE ? ESCAPE \'\\\'', [pattern])
            .orWhereRaw('LOWER(email) LIKE ? ESCAPE \'\\\'', [pattern]);
        })
        .select('id', 'full_name', 'phone', 'loyalty_points')
        .orderBy('total_spent_xof', 'desc')
        .limit(perEntity);

      for (const c of customers) {
        results.push({
          id: `customer:${c.id}`,
          category: 'customers',
          categoryLabel: 'Clients resto',
          title: c.full_name,
          subtitle: `${c.phone || '—'} · ${Number(c.loyalty_points || 0)} pts`,
          to: `/app/customers`,
        });
      }
    }

    if (hasPerm(auth, 'staff:read')) {
      const members = await trx('users')
        .where({ tenant_id: rid })
        .andWhere((qb) => {
          qb.whereRaw('LOWER(full_name) LIKE ? ESCAPE \'\\\'', [pattern])
            .orWhereRaw('LOWER(username) LIKE ? ESCAPE \'\\\'', [pattern])
            .orWhereRaw('LOWER(email) LIKE ? ESCAPE \'\\\'', [pattern]);
        })
        .select('id', 'full_name', 'role', 'status')
        .orderBy('full_name', 'asc')
        .limit(perEntity);

      for (const u of members) {
        results.push({
          id: `staff:${u.id}`,
          category: 'staff',
          categoryLabel: 'Personnel',
          title: u.full_name,
          subtitle: u.role,
          status: u.status,
          to: `/app/staff`,
        });
      }
    }
  });

  const sliced = results.slice(0, maxTotal);
  return { query, total: sliced.length, results: sliced };
}

const EXPORT_POLICY: Record<
  WorkspaceExportEntity,
  { permission: Permission; feature?: PlanFeatureKey; label: string }
> = {
  stays: { permission: 'hotel:read', feature: 'hotel_pms', label: 'sejours-hotel' },
  guests: { permission: 'hotel:read', feature: 'hotel_pms', label: 'clients-crm' },
  orders: { permission: 'orders:read', feature: 'orders', label: 'commandes' },
  stocks: { permission: 'stocks:read', feature: 'stocks_recipes', label: 'stocks' },
  staff: { permission: 'staff:read', label: 'personnel' },
  reservations: { permission: 'reservations:read', feature: 'reservations', label: 'reservations' },
  invoices: { permission: 'finance:read', feature: 'finance_accounting', label: 'factures-b2b' },
  'audit-logs': { permission: 'audit:read', label: 'journal-audit' },
};

export async function exportWorkspaceCsv(
  auth: AuthContext,
  entityRaw: string,
  filters: WorkspaceExportFilters = {},
): Promise<{ filename: string; csv: string; rowCount: number }> {
  const rid = assertTenant(auth);
  const entity = entityRaw as WorkspaceExportEntity;
  const policy = EXPORT_POLICY[entity];
  if (!policy) {
    throw new AppError(400, `Type d’export non supporté : ${entityRaw}`);
  }
  if (!hasPerm(auth, policy.permission)) {
    throw new AppError(403, 'Permission insuffisante pour cet export.');
  }
  if (policy.feature && !hasPlanFeature(auth, policy.feature)) {
    throw new AppError(403, 'Module non inclus dans votre abonnement actif.');
  }

  const fromDate = normalizeIsoDate(filters.from);
  const toDate = normalizeIsoDate(filters.to);
  const statusFilter = (filters.status || '').trim().toUpperCase();
  const search = (filters.search || '').trim();
  const pattern = search.length >= 2 ? likePattern(search) : null;
  const MAX_ROWS = 5000;

  let headers: string[] = [];
  let rows: Array<Array<unknown>> = [];

  await withTenantTransaction(rid, async (trx) => {
    switch (entity) {
      case 'stays': {
        headers = [
          'Référence',
          'Client',
          'Téléphone',
          'Email',
          'Chambre',
          'Arrivée',
          'Départ',
          'Nuits',
          'Statut',
          'Source',
          'Total facturé (FCFA)',
          'Payé (FCFA)',
          'Solde dû (FCFA)',
        ];
        const qb = trx('hotel_stays as s')
          .leftJoin('hotel_rooms as r', 'r.id', 's.room_id')
          .where('s.restaurant_id', rid)
          .select(
            's.reference',
            's.guest_name',
            's.guest_phone',
            's.guest_email',
            'r.number as room_number',
            's.check_in_date',
            's.check_out_date',
            's.nights_count',
            's.status',
            's.source',
            's.total_charges_xof',
            's.total_paid_xof',
          )
          .orderBy('s.check_in_date', 'desc')
          .limit(MAX_ROWS);

        if (statusFilter && statusFilter !== 'ALL') qb.andWhere('s.status', statusFilter);
        if (fromDate) qb.andWhere('s.check_in_date', '>=', fromDate);
        if (toDate) qb.andWhere('s.check_in_date', '<=', toDate);
        if (pattern) {
          qb.andWhere((sub) => {
            sub.whereRaw('LOWER(s.reference) LIKE ? ESCAPE \'\\\'', [pattern])
              .orWhereRaw('LOWER(s.guest_name) LIKE ? ESCAPE \'\\\'', [pattern]);
          });
        }
        const data = await qb;
        rows = data.map((d) => [
          d.reference,
          d.guest_name,
          d.guest_phone,
          d.guest_email,
          d.room_number || '',
          d.check_in_date,
          d.check_out_date,
          d.nights_count,
          d.status,
          d.source,
          d.total_charges_xof,
          d.total_paid_xof,
          Math.max(0, Number(d.total_charges_xof || 0) - Number(d.total_paid_xof || 0)),
        ]);
        break;
      }

      case 'guests': {
        // Privacy by design: never export encrypted/raw identity documents
        headers = [
          'Nom complet',
          'Téléphone',
          'Email',
          'Nationalité',
          'VIP',
          'Liste noire',
          'Mise à jour',
        ];
        const qb = trx('hotel_guests')
          .where({ restaurant_id: rid })
          .select('full_name', 'phone', 'email', 'nationality', 'vip_status', 'blacklisted', 'updated_at')
          .orderBy('full_name', 'asc')
          .limit(MAX_ROWS);

        if (pattern) {
          qb.andWhere((sub) => {
            sub.whereRaw('LOWER(full_name) LIKE ? ESCAPE \'\\\'', [pattern])
              .orWhereRaw('LOWER(email) LIKE ? ESCAPE \'\\\'', [pattern])
              .orWhereRaw('LOWER(phone) LIKE ? ESCAPE \'\\\'', [pattern]);
          });
        }
        const data = await qb;
        rows = data.map((d) => [
          d.full_name,
          d.phone,
          d.email,
          d.nationality,
          d.vip_status ? 'OUI' : 'NON',
          d.blacklisted ? 'OUI' : 'NON',
          String(d.updated_at || '').slice(0, 10),
        ]);
        break;
      }

      case 'orders': {
        headers = [
          'Numéro',
          'Date',
          'Type',
          'Client',
          'Téléphone',
          'Statut',
          'Sous-total (FCFA)',
          'Remise (FCFA)',
          'Taxe (FCFA)',
          'Total (FCFA)',
          'Payé (FCFA)',
        ];
        const qb = trx('orders')
          .where({ restaurant_id: rid })
          .select(
            'order_number',
            'created_at',
            'order_type',
            'customer_name',
            'customer_phone',
            'status',
            'subtotal_xof',
            'discount_xof',
            'tax_xof',
            'total_xof',
            'paid_xof',
          )
          .orderBy('created_at', 'desc')
          .limit(MAX_ROWS);

        if (statusFilter && statusFilter !== 'ALL') {
          if (['QR_TABLE', 'TAKEAWAY', 'CLICK_COLLECT', 'DELIVERY', 'DINE_IN', 'POS'].includes(statusFilter)) {
            qb.andWhere('order_type', statusFilter);
          } else {
            qb.andWhere('status', statusFilter);
          }
        }
        if (fromDate) qb.andWhere('created_at', '>=', `${fromDate}T00:00:00`);
        if (toDate) qb.andWhere('created_at', '<=', `${toDate}T23:59:59`);
        if (pattern) {
          qb.andWhere((sub) => {
            sub.whereRaw('LOWER(order_number) LIKE ? ESCAPE \'\\\'', [pattern]).orWhereRaw(
              'LOWER(customer_name) LIKE ? ESCAPE \'\\\'',
              [pattern],
            );
          });
        }
        const data = await qb;
        rows = data.map((d) => [
          d.order_number,
          String(d.created_at || '').slice(0, 16).replace('T', ' '),
          d.order_type,
          d.customer_name,
          d.customer_phone,
          d.status,
          d.subtotal_xof,
          d.discount_xof,
          d.tax_xof,
          d.total_xof,
          d.paid_xof,
        ]);
        break;
      }

      case 'stocks': {
        headers = [
          'Article',
          'Section',
          'Catégorie',
          'Quantité',
          'Unité',
          'Seuil alerte',
          'Coût unitaire (FCFA)',
          'Valorisation (FCFA)',
          'Fournisseur',
          'État',
        ];
        const qb = trx('stocks')
          .where({ restaurant_id: rid })
          .whereNull('deleted_at')
          .select(
            'name',
            'stock_section',
            'raw_category',
            'quantity',
            'unit',
            'min_threshold',
            'unit_cost_xof',
            'supplier_name',
          )
          .orderBy('name', 'asc')
          .limit(MAX_ROWS);

        if (pattern) {
          qb.andWhere((sub) => {
            sub.whereRaw('LOWER(name) LIKE ? ESCAPE \'\\\'', [pattern]).orWhereRaw(
              'LOWER(supplier_name) LIKE ? ESCAPE \'\\\'',
              [pattern],
            );
          });
        }
        const data = await qb;
        rows = data.map((d) => {
          const qty = Number(d.quantity || 0);
          const min = Number(d.min_threshold || 0);
          const unitCost = Number(d.unit_cost_xof || 0);
          return [
            d.name,
            d.stock_section,
            d.raw_category || '',
            qty,
            d.unit,
            min,
            unitCost,
            Math.round(qty * unitCost),
            d.supplier_name || '',
            qty <= min ? 'ALERTE' : 'OK',
          ];
        });
        break;
      }

      case 'staff': {
        // Security: never export password_hash, pin_hash or tokens
        headers = ['Nom complet', 'Identifiant', 'Email', 'Téléphone', 'Rôle', 'Statut', 'Dernière connexion'];
        const qb = trx('users')
          .where({ tenant_id: rid })
          .select('full_name', 'username', 'email', 'phone', 'role', 'status', 'last_login_at')
          .orderBy('full_name', 'asc')
          .limit(MAX_ROWS);

        if (statusFilter && statusFilter !== 'ALL') qb.andWhere('status', statusFilter);
        if (pattern) {
          qb.andWhere((sub) => {
            sub.whereRaw('LOWER(full_name) LIKE ? ESCAPE \'\\\'', [pattern]).orWhereRaw(
              'LOWER(email) LIKE ? ESCAPE \'\\\'',
              [pattern],
            );
          });
        }
        const data = await qb;
        rows = data.map((d) => [
          d.full_name,
          d.username || '',
          d.email,
          d.phone,
          d.role,
          d.status,
          d.last_login_at ? String(d.last_login_at).slice(0, 16).replace('T', ' ') : '',
        ]);
        break;
      }

      case 'reservations': {
        headers = ['Client', 'Téléphone', 'Email', 'Couverts', 'Date / Heure', 'Statut', 'Acompte requis (FCFA)', 'Acompte payé (FCFA)', 'Source'];
        const qb = trx('reservations')
          .where({ restaurant_id: rid })
          .select(
            'customer_name',
            'customer_phone',
            'customer_email',
            'party_size',
            'reserved_at',
            'status',
            'deposit_required_xof',
            'deposit_paid_xof',
            'source',
          )
          .orderBy('reserved_at', 'desc')
          .limit(MAX_ROWS);

        if (statusFilter && statusFilter !== 'ALL') qb.andWhere('status', statusFilter);
        if (fromDate) qb.andWhere('reserved_at', '>=', `${fromDate}T00:00:00`);
        if (toDate) qb.andWhere('reserved_at', '<=', `${toDate}T23:59:59`);
        const data = await qb;
        rows = data.map((d) => [
          d.customer_name,
          d.customer_phone,
          d.customer_email,
          d.party_size,
          String(d.reserved_at || '').slice(0, 16).replace('T', ' '),
          d.status,
          d.deposit_required_xof,
          d.deposit_paid_xof,
          d.source,
        ]);
        break;
      }

      case 'invoices': {
        headers = ['Numéro', 'Type', 'Client', 'Société', 'HT (FCFA)', 'TVA (FCFA)', 'TTC (FCFA)', 'Statut', 'Échéance', 'Date'];
        const qb = trx('b2b_invoices')
          .where({ restaurant_id: rid })
          .select(
            'invoice_number',
            'doc_type',
            'client_name',
            'client_company',
            'subtotal_ht_xof',
            'tax_xof',
            'total_ttc_xof',
            'status',
            'due_date',
            'created_at',
          )
          .orderBy('created_at', 'desc')
          .limit(MAX_ROWS);

        if (statusFilter && statusFilter !== 'ALL') qb.andWhere('status', statusFilter);
        if (fromDate) qb.andWhere('created_at', '>=', `${fromDate}T00:00:00`);
        if (toDate) qb.andWhere('created_at', '<=', `${toDate}T23:59:59`);
        const data = await qb;
        rows = data.map((d) => [
          d.invoice_number,
          d.doc_type,
          d.client_name,
          d.client_company,
          d.subtotal_ht_xof,
          d.tax_xof,
          d.total_ttc_xof,
          d.status,
          d.due_date || '',
          String(d.created_at || '').slice(0, 10),
        ]);
        break;
      }

      case 'audit-logs': {
        headers = ['Date', 'Acteur', 'Rôle', 'Action', 'Cible', 'ID Cible', 'Détails'];
        const qb = trx('audit_logs')
          .where({ restaurant_id: rid })
          .select('created_at', 'actor_email', 'actor_role', 'action', 'target_type', 'target_id', 'details')
          .orderBy('created_at', 'desc')
          .limit(MAX_ROWS);

        if (fromDate) qb.andWhere('created_at', '>=', `${fromDate}T00:00:00`);
        if (toDate) qb.andWhere('created_at', '<=', `${toDate}T23:59:59`);
        if (pattern) {
          qb.andWhere((sub) => {
            sub.whereRaw('LOWER(action) LIKE ? ESCAPE \'\\\'', [pattern])
              .orWhereRaw('LOWER(actor_email) LIKE ? ESCAPE \'\\\'', [pattern])
              .orWhereRaw('LOWER(target_type) LIKE ? ESCAPE \'\\\'', [pattern]);
          });
        }
        const data = await qb;
        rows = data.map((d) => [
          String(d.created_at || '').slice(0, 19).replace('T', ' '),
          d.actor_email,
          d.actor_role,
          d.action,
          d.target_type,
          d.target_id,
          d.details,
        ]);
        break;
      }
    }

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'EXPORT_CSV',
      targetType: entity,
      targetId: rid,
      details: `Export CSV autorisé (${policy.label}, ${rows.length} ligne(s))`,
    });
  });

  const dateStamp = new Date().toISOString().slice(0, 10);
  return {
    filename: `complex2-${policy.label}-${dateStamp}.csv`,
    csv: buildCsvDocument(headers, rows),
    rowCount: rows.length,
  };
}

export async function getWorkspaceActivitySummary(
  auth: AuthContext,
  limitRaw?: number,
): Promise<WorkspaceActivitySummary> {
  const rid = assertTenant(auth);
  const limit = Math.min(Math.max(Number(limitRaw) || 12, 1), 50);
  const today = new Date().toISOString().slice(0, 10);
  const canReadAudit = hasPerm(auth, 'audit:read');
  const metrics: WorkspaceActivityMetric[] = [];
  let recentActivity: WorkspaceActivityLogItem[] = [];

  await withTenantTransaction(rid, async (trx) => {
    if (hasPerm(auth, 'orders:read') && hasPlanFeature(auth, 'orders')) {
      const pendingRes = await trx('orders')
        .where({ restaurant_id: rid })
        .whereIn('status', ['PENDING', 'IN_PREPARATION', 'READY'])
        .count<{ cnt: number | string }>('id as cnt')
        .first();
      const pendingOrders = Number(pendingRes?.cnt || 0);
      metrics.push({
        id: 'pending-orders',
        label: 'Commandes actives',
        value: pendingOrders,
        tone: pendingOrders > 0 ? 'accent' : 'neutral',
        to: '/app/orders',
      });
    }

    if (hasPerm(auth, 'stocks:read') && hasPlanFeature(auth, 'stocks_recipes')) {
      const lowRes = await trx('stocks')
        .where({ restaurant_id: rid })
        .whereNull('deleted_at')
        .whereRaw('quantity <= min_threshold')
        .count<{ cnt: number | string }>('id as cnt')
        .first();
      const lowCount = Number(lowRes?.cnt || 0);
      metrics.push({
        id: 'low-stocks',
        label: 'Alertes stocks',
        value: lowCount,
        tone: lowCount > 0 ? 'warning' : 'success',
        to: '/app/stocks',
      });
    }

    if (hasPerm(auth, 'reservations:read') && hasPlanFeature(auth, 'reservations')) {
      const resToday = await trx('reservations')
        .where({ restaurant_id: rid })
        .whereIn('status', ['PENDING', 'CONFIRMED'])
        .andWhere('reserved_at', 'like', `${today}%`)
        .count<{ cnt: number | string }>('id as cnt')
        .first();
      const todayResCount = Number(resToday?.cnt || 0);
      metrics.push({
        id: 'today-reservations',
        label: 'Réservations du jour',
        value: todayResCount,
        tone: todayResCount > 0 ? 'accent' : 'neutral',
        to: '/app/reservations',
      });
    }

    if (hasPerm(auth, 'hotel:read') && hasPlanFeature(auth, 'hotel_pms')) {
      const arrivalsRes = await trx('hotel_stays')
        .where({ restaurant_id: rid, check_in_date: today })
        .whereIn('status', ['RESERVED', 'CONFIRMED'])
        .count<{ cnt: number | string }>('id as cnt')
        .first();
      metrics.push({
        id: 'hotel-arrivals',
        label: 'Arrivées hôtel',
        value: Number(arrivalsRes?.cnt || 0),
        tone: Number(arrivalsRes?.cnt || 0) > 0 ? 'accent' : 'neutral',
        to: '/app/hotel',
      });

      const maintRes = await trx('hotel_maintenance_tickets')
        .where({ restaurant_id: rid })
        .whereIn('status', ['OPEN', 'IN_PROGRESS'])
        .count<{ cnt: number | string }>('id as cnt')
        .first();
      const maintCount = Number(maintRes?.cnt || 0);
      metrics.push({
        id: 'hotel-maintenance',
        label: 'Maintenance ouverte',
        value: maintCount,
        tone: maintCount > 0 ? 'warning' : 'success',
        to: '/app/hotel/housekeeping?tab=maintenance',
      });

      const complaintsRes = await trx('hotel_guest_complaints')
        .where({ restaurant_id: rid })
        .whereIn('status', ['OPEN', 'IN_PROGRESS'])
        .count<{ cnt: number | string }>('id as cnt')
        .first();
      const complaintCount = Number(complaintsRes?.cnt || 0);
      metrics.push({
        id: 'hotel-complaints',
        label: 'Réclamations ouvertes',
        value: complaintCount,
        tone: complaintCount > 0 ? 'danger' : 'success',
        to: '/app/hotel/guests?tab=complaints',
      });
    }

    if (canReadAudit) {
      const logs = await trx('audit_logs')
        .where({ restaurant_id: rid })
        .select('id', 'action', 'target_type', 'target_id', 'details', 'actor_email', 'actor_role', 'created_at')
        .orderBy('created_at', 'desc')
        .limit(limit);

      recentActivity = logs.map((l) => ({
        id: String(l.id),
        action: String(l.action || ''),
        targetType: String(l.target_type || ''),
        targetId: String(l.target_id || ''),
        details: String(l.details || ''),
        actorEmail: String(l.actor_email || ''),
        actorRole: String(l.actor_role || ''),
        createdAt: String(l.created_at || ''),
      }));
    }
  });

  return {
    role: auth.role,
    generatedAt: new Date().toISOString(),
    metrics,
    recentActivity,
    canReadAudit,
  };
}
