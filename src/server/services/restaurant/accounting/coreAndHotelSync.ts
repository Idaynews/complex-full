import type { Knex } from 'knex';
import { withTransaction, generateId } from '../../../db.ts';
import { withTenantTransaction } from '../../../knex.ts';
import { type AuthContext, recordAudit } from '../../../auth.ts';
import { restaurantRepository } from '../../../repositories/restaurantRepository.ts';
import { AppError } from '../../errors.ts';
import { assertTenantId, escapeCsvCell, parseDateFilter } from '../shared.ts';
import type {
  AccountingAccount,
  AccountingCategory,
  AccountingEntry,
  AccountingEntryLine,
  AccountingIncomeStatement,
  AccountingJournalCode,
  AccountingLedgerMovement,
  AccountingTrialBalanceRow,
} from '../../../../types/index.ts';

export interface SyscohadaSeedDef {
  code: string;
  label: string;
  accountClass: number;
  category: AccountingCategory;
  normalSide: 'DEBIT' | 'CREDIT';
}

const DEFAULT_SYSCOHADA_ACCOUNTS: SyscohadaSeedDef[] = [
  { code: '101', label: 'Capital social', accountClass: 1, category: 'EQUITY', normalSide: 'CREDIT' },
  { code: '121', label: 'Report à nouveau', accountClass: 1, category: 'EQUITY', normalSide: 'CREDIT' },
  { code: '162', label: 'Emprunts & dettes assimilées', accountClass: 1, category: 'LIABILITY', normalSide: 'CREDIT' },
  { code: '401', label: 'Fournisseurs d’exploitation', accountClass: 4, category: 'LIABILITY', normalSide: 'CREDIT' },
  { code: '411', label: 'Clients & comptes rattachés', accountClass: 4, category: 'ASSET', normalSide: 'DEBIT' },
  { code: '4191', label: 'Clients — Avances & acomptes reçus', accountClass: 4, category: 'LIABILITY', normalSide: 'CREDIT' },
  { code: '4431', label: 'TVA facturée sur ventes', accountClass: 4, category: 'LIABILITY', normalSide: 'CREDIT' },
  { code: '4432', label: 'Taxe de séjour hôtel collectée', accountClass: 4, category: 'LIABILITY', normalSide: 'CREDIT' },
  { code: '4441', label: 'État, TVA due à décaisser', accountClass: 4, category: 'LIABILITY', normalSide: 'CREDIT' },
  { code: '4452', label: 'TVA récupérable sur achats & charges', accountClass: 4, category: 'ASSET', normalSide: 'DEBIT' },
  { code: '467', label: 'Compte de liaison Restauration ↔ Hôtel', accountClass: 4, category: 'LIABILITY', normalSide: 'CREDIT' },
  { code: '521', label: 'Banques locales (CB & virements)', accountClass: 5, category: 'ASSET', normalSide: 'DEBIT' },
  { code: '531', label: 'Mobile Money (Wave / Orange / MTN)', accountClass: 5, category: 'ASSET', normalSide: 'DEBIT' },
  { code: '571', label: 'Caisse principale espèces', accountClass: 5, category: 'ASSET', normalSide: 'DEBIT' },
  { code: '5711', label: 'Coffre & réserve espèces', accountClass: 5, category: 'ASSET', normalSide: 'DEBIT' },
  { code: '5712', label: 'Caisse réception hôtel', accountClass: 5, category: 'ASSET', normalSide: 'DEBIT' },
  { code: '601', label: 'Achats matières premières & marchandises', accountClass: 6, category: 'EXPENSE', normalSide: 'DEBIT' },
  { code: '605', label: 'Autres achats (eau, électricité, gaz)', accountClass: 6, category: 'EXPENSE', normalSide: 'DEBIT' },
  { code: '622', label: 'Locations & charges locatives', accountClass: 6, category: 'EXPENSE', normalSide: 'DEBIT' },
  { code: '624', label: 'Entretien, réparations & matériel', accountClass: 6, category: 'EXPENSE', normalSide: 'DEBIT' },
  { code: '627', label: 'Publicité, marketing & communication', accountClass: 6, category: 'EXPENSE', normalSide: 'DEBIT' },
  { code: '641', label: 'Impôts, patentes & taxes locales', accountClass: 6, category: 'EXPENSE', normalSide: 'DEBIT' },
  { code: '661', label: 'Rémunérations & primes du personnel', accountClass: 6, category: 'EXPENSE', normalSide: 'DEBIT' },
  { code: '671', label: 'Frais financiers & commissions', accountClass: 6, category: 'EXPENSE', normalSide: 'DEBIT' },
  { code: '701', label: 'Ventes restaurant, bar & sur place', accountClass: 7, category: 'REVENUE', normalSide: 'CREDIT' },
  { code: '7011', label: 'Petits-déjeuners, room service & minibar hôtel', accountClass: 7, category: 'REVENUE', normalSide: 'CREDIT' },
  { code: '706', label: 'Prestations traiteur & facturation B2B', accountClass: 7, category: 'REVENUE', normalSide: 'CREDIT' },
  { code: '7061', label: 'Hébergement & nuitées hôtel', accountClass: 7, category: 'REVENUE', normalSide: 'CREDIT' },
  { code: '7062', label: 'Services & extras hôteliers (spa, parking, blanchisserie)', accountClass: 7, category: 'REVENUE', normalSide: 'CREDIT' },
  { code: '707', label: 'Produits accessoires & livraisons', accountClass: 7, category: 'REVENUE', normalSide: 'CREDIT' },
];

export type AccountingScope = 'ALL' | 'HOTEL' | 'RESTAURANT';

