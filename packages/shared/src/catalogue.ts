import { z } from 'zod';
import { decimalString, optionalText } from './validation';

/* ------------------------------------------------------------------ */
/* Catalogue: categories, brands, units, products                      */
/* ------------------------------------------------------------------ */

const uuid = z.string().uuid();
const optionalUuid = z
  .union([uuid, z.literal(''), z.null()])
  .optional()
  .transform((v) => (v ? v : undefined));

/** Prices: 2 dp, not negative. Quantities: 4 dp. Unit costs: 4 dp. */
export const priceString = decimalString({ min: 0, scale: 2 });
export const optionalPrice = z
  .union([priceString, z.literal(''), z.null()])
  .optional()
  .transform((v) => (v === '' || v === null || v === undefined ? undefined : v));
export const quantityString = decimalString({ min: 0, scale: 4 });
export const costString = decimalString({ min: 0, scale: 4 });

export const categorySchema = z.object({
  name: z.string().trim().min(2, 'Enter the category name').max(80),
  parentId: optionalUuid,
  isActive: z.boolean().default(true),
});
export type CategoryInput = z.input<typeof categorySchema>;

export const brandSchema = z.object({
  name: z.string().trim().min(1, 'Enter the brand name').max(80),
  isActive: z.boolean().default(true),
});
export type BrandInput = z.input<typeof brandSchema>;

export const unitSchema = z.object({
  name: z.string().trim().min(1, 'Enter the unit name').max(40),
  abbreviation: z.string().trim().min(1, 'Enter a short form').max(12),
  allowsDecimal: z.boolean().default(false),
  isActive: z.boolean().default(true),
});
export type UnitInput = z.input<typeof unitSchema>;

const barcodeSchema = z
  .string()
  .trim()
  .max(64)
  .optional()
  .transform((v) => (v ? v : undefined))
  .refine((v) => v === undefined || /^[A-Za-z0-9\-.]+$/.test(v), 'Use letters, numbers, dashes and dots only');

/** A packaging / selling unit: e.g. Carton = 24 × Bottle (the base unit). */
export const productUnitSchema = z.object({
  unitId: uuid,
  conversionFactor: decimalString({ min: 0, scale: 6 }).refine((v) => Number(v) > 0, 'Must be more than 0'),
  barcode: barcodeSchema,
  retailPrice: optionalPrice,
  wholesalePrice: optionalPrice,
  distributorPrice: optionalPrice,
  isDefaultPurchase: z.boolean().default(false),
  isDefaultSale: z.boolean().default(false),
});
export type ProductUnitInput = z.input<typeof productUnitSchema>;

export const PRODUCT_STATUSES = ['ACTIVE', 'INACTIVE', 'ARCHIVED'] as const;

export const productSchema = z
  .object({
    name: z.string().trim().min(2, 'Enter the product name').max(160),
    /** Leave blank to have Bunora assign the next product code. */
    sku: z
      .string()
      .trim()
      .max(40)
      .optional()
      .transform((v) => (v ? v.toUpperCase() : undefined))
      .refine((v) => v === undefined || /^[A-Z0-9\-_.\/]+$/.test(v), 'Use letters, numbers, dashes, dots and slashes'),
    barcode: barcodeSchema,
    description: optionalText(2000),
    categoryId: optionalUuid,
    brandId: optionalUuid,
    taxRateId: optionalUuid,
    baseUnitId: uuid,
    trackInventory: z.boolean().default(true),
    trackBatches: z.boolean().default(false),
    costPrice: costString.default('0'),
    retailPrice: priceString,
    wholesalePrice: optionalPrice,
    distributorPrice: optionalPrice,
    minimumPrice: optionalPrice,
    reorderLevel: quantityString.default('0'),
    reorderQuantity: quantityString.default('0'),
    units: z.array(productUnitSchema).max(10).default([]),
    /** Reason recorded in price history when prices change. */
    priceChangeReason: optionalText(240),
  })
  .superRefine((p, ctx) => {
    const ids = p.units.map((u) => u.unitId);
    if (ids.includes(p.baseUnitId)) {
      ctx.addIssue({ code: 'custom', path: ['units'], message: 'The base unit is included automatically; add only larger or smaller packs.' });
    }
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: 'custom', path: ['units'], message: 'Each unit can be added only once.' });
    if (p.minimumPrice !== undefined && Number(p.minimumPrice) > Number(p.retailPrice)) {
      ctx.addIssue({ code: 'custom', path: ['minimumPrice'], message: 'Minimum price cannot be above the retail price.' });
    }
    if (p.units.filter((u) => u.isDefaultSale).length > 1) ctx.addIssue({ code: 'custom', path: ['units'], message: 'Only one unit can be the default selling unit.' });
    if (p.units.filter((u) => u.isDefaultPurchase).length > 1) ctx.addIssue({ code: 'custom', path: ['units'], message: 'Only one unit can be the default purchase unit.' });
  });
