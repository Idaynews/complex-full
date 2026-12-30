import { z } from 'zod';
import { optionalDateStr, isValidCalendarDateStr, strictExpenseDateStr, paymentMethodEnum } from './shared.ts';

// ── MENU & RECIPES ──────────────────────────────────────────────────────────
export const createCategorySchema = z
  .object({
    name: z
      .string({ message: 'Nom de catégorie requis.' })
      .trim()
      .min(2, 'Nom de catégorie requis (min. 2 caractères).')
      .max(80),
    station: z.enum(['KITCHEN', 'BAR']).optional(),
    sortOrder: z.coerce.number().int().min(0).max(9999).optional(),
  })
  .strip();

export const updateCategorySchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    station: z.enum(['KITCHEN', 'BAR']).optional(),
    sortOrder: z.coerce.number().int().min(0).max(9999).optional(),
    active: z.boolean().optional(),
  })
  .strip();

export const createMenuItemSchema = z
  .object({
    categoryId: z
      .string({ message: 'Catégorie requise.' })
      .trim()
      .min(1, 'Catégorie requise.')
      .max(80),
    name: z
      .string({ message: 'Nom du plat requis.' })
      .trim()
      .min(2, 'Nom du plat requis (min. 2 caractères).')
      .max(120),
    description: z.string().trim().max(800).optional(),
    priceXof: z.coerce
      .number({ message: 'Prix invalide.' })
      .int('Le prix en FCFA doit être un nombre entier.')
      .min(0, 'Le prix doit être positif ou nul.'),
    costPriceXof: z.coerce.number().int('Le coût doit être un entier en FCFA.').min(0).optional(),
    costXof: z.coerce.number().int('Le coût doit être un entier en FCFA.').min(0).optional(),
    sortOrder: z.coerce.number().int().min(0).optional(),
    prepMinutes: z.coerce.number().int().min(0).max(240).optional(),
    imageUrl: z.string().max(1_500_000).nullable().optional(),
    available: z.boolean().optional(),
    stockTrackingEnabled: z.boolean().optional(),
    stockQuantity: z.coerce.number().finite('Quantité en stock invalide.').min(0).nullable().optional(),
    stockMinQuantity: z.coerce.number().finite('Seuil d’alerte stock invalide.').min(0).optional(),
    stockId: z.string().trim().max(80).nullable().optional(),
    options: z.array(z.record(z.string(), z.unknown())).optional(),
    optionGroups: z.array(z.record(z.string(), z.unknown())).optional(),
    portions: z
      .array(
        z
          .object({
            id: z.string().trim().max(80).optional(),
            label: z.string().trim().min(1, 'Libellé de portion requis.').max(80),
            priceXof: z.coerce.number().int('Le prix de portion doit être un entier en FCFA.').min(0, 'Le prix de portion doit être positif ou nul.'),
            costPriceXof: z.coerce.number().int('Le coût de portion doit être un entier en FCFA.').min(0).nullable().optional(),
            stockMultiplier: z.coerce
              .number()
              .gt(0, 'Le facteur de stock doit être positif.')
              .max(100)
              .optional(),
            isDefault: z.boolean().optional(),
            active: z.boolean().optional(),
          })
          .strip(),
      )
      .max(30)
      .optional(),
    recipeLines: z
      .array(
        z
          .object({
            stockId: z.string().trim().min(1).max(80),
            quantityPerUnit: z.coerce.number().min(0).optional().default(0),
            recipeUnit: z.string().trim().max(24).nullable().optional(),
            isOptional: z.boolean().optional(),
          })
          .strip(),
      )
      .optional(),
  })
  .strip();

export const updateMenuItemSchema = createMenuItemSchema.partial();

export const menuItemStockRestockSchema = z
  .object({
    quantity: z.coerce
      .number({ message: 'Quantité invalide.' })
      .finite('Quantité invalide.')
      .positive('La quantité à ajouter doit être positive.'),
    reason: z.string().trim().max(240).optional(),
  })
  .strip();