export const HOTEL_ACCOUNTING_SOURCE_TYPES = [
  'HOTEL_FOLIO',
  'HOTEL_PAYMENT',
  'HOTEL_EXPENSE',
  'HOTEL_PAYROLL',
  'HOTEL_PURCHASE_ORDER',
  'HOTEL_PURCHASE_PAYMENT',
  'HOTEL_B2B_INVOICE',
  'HOTEL_B2B_PAYMENT',
  'INTERCOMPANY_HOTEL',
] as const;

export function normalizeAccountingScope(raw: unknown): AccountingScope {
  const s = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (s === 'HOTEL') return 'HOTEL';
  if (s === 'RESTAURANT') return 'RESTAURANT';
  return 'ALL';
}

export function normalizeEntryDate(raw: unknown): string {
  const s = String(raw || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  return new Date().toISOString().slice(0, 10);
}

function hotelTreasuryAccountCode(method: unknown): string {
  const m = String(method || 'CASH').toUpperCase();
  if (m === 'CASH' || m === 'ESPECES') return '5712';
  if (
    m === 'WAVE' ||
    m === 'ORANGE_MONEY' ||
    m === 'MTN_MOMO' ||
    m === 'MOOV_MONEY' ||
    m === 'MOBILE_MONEY'
  ) {
    return '531';
  }
  if (m === 'CREDIT' || m === 'UNPAID' || m === 'A_CREDIT') return '401';
  return '521';
}

function hotelExpenseAccountCode(category: unknown): string {
  switch (String(category || '').toUpperCase()) {
    case 'MAINTENANCE':
      return '624';
    case 'STAFF':
      return '661';
    case 'MARKETING':
      return '627';
    case 'TAXES':
      return '641';
    case 'HOUSEKEEPING':
    case 'AMENITIES':
    case 'UTILITIES':
    case 'BREAKFAST':
    case 'MINIBAR':
    default:
      return '605';
  }
}

function hotelFolioRevenueCode(category: unknown): string {
  const cat = String(category || '').toUpperCase();
  if (cat === 'ROOM_NIGHT') return '7061';
  if (cat === 'BREAKFAST' || cat === 'ROOM_SERVICE' || cat === 'MINIBAR') return '7011';
  return '7062';
}

export function applyScopeFilter(
  qb: Knex.QueryBuilder,
  scope: AccountingScope,
  column = 'source_type',
) {
  if (scope === 'HOTEL') {
    qb.whereIn(column, [...HOTEL_ACCOUNTING_SOURCE_TYPES]);
  } else if (scope === 'RESTAURANT') {
    qb.whereNotIn(column, [...HOTEL_ACCOUNTING_SOURCE_TYPES]);
  }
}

export async function syncHotelOperationsToAccountingTx(
  params: {
    rid: string;
    actorUserId: string | null;
    accounts: AccountingAccount[];
    postedKeys: Set<string>;
  },
  trx: Knex | Knex.Transaction,
): Promise<number> {
  const { rid, actorUserId, accounts, postedKeys } = params;
  const byCode = new Map(accounts.map((a) => [a.code, a]));
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const acc = (code: string): AccountingAccount => {
    const found = byCode.get(code) || byCode.get('571');
    if (!found) throw new AppError(500, `Compte système ${code} absent.`);
    return found;
  };

  let vatRate = 18;
  try {
    const settingsRow = (await trx('hotel_settings')
      .select('vat_rate_percent')
      .where({ restaurant_id: rid })
      .first()) as { vat_rate_percent?: number | string | null } | undefined;
    if (settingsRow && settingsRow.vat_rate_percent !== null && settingsRow.vat_rate_percent !== undefined) {
      vatRate = Math.max(0, Number(settingsRow.vat_rate_percent));
    }
  } catch {
    vatRate = 18;
  }

  let createdCount = 0;

  // 1. Hotel folio items (Sales journal VE)
  try {
    const folioRows = (await trx('hotel_folio_items as f')
      .join('hotel_stays as s', 's.id', 'f.stay_id')
      .leftJoin('hotel_rooms as r', 'r.id', 's.room_id')
      .where('f.restaurant_id', rid)
      .whereNotIn('s.status', ['CANCELLED', 'NO_SHOW'])
      .select(
        'f.id',
        'f.category',
        'f.description',
        'f.total_xof',
        'f.linked_order_id',
        'f.created_at',
        's.reference as stay_reference',
        's.guest_name',
        'r.number as room_number',
      )
      .orderBy('f.created_at', 'asc')) as Array<Record<string, unknown>>;

    for (const f of folioRows) {
      const id = String(f.id);
      const total = Math.round(Number(f.total_xof || 0));
      if (total <= 0 || postedKeys.has(`HOTEL_FOLIO::${id}`)) continue;

      const cat = String(f.category || 'OTHER').toUpperCase();
      const stayRef = String(f.stay_reference || `SEJ-${id.slice(-5)}`);
      const roomLabel = f.room_number ? `Ch. ${String(f.room_number)}` : 'Hôtel';
      const desc = String(f.description || cat).trim();
      const label = `${roomLabel} · ${desc}`.slice(0, 200);
      const entryDate = normalizeEntryDate(f.created_at);

      const creditLines: InternalLineInput[] = [];
      if (f.linked_order_id) {
        // Already recognized as restaurant revenue: post to inter-unit clearing account
        creditLines.push({
          accountId: acc('467').id,
          label: `Refacturation Resto → ${roomLabel} (${stayRef})`,
          debitXof: 0,
          creditXof: total,
        });
      } else if (cat === 'CITY_TAX') {
        creditLines.push({
          accountId: acc('4432').id,
          label: `Taxe de séjour · ${roomLabel} (${stayRef})`,
          debitXof: 0,
          creditXof: total,
        });
      } else {
        const revCode = hotelFolioRevenueCode(cat);
        const ht = vatRate > 0 ? Math.round(total / (1 + vatRate / 100)) : total;
        const vat = total - ht;
        if (ht > 0) {
          creditLines.push({
            accountId: acc(revCode).id,
            label,
            debitXof: 0,
            creditXof: ht,
          });
        }
        if (vat > 0) {
          creditLines.push({
            accountId: acc('4431').id,
            label: `TVA hôtel ${vatRate}% · ${stayRef}`,
            debitXof: 0,
            creditXof: vat,
          });
        }
      }

      if (creditLines.length === 0) continue;

      await postJournalEntryTx(
        {
          rid,
          entryDate,
          journalCode: 'VE',
          reference: stayRef.slice(0, 80),
          description: `Prestation hôtel · ${label}`,
          sourceType: 'HOTEL_FOLIO',
          sourceId: id,
          createdByUserId: actorUserId,
          lines: [
            {
              accountId: acc('411').id,
              label: `Client ${String(f.guest_name || roomLabel)} (${stayRef})`,
              debitXof: total,
              creditXof: 0,
            },
            ...creditLines,
          ],
        },
        trx,
        byId,
      );
      postedKeys.add(`HOTEL_FOLIO::${id}`);
      createdCount += 1;
    }
  } catch {
    // Hotel folio table absent in minimal setups
  }

  // 2. Hotel payments (Treasury journal TR)
  try {
    const paymentRows = (await trx('hotel_payments as p')
      .leftJoin('hotel_stays as s', 's.id', 'p.stay_id')
      .leftJoin('hotel_rooms as r', 'r.id', 's.room_id')
      .where('p.restaurant_id', rid)
      .select(
        'p.id',
        'p.amount_xof',
        'p.method',
        'p.reference',
        'p.created_at',
        's.reference as stay_reference',
        's.guest_name',
        'r.number as room_number',
      )
      .orderBy('p.created_at', 'asc')) as Array<Record<string, unknown>>;

    for (const p of paymentRows) {
      const id = String(p.id);
      const amount = Math.round(Number(p.amount_xof || 0));
      if (amount <= 0 || postedKeys.has(`HOTEL_PAYMENT::${id}`)) continue;

      const stayRef = String(p.stay_reference || `PAY-${id.slice(-5)}`);
      const roomLabel = p.room_number ? `Ch. ${String(p.room_number)}` : 'Hôtel';
      const guestName = String(p.guest_name || roomLabel);
      const methodLabel = String(p.method || 'CASH');
      const treasuryAcc = acc(hotelTreasuryAccountCode(methodLabel));
      const entryDate = normalizeEntryDate(p.created_at);

      await postJournalEntryTx(
        {
          rid,
          entryDate,
          journalCode: 'TR',
          reference: String(p.reference || stayRef).slice(0, 80),
          description: `Encaissement hôtel (${methodLabel}) · ${guestName} (${stayRef})`,
          sourceType: 'HOTEL_PAYMENT',
          sourceId: id,
          createdByUserId: actorUserId,
          lines: [
            {
              accountId: treasuryAcc.id,
              label: `Encaissement ${methodLabel} · ${roomLabel}`,
              debitXof: amount,
              creditXof: 0,
            },
            {
              accountId: acc('411').id,
              label: `Règlement séjour ${stayRef} · ${guestName}`,
              debitXof: 0,
              creditXof: amount,
            },
          ],
        },
        trx,
        byId,
      );
      postedKeys.add(`HOTEL_PAYMENT::${id}`);
      createdCount += 1;
    }
  } catch {
    // Ignore if table unavailable
  }

  // 3. Hotel expenses (Purchases & Expenses journal AC)
  try {
    const expenseRows = (await trx('hotel_expenses')
      .where({ restaurant_id: rid })
      .orderBy('expense_date', 'asc')) as Array<Record<string, unknown>>;

    for (const e of expenseRows) {
      const id = String(e.id);
      const amount = Math.round(Number(e.amount_xof || 0));
      if (amount <= 0 || postedKeys.has(`HOTEL_EXPENSE::${id}`)) continue;

      const chargeCode = hotelExpenseAccountCode(e.category);
      const creditCode = hotelTreasuryAccountCode(e.payment_method);
      const desc = String(e.description || e.category || 'Charge hôtel').trim();
      const entryDate = normalizeEntryDate(e.expense_date || e.created_at);

      await postJournalEntryTx(
        {
          rid,
          entryDate,
          journalCode: 'AC',
          reference: String(e.reference || `HEXP-${id.slice(-5)}`).slice(0, 80),
          description: `Charge hôtel · ${desc}`,
          sourceType: 'HOTEL_EXPENSE',
          sourceId: id,
          createdByUserId: actorUserId,
          lines: [
            {
              accountId: acc(chargeCode).id,
              label: desc,
              debitXof: amount,
              creditXof: 0,
            },
            {
              accountId: acc(creditCode).id,
              label: e.supplier
                ? `Règlement ${String(e.supplier)}`
                : `Sortie ${String(e.payment_method || 'CASH')}`,
              debitXof: 0,
              creditXof: amount,
            },
          ],
        },
        trx,
        byId,
      );
      postedKeys.add(`HOTEL_EXPENSE::${id}`);
      createdCount += 1;
    }
  } catch {
    // Ignore if table unavailable
  }

  // 4. Hotel purchase orders (AC + optional payment TR)
  try {
    const poRows = (await trx('hotel_purchase_orders')
      .where({ restaurant_id: rid })
      .whereNot('status', 'CANCELLED')
      .orderBy('order_date', 'asc')) as Array<Record<string, unknown>>;

    for (const po of poRows) {
      const id = String(po.id);
      const amount = Math.round(Number(po.amount_xof || 0));
      const paid = Math.max(0, Math.min(amount, Math.round(Number(po.paid_xof || 0))));
      const ref = String(po.reference || `POH-${id.slice(-5)}`).slice(0, 80);
      const desc = String(po.description || 'Achat hôtel').trim();
      const entryDate = normalizeEntryDate(po.order_date || po.created_at);

      if (amount > 0 && !postedKeys.has(`HOTEL_PURCHASE_ORDER::${id}`)) {
        await postJournalEntryTx(
          {
            rid,
            entryDate,
            journalCode: 'AC',
            reference: ref,
            description: `Commande fournisseur hôtel · ${desc}`,
            sourceType: 'HOTEL_PURCHASE_ORDER',
            sourceId: id,
            createdByUserId: actorUserId,
            lines: [
              { accountId: acc('601').id, label: desc, debitXof: amount, creditXof: 0 },
              {
                accountId: acc('401').id,
                label: `Fournisseur hôtel (${ref})`,
                debitXof: 0,
                creditXof: amount,
              },
            ],
          },
          trx,
          byId,
        );
        postedKeys.add(`HOTEL_PURCHASE_ORDER::${id}`);
        createdCount += 1;
      }

      if (paid > 0 && !postedKeys.has(`HOTEL_PURCHASE_PAYMENT::${id}`)) {
        await postJournalEntryTx(
          {
            rid,
            entryDate,
            journalCode: 'TR',
            reference: ref,
            description: `Règlement fournisseur hôtel · ${desc}`,
            sourceType: 'HOTEL_PURCHASE_PAYMENT',
            sourceId: id,
            createdByUserId: actorUserId,
            lines: [
              {
                accountId: acc('401').id,
                label: `Apurement dette ${ref}`,
                debitXof: paid,
                creditXof: 0,
              },
              {
                accountId: acc('521').id,
                label: `Règlement ${ref}`,
                debitXof: 0,
                creditXof: paid,
              },
            ],
          },
          trx,
          byId,
        );
        postedKeys.add(`HOTEL_PURCHASE_PAYMENT::${id}`);
        createdCount += 1;
      }
    }
  } catch {
    // Ignore if table unavailable
  }

  // 5. Hotel payroll (paid entries -> TR)
  try {
    const payrollRows = (await trx('hotel_payroll_entries')
      .where({ restaurant_id: rid, status: 'PAID' })
      .orderBy('period_month', 'asc')) as Array<Record<string, unknown>>;

    for (const pr of payrollRows) {
      const id = String(pr.id);
      const net = Math.round(Number(pr.net_xof || 0));
      if (net <= 0 || postedKeys.has(`HOTEL_PAYROLL::${id}`)) continue;

      const staffName = String(pr.staff_name || 'Personnel hôtel');
      const period = String(pr.period_month || '');
      const creditCode = hotelTreasuryAccountCode(pr.payment_method);
      const entryDate = normalizeEntryDate(pr.paid_at || pr.updated_at || pr.created_at);

      await postJournalEntryTx(
        {
          rid,
          entryDate,
          journalCode: 'TR',
          reference: `PAIE-${period || id.slice(-5)}`.slice(0, 80),
          description: `Salaire hôtel ${period} · ${staffName}`,
          sourceType: 'HOTEL_PAYROLL',
          sourceId: id,
          createdByUserId: actorUserId,
          lines: [
            {
              accountId: acc('661').id,
              label: `Rémunération ${staffName} (${period})`,
              debitXof: net,
              creditXof: 0,
            },
            {
              accountId: acc(creditCode).id,
              label: `Paiement salaire hôtel ${staffName}`,
              debitXof: 0,
              creditXof: net,
            },
          ],
        },
        trx,
        byId,
      );
      postedKeys.add(`HOTEL_PAYROLL::${id}`);
      createdCount += 1;
    }
  } catch {
    // Ignore if table unavailable
  }

  // 6. Hotel B2B invoices & credit notes (excluding PROFORMA/DRAFT/CANCELLED)
  try {
    const b2bRows = (await trx('hotel_b2b_invoices')
      .where({ restaurant_id: rid })
      .whereNot('doc_type', 'PROFORMA')
      .whereIn('status', ['ISSUED', 'PAID'])
      .orderBy('created_at', 'asc')) as Array<Record<string, unknown>>;

    for (const inv of b2bRows) {
      const id = String(inv.id);
      const total = Math.round(Number(inv.total_xof || 0));
      if (total <= 0) continue;

      const docNumber = String(inv.doc_number || `HB2B-${id.slice(-5)}`).slice(0, 80);
      const clientLabel = String(inv.client_company || inv.client_name || 'Client B2B Hôtel');
      const isCreditNote = String(inv.doc_type || '').toUpperCase() === 'CREDIT_NOTE';
      const entryDate = normalizeEntryDate(inv.created_at);

      if (!postedKeys.has(`HOTEL_B2B_INVOICE::${id}`)) {
        const rawCity = Math.max(0, Math.round(Number(inv.city_tax_xof || 0)));
        const rawTax = Math.max(0, Math.round(Number(inv.tax_xof || 0)));
        const cityTax = Math.min(total, rawCity);
        const tax = Math.min(total - cityTax, rawTax);
        const ht = Math.max(0, total - tax - cityTax);

        const lines: InternalLineInput[] = [];
        if (isCreditNote) {
          if (ht > 0) lines.push({ accountId: acc('7061').id, label: `Avoir hôtel ${docNumber}`, debitXof: ht, creditXof: 0 });
          if (tax > 0) lines.push({ accountId: acc('4431').id, label: `TVA avoir ${docNumber}`, debitXof: tax, creditXof: 0 });
          if (cityTax > 0) lines.push({ accountId: acc('4432').id, label: `Taxe séjour avoir ${docNumber}`, debitXof: cityTax, creditXof: 0 });
          lines.push({ accountId: acc('411').id, label: `Avoir client ${clientLabel}`, debitXof: 0, creditXof: total });
        } else {
          lines.push({ accountId: acc('411').id, label: `Facture B2B hôtel ${clientLabel}`, debitXof: total, creditXof: 0 });
          if (ht > 0) lines.push({ accountId: acc('7061').id, label: `Hébergement / B2B ${docNumber}`, debitXof: 0, creditXof: ht });
          if (tax > 0) lines.push({ accountId: acc('4431').id, label: `TVA hôtel ${docNumber}`, debitXof: 0, creditXof: tax });
          if (cityTax > 0) lines.push({ accountId: acc('4432').id, label: `Taxe séjour ${docNumber}`, debitXof: 0, creditXof: cityTax });
        }

        if (lines.length >= 2) {
          await postJournalEntryTx(
            {
              rid,
              entryDate,
              journalCode: 'VE',
              reference: docNumber,
              description: `${isCreditNote ? 'Avoir' : 'Facture'} B2B hôtel · ${clientLabel}`,
              sourceType: 'HOTEL_B2B_INVOICE',
              sourceId: id,
              createdByUserId: actorUserId,
              lines,
            },
            trx,
            byId,
          );
          postedKeys.add(`HOTEL_B2B_INVOICE::${id}`);
          createdCount += 1;
        }
      }

      const paid = Math.max(0, Math.min(total, Math.round(Number(inv.paid_xof || 0))));
      if (!isCreditNote && paid > 0 && !postedKeys.has(`HOTEL_B2B_PAYMENT::${id}`)) {
        await postJournalEntryTx(
          {
            rid,
            entryDate: normalizeEntryDate(inv.updated_at || inv.created_at),
            journalCode: 'TR',
            reference: docNumber,
            description: `Règlement B2B hôtel · ${clientLabel}`,
            sourceType: 'HOTEL_B2B_PAYMENT',
            sourceId: id,
            createdByUserId: actorUserId,
            lines: [
              { accountId: acc('521').id, label: `Encaissement ${docNumber}`, debitXof: paid, creditXof: 0 },
              { accountId: acc('411').id, label: `Solde B2B hôtel ${clientLabel}`, debitXof: 0, creditXof: paid },
            ],
          },
          trx,
          byId,
        );
        postedKeys.add(`HOTEL_B2B_PAYMENT::${id}`);
        createdCount += 1;
      }
    }
  } catch {
    // Ignore if table unavailable
  }

  return createdCount;
}

function resolveIntercompanyTreasuryCode(
  entity: 'HOTEL' | 'RESTAURANT',
  method: string,
): string {
  const m = String(method || 'TRANSFER').toUpperCase();
  if (m === 'CASH') return entity === 'HOTEL' ? '5712' : '571';
  if (m === 'WAVE' || m === 'ORANGE_MONEY' || m === 'MTN_MOMO') return '531';
  return '521';
}

export async function postIntercompanyMirrorEntriesTx(
  params: {
    rid: string;
    settlementId: string;
    reference: string;
    settlementDate: string;
    direction: 'HOTEL_TO_RESTAURANT' | 'RESTAURANT_TO_HOTEL';
    amountXof: number;
    paymentMethod: string;
    label: string;
    actorUserId: string | null;
  },
  trx: Knex | Knex.Transaction,
): Promise<{ hotelEntryId: string; restaurantEntryId: string }> {
  const amount = Math.round(Number(params.amountXof || 0));
  if (amount <= 0) {
    throw new AppError(400, 'Le montant de la rétrocession doit être strictement positif.');
  }

  const accounts = await ensureDefaultChartOfAccounts(params.rid, trx);
  const byCode = new Map(accounts.map((a) => [a.code, a]));
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const acc = (code: string): AccountingAccount => {
    const found = byCode.get(code) || byCode.get('521') || byCode.get('571');
    if (!found) throw new AppError(500, `Compte système ${code} absent.`);
    return found;
  };

  const entryDate = normalizeEntryDate(params.settlementDate);
  const acc467 = acc('467');
  const hotelTreasury = acc(resolveIntercompanyTreasuryCode('HOTEL', params.paymentMethod));
  const restoTreasury = acc(resolveIntercompanyTreasuryCode('RESTAURANT', params.paymentMethod));
  const desc = params.label.trim().slice(0, 180) || 'Règlement inter-entités';

  if (params.direction === 'HOTEL_TO_RESTAURANT') {
    const hotelEntry = await postJournalEntryTx(
      {
        rid: params.rid,
        entryDate,
        journalCode: 'TR',
        reference: params.reference,
        description: `Rétrocession Hôtel → Resto · ${desc}`,
        sourceType: 'INTERCOMPANY_HOTEL',
        sourceId: params.settlementId,
        createdByUserId: params.actorUserId,
        lines: [
          {
            accountId: acc467.id,
            label: `Apurement liaison Resto (${params.reference})`,
            debitXof: amount,
            creditXof: 0,
          },
          {
            accountId: hotelTreasury.id,
            label: `Sortie trésorerie hôtel (${params.paymentMethod})`,
            debitXof: 0,
            creditXof: amount,
          },
        ],
      },
      trx,
      byId,
    );

    const restaurantEntry = await postJournalEntryTx(
      {
        rid: params.rid,
        entryDate,
        journalCode: 'TR',
        reference: params.reference,
        description: `Encaissement liaison Hôtel → Resto · ${desc}`,
        sourceType: 'INTERCOMPANY_RESTAURANT',
        sourceId: params.settlementId,
        createdByUserId: params.actorUserId,
        lines: [
          {
            accountId: restoTreasury.id,
            label: `Entrée trésorerie restaurant (${params.paymentMethod})`,
            debitXof: amount,
            creditXof: 0,
          },
          {
            accountId: acc467.id,
            label: `Apurement créance Hôtel (${params.reference})`,
            debitXof: 0,
            creditXof: amount,
          },
        ],
      },
      trx,
      byId,
    );

    return { hotelEntryId: hotelEntry.id, restaurantEntryId: restaurantEntry.id };
  }

  // RESTAURANT_TO_HOTEL
  const restaurantEntry = await postJournalEntryTx(
    {
      rid: params.rid,
      entryDate,
      journalCode: 'TR',
      reference: params.reference,
      description: `Reversement Resto → Hôtel · ${desc}`,
      sourceType: 'INTERCOMPANY_RESTAURANT',
      sourceId: params.settlementId,
      createdByUserId: params.actorUserId,
      lines: [
        {
          accountId: acc467.id,
          label: `Avance / reversement vers Hôtel (${params.reference})`,
          debitXof: amount,
          creditXof: 0,
        },
        {
          accountId: restoTreasury.id,
          label: `Sortie trésorerie restaurant (${params.paymentMethod})`,
          debitXof: 0,
          creditXof: amount,
        },
      ],
    },
    trx,
    byId,
  );

  const hotelEntry = await postJournalEntryTx(
    {
      rid: params.rid,
      entryDate,
      journalCode: 'TR',
      reference: params.reference,
      description: `Encaissement liaison Resto → Hôtel · ${desc}`,
      sourceType: 'INTERCOMPANY_HOTEL',
      sourceId: params.settlementId,
      createdByUserId: params.actorUserId,
      lines: [
        {
          accountId: hotelTreasury.id,
          label: `Entrée trésorerie hôtel (${params.paymentMethod})`,
          debitXof: amount,
          creditXof: 0,
        },
        {
          accountId: acc467.id,
          label: `Contrepartie liaison Resto (${params.reference})`,
          debitXof: 0,
          creditXof: amount,
        },
      ],
    },
    trx,
    byId,
  );

  return { hotelEntryId: hotelEntry.id, restaurantEntryId: restaurantEntry.id };
}

export function inferCategoryAndSide(accountClass: number): {
  category: AccountingCategory;
  normalSide: 'DEBIT' | 'CREDIT';
} {
  switch (accountClass) {
    case 1:
      return { category: 'EQUITY', normalSide: 'CREDIT' };
    case 2:
    case 3:
    case 5:
      return { category: 'ASSET', normalSide: 'DEBIT' };
    case 4:
      return { category: 'LIABILITY', normalSide: 'CREDIT' };
    case 6:
    case 8:
      return { category: 'EXPENSE', normalSide: 'DEBIT' };
    case 7:
      return { category: 'REVENUE', normalSide: 'CREDIT' };
    default:
      return { category: 'ASSET', normalSide: 'DEBIT' };
  }
}

export function mapAccountRow(row: Record<string, unknown>): AccountingAccount {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    code: String(row.code),
    label: String(row.label),
    accountClass: Number(row.account_class),
    category: String(row.category) as AccountingCategory,
    normalSide: row.normal_side === 'CREDIT' ? 'CREDIT' : 'DEBIT',
    isSystem: Boolean(Number(row.is_system || 0)),
    active: Boolean(Number(row.active ?? 1)),
    createdAt: String(row.created_at),
  };
}

