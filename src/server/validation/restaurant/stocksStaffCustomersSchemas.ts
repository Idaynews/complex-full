import { z } from 'zod';
import { optionalDateStr, isValidCalendarDateStr, strictExpenseDateStr, paymentMethodEnum } from './shared.ts';

// ── STOCKS, PURCHASE ORDERS & ALERTS ────────────────────────────────────────
export const createStockSchema = z
  .object({
    name: z
      .string({ message: 'Nom d’ingrédient requis.' })
      .trim()
      .min(2, 'Nom d’ingrédient requis.')
      .max(120),
    unit: z.string().trim().min(1).max(24).optional(),
    stockSection: z.enum(['KITCHEN', 'BEVERAGE']).optional(),
    stockKind: z.enum(['COMPONENT', 'PRODUCT']).optional(),
    kitchenStockType: z.enum(['RAW_BULK', 'CONTROLLED']).nullable().optional(),
    rawCategory: z.string().trim().max(80).optional(),
    sourceStockId: z.string().trim().max(80).nullable().optional(),
    manualTracking: z.boolean().optional(),
    initialPurchase: z.boolean().optional(),
    priceXof: z.coerce.number().int('Le prix en FCFA doit être un nombre entier.').min(0).optional(),
    categoryId: z.string().trim().max(80).optional(),
    quantity: z.coerce.number().finite('Quantité invalide.').min(0, 'La quantité doit être positive ou nulle.').optional(),
    minThreshold: z.coerce.number().finite('Seuil d’alerte invalide.').min(0, 'Le seuil d’alerte doit être positif ou nul.').optional(),
    unitCostXof: z.coerce.number().int('Le coût unitaire en FCFA doit être un nombre entier.').min(0).optional(),
    supplierName: z.string().trim().max(120).optional(),
  })
  .strip();

export const updateStockSchema = createStockSchema.partial();

export const createRawStockCategorySchema = z
  .object({
    name: z
      .string({ message: 'Nom de catégorie de stock brut requis.' })
      .trim()
      .min(2, 'Nom de catégorie requis (2 caractères min.).')
      .max(80),
  })
  .strip();

export const transferKitchenStockSchema = z
  .object({
    direction: z.enum(['RAW_TO_CONTROLLED', 'CONTROLLED_TO_RAW'], {
      message: 'Direction de transfert cuisine invalide.',
    }),
    sourceStockId: z.string().trim().min(1, 'Stock source requis.').max(80),
    targetStockId: z.string().trim().max(80).nullable().optional(),
    quantity: z.coerce
      .number({ message: 'Quantité invalide.' })
      .finite('Quantité invalide.')
      .positive('La quantité transférée doit être strictement positive.'),
    unit: z.string().trim().min(1).max(24).optional(),
    createControlledIfMissing: z.boolean().optional(),
    createRawIfMissing: z.boolean().optional(),
    sourceRawCategory: z.string().trim().max(80).optional(),
    targetRawCategory: z.string().trim().max(80).optional(),
    targetName: z.string().trim().min(2).max(120).optional(),
    targetUnit: z.string().trim().min(1).max(24).optional(),
    reason: z.string().trim().max(240).optional(),
  })
  .strip();

export const stockControlImportLineSchema = z
  .object({
    rawStockId: z.string().trim().min(1, 'Stock brut source requis.').max(80),
    targetControlledStockId: z.string().trim().max(80).nullable().optional(),
    quantity: z.coerce
      .number({ message: 'Quantité invalide.' })
      .finite('Quantité invalide.')
      .positive('La quantité importée doit être strictement positive.'),
    unit: z.string().trim().min(1).max(24).optional(),
    targetName: z.string().trim().min(2).max(120).optional(),
    targetUnit: z.string().trim().min(1).max(24).optional(),
    reason: z.string().trim().max(240).optional(),
  })
  .strip();

export const openStockControlSessionSchema = z
  .object({
    notes: z.string().trim().max(400).optional(),
    imports: z
      .array(stockControlImportLineSchema)
      .min(1, 'Importez au moins un élément du stock brut cuisine pour ouvrir la session.')
      .max(100),
  })
  .strip();

export const importToStockControlSessionSchema = z
  .object({
    imports: z
      .array(stockControlImportLineSchema)
      .min(1, 'Sélectionnez au moins un élément du stock brut cuisine à importer.')
      .max(100),
  })
  .strip();