export const menuItemStockAdjustmentSchema = z
  .object({
    direction: z.enum(['IN', 'OUT']).optional(),
    quantity: z.coerce
      .number()
      .finite('Quantité invalide.')
      .positive('Quantité positive requise.')
      .optional(),
    quantityDelta: z.coerce
      .number()
      .finite('Variation de stock invalide.')
      .refine((v) => v !== 0, 'Variation de stock non nulle requise.')
      .optional(),
    reason: z
      .string({ message: 'Motif d’ajustement requis.' })
      .trim()
      .min(2, 'Motif d’ajustement requis.')
      .max(240),
  })
  .strip()
  .superRefine((val, ctx) => {
    if (val.quantityDelta === undefined && val.quantity === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['quantity'],
        message: 'Quantité d’ajustement requise.',
      });
    }
  });

export const updateRecipeSchema = z
  .object({
    lines: z.array(
      z
        .object({
          stockId: z.string().trim().min(1, 'Ingrédient requis.').max(80),
          quantityPerUnit: z.coerce
            .number({ message: 'Quantité invalide.' })
            .min(0, 'La quantité par portion doit être positive ou nulle.')
            .optional()
            .default(0),
          recipeUnit: z.string().trim().max(24).nullable().optional(),
          isOptional: z.boolean().optional(),
        })
        .strip(),
    ),
  })
  .strip();

// ── ORDERS, POS & PAYMENTS ──────────────────────────────────────────────────
export const ordersQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10000).optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
    status: z.string().trim().max(40).optional(),
    orderType: z.string().trim().max(40).optional(),
    tableId: z.string().trim().max(80).optional(),
    search: z.string().trim().max(120).optional(),
    q: z.string().trim().max(120).optional(),
    startDate: optionalDateStr,
    endDate: optionalDateStr,
    sortBy: z.string().trim().max(40).optional(),
    sortDir: z.enum(['asc', 'desc']).optional(),
  })
  .strip();

export const createPosOrderSchema = z
  .object({
    orderType: z
      .enum(['DINE_IN', 'TAKEAWAY', 'DELIVERY', 'CLICK_COLLECT'])
      .optional(),
    tableId: z.string().trim().max(80).nullable().optional(),
    customerName: z.string().trim().max(100).optional(),
    customerPhone: z.string().trim().max(40).optional(),
    discountXof: z.coerce.number().int('La remise en FCFA doit être un nombre entier.').min(0).optional(),
    promoCode: z.string().trim().max(60).optional(),
    loyaltyPointsToUse: z.coerce.number().int().min(0).optional(),
    redeemPoints: z.coerce.number().int().min(0).optional(),
    notes: z.string().trim().max(500).optional(),
    idempotencyKey: z.string().trim().max(120).optional(),
    items: z
      .array(
        z
          .object({
            menuItemId: z.string().trim().min(1).max(80).optional(),
            comboId: z.string().trim().min(1).max(80).optional(),
            portionId: z.string().trim().max(80).nullable().optional(),
            quantity: z.coerce.number().int().min(1).max(200),
            optionIds: z.array(z.string().trim().max(120)).optional(),
            notes: z.string().trim().max(300).optional(),
          })
          .strip(),
      )
      .optional(),
    combos: z
      .array(
        z
          .object({
            comboId: z.string().trim().min(1).max(80),
            quantity: z.coerce.number().int().min(1).max(50).optional(),
            notes: z.string().trim().max(200).optional(),
          })
          .strip(),
      )
      .optional(),
  })
  .strip()
  .superRefine((data, ctx) => {
    const itemsLen = Array.isArray(data.items) ? data.items.length : 0;
    const combosLen = Array.isArray(data.combos) ? data.combos.length : 0;
    if (itemsLen === 0 && combosLen === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['items'],
        message: 'La commande doit contenir au moins un article ou une formule.',
      });
    }
  });

export const updateOrderStatusSchema = z
  .object({
    status: z.enum(
      ['PENDING', 'IN_PREPARATION', 'READY', 'SERVED', 'CANCELLED'],
      { message: 'Statut de commande invalide.' },
    ),
  })
  .strict();

export const updateOrderItemPrepStatusSchema = z
  .object({
    prepStatus: z.enum(['PREPARING', 'READY', 'SERVED'], {
      message: 'Statut de préparation invalide.',
    }),
    station: z.enum(['KITCHEN', 'BAR']).optional(),
  })
  .strip();

export const updateOrderPrepStatusSchema = updateOrderItemPrepStatusSchema;

export const whatsappReceiptSchema = z
  .object({
    phoneNumber: z.string().trim().max(40).optional(),
    phone: z.string().trim().max(40).optional(),
  })
  .strip();