export async function ensureDefaultChartOfAccounts(
  rid: string,
  conn: Knex | Knex.Transaction,
): Promise<AccountingAccount[]> {
  const existing = (await conn('accounting_accounts')
    .select('*')
    .where('restaurant_id', rid)
    .orderBy('code', 'asc')) as Array<Record<string, unknown>>;
  const existingCodes = new Set(existing.map((row) => String(row.code)));
  const missingRows = DEFAULT_SYSCOHADA_ACCOUNTS
    .filter((def) => !existingCodes.has(def.code))
    .map((def) => ({
      id: generateId('acc'),
      restaurant_id: rid,
      code: def.code,
      label: def.label,
      account_class: def.accountClass,
      category: def.category,
      normal_side: def.normalSide,
      is_system: 1,
      active: 1,
      created_at: new Date().toISOString(),
    }));

  if (missingRows.length > 0) {
    await conn('accounting_accounts')
      .insert(missingRows)
      .onConflict(['restaurant_id', 'code'])
      .ignore();
  }

  const all = missingRows.length > 0
    ? ((await conn('accounting_accounts')
        .select('*')
        .where('restaurant_id', rid)
        .orderBy('code', 'asc')) as Array<Record<string, unknown>>)
    : existing;
  return all.map(mapAccountRow);
}