export const closeStockControlSessionSchema = z
  .object({
    notes: z.string().trim().max(400).optional(),
  })
  .strip();

export const reportManualStockDecreaseSchema = z
  .object({
    quantity: z.coerce
      .number({ message: 'Quantité invalide.' })
      .finite('Quantité invalide.')
      .positive('Quantité de sortie positive requise.'),
    reason: z.string().trim().max(240).optional(),
  })
  .strip();

export const moveStockSchema = z
  .object({
    movementType: z.enum(['IN', 'OUT', 'LOSS', 'INVENTORY'], {
      message: 'Type de mouvement invalide.',
    }),
    quantity: z.coerce.number().finite('Quantité invalide.').min(0, 'Quantité invalide.'),
    reason: z.string().trim().max(240).optional(),
  })
  .strip();

export const createPurchaseOrderSchema = z
  .object({
    supplierId: z.string().trim().max(80).nullable().optional(),
    supplierName: z
      .string({ message: 'Nom du fournisseur requis.' })
      .trim()
      .min(2, 'Nom du fournisseur requis.')
      .max(120),
    notes: z.string().trim().max(500).optional(),
    expectedDate: z.string().trim().max(40).nullable().optional(),
    dueDate: z.string().trim().max(40).nullable().optional(),
    status: z.enum(['DRAFT', 'ORDERED']).optional(),
    items: z
      .array(
        z
          .object({
            stockId: z.string().trim().min(1).max(80),
            quantity: z.coerce.number().finite('Quantité invalide.').positive('Quantité positive requise.'),
            unitCostXof: z.coerce.number().int('Le coût unitaire en FCFA doit être un nombre entier.').min(0).optional(),
          })
          .strip(),
      )
      .min(1, 'Ajoutez au moins une ligne au bon de commande.'),
  })
  .strip();

export const updatePurchaseOrderStatusSchema = z
  .object({
    status: z.enum(['ORDERED', 'RECEIVED', 'CANCELLED'], {
      message: 'Statut de bon de commande invalide.',
    }),
  })
  .strict();

export const stockAlertConfigSchema = z
  .object({
    inAppEnabled: z.boolean().optional(),
    emailEnabled: z.boolean().optional(),
    recipientEmails: z.string().trim().max(500).optional(),
    smtpHost: z.string().trim().max(160).optional(),
    smtpPort: z.coerce.number().int().min(1).max(65535).optional(),
    smtpSecure: z.boolean().optional(),
    smtpUser: z.string().trim().max(160).optional(),
    smtpPass: z.string().max(200).optional(),
    smtpFrom: z.string().trim().max(160).optional(),
  })
  .strip();

export const markNotificationsReadSchema = z
  .object({
    id: z.string().trim().max(80).optional(),
  })
  .strip();

// ── STAFF & SHIFT ───────────────────────────────────────────────────────────
const staffUsernameSchema = z
  .string()
  .trim()
  .min(3, 'L’identifiant doit contenir au moins 3 caractères.')
  .max(40, 'L’identifiant ne doit pas dépasser 40 caractères.')
  .regex(
    /^[a-zA-Z0-9._-]+$/,
    'L’identifiant ne peut contenir que des lettres, chiffres, points (.), tirets (-) ou underscores (_).',
  );

