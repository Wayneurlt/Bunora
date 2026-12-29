import { HttpStatus, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import type { cashCountSchema } from '@bunora/shared';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../common/audit.service';
import { PostingService } from '../../common/accounting/posting.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { BusinessRuleError, NotFound } from '../../common/http/errors';
import { paginate, toPage, type ListQuery } from '../../common/http/pagination';
import { dateOnly, localDateString, localRange } from '../../common/util/dates';
import { dec, money, toMoneyString } from '../../common/util/money';

type CashCountInput = z.output<typeof cashCountSchema>;

/**
 * End-of-day cash count for a branch. Cash recorded on sales sits in the
 * branch till account; the count compares it with the cash actually on hand,
 * moves the counted cash to the safe (Dr Cash / Cr Till) and posts any
 * difference to Cash Over/Short. Once a day is counted, its cash sales are
 * closed: no more cash sales can be entered for it, and its cash sales can no
 * longer be voided (a return is used instead).
 */
@Injectable()
export class CashCountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly posting: PostingService,
  ) {}

  private async branch(db: PrismaService | Tx, ctx: AuthContext, branchId: string) {
    const b = await db.branch.findFirst({ where: { id: branchId, businessId: ctx.businessId }, select: { id: true, name: true } });
    if (!b) throw new NotFound('Branch');
    ctx.assertBranch(b.id);
    return b;
  }

  /** What the day's recorded sales say about cash, and the count if it has been done. */
  async day(ctx: AuthContext, branchId: string, ymd: string, db: PrismaService | Tx = this.prisma) {
    const branch = await this.branch(db, ctx, branchId);
    const range = localRange(ymd, ymd, ctx.timezone);
    const saleWhere: Prisma.SaleWhereInput = { businessId: ctx.businessId, branchId, status: 'COMPLETED', saleDate: range };
    const tills = await db.moneyAccount.findMany({ where: { businessId: ctx.businessId, branchId, type: 'TILL' }, select: { id: true } });
    const [sales, byMethod, count, paidOut, expensesPaid] = await Promise.all([
      db.sale.aggregate({ where: saleWhere, _sum: { total: true, amountDue: true }, _count: true }),
      db.customerPayment.groupBy({ by: ['method'], where: { businessId: ctx.businessId, allocations: { some: { sale: saleWhere } } }, _sum: { amount: true } }),
      db.cashCount.findUnique({ where: { branchId_date: { branchId, date: dateOnly(ymd) } } }),
      // Suppliers paid in cash from the till that day (recorded when receiving stock).
      db.supplierPayment.aggregate({ where: { businessId: ctx.businessId, status: 'POSTED', paidAt: dateOnly(ymd), moneyAccountId: { in: tills.map((t) => t.id) } }, _sum: { amount: true } }),
      // Expenses paid in cash from the till that day.
      db.expense.aggregate({ where: { businessId: ctx.businessId, status: 'POSTED', expenseDate: dateOnly(ymd), moneyAccountId: { in: tills.map((t) => t.id) } }, _sum: { total: true } }),
    ]);
    const cashTaken = money(dec(byMethod.find((m) => m.method === 'CASH')?._sum.amount));
    const paidSuppliers = money(dec(paidOut._sum.amount));
    const paidExpenses = money(dec(expensesPaid._sum.total));
    const paidOutCash = paidSuppliers.plus(paidExpenses);
    const expected = cashTaken.minus(paidOutCash);
    const counter = count ? await db.user.findUnique({ where: { id: count.countedById }, select: { fullName: true } }) : null;
    return {
      branch, date: ymd,
      salesCount: sales._count,
      salesTotal: toMoneyString(sales._sum.total),
      onAccount: toMoneyString(sales._sum.amountDue),
      takings: byMethod.map((m) => ({ method: m.method, amount: toMoneyString(m._sum.amount) })),
      paidOut: toMoneyString(paidOutCash),
      paidSuppliers: toMoneyString(paidSuppliers),
      paidExpenses: toMoneyString(paidExpenses),
      expectedCash: toMoneyString(count ? count.expectedCash : expected),
      count: count && {
        id: count.id, countedCash: toMoneyString(count.countedCash), variance: toMoneyString(count.variance),
        notes: count.notes, countedBy: counter?.fullName ?? null, createdAt: count.createdAt,
      },
    };
  }

  async list(ctx: AuthContext, q: ListQuery & { branchId?: string }) {
    const branches = ctx.branchScope(q.branchId);
    const where: Prisma.CashCountWhereInput = { businessId: ctx.businessId, ...(branches ? { branchId: { in: branches } } : {}) };
    const [rows, total] = await Promise.all([
      this.prisma.cashCount.findMany({ where, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], ...paginate(q), include: { branch: { select: { id: true, name: true } } } }),
      this.prisma.cashCount.count({ where }),
    ]);
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.countedById))] } }, select: { id: true, fullName: true } });
    return toPage(rows.map((r) => ({
      id: r.id, date: r.date.toISOString().slice(0, 10), branch: r.branch,
      expectedCash: toMoneyString(r.expectedCash), countedCash: toMoneyString(r.countedCash), variance: toMoneyString(r.variance),
      notes: r.notes, countedBy: users.find((u) => u.id === r.countedById)?.fullName ?? null, createdAt: r.createdAt,
    })), total, q);
  }

  async create(ctx: AuthContext, input: CashCountInput) {
    const today = localDateString(new Date(), ctx.timezone);
    if (input.date > today) throw new BusinessRuleError('FUTURE_DATE', 'Cash cannot be counted for a future date.', HttpStatus.UNPROCESSABLE_ENTITY, { fieldErrors: { date: 'Choose today or an earlier date.' } });
    return this.prisma.tx(async (tx) => {
      // One count per branch and day; serialise so two people cannot count the same day at once.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`cash:${input.branchId}:${input.date}`}))`;
      const day = await this.day(ctx, input.branchId, input.date, tx);
      if (day.count) throw new BusinessRuleError('ALREADY_COUNTED', `The cash for ${day.branch.name} on ${input.date} was already counted by ${day.count.countedBy ?? 'someone'}.`, HttpStatus.CONFLICT);
      const till = await tx.moneyAccount.findFirst({ where: { businessId: ctx.businessId, branchId: input.branchId, type: 'TILL', isActive: true }, orderBy: { createdAt: 'asc' } });
      if (!till) throw new BusinessRuleError('NO_MONEY_ACCOUNT', 'There is no till (cash) account set up for this branch.');
      const expected = dec(day.expectedCash);
      const counted = money(input.countedCash);
      const variance = counted.minus(expected);
      const count = await tx.cashCount.create({
        data: { businessId: ctx.businessId, branchId: input.branchId, date: dateOnly(input.date), expectedCash: expected, countedCash: counted, variance, notes: input.notes ?? null, countedById: ctx.userId },
      });
      const journal = await this.posting.post(tx, {
        businessId: ctx.businessId, branchId: input.branchId, date: input.date, source: 'SHIFT_CLOSE', sourceId: count.id, sourceNumber: `${input.date}`,
        description: `Cash count for ${day.branch.name} on ${input.date}`, createdById: ctx.userId, approvedById: ctx.userId,
        lines: [
          { account: { systemKey: 'cash' }, debit: counted, description: 'Cash counted, to safe' },
          // Clears the till for the day. More paid out than taken in leaves it overdrawn, which is then a debit.
          expected.gte(0)
            ? { account: { id: till.accountId }, credit: expected, description: 'Cash from the day\u2019s sales' }
            : { account: { id: till.accountId }, debit: expected.negated(), description: 'Paid out beyond the day\u2019s cash sales' },
          variance.gt(0)
            ? { account: { systemKey: 'cash_over_short' }, credit: variance, description: 'Cash over' }
            : { account: { systemKey: 'cash_over_short' }, debit: variance.negated(), description: 'Cash short' },
        ],
      });
      if (journal) await tx.cashCount.update({ where: { id: count.id }, data: { journalEntryId: journal.id } });
      const label = variance.isZero() ? 'balanced' : variance.gt(0) ? `over by ${variance.toFixed(2)}` : `short by ${variance.negated().toFixed(2)}`;
      await this.audit.log(ctx, {
        action: 'cash.counted', entityType: 'CashCount', entityId: count.id, branchId: input.branchId,
        summary: `Counted cash for ${day.branch.name} on ${input.date}: expected ${expected.toFixed(2)}, counted ${counted.toFixed(2)} (${label})`,
        after: { expected: expected.toFixed(2), counted: counted.toFixed(2), variance: variance.toFixed(2), notes: input.notes },
      }, tx);
      return this.day(ctx, input.branchId, input.date, tx);
    });
  }
}