export interface InternalLineInput {
  accountId: string;
  label?: string;
  debitXof: number;
  creditXof: number;
}

export async function postJournalEntryTx(
  params: {
    rid: string;
    entryDate: string;
    journalCode: AccountingJournalCode;
    reference?: string;
    description: string;
    sourceType?: string;
    sourceId?: string | null;
    createdByUserId: string | null;
    lines: InternalLineInput[];
  },
  trx: Knex | Knex.Transaction,
  accountMapById?: Map<string, AccountingAccount>,
): Promise<AccountingEntry> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.entryDate)) {
    throw new AppError(400, 'Date d’écriture invalide (format attendu YYYY-MM-DD).');
  }
  if (!Array.isArray(params.lines) || params.lines.length < 2) {
    throw new AppError(400, 'Une écriture comptable doit contenir au moins 2 lignes.');
  }

  const accById =
    accountMapById ||
    new Map(
      (await ensureDefaultChartOfAccounts(params.rid, trx)).map((a) => [a.id, a]),
    );

  let totalDebit = 0;
  let totalCredit = 0;
  const resolvedLines: Array<{
    id: string;
    account: AccountingAccount;
    label: string;
    debitXof: number;
    creditXof: number;
    lineOrder: number;
  }> = [];

  params.lines.forEach((ln, idx) => {
    const account = accById.get(ln.accountId);
    if (!account) {
      throw new AppError(404, `Compte comptable introuvable (${ln.accountId}).`);
    }
    if (!account.active) {
      throw new AppError(
        409,
        `Le compte ${account.code} (${account.label}) est désactivé.`,
      );
    }
    const debit = Math.max(0, Math.round(Number(ln.debitXof || 0)));
    const credit = Math.max(0, Math.round(Number(ln.creditXof || 0)));
    if ((debit === 0 && credit === 0) || (debit > 0 && credit > 0)) {
      throw new AppError(
        400,
        `Ligne ${idx + 1} invalide sur le compte ${account.code} : renseignez soit un Débit soit un Crédit positif.`,
      );
    }
    totalDebit += debit;
    totalCredit += credit;
    resolvedLines.push({
      id: generateId('acl'),
      account,
      label: (ln.label || params.description).trim().slice(0, 200),
      debitXof: debit,
      creditXof: credit,
      lineOrder: idx + 1,
    });
  });

  if (totalDebit <= 0 || totalDebit !== totalCredit) {
    throw new AppError(
      400,
      `Écriture déséquilibrée : Total Débit (${totalDebit} FCFA) ≠ Total Crédit (${totalCredit} FCFA).`,
    );
  }

  const seq = await restaurantRepository.allocateNextSequence(params.rid, 'acc', trx);
  const year = params.entryDate.slice(0, 4);
  const entryNumber = `EC-${params.journalCode}-${year}-${String(seq).padStart(5, '0')}`;
  const entryId = generateId('ace');
  const nowIso = new Date().toISOString();

  await trx('accounting_entries').insert({
    id: entryId,
    restaurant_id: params.rid,
    entry_number: entryNumber,
    entry_date: params.entryDate,
    journal_code: params.journalCode,
    reference: (params.reference || '').trim().slice(0, 80),
    description: params.description.trim().slice(0, 240),
    source_type: params.sourceType || 'MANUAL',
    source_id: params.sourceId ?? null,
    status: 'POSTED',
    reversed_entry_id: null,
    total_debit_xof: totalDebit,
    total_credit_xof: totalCredit,
    created_by_user_id: params.createdByUserId,
    created_at: nowIso,
  });

  for (const ln of resolvedLines) {
    await trx('accounting_entry_lines').insert({
      id: ln.id,
      entry_id: entryId,
      restaurant_id: params.rid,
      account_id: ln.account.id,
      account_code: ln.account.code,
      account_label: ln.account.label,
      label: ln.label,
      debit_xof: ln.debitXof,
      credit_xof: ln.creditXof,
      line_order: ln.lineOrder,
    });
  }

  return {
    id: entryId,
    restaurantId: params.rid,
    entryNumber,
    entryDate: params.entryDate,
    journalCode: params.journalCode,
    reference: (params.reference || '').trim().slice(0, 80),
    description: params.description.trim().slice(0, 240),
    sourceType: params.sourceType || 'MANUAL',
    sourceId: params.sourceId ?? null,
    status: 'POSTED',
    reversedEntryId: null,
    totalDebitXof: totalDebit,
    totalCreditXof: totalCredit,
    createdAt: nowIso,
    lines: resolvedLines.map((ln) => ({
      id: ln.id,
      entryId,
      accountId: ln.account.id,
      accountCode: ln.account.code,
      accountLabel: ln.account.label,
      label: ln.label,
      debitXof: ln.debitXof,
      creditXof: ln.creditXof,
      lineOrder: ln.lineOrder,
    })),
  };
}

