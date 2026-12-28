import { Global, Injectable, Module } from '@nestjs/common';
import type { Tx } from '../prisma/prisma.service';

/** Default numbering for every document type. Businesses can change prefixes in settings. */
export const SEQUENCE_DEFAULTS: Record<string, { prefix: string; padding: number; label: string }> = {
  SALE: { prefix: 'RCPT-', padding: 6, label: 'POS receipts' },
  INVOICE: { prefix: 'INV-', padding: 6, label: 'Sales invoices' },
  CUSTOMER_PAYMENT: { prefix: 'PMT-', padding: 6, label: 'Customer payments' },
  SALES_RETURN: { prefix: 'CRN-', padding: 6, label: 'Credit notes (customer returns)' },
  QUOTATION: { prefix: 'QT-', padding: 6, label: 'Quotations' },
  SALES_ORDER: { prefix: 'SO-', padding: 6, label: 'Sales orders' },
  DELIVERY_NOTE: { prefix: 'DN-', padding: 6, label: 'Delivery notes' },
  PURCHASE_REQUISITION: { prefix: 'PR-', padding: 6, label: 'Purchase requisitions' },
  PURCHASE_ORDER: { prefix: 'PO-', padding: 6, label: 'Purchase orders' },
  GOODS_RECEIPT: { prefix: 'GRN-', padding: 6, label: 'Goods received notes' },
  SUPPLIER_INVOICE: { prefix: 'SINV-', padding: 6, label: 'Supplier invoices' },
  SUPPLIER_PAYMENT: { prefix: 'SPAY-', padding: 6, label: 'Supplier payments' },
  SUPPLIER_RETURN: { prefix: 'DBN-', padding: 6, label: 'Debit notes (supplier returns)' },
  STOCK_TRANSFER: { prefix: 'TRF-', padding: 6, label: 'Stock transfers' },
  STOCK_ADJUSTMENT: { prefix: 'ADJ-', padding: 6, label: 'Stock adjustments' },
  STOCK_COUNT: { prefix: 'CNT-', padding: 6, label: 'Stock counts' },
  JOURNAL: { prefix: 'JV-', padding: 6, label: 'Journal entries' },
  EXPENSE: { prefix: 'EXP-', padding: 6, label: 'Expenses' },
  MONEY_TRANSFER: { prefix: 'MT-', padding: 6, label: 'Cash & bank transfers' },
  SHIFT: { prefix: 'SHF-', padding: 6, label: 'Cashier shifts' },
  PRODUCT: { prefix: 'P', padding: 5, label: 'Product codes (SKU)' },
  CUSTOMER: { prefix: 'C', padding: 5, label: 'Customer codes' },
  SUPPLIER: { prefix: 'S', padding: 5, label: 'Supplier codes' },
};

export type SequenceType = keyof typeof SEQUENCE_DEFAULTS;

/**
 * Gap-free document numbers. Must be called inside the transaction that
 * creates the document: the row lock taken by the increment serialises
 * concurrent callers, and a rollback returns the number.
 */
@Injectable()
export class SequenceService {
  async next(tx: Tx, businessId: string, type: SequenceType): Promise<string> {
    const defaults = SEQUENCE_DEFAULTS[type];
    const seq = await tx.documentSequence.upsert({
      where: { businessId_type: { businessId, type } },
      create: { businessId, type, prefix: defaults.prefix, padding: defaults.padding, nextNumber: 2 },
      update: { nextNumber: { increment: 1 } },
    });
    const issued = seq.nextNumber - 1;
    return `${seq.prefix}${String(issued).padStart(seq.padding, '0')}`;
  }
}

@Global()
@Module({ providers: [SequenceService], exports: [SequenceService] })
export class SequenceModule {}
