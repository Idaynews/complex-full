import { z } from 'zod';
import { optionalDateStr, isValidCalendarDateStr, strictExpenseDateStr, paymentMethodEnum } from './shared.ts';

// ── COMPTABILITE SYSCOHADA ───────────────────────────────────────────────────
export const accountingQuerySchema = z
  .object({
    startDate: optionalDateStr,
    endDate: optionalDateStr,
    journalCode: z.enum(['VE', 'AC', 'TR', 'OD', 'AN']).or(z.literal('')).optional(),
    accountId: z.string().trim().max(80).optional(),
    scope: z.enum(['ALL', 'HOTEL', 'RESTAURANT']).optional(),
  })
  .strip();

export const createAccountingAccountSchema = z
  .object({
    code: z
      .string({ message: 'Code compte SYSCOHADA requis.' })
      .trim()
      .regex(/^\d{3,8}$/, 'Le code compte doit comporter 3 à 8 chiffres.'),
    label: z
      .string({ message: 'Libellé du compte requis.' })
      .trim()
      .min(2, 'Libellé du compte requis.')
      .max(140),
    category: z.enum(['ASSET', 'LIABILITY', 'EQUITY', 'EXPENSE', 'REVENUE']).optional(),
    normalSide: z.enum(['DEBIT', 'CREDIT']).optional(),
  })
  .strip();

export const toggleAccountingAccountSchema = z
  .object({
    active: z.boolean(),
  })
  .strict();

export const createAccountingEntrySchema = z
  .object({
    entryDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date d’écriture invalide (YYYY-MM-DD).'),
    journalCode: z.enum(['VE', 'AC', 'TR', 'OD', 'AN']),
    reference: z.string().trim().max(80).optional(),
    description: z.string().trim().min(2, 'Libellé requis.').max(240),
    lines: z
      .array(
        z
          .object({
            accountId: z.string().trim().min(1).max(80),
            label: z.string().trim().max(200).optional(),
            debitXof: z.coerce.number().int().min(0),
            creditXof: z.coerce.number().int().min(0),
          })
          .strip(),
      )
      .min(2, 'Au moins 2 lignes comptables requises.'),
  })
  .strip();

export const createAccountingArchiveSchema = z
  .object({
    periodMonth: z
      .string({ message: 'Période comptable requise.' })
      .trim()
      .regex(/^\d{4}-\d{2}$/, 'Format de période invalide (attendu YYYY-MM).'),
  })
  .strip();

export const monthlyFiscalReportQuerySchema = z
  .object({
    periodMonth: z
      .string({ message: 'Période fiscale requise.' })
      .trim()
      .regex(
        /^\d{4}-(0[1-9]|1[0-2])$/,
        'Format de période fiscale invalide (attendu YYYY-MM, mois 01 à 12).',
      ),
    format: z.enum(['csv', 'json']).default('csv'),
  })
  .strip();

// ── ESPACE DE GESTION INTÉGRÉ (TRÉSORERIE, FOURNISSEURS, PAIE, CRÉDITS, PARAMÈTRES) ──
export const treasuryQuerySchema = z
  .object({
    accountId: z.string().trim().max(80).optional(),
    startDate: optionalDateStr,
    endDate: optionalDateStr,
    direction: z.enum(['IN', 'OUT']).or(z.literal('')).optional(),
    limit: z.coerce.number().int().min(1).max(500).optional(),
    offset: z.coerce.number().int().min(0).optional(),
  })
  .strip();

export const createTreasuryAccountSchema = z
  .object({
    label: z.string().trim().min(2, 'Libellé du compte requis.').max(120),
    accountType: z.enum(['CASH', 'SAFE', 'BANK', 'MOBILE_MONEY']),
    syscohadaCode: z
      .string()
      .trim()
      .regex(/^\d{3,8}$/, 'Le code SYSCOHADA doit comporter 3 à 8 chiffres.')
      .optional(),
    initialBalanceXof: z.coerce.number().int().min(0).optional(),
  })
  .strip();

export const updateTreasuryAccountSchema = z
  .object({
    label: z.string().trim().min(2, 'Libellé du compte requis.').max(120).optional(),
    active: z.boolean().optional(),
  })
  .strip();

export const manualTreasuryMovementSchema = z
  .object({
    treasuryAccountId: z.string().trim().min(1, 'Compte de trésorerie requis.').max(80),
    direction: z.enum(['IN', 'OUT']),
    amountXof: z.coerce.number().int('Le montant en FCFA doit être un nombre entier.').positive('Montant positif requis.'),
    category: z.string().trim().max(40).optional(),
    label: z.string().trim().min(2, 'Libellé requis.').max(220),
    reference: z.string().trim().max(80).optional(),
    movementDate: optionalDateStr,
  })
  .strip();

export const transferTreasurySchema = z
  .object({
    fromAccountId: z.string().trim().min(1, 'Compte source requis.').max(80),
    toAccountId: z.string().trim().min(1, 'Compte destination requis.').max(80),
    amountXof: z.coerce.number().int('Le montant en FCFA doit être un nombre entier.').positive('Montant de transfert positif requis.'),
    reference: z.string().trim().max(80).optional(),
    notes: z.string().trim().max(300).optional(),
    movementDate: optionalDateStr,
  })
  .strip();

