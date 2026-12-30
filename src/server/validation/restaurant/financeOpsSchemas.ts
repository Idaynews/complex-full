import { z } from 'zod';
import { optionalDateStr, isValidCalendarDateStr, strictExpenseDateStr, paymentMethodEnum } from './shared.ts';

// ── FINANCE, SETTINGS, SUBSCRIPTIONS, TICKETS & AUDIT ───────────────────────
export const dateRangeQuerySchema = z
  .object({
    startDate: optionalDateStr,
    endDate: optionalDateStr,
  })
  .strip();

export const createExpenseSchema = z
  .object({
    category: z.string().trim().min(1).max(80).optional(),
    description: z.string().trim().min(1).max(200).optional(),
    label: z.string().trim().min(1).max(160).optional(),
    amountXof: z.coerce.number().int('Le montant en FCFA doit être un nombre entier.').positive('Montant positif requis.'),
    expenseDate: strictExpenseDateStr.optional(),
    spentAt: strictExpenseDateStr.optional(),
    treasuryAccountId: z.string().trim().max(80).nullable().optional(),
    paymentMethod: z.string().trim().max(40).optional(),
    supplierId: z.string().trim().max(80).nullable().optional(),
    chargeType: z.enum(['FIXED', 'VARIABLE']).optional(),
    status: z.enum(['PAID', 'PENDING']).optional(),
    reference: z.string().trim().max(80).optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .strip()
  .superRefine((data, ctx) => {
    if (!data.description && !data.label) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['description'],
        message: 'Libellé de dépense requis.',
      });
    }
  });