export function resolveExpenseAccountCode(category: string): string {
  const c = category.toLowerCase();
  if (c.includes('approv') || c.includes('achat') || c.includes('ingrédient') || c.includes('stock')) {
    return '601';
  }
  if (c.includes('électr') || c.includes('eau') || c.includes('gaz') || c.includes('charbon') || c.includes('énergie')) {
    return '605';
  }
  if (c.includes('loyer') || c.includes('locat')) return '622';
  if (c.includes('maint') || c.includes('entret') || c.includes('répar') || c.includes('équip')) return '624';
  if (c.includes('market') || c.includes('pub') || c.includes('communic')) return '627';
  if (c.includes('salair') || c.includes('prime') || c.includes('personn') || c.includes('paie')) return '661';
  if (c.includes('impôt') || c.includes('taxe') || c.includes('patente')) return '641';
  if (c.includes('frais banc') || c.includes('intérêt')) return '671';
  return '605';
}

export function resolvePaymentTreasuryCode(method: string): string {
  const m = String(method || '').toUpperCase();
  if (m === 'CASH') return '571';
  if (m === 'SAFE') return '5711';
  if (m === 'CARD' || m === 'BANK' || m === 'TRANSFER' || m === 'CHECK') return '521';
  return '531';
}

export async function resolveTreasurySyscohadaCode(
  trx: Knex | Knex.Transaction,
  rid: string,
  treasuryAccountId: unknown,
  fallbackMethod: unknown,
): Promise<string> {
  if (typeof treasuryAccountId === 'string' && treasuryAccountId.trim()) {
    const accRow = (await trx('treasury_accounts')
      .select('syscohada_code')
      .where({ id: treasuryAccountId.trim(), restaurant_id: rid })
      .first()) as { syscohada_code?: string } | undefined;
    if (accRow?.syscohada_code) return String(accRow.syscohada_code);
  }
  return resolvePaymentTreasuryCode(String(fallbackMethod || 'CASH'));
}