export const createSupplierSchema = z
  .object({
    name: z.string().trim().min(2, 'Nom du fournisseur requis.').max(140),
    contactName: z.string().trim().max(120).optional(),
    phone: z.string().trim().max(40).optional(),
    email: z.string().trim().max(160).optional(),
    address: z.string().trim().max(240).optional(),
    taxId: z.string().trim().max(80).optional(),
    category: z.string().trim().max(60).optional(),
    paymentTermsDays: z.coerce.number().int().min(0).max(365).optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .strip();

export const updateSupplierSchema = createSupplierSchema
  .extend({
    active: z.boolean().optional(),
  })
  .partial();

export const recordSupplierPaymentSchema = z
  .object({
    purchaseOrderId: z.string().trim().max(80).nullable().optional(),
    supplierId: z.string().trim().max(80).nullable().optional(),
    supplierName: z.string().trim().max(140).optional(),
    treasuryAccountId: z.string().trim().max(80).nullable().optional(),
    paymentMethod: z.string().trim().max(40).optional(),
    amountXof: z.coerce.number().int('Le montant en FCFA doit être un nombre entier.').positive('Montant positif requis.'),
    reference: z.string().trim().max(80).optional(),
    notes: z.string().trim().max(500).optional(),
    paidAt: optionalDateStr,
  })
  .strip();

export const payrollQuerySchema = z
  .object({
    periodMonth: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}$/, 'Format de période invalide (YYYY-MM).')
      .optional(),
  })
  .strip();

export const generatePayrollSchema = z
  .object({
    periodMonth: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}$/, 'Format de période invalide (YYYY-MM).')
      .optional(),
  })
  .strip();

export const updatePayrollEntrySchema = z
  .object({
    baseAmountXof: z.coerce.number().int().min(0).optional(),
    hoursAmountXof: z.coerce.number().int().min(0).optional(),
    bonusXof: z.coerce.number().int().min(0).optional(),
    advanceDeductionXof: z.coerce.number().int().min(0).optional(),
    otherDeductionXof: z.coerce.number().int().min(0).optional(),
    status: z.enum(['DRAFT', 'APPROVED']).optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .strip();

export const payPayrollEntrySchema = z
  .object({
    treasuryAccountId: z.string().trim().max(80).nullable().optional(),
    paymentMethod: z.string().trim().max(40).optional(),
  })
  .strip();

export const customerCreditTxSchema = z
  .object({
    txType: z.enum(['CHARGE', 'REPAYMENT', 'ADJUSTMENT']),
    amountXof: z.coerce
      .number()
      .int('Le montant en FCFA doit être un nombre entier.')
      .refine((v) => Number.isFinite(v) && v !== 0, 'Montant non nul requis.'),
    treasuryAccountId: z.string().trim().max(80).nullable().optional(),
    paymentMethod: z.string().trim().max(40).optional(),
    reference: z.string().trim().max(80).optional(),
    notes: z.string().trim().max(500).optional(),
    orderId: z.string().trim().max(80).nullable().optional(),
    allowOverLimit: z.boolean().optional(),
  })
  .strip();

export const updateCustomerCreditLimitSchema = z
  .object({
    creditLimitXof: z.coerce.number().int('Le plafond en FCFA doit être un nombre entier.').min(0, 'Plafond positif ou nul requis.'),
  })
  .strip();

export const updateFinancialSettingsSchema = z
  .object({
    autoAccountingSync: z.boolean().optional(),
    cashVarianceToleranceXof: z.coerce.number().int().min(0).optional(),
    defaultCustomerCreditLimitXof: z.coerce.number().int().min(0).optional(),
    defaultSupplierTermsDays: z.coerce.number().int().min(0).max(365).optional(),
    payrollOvertimeMultiplier: z.coerce.number().min(1).max(3).optional(),
    fiscalYearStartMonth: z.coerce.number().int().min(1).max(12).optional(),
    taxRatePercent: z.coerce.number().min(0).max(30).optional(),
    serviceFeePercent: z.coerce.number().min(0).max(25).optional(),
  })
  .strip();

export const runDiagnosticSchema = z
  .object({
    probeNetwork: z.boolean().optional(),
  })
  .strip();

export const runIntegrityTestsSchema = z.object({}).strip();

const saasPaymentMethodEnum = z.enum([
  'WAVE',
  'ORANGE_MONEY',
  'MTN_MOMO',
  'MOOV_MONEY',
  'CARD',
  'BANK_TRANSFER',
]);

export const changeSubscriptionPlanSchema = z
  .object({
    planId: z.string().trim().min(1, 'Formule cible requise.').max(120),
    billingCycle: z.enum(['MONTHLY', 'YEARLY']).optional(),
    paymentMethod: saasPaymentMethodEnum.optional(),
    provider: z.string().trim().max(60).optional(),
  })
  .strip();

export const cancelSubscriptionSchema = z
  .object({
    reason: z.string().trim().max(500).optional(),
    immediate: z.boolean().optional(),
  })
  .strip();

export const reactivateSubscriptionSchema = z
  .object({
    planId: z.string().trim().max(120).optional(),
    billingCycle: z.enum(['MONTHLY', 'YEARLY']).optional(),
    paymentMethod: saasPaymentMethodEnum.optional(),
    provider: z.string().trim().max(60).optional(),
  })
  .strip();

export const createOrganizationEstablishmentSchema = z
  .object({
    name: z.string().trim().min(2, 'Nom du nouvel établissement requis (min. 2 caractères).').max(160),
    city: z.string().trim().max(120).optional(),
    address: z.string().trim().max(260).optional(),
    phone: z.string().trim().max(40).optional(),
  })
  .strip();