export const updateExpenseSchema = z
  .object({
    category: z.string().trim().min(1).max(80).optional(),
    description: z.string().trim().min(1).max(200).optional(),
    label: z.string().trim().min(1).max(160).optional(),
    amountXof: z.coerce.number().int('Le montant en FCFA doit être un nombre entier.').positive('Montant positif requis.').optional(),
    expenseDate: strictExpenseDateStr.optional(),
    spentAt: strictExpenseDateStr.optional(),
    treasuryAccountId: z.string().trim().max(80).nullable().optional(),
    paymentMethod: z.string().trim().max(40).optional(),
    supplierId: z.string().trim().max(80).nullable().optional(),
    chargeType: z.enum(['FIXED', 'VARIABLE']).optional(),
    status: z.enum(['PAID', 'PENDING']).optional(),
    reference: z.string().trim().max(80).optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .strip();

export const updateSettingsSchema = z
  .object({
    name: z.string().trim().max(140).nullable().optional(),
    logoUrl: z.string().max(1_500_000).nullable().optional(),
    phone: z.string().trim().max(40).nullable().optional(),
    address: z.string().trim().max(240).nullable().optional(),
    city: z.string().trim().max(80).nullable().optional(),
    openingHours: z.string().trim().max(160).nullable().optional(),
    taxRatePercent: z.coerce.number().min(0).max(50).nullable().optional(),
    paymentMode: z.enum(['TEST', 'LIVE']).nullable().optional(),
    paymentProvider: z.string().trim().max(60).optional(),
    paymentGatewayUrl: z.string().trim().max(400).optional(),
    paymentPublicKey: z.string().trim().max(300).optional(),
    paymentSecretKey: z.string().max(300).optional(),
    paymentWebhookSecret: z.string().max(300).optional(),
    printerSettings: z
      .object({
        paperWidth: z.enum(['58mm', '80mm']).optional(),
        connectionType: z.enum(['BROWSER', 'NETWORK_ESCPOS', 'WEB_SERIAL']).optional(),
        printerHost: z.string().trim().max(253).optional(),
        printerPort: z.coerce.number().int().min(1).max(65535).optional(),
        autoPrintReceipt: z.boolean().optional(),
        autoPrintKitchenTicket: z.boolean().optional(),
      })
      .strip()
      .optional(),
    whatsappEnabled: z.boolean().optional(),
    whatsappPhoneNumberId: z.string().trim().max(60).optional(),
    whatsappAccessToken: z.string().max(400).optional(),
    storefrontEnabled: z.boolean().optional(),
    deliveryEnabled: z.boolean().optional(),
    latitude: z.coerce.number().min(-90).max(90).nullable().optional(),
    longitude: z.coerce.number().min(-180).max(180).nullable().optional(),
    deliveryBaseFeeXof: z.coerce.number().int('Les frais de livraison en FCFA doivent être un nombre entier.').min(0).max(100000).optional(),
    deliveryPerKmXof: z.coerce.number().int('Le tarif au kilomètre en FCFA doit être un nombre entier.').min(0).max(50000).optional(),
    deliveryMaxKm: z.coerce.number().min(1).max(200).optional(),
    deliveryZones: z
      .array(
        z
          .object({
            id: z.string().trim().max(80).optional(),
            name: z.string().trim().max(120),
            feeXof: z.coerce.number().int().min(0),
            minOrderXof: z.coerce.number().int().min(0).optional(),
          })
          .strip(),
      )
      .max(50)
      .optional(),
    pickupSlots: z.array(z.string().trim().max(80)).max(50).optional(),
    loyaltyEnabled: z.boolean().optional(),
    loyaltyPointsPer1000Xof: z.coerce.number().int().min(0).max(200).optional(),
    loyaltyXofPerPoint: z.coerce.number().int().min(1).max(1000).optional(),
    reservationEnabled: z.boolean().optional(),
    reservationDepositXof: z.coerce.number().int('L’acompte en FCFA doit être un nombre entier.').min(0).max(1000000).optional(),
    reservationConditions: z.string().trim().max(1500).optional(),
    stockOutPolicy: z.enum(['ALLOW_NEGATIVE', 'BLOCK_ON_INSUFFICIENT']).optional(),
  })
  .strip();

export const subscriptionCheckoutSchema = z
  .object({
    planId: z.string().trim().min(1).max(80).optional(),
    planCode: z.string().trim().min(2).max(40).optional(),
    billingCycle: z.enum(['MONTHLY', 'YEARLY']).optional(),
    paymentMethod: z.string().trim().max(40).optional(),
    autoRenew: z.boolean().optional(),
    isRenewal: z.boolean().optional(),
    phone: z.string().trim().max(40).optional(),
  })
  .strip();

export const subscriptionVerifySchema = z
  .object({
    token: z.string().trim().min(2).max(200).optional(),
    paymentToken: z.string().trim().min(2).max(200).optional(),
    invoiceId: z.string().trim().max(80).optional(),
  })
  .strip();

export const autoRenewSchema = z
  .object({
    autoRenew: z.boolean(),
    preferredPaymentMethod: z.string().trim().max(40).optional(),
  })
  .strip();

export const renewSubscriptionSchema = z
  .object({
    billingCycle: z.enum(['MONTHLY', 'YEARLY']).optional(),
    paymentMethod: z.string().trim().max(40).optional(),
  })
  .strip();

export const printEscposSchema = z
  .object({
    orderId: z.string().trim().max(80).optional(),
    target: z.enum(['RECEIPT', 'KITCHEN', 'TEST']).optional(),
    kind: z.enum(['RECEIPT', 'KITCHEN']).optional(),
    orderNumber: z.string().trim().min(1).max(80).optional(),
    tableLabel: z.string().trim().max(80).nullable().optional(),
    customerName: z.string().trim().max(120).optional(),
    stationLabel: z.string().trim().max(80).optional(),
    notes: z.string().trim().max(1000).optional(),
    paymentMethod: z.string().trim().max(40).optional(),
    paymentReference: z.string().trim().max(120).optional(),
    paidAmountXof: z.number().int().nonnegative().optional(),
    totalXof: z.number().int().nonnegative().optional(),
    items: z.array(z.object({
      name: z.string().trim().min(1).max(160),
      quantity: z.number().int().positive().max(10000),
      lineTotalXof: z.number().int().nonnegative().optional(),
      optionsSummary: z.string().trim().max(500).optional(),
      notes: z.string().trim().max(500).optional(),
    }).strip()).max(100).optional(),
    sendNetwork: z.boolean().optional(),
    printerHost: z.string().trim().max(253).optional(),
    printerPort: z.number().int().min(1).max(65535).optional(),
  })
  .strip();

export const createTicketSchema = z
  .object({
    subject: z.string().trim().min(3, 'Objet requis.').max(160),
    priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
    category: z.string().trim().max(60).optional(),
    message: z.string().trim().min(3, 'Message requis.').max(4000),
  })
  .strip();

export const auditLogsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10000).optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
    action: z.string().trim().max(80).optional(),
    targetType: z.string().trim().max(80).optional(),
    search: z.string().trim().max(120).optional(),
    q: z.string().trim().max(120).optional(),
    startDate: optionalDateStr,
    endDate: optionalDateStr,
    sortDir: z.enum(['asc', 'desc']).optional(),
  })
  .strip();

// ── OPERATIONS ROUTES (COMBOS, PROMOS, REGISTER, LOYALTY, SHIFTS, B2B) ──────
export const createComboSchema = z
  .object({
    name: z.string().trim().min(2, 'Nom de formule requis.').max(120),
    description: z.string().trim().max(400).optional(),
    priceXof: z.coerce.number().int('Le prix en FCFA doit être un nombre entier.').min(0).optional(),
    basePriceXof: z.coerce.number().int('Le prix de base en FCFA doit être un nombre entier.').min(0).optional(),
    discountPercent: z.coerce
      .number()
      .int('Le taux de réduction doit être un entier compris entre 0 % et 20 %.')
      .min(0, 'Le taux de réduction doit être compris entre 0 % et 20 %.')
      .max(20, 'Le taux de réduction d’un combo ne peut pas dépasser 20 %.')
      .optional(),
    imageUrl: z.string().trim().max(2_000_000).optional(),
    isDailySpecial: z.boolean().optional(),
    active: z.boolean().optional(),
    items: z.array(z.record(z.string(), z.unknown())).optional(),
  })
  .strip();