export async function postExpenseRowInTx(
  trx: Knex | Knex.Transaction,
  rid: string,
  actorUserId: string | null,
  ex: Record<string, unknown>,
  acc: (code: string) => AccountingAccount,
  byId: Map<string, AccountingAccount>,
): Promise<boolean> {
  if (ex.purchase_order_id) return false;
  const amount = Math.max(0, Math.round(Number(ex.amount_xof || 0)));
  if (amount <= 0) return false;

  const id = String(ex.id);
  const expAcc = acc(resolveExpenseAccountCode(String(ex.category || '')));
  const isPending = String(ex.status || 'PAID').toUpperCase() === 'PENDING';
  const creditCode = isPending
    ? '401'
    : await resolveTreasurySyscohadaCode(
        trx,
        rid,
        ex.treasury_account_id,
        ex.payment_method || 'CASH',
      );
  const creditAcc = acc(byId.has(acc(creditCode).id) ? creditCode : '571');
  await postJournalEntryTx(
    {
      rid,
      entryDate: String(ex.expense_date || new Date().toISOString()).slice(0, 10),
      journalCode: isPending ? 'AC' : 'TR',
      reference: String(ex.reference || ex.category || 'DEPENSE').slice(0, 40),
      description: `Charge : ${String(ex.description || ex.category)}`,
      sourceType: 'EXPENSE',
      sourceId: id,
      createdByUserId: actorUserId,
      lines: [
        {
          accountId: expAcc.id,
          label: String(ex.description || ex.category),
          debitXof: amount,
          creditXof: 0,
        },
        {
          accountId: creditAcc.id,
          label: isPending
            ? `Charge à payer · ${String(ex.description || '')}`.trim()
            : `Règlement ${creditAcc.label} · ${String(ex.description || '')}`.trim(),
          debitXof: 0,
          creditXof: amount,
        },
      ],
    },
    trx,
    byId,
  );
  return true;
}