export const createStaffSchema = z
  .object({
    fullName: z
      .string({ message: 'Nom complet requis.' })
      .trim()
      .min(2, 'Nom complet requis (min. 2 caractères).')
      .max(120),
    email: z
      .union([
        z.string().trim().email('Adresse e-mail invalide.').max(160),
        z.literal(''),
      ])
      .optional()
      .nullable(),
    username: z
      .union([staffUsernameSchema, z.literal('')])
      .optional()
      .nullable(),
    phone: z.string().trim().max(40).optional(),
    role: z.enum(['MANAGER', 'CASHIER', 'WAITER', 'KITCHEN_BAR'], {
      message: 'Rôle employé invalide.',
    }),
    password: z.string().max(200).optional(),
    pin: z
      .union([
        z.string().trim().regex(/^\d{4,6}$/, 'Le code PIN caisse doit contenir 4 à 6 chiffres.'),
        z.literal(''),
      ])
      .optional(),
    customPermissions: z.array(z.string().trim().max(60)).optional(),
    employmentType: z.enum(['MONTHLY', 'SALARIED', 'HOURLY', 'HYBRID']).optional(),
    baseSalaryXof: z.coerce.number().int().min(0).optional(),
    hourlyRateXof: z.coerce.number().int().min(0).optional(),
    defaultBonusXof: z.coerce.number().int().min(0).optional(),
  })
  .strip()
  .superRefine((val, ctx) => {
    const hasEmail = typeof val.email === 'string' && val.email.trim().length > 0;
    const hasUsername =
      typeof val.username === 'string' && val.username.trim().length > 0;
    const hasPassword =
      typeof val.password === 'string' && val.password.trim().length > 0;
    const hasPin = typeof val.pin === 'string' && val.pin.trim().length > 0;

    if (!hasEmail && !hasUsername && !hasPin) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['username'],
        message: 'Fournissez un identifiant de connexion, une adresse e-mail ou un code PIN.',
      });
    }
    if ((hasUsername || (!hasEmail && !hasPin)) && !hasEmail && !hasPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['password'],
        message:
          'Un mot de passe (min. 8 caractères) est requis lorsque l’employé utilise un identifiant sans e-mail.',
      });
    }
  });

export const updateStaffSchema = z
  .object({
    status: z.enum(['ACTIVE', 'SUSPENDED', 'REVOKED']).optional(),
    role: z.enum(['MANAGER', 'CASHIER', 'WAITER', 'KITCHEN_BAR']).optional(),
    customPermissions: z.array(z.string().trim().max(60)).optional(),
    fullName: z.string().trim().min(2).max(120).optional(),
    email: z
      .union([
        z.string().trim().email('Adresse e-mail invalide.').max(160),
        z.literal(''),
      ])
      .nullable()
      .optional(),
    username: z
      .union([staffUsernameSchema, z.literal('')])
      .nullable()
      .optional(),
    phone: z.string().trim().max(40).nullable().optional(),
    newPassword: z.string().max(200).optional(),
    pin: z
      .union([
        z.string().trim().regex(/^\d{4,6}$/, 'Le code PIN caisse doit contenir 4 à 6 chiffres.'),
        z.literal(''),
      ])
      .nullable()
      .optional(),
    employmentType: z.enum(['MONTHLY', 'SALARIED', 'HOURLY', 'HYBRID']).optional(),
    baseSalaryXof: z.coerce.number().int().min(0).optional(),
    hourlyRateXof: z.coerce.number().int().min(0).optional(),
    defaultBonusXof: z.coerce.number().int().min(0).optional(),
  })
  .strip();

// ── CUSTOMERS & RESERVATIONS ────────────────────────────────────────────────
export const createCustomerSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Nom requis.').max(120),
    phone: z.string().trim().min(4, 'Téléphone requis.').max(40),
    email: z.string().trim().max(160).optional(),
    preferences: z.string().trim().max(400).optional(),
    creditLimitXof: z.coerce.number().int().min(0).optional(),
  })
  .strip();

export const updateCustomerSchema = createCustomerSchema.partial();

export const createReservationSchema = z
  .object({
    customerName: z.string().trim().min(2, 'Nom requis.').max(120),
    customerPhone: z.string().trim().min(4, 'Téléphone requis.').max(40),
    customerEmail: z.string().trim().max(160).optional(),
    partySize: z.coerce.number().int().min(1).max(100).optional(),
    durationMinutes: z.coerce.number().int().min(15).max(720).optional(),
    reservedAt: z.string().trim().min(4, 'Date/heure requise.').max(60),
    tableId: z.string().trim().max(80).nullable().optional(),
    notes: z.string().trim().max(500).optional(),
    depositPaidXof: z.coerce.number().int().min(0).optional(),
    notifyWhatsapp: z.boolean().optional(),
  })
  .strip();

export const updateReservationSchema = createReservationSchema
  .extend({
    status: z
      .enum(['PENDING', 'CONFIRMED', 'SEATED', 'COMPLETED', 'CANCELLED'])
      .optional(),
  })
  .partial();

export const updateReservationStatusSchema = z
  .object({
    status: z.enum(
      ['PENDING', 'CONFIRMED', 'SEATED', 'COMPLETED', 'CANCELLED'],
      {
        message: 'Statut de réservation invalide.',
      },
    ),
  })
  .strict();

