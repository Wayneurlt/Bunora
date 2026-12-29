import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { addDays, localRange } from '../../common/util/dates';
import { dec, toMoneyString } from '../../common/util/money';

const S = Prisma.sql;
type D = Prisma.Decimal | null;
const m = (v: D | string | number | undefined) => toMoneyString(v ?? 0);

function branchCond(column: string, scope: string[] | null) {
  if (scope === null) return Prisma.empty;
  if (scope.length === 0) return S`AND false`;
  return S`AND ${Prisma.raw(column)} IN (${Prisma.join(scope.map((id) => S`${id}::uuid`))})`;
}

export interface ReportRange { from: string; to: string; branchId?: string }
export type Grouping = 'day' | 'week' | 'month';

/** Income statement sections, in the order they are presented. */
const IS_SECTIONS = [
  { key: 'revenue', label: 'Revenue', credit: true },
  { key: 'costOfSales', label: 'Cost of sales', credit: false },
  { key: 'operatingExpenses', label: 'Operating expenses', credit: false },
  { key: 'otherIncome', label: 'Other income', credit: true },
  { key: 'otherExpenses', label: 'Other expenses', credit: false },
] as const;
type SectionKey = (typeof IS_SECTIONS)[number]['key'];

function sectionOf(type: string, subtype: string): SectionKey {
  if (type === 'REVENUE') return subtype === 'SALES' ? 'revenue' : 'otherIncome';
  if (subtype === 'COST_OF_SALES') return 'costOfSales';
  if (subtype === 'OTHER_EXPENSE') return 'otherExpenses';
  return 'operatingExpenses';
}

/** Every period start between two dates, so charts and tables show quiet days as zero instead of skipping them. */
function periods(from: string, to: string, group: Grouping): string[] {
  const out: string[] = [];
  const start = new Date(`${from}T00:00:00Z`);
  if (group === 'week') start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7)); // ISO weeks start on Monday
  if (group === 'month') start.setUTCDate(1);
  for (const d = start; d.toISOString().slice(0, 10) <= to && out.length < 400; ) {
    out.push(d.toISOString().slice(0, 10));
    if (group === 'day') d.setUTCDate(d.getUTCDate() + 1);
    else if (group === 'week') d.setUTCDate(d.getUTCDate() + 7);
    else d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return out;
}

/**
 * Reports read straight from posted records (sales, stock balances), so
 * they always agree with the books. Sales are counted on the day they
 * happened (the date entered), not the day they were typed in. Voided sales
 * are left out. Cost and profit need “Management reports”.
 */