export async function reverseAccountingEntriesBySourceTx(
  trx: Knex | Knex.Transaction,
  rid: string,
  actorUserId: string | null,
  sourceTypes: string[],
  sourceId: string,
): Promise<number> {
  if (!sourceId || sourceTypes.length === 0) return 0;
  const activeEntries = (await trx('accounting_entries')
    .select('*')
    .where({ restaurant_id: rid, source_id: sourceId })
    .whereIn('source_type', sourceTypes)
    .whereNot('status', 'REVERSED')
    .orderBy('created_at', 'asc')) as Array<Record<string, unknown>>;

  if (activeEntries.length === 0) return 0;

  const accounts = await ensureDefaultChartOfAccounts(rid, trx);
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const today = new Date().toISOString().slice(0, 10);
  let reversedCount = 0;

  for (const original of activeEntries) {
    const entryId = String(original.id);
    const origLines = (await trx('accounting_entry_lines')
      .select('*')
      .where({ entry_id: entryId, restaurant_id: rid })
      .orderBy('line_order', 'asc')) as Array<Record<string, unknown>>;
    if (origLines.length < 2) continue;

    const reversal = await postJournalEntryTx(
      {
        rid,
        entryDate: today,
        journalCode: 'OD',
        reference: String(original.entry_number),
        description: `Extourne auto ${String(original.entry_number)} · ${String(original.description)}`,
        sourceType: 'REVERSAL',
        sourceId: entryId,
        createdByUserId: actorUserId,
        lines: origLines.map((ln) => ({
          accountId: String(ln.account_id),
          label: `Extourne : ${String(ln.label || '')}`,
          debitXof: Number(ln.credit_xof || 0),
          creditXof: Number(ln.debit_xof || 0),
        })),
      },
      trx,
      byId,
    );

    await trx('accounting_entries')
      .where({ id: entryId, restaurant_id: rid })
      .update({
        status: 'REVERSED',
        reversed_entry_id: reversal.id,
      });
    reversedCount += 1;
  }

  return reversedCount;
}

