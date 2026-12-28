import { z } from 'zod';
import { costString, quantityString } from './catalogue';
import { optionalEmail, optionalKraPin, optionalPhone, optionalText } from './validation';

/* ------------------------------------------------------------------ */
/* Receiving stock from suppliers                                     */
/*                                                                    */
/* A delivery is recorded as a goods received note (GRN): stock goes  */
/* up at cost and the supplier is owed the total. If it was paid at   */
/* once, the payment is recorded with it from a money account chosen  */
/* by the user. Payments are recorded manually; Bunora does not send  */
/* money through M-Pesa, banks or any other payment service.          */
/* ------------------------------------------------------------------ */

const uuid = z.string().uuid();
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-01-31');
const optionalYmd = z
  .union([ymd, z.literal(''), z.null()])
  .optional()
  .transform((v) => (v ? v : undefined));

export const supplierQuickSchema = z.object({
  name: z.string().trim().min(2, 'Enter the supplier name').max(160),
  contactPerson: optionalText(120),
  phone: optionalPhone,
  email: optionalEmail,
  kraPin: optionalKraPin,
});
export type SupplierQuickInput = z.input<typeof supplierQuickSchema>;

export const goodsReceiptSchema = z
  .object({
    locationId: uuid,
    supplierId: uuid,
    /** Day the goods arrived. Defaults to today; never in the future. */
    date: optionalYmd,
    /** The supplier's delivery note or invoice number. */
    supplierRef: optionalText(60),
    notes: optionalText(500),
    /** VAT-registered businesses: the supplier charged VAT on top of the unit costs. */
    vatCharged: z.boolean().default(false),
    items: z
      .array(
        z.object({
          productId: uuid,
          /** Quantity in the product's base (stock) unit. */
          quantity: quantityString.refine((v) => Number(v) > 0, 'Must be more than 0'),
          /** Cost per stock unit, excluding VAT. */
          unitCost: costString,
          batchNumber: optionalText(60),
          expiryDate: optionalYmd,
        }),
      )
      .min(1, 'Add at least one product')
      .max(300, 'Up to 300 lines per delivery'),
    /** Paid at once from this money account; leave empty when the supplier will be paid later. */
    paidFromAccountId: z
      .union([uuid, z.literal(''), z.null()])
      .optional()
      .transform((v) => (v ? v : undefined)),
    /** M-Pesa code, cheque or bank reference for the payment. */
    paymentRef: optionalText(60),
  })
  .superRefine((v, ctx) => {
    const seen = new Set<string>();
    v.items.forEach((it, i) => {
      if (seen.has(it.productId)) ctx.addIssue({ code: 'custom', path: ['items', i, 'productId'], message: 'This product is already on the list' });
      seen.add(it.productId);
    });
  });
export type GoodsReceiptInput = z.input<typeof goodsReceiptSchema>;