export const paymentsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10000).optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
    status: z.string().trim().max(40).optional(),
    method: z.string().trim().max(40).optional(),
    search: z.string().trim().max(120).optional(),
    q: z.string().trim().max(120).optional(),
    startDate: optionalDateStr,
    endDate: optionalDateStr,
    sortBy: z.string().trim().max(40).optional(),
    sortDir: z.enum(['asc', 'desc']).optional(),
  })
  .strip();

export const payOrderSchema = z
  .object({
    amountXof: z.coerce.number().int('Le montant en FCFA doit être un nombre entier.').positive('Montant invalide.').optional(),
    method: paymentMethodEnum.optional(),
    payments: z
      .array(
        z
          .object({
            amountXof: z.coerce.number().int('Le montant de part en FCFA doit être un nombre entier.').positive('Montant de part invalide.'),
            method: paymentMethodEnum,
            label: z.string().trim().max(80).optional(),
          })
          .strip(),
      )
      .min(1)
      .optional(),
    idempotencyKey: z.string().trim().max(120).optional(),
  })
  .strip()
  .superRefine((data, ctx) => {
    if (!data.payments && (!data.method || !data.amountXof)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Moyen de paiement et montant requis.',
      });
    }
  });

export const posPinSwitchSchema = z
  .object({
    userId: z.string().trim().min(1, 'Opérateur requis.').max(80),
    pin: z
      .string()
      .trim()
      .regex(/^\d{4,6}$/, 'Le code PIN doit contenir entre 4 et 6 chiffres.'),
    // Optional explicit tenant is retained only so the service can reject a
    // cross-tenant request with 403. It is never used to select the active
    // tenant, which always comes from the authenticated session.
    restaurantId: z.string().trim().min(1).max(80).optional(),
  })
  .strip();

export const refundPaymentSchema = z
  .object({
    amountXof: z.coerce.number().int('Le montant de remboursement en FCFA doit être un nombre entier.').positive('Montant de remboursement invalide.').optional(),
    reason: z.string().trim().max(300).optional(),
    idempotencyKey: z.string().trim().max(120).optional(),
  })
  .strip();

// ── TABLES & FLOOR ──────────────────────────────────────────────────────────
export const createSpaceSchema = z
  .object({
    name: z
      .string({ message: 'Nom d’espace requis.' })
      .trim()
      .min(2, 'Nom d’espace requis (min. 2 caractères).')
      .max(80),
    description: z.string().trim().max(400).optional(),
    sortOrder: z.coerce.number().int().min(0).optional(),
    active: z.boolean().optional(),
  })
  .strip();

export const updateSpaceSchema = createSpaceSchema.partial();

export const createTableSchema = z
  .object({
    spaceId: z.string().trim().max(80).nullable().optional(),
    zone: z.string().trim().min(1).max(60).optional(),
    label: z
      .string({ message: 'Libellé de table requis.' })
      .trim()
      .min(1, 'Libellé de table requis.')
      .max(60),
    capacity: z.coerce.number().int().min(1).max(50).optional(),
    posX: z.coerce.number().optional(),
    posY: z.coerce.number().optional(),
    shape: z.enum(['ROUND', 'SQUARE', 'RECT']).optional(),
    assignedWaiterUserId: z.string().trim().max(80).nullable().optional(),
  })
  .strip();

export const updateTableSchema = createTableSchema.partial();

export const assignQrToTableSchema = z
  .object({
    qrId: z
      .string({ message: 'Identifiant du QR code requis.' })
      .trim()
      .min(1, 'Identifiant du QR code requis.')
      .max(80),
  })
  .strip();

export const transferTableSchema = z
  .object({
    targetTableId: z
      .string({ message: 'Table de destination requise.' })
      .trim()
      .min(1, 'Table de destination requise.')
      .max(80),
  })
  .strip();

export const mergeTablesSchema = z
  .object({
    sourceTableId: z.string().trim().min(1).max(80).optional(),
    targetTableId: z.string().trim().min(1).max(80).optional(),
  })
  .strip()
  .superRefine((data, ctx) => {
    if (!data.sourceTableId && !data.targetTableId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sourceTableId'],
        message: 'Table source à fusionner requise.',
      });
    }
  });

export const updateTableStatusSchema = z
  .object({
    status: z.enum(['AVAILABLE', 'OCCUPIED', 'RESERVED'], {
      message: 'Statut de table invalide.',
    }),
  })
  .strict();