export const updateComboSchema = createComboSchema.partial();

export const createPromotionSchema = z
  .object({
    name: z
      .string({ message: 'Libellé de promotion requis.' })
      .trim()
      .min(2, 'Libellé de promotion requis (min. 2 caractères).')
      .max(120),
    promoType: z.enum(['HAPPY_HOUR', 'PROMO_CODE']).optional(),
    discountType: z.enum(['PERCENT', 'FIXED_XOF']).optional(),
    discountValue: z.coerce.number().int('La valeur de remise doit être un nombre entier.').positive('Valeur de remise positive requise.'),
    code: z.string().trim().max(40).optional(),
    minOrderXof: z.coerce.number().int('Le montant minimum en FCFA doit être un nombre entier.').min(0).optional(),
    days: z.array(z.coerce.number().int().min(0).max(6)).optional(),
    startTime: z.string().trim().max(10).optional(),
    endTime: z.string().trim().max(10).optional(),
    categoryId: z.string().trim().max(80).nullable().optional(),
    maxUses: z.union([z.coerce.number().int().min(1), z.literal(''), z.null()]).optional(),
  })
  .strip();

export const updatePromotionSchema = createPromotionSchema.partial();

export const registerQuerySchema = z
  .object({
    month: z.string().trim().max(12).optional(),
    day: optionalDateStr,
  })
  .strip();

export const openRegisterSchema = z
  .object({
    openingFloatXof: z.coerce.number().int().min(0).optional(),
    openingCashXof: z.coerce.number().int().min(0).optional(),
    notes: z.string().trim().max(300).optional(),
  })
  .strip();

