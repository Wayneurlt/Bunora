import { HttpStatus, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import type { goodsReceiptSchema, supplierQuickSchema } from '@bunora/shared';
import type { MoneyAccountType, PaymentMethod, Prisma } from '../../generated/prisma/client';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../common/audit.service';
import { SequenceService } from '../../common/sequence.service';
import { PostingService } from '../../common/accounting/posting.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { BusinessRuleError, Forbidden, NotFound } from '../../common/http/errors';
import { paginate, toPage, type ListQuery } from '../../common/http/pagination';
import { dateOnly, localDateString, localRange, startOfLocalDay } from '../../common/util/dates';
import { dec, money, qty, toMoneyString, unitCost, ZERO } from '../../common/util/money';
import { StockLedgerService } from '../inventory/stock-ledger.service';
import { usableLocation } from '../inventory/scope';

type GoodsReceiptInput = z.output<typeof goodsReceiptSchema>;
type SupplierQuickInput = z.output<typeof supplierQuickSchema>;

/** How money leaving each kind of account is recorded. */
const METHOD_BY_ACCOUNT: Record<MoneyAccountType, PaymentMethod> = {
  CASH: 'CASH', TILL: 'CASH', PETTY_CASH: 'CASH', MOBILE_MONEY: 'MPESA', BANK: 'BANK_TRANSFER',
};

/** Large deliveries are many locked writes; allow more than the default transaction time. */
const DOCUMENT_TX_TIMEOUT = 120_000;

const RECEIPT_INCLUDE = {
  supplier: { select: { id: true, code: true, name: true, phone: true } },
  location: { select: { id: true, name: true, code: true, branch: { select: { id: true, name: true } } } },
  items: { include: { product: { select: { id: true, name: true, sku: true, baseUnit: { select: { abbreviation: true } } } } } },
} satisfies Prisma.GoodsReceiptInclude;

/**
 * Receiving stock from suppliers (goods received notes).
 *
 * Posting a receipt, all in one transaction:
 *   - stock goes up at each line's cost (excluding VAT) through the stock ledger;
 *   - journal GOODS_RECEIPT: Dr Inventory (+ Dr VAT Input when the supplier charged VAT
 *     to a VAT-registered business) / Cr Accounts Payable;
 *   - if it was paid at once, a supplier payment from the chosen money account:
 *     journal SUPPLIER_PAYMENT: Dr Accounts Payable / Cr that account.
 * A supplier's balance is what was received minus what was paid.
 * Payments are recorded by staff; nothing is sent to M-Pesa, banks or any payment service.
 */
@Injectable()
export class PurchasingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequenceService,
    private readonly posting: PostingService,
    private readonly ledger: StockLedgerService,
  ) {}

  // ------------------------------------------------------------------
  // Context for the receive screen
  // ------------------------------------------------------------------

  async context(ctx: AuthContext) {
    const branches = ctx.branchScope();
    const branchWhere = branches ? { in: branches } : undefined;
    const [business, defaultTax, accounts] = await Promise.all([
      this.prisma.business.findUniqueOrThrow({ where: { id: ctx.businessId }, select: { vatRegistered: true, currency: true } }),
      this.prisma.taxRate.findFirst({ where: { businessId: ctx.businessId, isDefault: true, isActive: true }, select: { rate: true } }),
      ctx.can('payables.pay')
        ? this.prisma.moneyAccount.findMany({
            where: { businessId: ctx.businessId, isActive: true, OR: [{ branchId: null }, ...(branchWhere ? [{ branchId: branchWhere }] : [{ branchId: { not: null } }])] },
            select: { id: true, name: true, type: true, branchId: true },
            orderBy: [{ type: 'asc' }, { name: 'asc' }],
          })
        : Promise.resolve([]),
    ]);
    return {
      today: localDateString(new Date(), ctx.timezone),
      vatRegistered: business.vatRegistered,
      /** Used for products without their own VAT rate. */
      defaultVatRate: (defaultTax?.rate ?? 0).toString(),
      payAccounts: accounts,
      can: { pay: ctx.can('payables.pay'), createSuppliers: ctx.can('suppliers.manage') || ctx.can('purchasing.receive'), viewCosts: ctx.can('products.costs.view') || ctx.can('purchasing.receive') },
    };
  }

  // ------------------------------------------------------------------
  // Suppliers
  // ------------------------------------------------------------------

  async suppliers(ctx: AuthContext, q: ListQuery) {
    const where: Prisma.SupplierWhereInput = {
      businessId: ctx.businessId, isActive: true,
      ...(q.search ? { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { code: { contains: q.search, mode: 'insensitive' } }, { phone: { contains: q.search } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.supplier.findMany({ where, orderBy: { name: 'asc' }, ...paginate(q), select: { id: true, code: true, name: true, phone: true, contactPerson: true } }),
      this.prisma.supplier.count({ where }),
    ]);
    const balances = await this.balances(rows.map((r) => r.id));
    return toPage(rows.map((r) => ({ ...r, balance: toMoneyString(balances.get(r.id) ?? ZERO) })), total, q);
  }

  /** What each supplier is owed: posted receipts minus posted payments. */
  private async balances(ids: string[], db: PrismaService | Tx = this.prisma) {
    if (!ids.length) return new Map<string, Prisma.Decimal>();
    const [received, paid] = await Promise.all([
      db.goodsReceipt.groupBy({ by: ['supplierId'], where: { supplierId: { in: ids }, status: 'POSTED' }, _sum: { total: true } }),
      db.supplierPayment.groupBy({ by: ['supplierId'], where: { supplierId: { in: ids }, status: 'POSTED' }, _sum: { amount: true } }),
    ]);
    const out = new Map<string, Prisma.Decimal>();
    for (const r of received) out.set(r.supplierId, dec(r._sum.total));
    for (const p of paid) out.set(p.supplierId, (out.get(p.supplierId) ?? ZERO).minus(dec(p._sum.amount)));
    return out;
  }

  async createSupplier(ctx: AuthContext, input: SupplierQuickInput) {
    if (!ctx.can('suppliers.manage') && !ctx.can('purchasing.receive')) throw new Forbidden();
    return this.prisma.tx(async (tx) => {
      const dupe = await tx.supplier.findFirst({ where: { businessId: ctx.businessId, name: { equals: input.name, mode: 'insensitive' } }, select: { id: true } });
      if (dupe) throw new BusinessRuleError('DUPLICATE_SUPPLIER', `A supplier called “${input.name}” already exists.`, HttpStatus.CONFLICT, { fieldErrors: { name: 'This supplier already exists. Pick it from the list.' } });
      const code = await this.sequences.next(tx, ctx.businessId, 'SUPPLIER');
      const s = await tx.supplier.create({
        data: { businessId: ctx.businessId, code, name: input.name, contactPerson: input.contactPerson ?? null, phone: input.phone ?? null, email: input.email ?? null, kraPin: input.kraPin ?? null },
        select: { id: true, code: true, name: true, phone: true, contactPerson: true },
      });
      await this.audit.log(ctx, { action: 'supplier.created', entityType: 'Supplier', entityId: s.id, summary: `Added supplier ${s.name} (${s.code})`, after: s }, tx);
      return { ...s, balance: '0.00' };
    });
  }

  // ------------------------------------------------------------------
  // Goods received notes
  // ------------------------------------------------------------------

  async receive(ctx: AuthContext, input: GoodsReceiptInput) {
    const today = localDateString(new Date(), ctx.timezone);
    const date = input.date ?? today;
    if (date > today) throw new BusinessRuleError('FUTURE_DATE', 'Deliveries cannot be recorded for a future date.', HttpStatus.UNPROCESSABLE_ENTITY, { fieldErrors: { date: 'Choose today or an earlier date.' } });
    // Today: the actual time. Earlier days: midday local time, so reports put it on the right day.
    const receivedAt = date === today ? new Date() : new Date(startOfLocalDay(date, ctx.timezone).getTime() + 12 * 3600_000);
    if (input.paidFromAccountId && !ctx.can('payables.pay')) {
      throw new BusinessRuleError('CANNOT_PAY', 'You can record the delivery, but paying suppliers needs the “Record supplier payments” permission. Save it as not paid yet.', HttpStatus.FORBIDDEN, { fieldErrors: { paidFromAccountId: 'Choose “Not paid yet”.' } });
    }

    return this.prisma.tx(async (tx) => {
      const location = await usableLocation(tx, ctx, input.locationId);
      const [business, supplier, defaultTax] = await Promise.all([
        tx.business.findUniqueOrThrow({ where: { id: ctx.businessId }, select: { vatRegistered: true } }),
        tx.supplier.findFirst({ where: { id: input.supplierId, businessId: ctx.businessId } }),
        tx.taxRate.findFirst({ where: { businessId: ctx.businessId, isDefault: true, isActive: true }, select: { rate: true } }),
      ]);
      if (!supplier || !supplier.isActive) throw new BusinessRuleError('INVALID_SUPPLIER', 'Choose a supplier from the list.', HttpStatus.UNPROCESSABLE_ENTITY, { fieldErrors: { supplierId: 'Choose a supplier.' } });

      const ids = input.items.map((i) => i.productId);
      const products = await tx.product.findMany({
        where: { id: { in: ids }, businessId: ctx.businessId },
        select: { id: true, name: true, status: true, trackInventory: true, baseUnit: { select: { allowsDecimal: true, name: true } }, taxRate: { select: { rate: true, isActive: true } } },
      });
      const byId = new Map(products.map((p) => [p.id, p]));
      input.items.forEach((it, i) => {
        const p = byId.get(it.productId);
        const fail = (msg: string, field = 'productId') => new BusinessRuleError('INVALID_PRODUCT', msg, HttpStatus.UNPROCESSABLE_ENTITY, { fieldErrors: { [`items.${i}.${field}`]: msg } });
        if (!p) throw fail('Choose a product from the list.');
        if (!p.trackInventory) throw fail(`${p.name} does not track stock.`);
        if (p.status === 'ARCHIVED') throw fail(`${p.name} is archived.`);
        if (!p.baseUnit.allowsDecimal && !dec(it.quantity).isInteger()) throw fail(`${p.name} is counted in whole ${p.baseUnit.name.toLowerCase()}s.`, 'quantity');
      });

      // Line amounts. Costs are excluding VAT; VAT is added only when a VAT-registered business was charged it.
      const claimVat = business.vatRegistered && input.vatCharged;
      const lines = input.items.map((it) => {
        const p = byId.get(it.productId)!;
        const net = money(dec(it.quantity).times(it.unitCost));
        const rate = claimVat ? dec(p.taxRate?.isActive ? p.taxRate.rate : defaultTax?.rate ?? 0) : ZERO;
        const vat = money(net.times(rate).dividedBy(100));
        return { it, p, net, vat };
      });
      const net = lines.reduce((s, l) => s.plus(l.net), ZERO);
      const vat = lines.reduce((s, l) => s.plus(l.vat), ZERO);
      const total = net.plus(vat);

      // Payment account, checked before anything is written.
      let payAccount: { id: string; name: string; type: MoneyAccountType; accountId: string; branchId: string | null } | null = null;
      if (input.paidFromAccountId) {
        payAccount = await tx.moneyAccount.findFirst({ where: { id: input.paidFromAccountId, businessId: ctx.businessId, isActive: true }, select: { id: true, name: true, type: true, accountId: true, branchId: true } });
        if (!payAccount) throw new BusinessRuleError('INVALID_ACCOUNT', 'Choose the account the supplier was paid from.', HttpStatus.UNPROCESSABLE_ENTITY, { fieldErrors: { paidFromAccountId: 'Choose an account.' } });
        if (payAccount.branchId) ctx.assertBranch(payAccount.branchId);
        if (total.lte(0)) throw new BusinessRuleError('NOTHING_TO_PAY', 'This delivery has no cost, so there is nothing to pay.', HttpStatus.UNPROCESSABLE_ENTITY, { fieldErrors: { paidFromAccountId: 'Choose “Not paid yet”.' } });
        // Cash taken from a till on a day that has been counted would make that count wrong.
        if (payAccount.type === 'TILL' && payAccount.branchId) {
          const counted = await tx.cashCount.findUnique({ where: { branchId_date: { branchId: payAccount.branchId, date: dateOnly(date) } }, select: { id: true } });
          if (counted) throw new BusinessRuleError('CASH_COUNTED', `The cash for ${date} has already been counted, so it cannot pay this supplier. Pay from another account or choose “Not paid yet”.`, HttpStatus.CONFLICT, { fieldErrors: { paidFromAccountId: 'That day’s till cash is already counted.' } });
        }
      }

      const number = await this.sequences.next(tx, ctx.businessId, 'GOODS_RECEIPT');
      const doc = await tx.goodsReceipt.create({
        data: {
          businessId: ctx.businessId, branchId: location.branchId, locationId: location.id, supplierId: supplier.id, number, status: 'POSTED',
          supplierDeliveryRef: input.supplierRef ?? null, receivedAt, receivedById: ctx.userId, notes: input.notes ?? null, total,
          items: {
            create: lines.map(({ it, net: lineNet }) => ({
              productId: it.productId, quantityReceived: it.quantity, conversionFactor: 1, baseQuantity: it.quantity,
              unitCost: it.unitCost, lineTotal: lineNet, batchNumber: it.batchNumber ?? null, expiryDate: it.expiryDate ? dateOnly(it.expiryDate) : null,
            })),
          },
        },
      });

      // Stock in, at cost excluding VAT.
      let stockValue = ZERO;
      for (const { it } of lines) {
        const r = await this.ledger.receive(tx, {
          businessId: ctx.businessId, branchId: location.branchId, locationId: location.id, productId: it.productId,
          type: 'PURCHASE_RECEIPT', referenceType: 'GoodsReceipt', referenceId: doc.id, occurredAt: receivedAt, createdById: ctx.userId,
          quantity: it.quantity, unitCost: it.unitCost, batchNumber: it.batchNumber, expiryDate: it.expiryDate ? dateOnly(it.expiryDate) : null,
          note: `Received from ${supplier.name}`,
        });
        stockValue = stockValue.plus(r.totalCost);
        if (dec(it.unitCost).gt(0)) await tx.product.update({ where: { id: it.productId }, data: { costPrice: unitCost(it.unitCost) } });
      }

      // The supplier is owed the total. Rounding between the ledger's stock value and
      // the document's net is absorbed so the journal always balances with the document.
      const journal = await this.posting.post(tx, {
        businessId: ctx.businessId, branchId: location.branchId, date, source: 'GOODS_RECEIPT', sourceId: doc.id, sourceNumber: number,
        description: `Stock received from ${supplier.name} (${number})`, createdById: ctx.userId, approvedById: ctx.userId,
        lines: [
          { account: { systemKey: 'inventory' }, debit: net, description: `Stock from ${supplier.name}` },
          ...(vat.gt(0) ? [{ account: { systemKey: 'vat_input' }, debit: vat, description: 'VAT charged by supplier' }] : []),
          { account: { systemKey: 'accounts_payable' }, credit: total, description: `Owed to ${supplier.name}` },
        ],
      });
      if (journal) await tx.goodsReceipt.update({ where: { id: doc.id }, data: { journalEntryId: journal.id } });

      let payment: { number: string } | null = null;
      if (payAccount) {
        const payNumber = await this.sequences.next(tx, ctx.businessId, 'SUPPLIER_PAYMENT');
        const pay = await tx.supplierPayment.create({
          data: {
            businessId: ctx.businessId, branchId: location.branchId, supplierId: supplier.id, goodsReceiptId: doc.id, number: payNumber,
            method: METHOD_BY_ACCOUNT[payAccount.type], amount: total, reference: input.paymentRef ?? null, moneyAccountId: payAccount.id,
            paidAt: dateOnly(date), status: 'POSTED', notes: `Paid on delivery ${number}`, createdById: ctx.userId, approvedById: ctx.userId,
          },
        });
        const payJournal = await this.posting.post(tx, {
          businessId: ctx.businessId, branchId: location.branchId, date, source: 'SUPPLIER_PAYMENT', sourceId: pay.id, sourceNumber: payNumber,
          description: `Paid ${supplier.name} for ${number} from ${payAccount.name}`, createdById: ctx.userId, approvedById: ctx.userId,
          lines: [
            { account: { systemKey: 'accounts_payable' }, debit: total, description: `Paid ${supplier.name}` },
            { account: { id: payAccount.accountId }, credit: total, description: `Paid ${supplier.name}${input.paymentRef ? ` (${input.paymentRef})` : ''}` },
          ],
        });
        if (payJournal) await tx.supplierPayment.update({ where: { id: pay.id }, data: { journalEntryId: payJournal.id } });
        payment = { number: payNumber };
      }

      await this.audit.log(ctx, {
        action: 'purchasing.goods_received', entityType: 'GoodsReceipt', entityId: doc.id, branchId: location.branchId,
        summary: `Received ${number} from ${supplier.name} at ${location.name}: ${lines.length} product(s), total ${toMoneyString(total)}${payment ? `, paid from ${payAccount!.name} (${payment.number})` : ', not paid yet'}`,
        after: { number, supplier: supplier.name, items: input.items, net: toMoneyString(net), vat: toMoneyString(vat), stockValue: toMoneyString(stockValue), payment: payment?.number ?? null },
      }, tx);
      return this.get(ctx, doc.id, tx);
    }, { timeout: DOCUMENT_TX_TIMEOUT });
  }

  async list(ctx: AuthContext, q: ListQuery & { branchId?: string; supplierId?: string; from?: string; to?: string }) {
    const branches = ctx.branchScope(q.branchId);
    const where: Prisma.GoodsReceiptWhereInput = {
      businessId: ctx.businessId,
      ...(branches ? { branchId: { in: branches } } : {}),
      ...(q.supplierId ? { supplierId: q.supplierId } : {}),
      ...(q.from || q.to ? { receivedAt: localRange(q.from ?? '2000-01-01', q.to ?? localDateString(new Date(), ctx.timezone), ctx.timezone) } : {}),
      ...(q.search ? { OR: [{ number: { contains: q.search, mode: 'insensitive' } }, { supplierDeliveryRef: { contains: q.search, mode: 'insensitive' } }, { supplier: { name: { contains: q.search, mode: 'insensitive' } } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.goodsReceipt.findMany({
        where, orderBy: [{ receivedAt: 'desc' }, { createdAt: 'desc' }], ...paginate(q),
        include: { supplier: { select: { id: true, name: true } }, location: { select: { id: true, name: true, branch: { select: { id: true, name: true } } } }, _count: { select: { items: true } }, payments: { where: { status: 'POSTED' }, select: { amount: true } } },
      }),
      this.prisma.goodsReceipt.count({ where }),
    ]);
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.receivedById))] } }, select: { id: true, fullName: true } });
    return toPage(rows.map((r) => ({
      id: r.id, number: r.number, receivedAt: r.receivedAt, supplier: r.supplier, location: r.location, supplierRef: r.supplierDeliveryRef,
      itemCount: r._count.items, total: toMoneyString(r.total), paid: r.payments.some((p) => dec(p.amount).gte(r.total)),
      receivedBy: users.find((u) => u.id === r.receivedById)?.fullName ?? null,
    })), total, q);
  }

  async get(ctx: AuthContext, id: string, db: PrismaService | Tx = this.prisma) {
    const r = await db.goodsReceipt.findFirst({ where: { id, businessId: ctx.businessId }, include: { ...RECEIPT_INCLUDE, payments: { where: { status: 'POSTED' }, orderBy: { createdAt: 'asc' } } } });
    if (!r) throw new NotFound('Delivery');
    ctx.assertBranch(r.branchId);
    const payment = r.payments[0] ?? null;
    const journalIds = [r.journalEntryId, ...r.payments.map((p) => p.journalEntryId)].filter((v): v is string => !!v);
    const [journals, receiver, balances] = await Promise.all([
      db.journalEntry.findMany({ where: { businessId: ctx.businessId, id: { in: journalIds } }, orderBy: { createdAt: 'asc' }, select: { id: true, number: true, source: true, date: true, description: true } }),
      db.user.findUnique({ where: { id: r.receivedById }, select: { fullName: true } }),
      this.balances([r.supplierId], db),
    ]);
    const account = payment ? await db.moneyAccount.findUnique({ where: { id: payment.moneyAccountId }, select: { id: true, name: true, type: true } }) : null;
    const net = r.items.reduce((s, it) => s.plus(it.lineTotal), ZERO);
    return {
      id: r.id, number: r.number, status: r.status, receivedAt: r.receivedAt, date: localDateString(r.receivedAt, ctx.timezone),
      supplier: r.supplier, location: r.location, supplierRef: r.supplierDeliveryRef, notes: r.notes,
      receivedBy: receiver?.fullName ?? null,
      items: r.items.map((it) => ({
        id: it.id, product: it.product, quantity: qty(it.baseQuantity).toString(), unitCost: unitCost(it.unitCost).toString(),
        lineTotal: toMoneyString(it.lineTotal), batchNumber: it.batchNumber, expiryDate: it.expiryDate ? it.expiryDate.toISOString().slice(0, 10) : null,
      })),
      net: toMoneyString(net), vat: toMoneyString(dec(r.total).minus(net)), total: toMoneyString(r.total),
      payment: payment && { number: payment.number, amount: toMoneyString(payment.amount), method: payment.method, reference: payment.reference, account, paidAt: payment.paidAt.toISOString().slice(0, 10) },
      supplierBalance: toMoneyString(balances.get(r.supplierId) ?? ZERO),
      journals: journals.map((j) => ({ ...j, date: j.date.toISOString().slice(0, 10) })),
    };
  }
}