export async function repostExpenseAccountingTx(
  trx: Knex | Knex.Transaction,
  rid: string,
  actorUserId: string | null,
  expenseId: string,
): Promise<boolean> {
  if (!expenseId) return false;
  const restRow = (await trx('restaurants')
    .select('auto_accounting_sync')
    .where('id', rid)
    .first()) as { auto_accounting_sync?: number | null } | undefined;
  if (Number(restRow?.auto_accounting_sync ?? 1) === 0) {
    await reverseAccountingEntriesBySourceTx(
      trx,
      rid,
      actorUserId,
      ['EXPENSE', 'EXPENSE_SETTLEMENT'],
      expenseId,
    );
    return false;
  }

  await reverseAccountingEntriesBySourceTx(
    trx,
    rid,
    actorUserId,
    ['EXPENSE', 'EXPENSE_SETTLEMENT'],
    expenseId,
  );

  const ex = (await trx('expenses')
    .select('*')
    .where({ id: expenseId, restaurant_id: rid })
    .first()) as Record<string, unknown> | undefined;
  if (!ex) return false;

  const accounts = await ensureDefaultChartOfAccounts(rid, trx);
  const byCode = new Map(accounts.map((a) => [a.code, a]));
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const acc = (code: string): AccountingAccount => {
    const found = byCode.get(code) || byCode.get('571');
    if (!found) throw new AppError(500, `Compte système ${code} absent.`);
    return found;
  };

  return postExpenseRowInTx(trx, rid, actorUserId, ex, acc, byId);
}

export async function resolveCustomerCreditAdjustmentDirectionTx(
  trx: Knex | Knex.Transaction,
  rid: string,
  txRow: Record<string, unknown>,
): Promise<'INCREASE' | 'DECREASE'> {
  const prevRow = (await trx('customer_credit_transactions')
    .select('balance_after_xof')
    .where({
      restaurant_id: rid,
      customer_id: String(txRow.customer_id),
    })
    .whereNot('id', String(txRow.id))
    .andWhere('created_at', '<=', String(txRow.created_at))
    .orderBy('created_at', 'desc')
    .first()) as { balance_after_xof?: number | string } | undefined;

  const prevBal = Number(prevRow?.balance_after_xof ?? 0);
  const afterBal = Number(txRow.balance_after_xof ?? 0);
  return afterBal < prevBal ? 'DECREASE' : 'INCREASE';
}
