import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { applyTender, channelPrice, discountPercent, priceLine, sumLines, PAYMENT_METHOD_LABELS, type saleSchema } from '@bunora/shared';
import { Prisma, type PaymentMethod } from '../../generated/prisma/client';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../common/audit.service';
import { SequenceService } from '../../common/sequence.service';
import { PostingService, type PostingLine } from '../../common/accounting/posting.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { BusinessRuleError, Forbidden, NotFound } from '../../common/http/errors';
import { orderBy, paginate, toPage, type ListQuery } from '../../common/http/pagination';
import { addDays, dateOnly, localDateString, localRange, startOfLocalDay } from '../../common/util/dates';
import { dec, money, sum, toMoneyString, ZERO } from '../../common/util/money';
import { StockLedgerService } from '../inventory/stock-ledger.service';
import { usableLocation } from '../inventory/scope';

type SaleInput = z.output<typeof saleSchema>;

export interface SalesListQuery extends ListQuery {
  status?: 'COMPLETED' | 'VOIDED';
  paymentStatus?: 'UNPAID' | 'PARTIAL' | 'PAID' | 'PARTIALLY_REFUNDED' | 'REFUNDED';
  channel?: 'RETAIL' | 'WHOLESALE' | 'DISTRIBUTOR';
  branchId?: string;
  cashierId?: string;
  customerId?: string;
  /** Only completed sales with a balance still owed. */
  outstanding?: boolean;
  from?: string;
  to?: string;
}

/** A sale is one transaction; a long cart can hold hundreds of lines. */
const SALE_TX_TIMEOUT = 60_000;

const invalid = (field: string, message: string, code = 'INVALID_SALE') =>
  new BusinessRuleError(code, message, HttpStatus.UNPROCESSABLE_ENTITY, { fieldErrors: { [field]: message } });

/**
 * Sales at the point of sale. Recording a sale is one database transaction:
 * the sale and its lines, stock issued at cost, the payments the cashier
 * recorded by hand, and one balanced journal. A sale is never edited after
 * it is recorded; mistakes are voided (a full reversal) or returned.
 *
 * No payment is taken electronically: M-Pesa codes, card slips and bank
 * references are typed in by staff from what they see.
 */