@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  private scope(ctx: AuthContext, q: ReportRange) {
    const range = localRange(q.from, q.to, ctx.timezone);
    return { range, branches: ctx.branchScope(q.branchId), showProfit: ctx.can('reports.management') };
  }

  private saleWhere(ctx: AuthContext, range: { gte: Date; lt: Date }, branches: string[] | null) {
    return S`s."businessId" = ${ctx.businessId}::uuid AND s.status = 'COMPLETED' AND s."saleDate" >= ${range.gte} AND s."saleDate" < ${range.lt} ${branchCond('s."branchId"', branches)}`;
  }

  async salesSummary(ctx: AuthContext, q: ReportRange & { group: Grouping }) {
    const { range, branches, showProfit } = this.scope(ctx, q);
    const rows = await this.prisma.$queryRaw<{ period: string; sales: number; gross: D; discounts: D; tax: D; total: D; cost: D; due: D }[]>(S`
      SELECT to_char(date_trunc(${q.group}, (s."saleDate" AT TIME ZONE 'UTC') AT TIME ZONE ${ctx.timezone}), 'YYYY-MM-DD') AS period,
             COUNT(*)::int AS sales, SUM(s.subtotal) AS gross, SUM(s."discountTotal") AS discounts, SUM(s."taxTotal") AS tax,
             SUM(s.total) AS total, SUM(s."costTotal") AS cost, SUM(s."amountDue") AS due
      FROM sales s WHERE ${this.saleWhere(ctx, range, branches)}
      GROUP BY 1 ORDER BY 1`);
    const byPeriod = new Map(rows.map((r) => [r.period, r]));
    const line = (period: string, r?: (typeof rows)[number]) => {
      const net = dec(r?.total ?? 0).minus(dec(r?.tax ?? 0));
      const profit = net.minus(dec(r?.cost ?? 0));
      return {
        period, sales: r?.sales ?? 0, gross: m(r?.gross), discounts: m(r?.discounts), net: m(net), tax: m(r?.tax), total: m(r?.total), onAccount: m(r?.due),
        ...(showProfit ? { cost: m(r?.cost), profit: m(profit), margin: net.gt(0) ? profit.div(net).times(100).toDecimalPlaces(1).toNumber() : null } : {}),
      };
    };
    const items = periods(q.from, q.to, q.group).map((p) => line(p, byPeriod.get(p)));
    const t = rows.reduce((a, r) => ({
      sales: a.sales + r.sales, gross: a.gross.plus(dec(r.gross)), discounts: a.discounts.plus(dec(r.discounts)), tax: a.tax.plus(dec(r.tax)),
      total: a.total.plus(dec(r.total)), cost: a.cost.plus(dec(r.cost)), due: a.due.plus(dec(r.due)),
    }), { sales: 0, gross: dec(0), discounts: dec(0), tax: dec(0), total: dec(0), cost: dec(0), due: dec(0) });
    const net = t.total.minus(t.tax);
    const profit = net.minus(t.cost);
    return {
      from: q.from, to: q.to, group: q.group, showProfit, items,
      totals: {
        sales: t.sales, gross: m(t.gross), discounts: m(t.discounts), net: m(net), tax: m(t.tax), total: m(t.total), onAccount: m(t.due),
        average: m(t.sales ? t.total.div(t.sales) : 0),
        ...(showProfit ? { cost: m(t.cost), profit: m(profit), margin: net.gt(0) ? profit.div(net).times(100).toDecimalPlaces(1).toNumber() : null } : {}),
      },
    };
  }

  async salesByProduct(ctx: AuthContext, q: ReportRange & { categoryId?: string }) {
    const { range, branches, showProfit } = this.scope(ctx, q);
    const rows = await this.prisma.$queryRaw<{ id: string; name: string; sku: string; category: string | null; unit: string; qty: D; revenue: D; net: D; cost: D; sales: number }[]>(S`
      SELECT p.id, p.name, p.sku, c.name AS category, u.abbreviation AS unit,
             SUM(i."baseQuantity") AS qty, SUM(i."lineTotal") AS revenue, SUM(i."netAmount") AS net, SUM(i."costTotal") AS cost, COUNT(DISTINCT s.id)::int AS sales
      FROM sale_items i
      JOIN sales s ON s.id = i."saleId"
      JOIN products p ON p.id = i."productId"
      JOIN units_of_measure u ON u.id = p."baseUnitId"
      LEFT JOIN categories c ON c.id = p."categoryId"
      WHERE ${this.saleWhere(ctx, range, branches)} ${q.categoryId ? S`AND p."categoryId" = ${q.categoryId}::uuid` : Prisma.empty}
      GROUP BY p.id, p.name, p.sku, c.name, u.abbreviation
      ORDER BY SUM(i."lineTotal") DESC, p.name`);
    const total = rows.reduce((a, r) => a.plus(dec(r.revenue)), dec(0));
    const items = rows.map((r) => {
      const profit = dec(r.net).minus(dec(r.cost));
      return {
        id: r.id, name: r.name, sku: r.sku, category: r.category, unit: r.unit, quantity: dec(r.qty).toString(), sales: r.sales,
        revenue: m(r.revenue), net: m(r.net), share: total.gt(0) ? dec(r.revenue).div(total).times(100).toDecimalPlaces(1).toNumber() : 0,
        ...(showProfit ? { cost: m(r.cost), profit: m(profit), margin: dec(r.net).gt(0) ? profit.div(dec(r.net)).times(100).toDecimalPlaces(1).toNumber() : null } : {}),
      };
    });
    // Active products that did not sell at all in the period: the slowest movers.
    const unsold = await this.prisma.product.findMany({
      where: { businessId: ctx.businessId, status: 'ACTIVE', id: { notIn: rows.map((r) => r.id) }, ...(q.categoryId ? { categoryId: q.categoryId } : {}) },
      select: { id: true, name: true, sku: true, category: { select: { name: true } } },
      orderBy: { name: 'asc' }, take: 100,
    });
    return { from: q.from, to: q.to, showProfit, items, totals: { revenue: m(total), products: rows.length }, unsold: unsold.map((u) => ({ id: u.id, name: u.name, sku: u.sku, category: u.category?.name ?? null })) };
  }

  async payments(ctx: AuthContext, q: ReportRange) {
    const { range, branches } = this.scope(ctx, q);
    const rows = await this.prisma.$queryRaw<{ method: string; account: string | null; amount: D; count: number }[]>(S`
      SELECT cp.method::text AS method, ma.name AS account, SUM(a.amount) AS amount, COUNT(DISTINCT cp.id)::int AS count
      FROM customer_payment_allocations a
      JOIN customer_payments cp ON cp.id = a."paymentId"
      JOIN sales s ON s.id = a."saleId"
      LEFT JOIN money_accounts ma ON ma.id = cp."moneyAccountId"
      WHERE ${this.saleWhere(ctx, range, branches)}
      GROUP BY 1, 2 ORDER BY 3 DESC`);
    const [due] = await this.prisma.$queryRaw<{ due: D; count: number }[]>(S`
      SELECT SUM(s."amountDue") AS due, COUNT(*) FILTER (WHERE s."amountDue" > 0)::int AS count FROM sales s WHERE ${this.saleWhere(ctx, range, branches)}`);
    const methods = new Map<string, { method: string; amount: Prisma.Decimal; count: number; accounts: { name: string; amount: string; count: number }[] }>();
    for (const r of rows) {
      const g = methods.get(r.method) ?? { method: r.method, amount: dec(0), count: 0, accounts: [] };
      g.amount = g.amount.plus(dec(r.amount));
      g.count += r.count;
      g.accounts.push({ name: r.account ?? (r.method === 'CARD' ? 'Card clearing' : '—'), amount: m(r.amount), count: r.count });
      methods.set(r.method, g);
    }
    const received = rows.reduce((a, r) => a.plus(dec(r.amount)), dec(0));
    return {
      from: q.from, to: q.to,
      methods: [...methods.values()].sort((a, b) => b.amount.comparedTo(a.amount)).map((g) => ({ ...g, amount: m(g.amount) })),
      totals: { received: m(received), onAccount: m(due?.due), onAccountSales: due?.count ?? 0 },
    };
  }

  /**
   * Income statement (profit and loss) read from the posted general ledger:
   * every posted journal line on an income or expense account dated in the
   * period. Year-end closing entries are left out so closed years still show
   * their profit. Each figure is compared with the period of the same length
   * just before. With a branch chosen, only entries tagged to that branch
   * count; business-wide entries appear under All branches.
   */
  async incomeStatement(ctx: AuthContext, q: ReportRange) {
    const branches = ctx.branchScope(q.branchId);
    const days = Math.round((Date.parse(q.to) - Date.parse(q.from)) / 86_400_000) + 1;
    const prevTo = addDays(q.from, -1);
    const prevFrom = addDays(prevTo, -(days - 1));
    const rows = await this.prisma.$queryRaw<{ id: string; code: string; name: string; type: string; subtype: string; cur: D; prev: D }[]>(S`
      SELECT a.id, a.code, a.name, a.type::text AS type, a.subtype::text AS subtype,
             SUM(CASE WHEN j.date >= ${q.from}::date THEN l.credit - l.debit ELSE 0 END) AS cur,
             SUM(CASE WHEN j.date < ${q.from}::date THEN l.credit - l.debit ELSE 0 END) AS prev
      FROM journal_lines l
      JOIN journal_entries j ON j.id = l."journalEntryId"
      JOIN accounts a ON a.id = l."accountId"
      WHERE l."businessId" = ${ctx.businessId}::uuid AND j."businessId" = ${ctx.businessId}::uuid
        AND j.status = 'POSTED' AND j.source <> 'YEAR_END'
        AND a.type IN ('REVENUE', 'EXPENSE')
        AND j.date >= ${prevFrom}::date AND j.date <= ${q.to}::date
        ${branchCond('COALESCE(l."branchId", j."branchId")', branches)}
      GROUP BY a.id, a.code, a.name, a.type, a.subtype
      ORDER BY a.code`);

    const sections = IS_SECTIONS.map((sec) => {
      const sign = sec.credit ? 1 : -1; // income is a net credit, costs a net debit
      const accounts = rows
        .filter((r) => sectionOf(r.type, r.subtype) === sec.key)
        .map((r) => ({ id: r.id, code: r.code, name: r.name, amount: dec(r.cur).times(sign), previous: dec(r.prev).times(sign) }))
        .filter((a) => !a.amount.isZero() || !a.previous.isZero());
      const total = accounts.reduce((t, a) => t.plus(a.amount), dec(0));
      const previous = accounts.reduce((t, a) => t.plus(a.previous), dec(0));
      return { key: sec.key, label: sec.label, accounts, total, previous };
    });
    const get = (k: SectionKey) => sections.find((x) => x.key === k)!;
    const calc = (pick: 'total' | 'previous') => {
      const revenue = get('revenue')[pick];
      const grossProfit = revenue.minus(get('costOfSales')[pick]);
      const operatingProfit = grossProfit.minus(get('operatingExpenses')[pick]);
      const netProfit = operatingProfit.plus(get('otherIncome')[pick]).minus(get('otherExpenses')[pick]);
      const margin = (v: Prisma.Decimal) => (revenue.gt(0) ? v.div(revenue).times(100).toDecimalPlaces(1).toNumber() : null);
      return {
        revenue: m(revenue), grossProfit: m(grossProfit), operatingProfit: m(operatingProfit), netProfit: m(netProfit),
        expenses: m(get('costOfSales')[pick].plus(get('operatingExpenses')[pick]).plus(get('otherExpenses')[pick])),
        grossMargin: margin(grossProfit), netMargin: margin(netProfit),
      };
    };
    return {
      from: q.from, to: q.to, previous: { from: prevFrom, to: prevTo },
      sections: sections.map((sec) => ({
        key: sec.key, label: sec.label, total: m(sec.total), previous: m(sec.previous),
        accounts: sec.accounts.map((a) => ({ ...a, amount: m(a.amount), previous: m(a.previous) })),
      })),
      totals: calc('total'),
      previousTotals: calc('previous'),
    };
  }

  async stock(ctx: AuthContext, q: { branchId?: string; categoryId?: string }) {
    const branches = ctx.branchScope(q.branchId);
    const showValue = ctx.can('products.costs.view');
    const rows = await this.prisma.$queryRaw<{ id: string; name: string; sku: string; category: string | null; unit: string; reorder: D; qty: D; value: D; retail: D }[]>(S`
      SELECT p.id, p.name, p.sku, c.name AS category, u.abbreviation AS unit, p."reorderLevel" AS reorder, p."retailPrice" AS retail,
             COALESCE(SUM(b.quantity), 0) AS qty, COALESCE(SUM(b."totalValue"), 0) AS value
      FROM products p
      JOIN units_of_measure u ON u.id = p."baseUnitId"
      LEFT JOIN categories c ON c.id = p."categoryId"
      LEFT JOIN (inventory_balances b JOIN locations l ON l.id = b."locationId" ${branchCond('l."branchId"', branches)}) ON b."productId" = p.id
      WHERE p."businessId" = ${ctx.businessId}::uuid AND p."trackInventory" = true AND p.status <> 'ARCHIVED'
        ${q.categoryId ? S`AND p."categoryId" = ${q.categoryId}::uuid` : Prisma.empty}
      GROUP BY p.id, p.name, p.sku, c.name, u.abbreviation, p."reorderLevel", p."retailPrice"
      ORDER BY p.name`);
    let value = dec(0), retailValue = dec(0), low = 0, out = 0;
    const items = rows.map((r) => {
      const qty = dec(r.qty);
      const status = qty.lte(0) ? 'out' : qty.lte(dec(r.reorder)) ? 'low' : 'ok';
      if (status === 'out') out++;
      else if (status === 'low') low++;
      value = value.plus(dec(r.value));
      retailValue = retailValue.plus(qty.gt(0) ? qty.times(dec(r.retail)) : 0);
      return {
        id: r.id, name: r.name, sku: r.sku, category: r.category, unit: r.unit, quantity: qty.toString(), reorderLevel: dec(r.reorder).toString(), status,
        retailValue: m(qty.gt(0) ? qty.times(dec(r.retail)) : 0), ...(showValue ? { value: m(r.value) } : {}),
      };
    });
    return { showValue, items, totals: { products: items.length, low, out, retailValue: m(retailValue), ...(showValue ? { value: m(value) } : {}) } };
  }
}

