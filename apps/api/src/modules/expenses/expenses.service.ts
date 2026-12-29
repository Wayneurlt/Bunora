import { HttpStatus, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import type { expenseCategorySchema, expenseSchema } from '@bunora/shared';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../common/audit.service';
import { SequenceService } from '../../common/sequence.service';
import { PostingService, type PostingLine } from '../../common/accounting/posting.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { BusinessRuleError, Forbidden, NotFound } from '../../common/http/errors';
import { paginate, toPage, type ListQuery } from '../../common/http/pagination';
import { dateOnly, localDateString } from '../../common/util/dates';
import { dec, money, toMoneyString, ZERO } from '../../common/util/money';

type ExpenseInput = z.output<typeof expenseSchema>;
type CategoryInput = z.output<typeof expenseCategorySchema>;

export interface ExpenseListQuery extends ListQuery {
  branchId?: string;
  categoryId?: string;
  from?: string;
  to?: string;
  status?: 'POSTED' | 'CANCELLED';
}

/**
 * Running costs: rent, electricity, water, salaries and the like.
 *
 * Recording an expense posts it at once, in one transaction:
 *   journal EXPENSE: Dr the category's expense account (net of VAT)
 *                    + Dr VAT Input (VAT-registered businesses only)
 *                    / Cr the money account it was paid from.
 * It then shows on the income statement under its account. A mistake is
 * cancelled with a reversing journal on the same date, so the period's
 * figures are corrected; the original stays on record.
 * Payments are recorded by staff; nothing is sent to M-Pesa, banks or any payment service.
 */
@Injectable()
export class ExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequenceService,
    private readonly posting: PostingService,
  ) {}

  async context(ctx: AuthContext) {
    const scope = ctx.branchScope();
    const [business, branches, categories, accounts] = await Promise.all([
      this.prisma.business.findUniqueOrThrow({ where: { id: ctx.businessId }, select: { vatRegistered: true } }),
      this.prisma.branch.findMany({ where: { businessId: ctx.businessId, isActive: true, ...(scope ? { id: { in: scope } } : {}) }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      this.categories(ctx),
      this.prisma.moneyAccount.findMany({
        where: { businessId: ctx.businessId, isActive: true, ...(scope ? { OR: [{ branchId: null }, { branchId: { in: scope } }] } : {}) },
        select: { id: true, name: true, type: true, branchId: true },
        orderBy: [{ type: 'asc' }, { name: 'asc' }],
      }),
    ]);
    return {
      today: localDateString(new Date(), ctx.timezone),
      vatRegistered: business.vatRegistered,
      branches, categories, payAccounts: accounts,
      can: { record: ctx.can('expenses.create'), addCategory: this.canAddCategory(ctx), cancel: ctx.can('expenses.approve') },
    };
  }

  private canAddCategory(ctx: AuthContext) {
    return ctx.can('accounting.accounts') || ctx.can('expenses.approve');
  }

  async categories(ctx: AuthContext) {
    const rows = await this.prisma.expenseCategory.findMany({
      where: { businessId: ctx.businessId, isActive: true },
      select: { id: true, name: true, account: { select: { id: true, code: true, name: true } } },
      orderBy: { name: 'asc' },
    });
    return rows;
  }

  /** A new category gets its own operating-expense account, so it shows as its own line on the income statement. */
  async createCategory(ctx: AuthContext, input: CategoryInput) {
    if (!this.canAddCategory(ctx)) throw new Forbidden('Adding expense categories needs the “Manage chart of accounts” or “Approve expenses” permission.');
    return this.prisma.tx(async (tx) => {
      const dupe = await tx.expenseCategory.findFirst({ where: { businessId: ctx.businessId, name: { equals: input.name, mode: 'insensitive' } }, select: { id: true } });
      if (dupe) throw new BusinessRuleError('DUPLICATE_CATEGORY', `There is already a category called “${input.name}”.`, HttpStatus.CONFLICT, { fieldErrors: { name: 'This category already exists. Pick it from the list.' } });
      // Lock the business's chart while choosing the next free code in the 6000–6899 operating expense range.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`accounts:${ctx.businessId}`}))`;
      const used = await tx.account.findMany({ where: { businessId: ctx.businessId, code: { gte: '6000', lt: '6900' } }, select: { code: true } });
      const codes = new Set(used.map((a) => Number(a.code)).filter(Number.isFinite));
      // Next round ten after the highest code; if the range is full, the first gap.
      const next = Math.floor(Math.max(6000, ...codes) / 10) * 10 + 10;
      let code = next < 6900 ? next : 6001;
      while (code < 6900 && codes.has(code)) code++;
      if (code >= 6900) throw new BusinessRuleError('NO_ACCOUNT_CODE', 'There is no free account code left for expenses. Ask your accountant to tidy the chart of accounts.', HttpStatus.CONFLICT);
      let account = await tx.account.findFirst({ where: { businessId: ctx.businessId, type: 'EXPENSE', name: { equals: input.name, mode: 'insensitive' } }, select: { id: true, code: true, name: true } });
      account ??= await tx.account.create({
        data: { businessId: ctx.businessId, code: String(code), name: input.name, type: 'EXPENSE', subtype: 'OPERATING_EXPENSE', description: 'Added with an expense category.' },
        select: { id: true, code: true, name: true },
      });
      const cat = await tx.expenseCategory.create({ data: { businessId: ctx.businessId, name: input.name, accountId: account.id }, select: { id: true, name: true } });
      await this.audit.log(ctx, { action: 'expense_category.created', entityType: 'ExpenseCategory', entityId: cat.id, summary: `Added expense category ${cat.name} (account ${account.code})`, after: { ...cat, account } }, tx);
      return { ...cat, account };
    });
  }

  async record(ctx: AuthContext, input: ExpenseInput) {
    ctx.assertBranch(input.branchId);
    const today = localDateString(new Date(), ctx.timezone);
    const date = input.date ?? today;
    if (date > today) throw new BusinessRuleError('FUTURE_DATE', 'Expenses cannot be recorded for a future date.', HttpStatus.UNPROCESSABLE_ENTITY, { fieldErrors: { date: 'Choose today or an earlier date.' } });

    return this.prisma.tx(async (tx) => {
      const [business, branch, category, account] = await Promise.all([
        tx.business.findUniqueOrThrow({ where: { id: ctx.businessId }, select: { vatRegistered: true } }),
        tx.branch.findFirst({ where: { id: input.branchId, businessId: ctx.businessId, isActive: true }, select: { id: true, name: true } }),
        tx.expenseCategory.findFirst({ where: { id: input.categoryId, businessId: ctx.businessId, isActive: true }, select: { id: true, name: true, accountId: true } }),
        tx.moneyAccount.findFirst({ where: { id: input.paidFromAccountId, businessId: ctx.businessId, isActive: true }, select: { id: true, name: true, type: true, accountId: true, branchId: true } }),
      ]);
      const invalid = (field: string, msg: string) => new BusinessRuleError('INVALID_INPUT', msg, HttpStatus.UNPROCESSABLE_ENTITY, { fieldErrors: { [field]: msg } });
      if (!branch) throw invalid('branchId', 'Choose a branch.');
      if (!category) throw invalid('categoryId', 'Choose a category from the list.');
      if (!account) throw invalid('paidFromAccountId', 'Choose the account it was paid from.');
      if (account.branchId && account.branchId !== branch.id) throw invalid('paidFromAccountId', `${account.name} belongs to another branch.`);
      if (dec(input.vatAmount).gt(0) && !business.vatRegistered) throw invalid('vatAmount', 'Only VAT-registered businesses can claim VAT on expenses. Leave it at 0.');
      // Cash taken from a till on a day that has been counted would make that count wrong.
      if (account.type === 'TILL') {
        const counted = await tx.cashCount.findUnique({ where: { branchId_date: { branchId: branch.id, date: dateOnly(date) } }, select: { id: true } });
        if (counted) throw new BusinessRuleError('CASH_COUNTED', `The cash for ${date} has already been counted, so it cannot pay this expense. Pay from another account.`, HttpStatus.CONFLICT, { fieldErrors: { paidFromAccountId: 'That day’s till cash is already counted.' } });
      }

      const total = money(dec(input.amount));
      const vat = money(dec(input.vatAmount));
      const net = total.minus(vat);
      const number = await this.sequences.next(tx, ctx.businessId, 'EXPENSE');
      const doc = await tx.expense.create({
        data: {
          businessId: ctx.businessId, branchId: branch.id, number, categoryId: category.id, moneyAccountId: account.id,
          expenseDate: dateOnly(date), description: input.description, reference: input.reference ?? null,
          amount: net, taxAmount: vat, total, status: 'POSTED', createdById: ctx.userId, approvedById: ctx.userId, postedAt: new Date(),
        },
      });
      const journal = await this.posting.post(tx, {
        businessId: ctx.businessId, branchId: branch.id, date, source: 'EXPENSE', sourceId: doc.id, sourceNumber: number,
        description: `${category.name}: ${input.description} (${number})`, createdById: ctx.userId, approvedById: ctx.userId,
        lines: [
          { account: { id: category.accountId }, debit: net, description: input.description },
          ...(vat.gt(0) ? [{ account: { systemKey: 'vat_input' }, debit: vat, description: 'VAT on expense' }] : []),
          { account: { id: account.accountId }, credit: total, description: `${category.name}${input.reference ? ` (${input.reference})` : ''}` },
        ],
      });
      if (journal) await tx.expense.update({ where: { id: doc.id }, data: { journalEntryId: journal.id } });
      await this.audit.log(ctx, {
        action: 'expense.recorded', entityType: 'Expense', entityId: doc.id, branchId: branch.id,
        summary: `Recorded ${number}: ${category.name}, ${toMoneyString(total)} from ${account.name}`,
        after: { number, date, category: category.name, description: input.description, total: toMoneyString(total), vat: toMoneyString(vat), paidFrom: account.name, reference: input.reference ?? null },
      }, tx);
      return this.get(ctx, doc.id, tx);
    });
  }

  async cancel(ctx: AuthContext, id: string, reason: string) {
    return this.prisma.tx(async (tx) => {
      const e = await tx.expense.findFirst({ where: { id, businessId: ctx.businessId } });
      if (!e) throw new NotFound('Expense');
      ctx.assertBranch(e.branchId);
      if (e.status !== 'POSTED') throw new BusinessRuleError('NOT_POSTED', 'This expense has already been cancelled.', HttpStatus.CONFLICT);
      const date = e.expenseDate.toISOString().slice(0, 10);
      const account = await tx.moneyAccount.findUniqueOrThrow({ where: { id: e.moneyAccountId }, select: { type: true } });
      if (account.type === 'TILL') {
        const counted = await tx.cashCount.findUnique({ where: { branchId_date: { branchId: e.branchId, date: e.expenseDate } }, select: { id: true } });
        if (counted) throw new BusinessRuleError('CASH_COUNTED', `It was paid from the till on ${date}, and that day's cash has been counted, so it cannot be cancelled.`, HttpStatus.CONFLICT);
      }
      // Reverse the original journal line by line, on the expense's own date.
      const original = e.journalEntryId ? await tx.journalEntry.findUnique({ where: { id: e.journalEntryId }, include: { lines: true } }) : null;
      if (original) {
        const lines: PostingLine[] = original.lines.map((l) => ({ account: { id: l.accountId }, debit: l.credit, credit: l.debit, description: l.description ?? undefined, branchId: l.branchId }));
        const reversal = await this.posting.post(tx, {
          businessId: ctx.businessId, branchId: e.branchId, date, source: 'REVERSAL', sourceId: e.id, sourceNumber: e.number,
          description: `Cancelled ${e.number}: ${reason}`, createdById: ctx.userId, approvedById: ctx.userId, lines,
        });
        if (reversal) await tx.journalEntry.update({ where: { id: reversal.id }, data: { reversalOfId: original.id } });
      }
      await tx.expense.update({ where: { id: e.id }, data: { status: 'CANCELLED' } });
      await this.audit.log(ctx, { action: 'expense.cancelled', entityType: 'Expense', entityId: e.id, branchId: e.branchId, summary: `Cancelled ${e.number} (${toMoneyString(e.total)}): ${reason}`, after: { reason } }, tx);
      return this.get(ctx, e.id, tx);
    });
  }

  async list(ctx: AuthContext, q: ExpenseListQuery) {
    const branches = ctx.branchScope(q.branchId);
    const where: Prisma.ExpenseWhereInput = {
      businessId: ctx.businessId,
      ...(branches ? { branchId: { in: branches } } : {}),
      ...(q.categoryId ? { categoryId: q.categoryId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.from || q.to ? { expenseDate: { ...(q.from ? { gte: dateOnly(q.from) } : {}), ...(q.to ? { lte: dateOnly(q.to) } : {}) } } : {}),
      ...(q.search ? { OR: [{ number: { contains: q.search, mode: 'insensitive' } }, { description: { contains: q.search, mode: 'insensitive' } }, { reference: { contains: q.search, mode: 'insensitive' } }] } : {}),
    };
    const postedWhere = { ...where, status: 'POSTED' as const };
    const [rows, total, sums, byCategory] = await Promise.all([
      this.prisma.expense.findMany({
        where, orderBy: [{ expenseDate: 'desc' }, { createdAt: 'desc' }], ...paginate(q),
        include: { category: { select: { id: true, name: true } }, branch: { select: { id: true, name: true } } },
      }),
      this.prisma.expense.count({ where }),
      q.status === 'CANCELLED' ? Promise.resolve(null) : this.prisma.expense.aggregate({ where: postedWhere, _sum: { total: true, taxAmount: true }, _count: true }),
      q.status === 'CANCELLED' ? Promise.resolve([]) : this.prisma.expense.groupBy({ by: ['categoryId'], where: postedWhere, _sum: { total: true }, orderBy: { _sum: { total: 'desc' } }, take: 1 }),
    ]);
    const accounts = await this.prisma.moneyAccount.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.moneyAccountId))] } }, select: { id: true, name: true } });
    const topCat = byCategory[0] ? await this.prisma.expenseCategory.findUnique({ where: { id: byCategory[0].categoryId }, select: { name: true } }) : null;
    const page = toPage(rows.map((r) => ({
      id: r.id, number: r.number, date: r.expenseDate.toISOString().slice(0, 10), category: r.category, branch: r.branch,
      description: r.description, reference: r.reference, total: toMoneyString(r.total), status: r.status,
      paidFrom: accounts.find((a) => a.id === r.moneyAccountId)?.name ?? null,
    })), total, q);
    return {
      ...page,
      summary: {
        total: toMoneyString(sums?._sum.total ?? ZERO), vat: toMoneyString(sums?._sum.taxAmount ?? ZERO), count: sums?._count ?? 0,
        topCategory: topCat && byCategory[0] ? { name: topCat.name, total: toMoneyString(byCategory[0]._sum.total ?? ZERO) } : null,
      },
    };
  }

  async get(ctx: AuthContext, id: string, db: PrismaService | Tx = this.prisma) {
    const e = await db.expense.findFirst({
      where: { id, businessId: ctx.businessId },
      include: { category: { select: { id: true, name: true, account: { select: { code: true, name: true } } } }, branch: { select: { id: true, name: true } } },
    });
    if (!e) throw new NotFound('Expense');
    ctx.assertBranch(e.branchId);
    const [account, recorder, journals, cancelled] = await Promise.all([
      db.moneyAccount.findUnique({ where: { id: e.moneyAccountId }, select: { id: true, name: true, type: true } }),
      db.user.findUnique({ where: { id: e.createdById }, select: { fullName: true } }),
      db.journalEntry.findMany({
        where: { businessId: ctx.businessId, sourceId: e.id, source: { in: ['EXPENSE', 'REVERSAL'] } },
        orderBy: { createdAt: 'asc' }, select: { id: true, number: true, source: true, date: true, description: true },
      }),
      e.status === 'CANCELLED' ? db.auditLog.findFirst({ where: { businessId: ctx.businessId, entityId: e.id, action: 'expense.cancelled' }, orderBy: { createdAt: 'desc' }, select: { createdAt: true, after: true, userId: true } }) : Promise.resolve(null),
    ]);
    const canceller = cancelled?.userId ? await db.user.findUnique({ where: { id: cancelled.userId }, select: { fullName: true } }) : null;
    return {
      id: e.id, number: e.number, status: e.status, date: e.expenseDate.toISOString().slice(0, 10),
      category: e.category, branch: e.branch, description: e.description, reference: e.reference,
      net: toMoneyString(e.amount), vat: toMoneyString(e.taxAmount), total: toMoneyString(e.total),
      paidFrom: account, recordedBy: recorder?.fullName ?? null, createdAt: e.createdAt,
      cancellation: cancelled && { at: cancelled.createdAt, by: canceller?.fullName ?? null, reason: (cancelled.after as { reason?: string } | null)?.reason ?? null },
      journals: journals.map((j) => ({ ...j, date: j.date.toISOString().slice(0, 10) })),
    };
  }
}