@Injectable()
export class SalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequenceService,
    private readonly posting: PostingService,
    private readonly ledger: StockLedgerService,
  ) {}

  // ------------------------------------------------------------------
  // Record a sale
  // ------------------------------------------------------------------

  async create(ctx: AuthContext, input: SaleInput) {
    const prior = await this.prisma.sale.findUnique({ where: { businessId_idempotencyKey: { businessId: ctx.businessId, idempotencyKey: input.idempotencyKey } }, select: { id: true } });
    if (prior) return this.get(ctx, prior.id);
    try {
      const id = await this.prisma.tx((tx) => this.record(tx, ctx, input), { timeout: SALE_TX_TIMEOUT });
      return this.get(ctx, id);
    } catch (e) {
      // Two submissions of the same sale raced: return the one that won.
      // (The driver adapter does not always name the constraint, so look the key up rather than parse the error.)
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const won = await this.prisma.sale.findUnique({ where: { businessId_idempotencyKey: { businessId: ctx.businessId, idempotencyKey: input.idempotencyKey } }, select: { id: true } });
        if (won) return this.get(ctx, won.id);
      }
      throw e;
    }
  }

  private async record(tx: Tx, ctx: AuthContext, input: SaleInput): Promise<string> {
    const location = await usableLocation(tx, ctx, input.locationId);
    const branchId = location.branchId;
    const [business, settings] = await Promise.all([
      tx.business.findUniqueOrThrow({ where: { id: ctx.businessId }, select: { vatRegistered: true, timezone: true } }),
      tx.businessSettings.findUniqueOrThrow({ where: { businessId: ctx.businessId } }),
    ]);
    const today = localDateString(new Date(), business.timezone);

    // Sales are often entered after the shift: record them on the day they happened.
    const saleDay = input.date ?? today;
    if (saleDay > today) throw invalid('date', 'Sales cannot be recorded for a future date.', 'FUTURE_DATE');
    // Today: the actual time. Earlier days: midday local time, so reports put the sale on the right day.
    const saleDate = saleDay === today ? new Date() : new Date(startOfLocalDay(saleDay, business.timezone).getTime() + 12 * 3600_000);
    if (input.payments.some((p) => p.method === 'CASH') && (await this.cashCounted(tx, branchId, saleDay))) {
      throw invalid('date', `The cash for ${saleDay} at this branch has already been counted. Record the sale's cash on another day, or ask a manager.`, 'CASH_COUNTED');
    }
    // Cash goes to the branch till until the day's cash count moves it to the safe.
    const till = await tx.moneyAccount.findFirst({ where: { businessId: ctx.businessId, branchId, type: 'TILL', isActive: true }, orderBy: { createdAt: 'asc' } });

    if (input.channel !== 'RETAIL' && !ctx.can('sales.wholesale')) throw new Forbidden('Selling at wholesale or distributor prices needs the “Wholesale pricing” permission.');

    // Customer
    const customer = input.customerId ? await tx.customer.findFirst({ where: { id: input.customerId, businessId: ctx.businessId } }) : null;
    if (input.customerId && !customer) throw invalid('customerId', 'Choose a customer from the list.');
    if (customer && !customer.isActive) throw invalid('customerId', `${customer.name} is inactive.`);

    // Products and prices
    const ids = [...new Set(input.items.map((i) => i.productId))];
    const products = new Map(
      (await tx.product.findMany({
        where: { id: { in: ids }, businessId: ctx.businessId },
        include: { baseUnit: true, taxRate: true, units: { include: { unit: true } } },
      })).map((p) => [p.id, p]),
    );
    const defaultTax = await tx.taxRate.findFirst({ where: { businessId: ctx.businessId, isDefault: true, isActive: true } });
    const maxDiscount = dec(settings.maxDiscountPercent).toNumber();

    const lines = input.items.map((it, i) => {
      const p = products.get(it.productId);
      if (!p) throw invalid(`items.${i}.productId`, 'Choose a product from the list.');
      if (p.status !== 'ACTIVE') throw invalid(`items.${i}.productId`, `${p.name} is not for sale (${p.status.toLowerCase()}).`);
      const pu = it.productUnitId ? p.units.find((u) => u.id === it.productUnitId && u.isActive) : null;
      if (it.productUnitId && !pu) throw invalid(`items.${i}.productUnitId`, `Choose a unit of ${p.name} from the list.`);
      const factor = pu ? dec(pu.conversionFactor) : dec(1);
      const quantity = dec(it.quantity);
      const unitAllowsDecimal = pu ? pu.unit.allowsDecimal && p.baseUnit.allowsDecimal : p.baseUnit.allowsDecimal;
      if (!unitAllowsDecimal && !quantity.isInteger()) throw invalid(`items.${i}.quantity`, `${p.name} is sold in whole ${(pu?.unit.name ?? p.baseUnit.name).toLowerCase()}s.`, 'WHOLE_UNITS');

      const listPrice = channelPrice(
        { retailPrice: p.retailPrice.toString(), wholesalePrice: p.wholesalePrice?.toString(), distributorPrice: p.distributorPrice?.toString() },
        pu ? { conversionFactor: pu.conversionFactor.toString(), retailPrice: pu.retailPrice?.toString(), wholesalePrice: pu.wholesalePrice?.toString(), distributorPrice: pu.distributorPrice?.toString() } : null,
        input.channel,
      );
      let unitPrice = listPrice;
      const overridden = it.unitPrice !== undefined && !dec(it.unitPrice).equals(listPrice);
      if (overridden) {
        if (!ctx.can('sales.price.override')) throw new Forbidden(`Changing the price of ${p.name} needs the “Override prices” permission.`);
        unitPrice = money(it.unitPrice!).toFixed(2);
      }
      if (p.minimumPrice && dec(unitPrice).lt(dec(p.minimumPrice).times(factor))) {
        throw invalid(`items.${i}.unitPrice`, `${p.name} cannot be sold below ${money(dec(p.minimumPrice).times(factor)).toFixed(2)} per ${pu?.unit.abbreviation ?? p.baseUnit.abbreviation}.`, 'BELOW_MINIMUM_PRICE');
      }

      const taxRate = business.vatRegistered ? dec(p.taxRate?.isActive ? p.taxRate.rate : defaultTax?.rate ?? 0) : ZERO;
      const amounts = priceLine({ quantity: quantity.toString(), unitPrice, discount: it.discount, taxRate: taxRate.toString(), pricesIncludeTax: settings.pricesIncludeTax });
      if (dec(amounts.discount).gt(0)) {
        if (!ctx.can('sales.discount')) throw new Forbidden('Giving a discount needs the “Give discounts” permission.');
        const pct = discountPercent(amounts.gross, amounts.discount);
        if (pct > maxDiscount + 1e-9 && !ctx.can('sales.discount.override')) {
          throw invalid(`items.${i}.discount`, `The discount on ${p.name} is ${pct.toFixed(1)}%. Discounts above ${maxDiscount}% need a supervisor with “Approve large discounts”.`, 'DISCOUNT_TOO_LARGE');
        }
      }
      return {
        p, pu, factor, quantity, listPrice, unitPrice, overridden, amounts, taxRate,
        reason: overridden ? it.priceOverrideReason ?? null : null,
        baseQuantity: quantity.times(factor).toDecimalPlaces(4),
        unitLabel: pu?.unit.abbreviation ?? p.baseUnit.abbreviation,
      };
    });
    const totals = sumLines(lines.map((l) => l.amounts));
    const total = dec(totals.total);

    // Payments: non-cash first, cash covers the rest and its surplus is change.
    const tender = applyTender(totals.total, input.payments);
    if (tender.overpaid) throw invalid('payments', 'An M-Pesa, card or bank payment is more than what is left to pay. Only cash can give change.', 'OVERPAID');
    const due = dec(tender.due);

    const paymentAccounts = await Promise.all(input.payments.map((pay, i) => this.paymentAccount(tx, ctx, branchId, till, pay, i)));

    // Anything not paid now is on credit.
    let dueDate: Date | null = null;
    if (due.gt(0)) {
      if (!ctx.can('sales.credit')) throw invalid('payments', `${due.toFixed(2)} is still to pay. Selling on credit needs the “Credit sales” permission.`, 'UNPAID_BALANCE');
      if (!settings.allowCreditSales) throw invalid('payments', `${due.toFixed(2)} is still to pay. This business does not allow credit sales.`, 'UNPAID_BALANCE');
      if (!customer || customer.type === 'WALK_IN') throw invalid('customerId', 'Choose a registered customer to sell on credit.', 'CUSTOMER_REQUIRED');
      if (customer.onCreditHold) throw invalid('customerId', `${customer.name} is on credit hold.`, 'CREDIT_HOLD');
      const owed = await tx.sale.aggregate({ where: { businessId: ctx.businessId, customerId: customer.id, status: 'COMPLETED' }, _sum: { amountDue: true } });
      const outstanding = dec(owed._sum.amountDue);
      const limit = dec(customer.creditLimit);
      if (limit.lte(0)) throw invalid('customerId', `${customer.name} has no credit limit. Set one before selling on credit.`, 'NO_CREDIT_LIMIT');
      if (outstanding.plus(due).gt(limit)) {
        throw invalid('customerId', `${customer.name} would owe ${outstanding.plus(due).toFixed(2)}, above their credit limit of ${limit.toFixed(2)} (already owes ${outstanding.toFixed(2)}).`, 'CREDIT_LIMIT_EXCEEDED');
      }
      dueDate = dateOnly(addDays(saleDay, customer.paymentTermsDays));
    }

    // Stock leaves the shelf at cost.
    const saleId = randomUUID();
    const number = await this.sequences.next(tx, ctx.businessId, 'SALE');
    const costs: { unitCost: Prisma.Decimal; costTotal: Prisma.Decimal }[] = [];
    for (const l of lines) {
      if (!l.p.trackInventory) {
        costs.push({ unitCost: ZERO, costTotal: ZERO });
        continue;
      }
      const r = await this.ledger.issue(tx, {
        businessId: ctx.businessId, branchId, locationId: location.id, productId: l.p.id, type: 'SALE',
        referenceType: 'Sale', referenceId: saleId, createdById: ctx.userId, quantity: l.baseQuantity, productName: l.p.name, note: number, occurredAt: saleDate,
      });
      costs.push({ unitCost: r.unitCost, costTotal: r.totalCost });
    }
    const costTotal = sum(costs.map((c) => c.costTotal));
    const paid = dec(tender.paid);

    await tx.sale.create({
      data: {
        id: saleId, businessId: ctx.businessId, branchId, locationId: location.id, number, kind: 'POS', channel: input.channel,
        status: 'COMPLETED', paymentStatus: due.isZero() ? 'PAID' : paid.gt(0) ? 'PARTIAL' : 'UNPAID', isCreditSale: due.gt(0),
        customerId: customer?.id ?? null, cashierId: ctx.userId, shiftId: null, saleDate, pricesIncludeTax: settings.pricesIncludeTax,
        subtotal: totals.subtotal, discountTotal: totals.discount, taxTotal: totals.tax, total, amountPaid: paid, amountDue: due,
        costTotal: money(costTotal), dueDate, notes: input.notes ?? null, idempotencyKey: input.idempotencyKey,
        items: {
          create: lines.map((l, i) => ({
            productId: l.p.id, productUnitId: l.pu?.id ?? null, description: l.p.name, unitLabel: l.unitLabel,
            quantity: l.quantity, conversionFactor: l.factor, baseQuantity: l.baseQuantity, listPrice: l.listPrice, unitPrice: l.unitPrice,
            discountAmount: l.amounts.discount, taxRateId: l.taxRate.gt(0) ? (l.p.taxRate?.isActive ? l.p.taxRate.id : defaultTax?.id ?? null) : null,
            taxRate: l.taxRate, taxAmount: l.amounts.tax, netAmount: l.amounts.net, lineTotal: l.amounts.total,
            unitCost: costs[i].unitCost, costTotal: money(costs[i].costTotal),
            priceOverrideReason: l.reason, overriddenById: l.overridden ? ctx.userId : null,
          })),
        },
      },
    });

    // Payments, each allocated to this sale.
    const journalLines: PostingLine[] = [];
    for (const [i, pay] of input.payments.entries()) {
      const applied = dec(tender.applied[i]);
      if (applied.isZero()) continue;
      const tendered = money(pay.amount);
      const pmtNumber = await this.sequences.next(tx, ctx.businessId, 'CUSTOMER_PAYMENT');
      await tx.customerPayment.create({
        data: {
          businessId: ctx.businessId, branchId, number: pmtNumber, customerId: customer?.id ?? null, method: pay.method as PaymentMethod,
          amount: applied, reference: pay.reference ?? null, moneyAccountId: paymentAccounts[i].moneyAccountId, shiftId: null, receivedAt: saleDate,
          receivedById: ctx.userId, notes: pay.method === 'CASH' ? `Tendered ${tendered.toFixed(2)}, change ${tendered.minus(applied).toFixed(2)}` : null,
          allocations: { create: { saleId, amount: applied } },
        },
      });
      journalLines.push({ account: paymentAccounts[i].account, debit: applied, description: `${PAYMENT_METHOD_LABELS[pay.method]}${pay.reference ? ` ${pay.reference}` : ''}`, customerId: customer?.id ?? null });
    }
    if (due.gt(0)) journalLines.push({ account: { systemKey: 'accounts_receivable' }, debit: due, description: `Credit sale, due ${addDays(saleDay, customer!.paymentTermsDays)}`, customerId: customer!.id });
    journalLines.push(
      { account: { systemKey: 'sales_revenue' }, credit: totals.net, description: 'Sales' },
      { account: { systemKey: 'vat_output' }, credit: totals.tax, description: 'Output VAT' },
      { account: { systemKey: 'cogs' }, debit: costTotal, description: 'Cost of goods sold' },
      { account: { systemKey: 'inventory' }, credit: costTotal, description: 'Stock sold' },
    );
    const journal = await this.posting.post(tx, {
      businessId: ctx.businessId, branchId, date: saleDay, source: 'SALE', sourceId: saleId, sourceNumber: number,
      description: `Sale ${number}${customer && customer.type !== 'WALK_IN' ? ` to ${customer.name}` : ''}`, createdById: ctx.userId, approvedById: ctx.userId,
      lines: journalLines,
    });
    if (journal) await tx.sale.update({ where: { id: saleId }, data: { journalEntryId: journal.id } });

    const flags = [lines.some((l) => l.overridden) && 'price override', dec(totals.discount).gt(0) && `discount ${totals.discount}`, due.gt(0) && `on credit ${due.toFixed(2)}`].filter(Boolean);
    await this.audit.log(ctx, {
      action: 'sale.completed', entityType: 'Sale', entityId: saleId, branchId,
      summary: `Sale ${number} of ${total.toFixed(2)} at ${location.name} (${lines.length} line${lines.length === 1 ? '' : 's'}${flags.length ? `; ${flags.join(', ')}` : ''})`,
      after: { number, total: total.toFixed(2), paid: paid.toFixed(2), due: due.toFixed(2), change: tender.change, channel: input.channel, customerId: customer?.id },
    }, tx);
    return saleId;
  }

  /** Whether the branch's cash for a day has been counted (then its cash sales are closed). */
  private async cashCounted(db: PrismaService | Tx, branchId: string, ymd: string) {
    return !!(await db.cashCount.findUnique({ where: { branchId_date: { branchId, date: dateOnly(ymd) } }, select: { id: true } }));
  }

  /** Where a payment lands in the books. Cash goes to the branch till. */
  private async paymentAccount(tx: Tx, ctx: AuthContext, branchId: string, till: { id: string; accountId: string } | null, pay: SaleInput['payments'][number], i: number): Promise<{ moneyAccountId: string | null; account: PostingLine['account'] }> {
    if (pay.method === 'CASH') {
      if (!till) throw invalid(`payments.${i}.method`, 'There is no till (cash) account set up for this branch.', 'NO_MONEY_ACCOUNT');
      return { moneyAccountId: till.id, account: { id: till.accountId } };
    }
    if (pay.method === 'CARD') return { moneyAccountId: null, account: { systemKey: 'card_clearing' } };
    const type = pay.method === 'MPESA' ? 'MOBILE_MONEY' : 'BANK';
    const where: Prisma.MoneyAccountWhereInput = { businessId: ctx.businessId, type, isActive: true, OR: [{ branchId }, { branchId: null }] };
    const acc = pay.moneyAccountId
      ? await tx.moneyAccount.findFirst({ where: { ...where, id: pay.moneyAccountId } })
      : await tx.moneyAccount.findFirst({ where, orderBy: [{ branchId: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }] });
    if (!acc) throw invalid(`payments.${i}.moneyAccountId`, pay.method === 'MPESA' ? 'There is no M-Pesa account set up for this branch.' : 'There is no bank account set up for this branch.', 'NO_MONEY_ACCOUNT');
    return { moneyAccountId: acc.id, account: { id: acc.accountId } };
  }

  // ------------------------------------------------------------------
  // Read
  // ------------------------------------------------------------------

  private visibleWhere(ctx: AuthContext, branchId?: string): Prisma.SaleWhereInput {
    const branches = ctx.branchScope(branchId);
    return {
      businessId: ctx.businessId,
      ...(branches ? { branchId: { in: branches } } : {}),
      ...(ctx.can('sales.view.all') ? {} : { cashierId: ctx.userId }),
    };
  }

  async list(ctx: AuthContext, q: SalesListQuery) {
    const where: Prisma.SaleWhereInput = {
      ...this.visibleWhere(ctx, q.branchId),
      ...(q.status ? { status: q.status } : {}),
      ...(q.paymentStatus ? { paymentStatus: q.paymentStatus } : {}),
      ...(q.channel ? { channel: q.channel } : {}),
      ...(q.customerId ? { customerId: q.customerId } : {}),
      ...(q.outstanding ? { status: 'COMPLETED', amountDue: { gt: 0 } } : {}),
      ...(q.cashierId && ctx.can('sales.view.all') ? { cashierId: q.cashierId } : {}),
      ...(q.from || q.to ? { saleDate: localRange(q.from ?? '2000-01-01', q.to ?? '2999-12-31', ctx.timezone) } : {}),
      ...(q.search
        ? { OR: [{ number: { contains: q.search, mode: 'insensitive' } }, { customer: { name: { contains: q.search, mode: 'insensitive' } } }, { customer: { phone: { contains: q.search } } }] }
        : {}),
    };
    const [rows, total, agg] = await Promise.all([
      this.prisma.sale.findMany({
        where, ...paginate(q), orderBy: orderBy(q, ['saleDate', 'total', 'number'] as const, 'saleDate'),
        include: { branch: { select: { id: true, name: true } }, customer: { select: { id: true, name: true, type: true } }, _count: { select: { items: true } } },
      }),
      this.prisma.sale.count({ where }),
      this.prisma.sale.aggregate({ where: { ...where, status: 'COMPLETED' }, _sum: { total: true, amountDue: true, taxTotal: true }, _count: true }),
    ]);
    const cashiers = await this.users(rows.map((r) => r.cashierId));
    const items = rows.map((r) => ({
      id: r.id, number: r.number, saleDate: r.saleDate, status: r.status, paymentStatus: r.paymentStatus, channel: r.channel, isCreditSale: r.isCreditSale,
      branch: r.branch, customer: r.customer, cashier: cashiers.get(r.cashierId) ?? null, itemCount: r._count.items,
      total: toMoneyString(r.total), amountPaid: toMoneyString(r.amountPaid), amountDue: toMoneyString(r.amountDue),
    }));
    return {
      ...toPage(items, total, q),
      summary: { count: agg._count, total: toMoneyString(agg._sum.total), outstanding: toMoneyString(agg._sum.amountDue), tax: toMoneyString(agg._sum.taxTotal) },
    };
  }

  private async users(ids: (string | null | undefined)[]) {
    const unique = [...new Set(ids.filter((x): x is string => !!x))];
    const rows = unique.length ? await this.prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, fullName: true } }) : [];
    return new Map(rows.map((u) => [u.id, u]));
  }

  async get(ctx: AuthContext, id: string) {
    const s = await this.prisma.sale.findFirst({
      where: { id, ...this.visibleWhere(ctx) },
      include: {
        branch: { select: { id: true, name: true, address: true, phone: true } },
        location: { select: { id: true, name: true } },
        customer: { select: { id: true, code: true, name: true, type: true, phone: true, kraPin: true } },
        items: true,
        allocations: { include: { payment: true } },
        business: { select: { name: true, legalName: true, kraPin: true, vatRegistered: true, address: true, city: true, phone: true, email: true, currency: true, settings: { select: { receiptFooter: true } } } },
      },
    });
    if (!s) throw new NotFound('Sale');
    const people = await this.users([s.cashierId, s.voidedById]);
    const journals = await this.prisma.journalEntry.findMany({
      where: { businessId: ctx.businessId, sourceId: s.id, source: { in: ['SALE', 'SALE_VOID'] } },
      select: { id: true, number: true, source: true, date: true, totalDebit: true },
      orderBy: { createdAt: 'asc' },
    });
    const canCost = ctx.can('products.costs.view');
    const hasCash = s.allocations.some((a) => a.payment.method === 'CASH');
    const cashCounted = hasCash && (await this.cashCounted(this.prisma, s.branchId, localDateString(s.saleDate, ctx.timezone)));
    const accounts = await this.prisma.moneyAccount.findMany({ where: { id: { in: s.allocations.map((a) => a.payment.moneyAccountId).filter((x): x is string => !!x) } }, select: { id: true, name: true } });
    const { business, ...sale } = s;
    return {
      id: sale.id, number: sale.number, saleDate: sale.saleDate, status: sale.status, paymentStatus: sale.paymentStatus, channel: sale.channel, kind: sale.kind,
      isCreditSale: sale.isCreditSale, dueDate: sale.dueDate, notes: sale.notes, pricesIncludeTax: sale.pricesIncludeTax,
      branch: sale.branch, location: sale.location, customer: sale.customer,
      cashier: people.get(sale.cashierId) ?? null,
      subtotal: toMoneyString(sale.subtotal), discountTotal: toMoneyString(sale.discountTotal), taxTotal: toMoneyString(sale.taxTotal), total: toMoneyString(sale.total),
      netTotal: toMoneyString(dec(sale.total).minus(sale.taxTotal)),
      amountPaid: toMoneyString(sale.amountPaid), amountDue: toMoneyString(sale.amountDue), amountRefunded: toMoneyString(sale.amountRefunded),
      costTotal: canCost ? toMoneyString(sale.costTotal) : null,
      voidedAt: sale.voidedAt, voidReason: sale.voidReason, voidedBy: sale.voidedById ? people.get(sale.voidedById) ?? null : null,
      items: sale.items.map((it) => ({
        id: it.id, productId: it.productId, description: it.description, unitLabel: it.unitLabel,
        quantity: it.quantity.toString(), listPrice: toMoneyString(it.listPrice), unitPrice: toMoneyString(it.unitPrice),
        discount: toMoneyString(it.discountAmount), taxRate: it.taxRate.toString(), tax: toMoneyString(it.taxAmount),
        net: toMoneyString(it.netAmount), total: toMoneyString(it.lineTotal), priceOverrideReason: it.priceOverrideReason,
        returnedBaseQuantity: it.returnedBaseQuantity.toString(),
        costTotal: canCost ? toMoneyString(it.costTotal) : null,
      })),
      payments: sale.allocations.map((a) => ({
        id: a.payment.id, number: a.payment.number, method: a.payment.method, amount: toMoneyString(a.amount), reference: a.payment.reference,
        notes: a.payment.notes, receivedAt: a.payment.receivedAt, account: accounts.find((x) => x.id === a.payment.moneyAccountId) ?? null,
      })),
      journals: journals.map((j) => ({ id: j.id, number: j.number, source: j.source, date: j.date, amount: toMoneyString(j.totalDebit) })),
      business: {
        name: business.name, legalName: business.legalName, kraPin: business.kraPin, vatRegistered: business.vatRegistered,
        address: business.address, city: business.city, phone: business.phone, email: business.email, currency: business.currency,
        receiptFooter: business.settings?.receiptFooter ?? null,
      },
      cashCounted,
      canVoid: sale.status === 'COMPLETED' && ctx.can('sales.void') && !cashCounted && dec(sale.amountRefunded).isZero() && sale.items.every((i) => dec(i.returnedBaseQuantity).isZero()),
    };
  }

  // ------------------------------------------------------------------
  // Void
  // ------------------------------------------------------------------

  /**
   * Voids a sale entered by mistake: puts the stock back at the cost it left
   * at and reverses the journal (dated today). Once the day's cash has been
   * counted, a cash sale can only be undone with a customer return.
   */
  async void(ctx: AuthContext, id: string, reason: string) {
    await this.prisma.tx(async (tx) => {
      await tx.$executeRaw`SELECT id FROM sales WHERE id = ${id}::uuid AND "businessId" = ${ctx.businessId}::uuid FOR UPDATE`;
      const sale = await tx.sale.findFirst({ where: { id, ...this.visibleWhere(ctx) }, include: { items: true, returns: { select: { id: true } }, allocations: { include: { payment: { select: { method: true } } } } } });
      if (!sale) throw new NotFound('Sale');
      if (sale.status === 'VOIDED') throw new BusinessRuleError('ALREADY_VOIDED', `Sale ${sale.number} is already voided.`, HttpStatus.CONFLICT);
      if (sale.returns.length || dec(sale.amountRefunded).gt(0) || sale.items.some((i) => dec(i.returnedBaseQuantity).gt(0))) {
        throw new BusinessRuleError('HAS_RETURNS', `Sale ${sale.number} has returns recorded against it and cannot be voided.`, HttpStatus.CONFLICT);
      }
      if (sale.allocations.some((a) => a.payment.method === 'CASH') && (await this.cashCounted(tx, sale.branchId, localDateString(sale.saleDate, ctx.timezone)))) {
        throw new BusinessRuleError('CASH_COUNTED', `The cash for the day of sale ${sale.number} has been counted. Record a customer return instead.`, HttpStatus.CONFLICT);
      }
      const today = localDateString(new Date(), ctx.timezone);

      let restored = ZERO;
      for (const it of sale.items) {
        if (dec(it.costTotal).isZero() && dec(it.unitCost).isZero()) {
          const p = await tx.product.findUnique({ where: { id: it.productId }, select: { trackInventory: true } });
          if (!p?.trackInventory) continue;
        }
        const r = await this.ledger.receive(tx, {
          businessId: ctx.businessId, branchId: sale.branchId, locationId: sale.locationId, productId: it.productId, type: 'SALE_RETURN',
          referenceType: 'Sale', referenceId: sale.id, createdById: ctx.userId, quantity: it.baseQuantity, unitCost: it.unitCost, note: `Void of ${sale.number}`,
        });
        restored = restored.plus(r.totalCost);
      }

      // Reverse the original journal line for line, except stock: that comes back at the value the ledger restored.
      const original = sale.journalEntryId ? await tx.journalEntry.findUnique({ where: { id: sale.journalEntryId }, include: { lines: { include: { account: { select: { systemKey: true } } } } } }) : null;
      if (original) {
        const lines: PostingLine[] = original.lines
          .filter((l) => l.account.systemKey !== 'inventory' && l.account.systemKey !== 'cogs')
          .map((l) => ({ account: { id: l.accountId }, debit: l.credit, credit: l.debit, description: `Void: ${l.description ?? ''}`.trim(), branchId: l.branchId, customerId: l.customerId }));
        lines.push(
          { account: { systemKey: 'inventory' }, debit: restored, description: 'Stock returned to shelf' },
          { account: { systemKey: 'cogs' }, credit: restored, description: 'Cost of goods sold reversed' },
        );
        const reversal = await this.posting.post(tx, {
          businessId: ctx.businessId, branchId: sale.branchId, date: today, source: 'SALE_VOID', sourceId: sale.id, sourceNumber: sale.number,
          description: `Void of sale ${sale.number}: ${reason}`, createdById: ctx.userId, approvedById: ctx.userId, lines,
        });
        if (reversal) await tx.journalEntry.update({ where: { id: reversal.id }, data: { reversalOfId: original.id } });
      }

      await tx.sale.update({ where: { id: sale.id }, data: { status: 'VOIDED', amountDue: 0, voidedAt: new Date(), voidedById: ctx.userId, voidReason: reason } });
      await this.audit.log(ctx, {
        action: 'sale.voided', entityType: 'Sale', entityId: sale.id, branchId: sale.branchId,
        summary: `Voided sale ${sale.number} of ${toMoneyString(sale.total)}: ${reason}`,
        before: { status: 'COMPLETED', total: toMoneyString(sale.total) }, after: { status: 'VOIDED', reason },
      }, tx);
    }, { timeout: SALE_TX_TIMEOUT });
    return this.get(ctx, id);
  }
}