export type ProductInput = z.input<typeof productSchema>;

export const productStatusSchema = z.object({ status: z.enum(PRODUCT_STATUSES) });

/* ------------------------------------------------------------------ */
/* Inventory                                                            */
/* ------------------------------------------------------------------ */

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-01-31');
const optionalYmd = z
  .union([ymd, z.literal(''), z.null()])
  .optional()
  .transform((v) => (v ? v : undefined));

/** Opening stock for products at one location, valued at the given unit cost. */
export const openingStockSchema = z.object({
  locationId: uuid,
  /** Date the stock is recorded as at. Defaults to today. */
  date: optionalYmd,
  notes: optionalText(500),
  items: z
    .array(
      z.object({
        productId: uuid,
        /** Quantity in the product's base unit. */
        quantity: quantityString.refine((v) => Number(v) > 0, 'Must be more than 0'),
        unitCost: costString,
        batchNumber: optionalText(60),
        expiryDate: optionalYmd,
      }),
    )
    .min(1, 'Add at least one product')
    .max(500),
});
export type OpeningStockInput = z.input<typeof openingStockSchema>;

export const ADJUSTMENT_REASONS = ['DAMAGE', 'EXPIRY', 'LOSS', 'CORRECTION'] as const;
export const ADJUSTMENT_REASON_LABELS: Record<(typeof ADJUSTMENT_REASONS)[number], string> = {
  DAMAGE: 'Damaged stock',
  EXPIRY: 'Expired stock',
  LOSS: 'Lost / stolen stock',
  CORRECTION: 'Correction',
};

/**
 * Stock adjustment. `quantityChange` is signed, in base units: negative removes stock.
 * Damage, expiry and loss can only remove stock; corrections may go either way.
 */
export const stockAdjustmentSchema = z
  .object({
    locationId: uuid,
    reason: z.enum(ADJUSTMENT_REASONS),
    notes: optionalText(500),
    items: z
      .array(
        z.object({
          productId: uuid,
          quantityChange: decimalString({ scale: 4 }).refine((v) => Number(v) !== 0, 'Cannot be 0'),
          /** Unit cost for stock added by a correction. Defaults to the current average cost. */
          unitCost: z
            .union([costString, z.literal(''), z.null()])
            .optional()
            .transform((v) => (v === '' || v === null || v === undefined ? undefined : v)),
          batchNumber: optionalText(60),
          expiryDate: optionalYmd,
          note: optionalText(240),
        }),
      )
      .min(1, 'Add at least one product')
      .max(500),
  })
  .superRefine((a, ctx) => {
    if (a.reason !== 'CORRECTION') {
      a.items.forEach((it, i) => {
        if (Number(it.quantityChange) > 0) ctx.addIssue({ code: 'custom', path: ['items', i, 'quantityChange'], message: 'Damage, expiry and loss can only remove stock. Use a correction to add stock.' });
      });
    }
    const ids = a.items.map((i) => i.productId);
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: 'custom', path: ['items'], message: 'Each product can appear only once.' });
  });
export type StockAdjustmentInput = z.input<typeof stockAdjustmentSchema>;

export const approvalDecisionSchema = z.object({ comment: optionalText(500) });
export const rejectionSchema = z.object({ comment: z.string().trim().min(3, 'Give a reason').max(500) });