export const closeRegisterSchema = z
  .object({
    countedCashXof: z.coerce.number().int().min(0).optional(),
    countedMobileXof: z.coerce.number().int().min(0).optional(),
    countedCardXof: z.coerce.number().int().min(0).optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .strip();

export const adjustLoyaltySchema = z
  .object({
    pointsDelta: z.coerce.number().int(),
    reason: z.string().trim().max(240).optional(),
  })
  .strip();

export const replyReviewSchema = z
  .object({
    reply: z.string().trim().min(2, 'Réponse requise.').max(1000),
  })
  .strip();

export const createInventoryCountSchema = z
  .object({
    title: z.string().trim().max(160).optional(),
    stockSection: z.enum(['ALL', 'KITCHEN', 'BEVERAGE']).optional(),
    notes: z.string().trim().max(400).optional(),
    validateImmediately: z.boolean().optional(),
    lines: z
      .array(
        z
          .object({
            stockId: z.string().trim().min(1).max(80),
            countedQty: z.coerce.number().finite('Quantité comptée invalide.').min(0, 'Quantité comptée invalide.'),
          })
          .strip(),
      )
      .min(1, 'Saisissez au moins une ligne de comptage.'),
  })
  .strip();

export const recordWasteSchema = z
  .object({
    quantity: z.coerce.number().finite('Quantité perdue invalide.').positive('Quantité perdue positive requise.'),
    wasteCategory: z.enum(['EXPIRED', 'BROKEN', 'COMPLIMENTARY']).optional(),
    wasteType: z.string().trim().max(40).optional(),
    reason: z.string().trim().max(300).optional(),
  })
  .strip();

export const createShiftSchema = z
  .object({
    userId: z.string().trim().min(1, 'Employé requis.').max(80),
    shiftDate: z.string().trim().min(8).max(20),
    startTime: z.string().trim().min(4).max(10),
    endTime: z.string().trim().min(4).max(10),
    notes: z.string().trim().max(300).optional(),
  })
  .strip();

export const clockWithPinSchema = z
  .object({
    userId: z.string().trim().min(1, 'Collaborateur requis.').max(80),
    pin: z
      .string()
      .trim()
      .regex(/^\d{4,6}$/, 'Le code PIN doit contenir entre 4 et 6 chiffres.'),
    action: z.enum(['AUTO', 'IN', 'OUT']).optional(),
    notes: z.string().trim().max(300).optional(),
  })
  .strip();

export const createB2bInvoiceSchema = z
  .object({
    docType: z.enum(['PROFORMA', 'INVOICE']).optional(),
    clientName: z.string().trim().min(2, 'Nom client B2B requis.').max(160),
    clientEmail: z.string().trim().max(160).optional(),
    clientPhone: z.string().trim().max(40).optional(),
    clientCompany: z.string().trim().max(160).optional(),
    clientTaxId: z.string().trim().max(80).optional(),
    clientAddress: z.string().trim().max(240).optional(),
    taxRatePercent: z.coerce.number().min(0).max(100).optional(),
    status: z.enum(['DRAFT', 'SENT', 'ACCEPTED']).optional(),
    dueDate: z.string().trim().max(40).nullable().optional(),
    notes: z.string().trim().max(500).optional(),
    items: z
      .array(
        z
          .object({
            description: z.string().trim().min(1).max(240),
            quantity: z.coerce.number().int('La quantité doit être un nombre entier.').positive(),
            unitPriceXof: z.coerce.number().int('Le prix unitaire en FCFA doit être un nombre entier.').min(0),
          })
          .strip(),
      )
      .min(1, 'Ajoutez au moins une ligne au document B2B.'),
  })
  .strip();

export const updateB2bInvoiceSchema = createB2bInvoiceSchema.partial();

export const updateB2bStatusSchema = z
  .object({
    status: z.enum(['DRAFT', 'SENT', 'ACCEPTED', 'PAID', 'CANCELLED'], {
      message: 'Statut B2B invalide.',
    }),
  })
  .strict();

export const sendB2bInvoiceSchema = z
  .object({
    channel: z.enum(['EMAIL', 'WHATSAPP', 'BOTH']).optional(),
    recipientEmail: z
      .string()
      .trim()
      .email('Adresse e-mail invalide.')
      .max(160)
      .or(z.literal(''))
      .optional(),
    recipientPhone: z.string().trim().max(40).optional(),
  })
  .strip();

export const createBranchVenueSchema = z
  .object({
    name: z.string().trim().min(2, 'Nom du site requis.').max(120),
    city: z.string().trim().max(80).optional(),
    address: z.string().trim().max(240).optional(),
    phone: z.string().trim().max(40).optional(),
  })
  .strip();

// ── RESERVATIONS CALENDAR & WHATSAPP ─────────────────────────────────────────
export const reservationsQuerySchema = z
  .object({
    date: optionalDateStr,
    status: z
      .enum(['ALL', 'PENDING', 'CONFIRMED', 'SEATED', 'COMPLETED', 'CANCELLED', 'EXPIRED'])
      .optional(),
  })
  .strip();

export const sendReservationWhatsappSchema = z
  .object({
    customMessage: z.string().trim().max(4096).optional(),
    confirmReservation: z.boolean().optional(),
  })
  .strip();

// ── FNE (FACTURE NORMALISEE ELECTRONIQUE) ────────────────────────────────────
export const updateFneSettingsSchema = z
  .object({
    fneEnabled: z.boolean().optional(),
    fneMode: z.enum(['SANDBOX', 'PRODUCTION']).optional(),
    fneNcc: z.string().trim().max(40).optional(),
    fneTaxRegime: z.string().trim().max(20).optional(),
    fneEstablishment: z.string().trim().max(120).optional(),
    fnePointOfSale: z.string().trim().max(40).optional(),
    fneApiUrl: z.string().trim().max(400).optional(),
    fneApiKey: z.string().max(400).optional(),
    clearFneApiKey: z.boolean().optional(),
  })
  .strip();

export const certifyFneInvoiceSchema = z
  .object({
    sourceType: z.enum(['ORDER', 'B2B_INVOICE', 'MANUAL']).optional(),
    sourceId: z.string().trim().max(80).nullable().optional(),
    clientType: z.enum(['B2C', 'B2B', 'B2G', 'B2F']).optional(),
    clientName: z.string().trim().max(160).optional(),
    clientCompany: z.string().trim().max(160).optional(),
    clientNcc: z.string().trim().max(40).optional(),
    clientPhone: z.string().trim().max(40).optional(),
    clientEmail: z.string().trim().max(160).optional(),
    paymentMethod: z.string().trim().max(40).optional(),
    taxRatePercent: z.coerce.number().min(0).max(30).optional(),
    otherTaxesXof: z.coerce.number().int().min(0).optional(),
    items: z
      .array(
        z
          .object({
            description: z.string().trim().min(1).max(240),
            quantity: z.coerce.number().int('La quantité doit être un nombre entier.').positive(),
            unitPriceHtXof: z.coerce.number().int('Le prix HT en FCFA doit être un nombre entier.').min(0),
            taxRatePercent: z.coerce.number().min(0).max(30).optional(),
          })
          .strip(),
      )
      .optional(),
  })
  .strip();

export const createFneCreditNoteSchema = z
  .object({
    amountTtcXof: z.coerce.number().int('Le montant TTC en FCFA doit être un nombre entier.').positive('Montant positif requis.').optional(),
    reason: z.string().trim().max(240).optional(),
  })
  .strip();

