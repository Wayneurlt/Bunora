import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { addDays, localDateString, localRange } from '../../common/util/dates';
import { dec, money, toMoneyString } from '../../common/util/money';

export interface DashboardQuery {
  from?: string;
  to?: string;
  branchId?: string;
  categoryId?: string;
}

const S = Prisma.sql;

/** SQL fragment restricting `column` to the caller's branch scope (empty when unrestricted). */
function branchCond(column: string, scope: string[] | null) {
  if (scope === null) return Prisma.empty;
  if (scope.length === 0) return S`AND false`;
  return S`AND ${Prisma.raw(column)} IN (${Prisma.join(scope.map((id) => S`${id}::uuid`))})`;
}

function categoryCond(column: string, categoryId?: string) {
  return categoryId ? S`AND ${Prisma.raw(column)} = ${categoryId}::uuid` : Prisma.empty;
}

const n = (v: unknown) => Number(v ?? 0);
const m = (v: unknown) => toMoneyString(v as Prisma.Decimal | string | null);

/**
 * Business overview. Every figure is aggregated from posted records:
 * sales and sale items, sales returns, expenses, inventory balances/layers,
 * stock movements, supplier invoices, goods receipts and approval requests.
 */
@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async summary(ctx: AuthContext, q: DashboardQuery) {
    const tz = ctx.timezone;
    const today = localDateString(new Date(), tz);
    const to = q.to ?? today;
    const from = q.from ?? `${to.slice(0, 8)}01`;
    const scope = ctx.branchScope(q.branchId);
    const businessId = ctx.businessId;
    const showFinancials = ctx.can('dashboard.financials');
    const fin = <T>(v: T) => (showFinancials ? v : null);

    const period = localRange(from, to, tz);
    const todayRange = localRange(today, today, tz);
    const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
    const weekRange = localRange(addDays(today, -dow), today, tz);
    const monthRange = localRange(`${today.slice(0, 8)}01`, today, tz);

    const salesTotal = async (range: { gte: Date; lt: Date }) => {
      const [row] = await this.prisma.$queryRaw<{ total: Prisma.Decimal | null; count: bigint }[]>(S`
        SELECT COALESCE(SUM(s.total), 0) AS total, COUNT(*) AS count
        FROM sales s
        WHERE s."businessId" = ${businessId}::uuid AND s.status = 'COMPLETED'
          AND s."saleDate" >= ${range.gte} AND s."saleDate" < ${range.lt}
          ${branchCond('s."branchId"', scope)}`);
      return { total: m(row.total), count: n(row.count) };
    };

    // The equally long period immediately before, for trend comparisons.
    const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
    const previous = { from: addDays(from, -days), to: addDays(from, -1) };
    const [salesToday, salesWeek, salesMonth, salesPeriod, salesPrevious] = await Promise.all([
      salesTotal(todayRange), salesTotal(weekRange), salesTotal(monthRange), salesTotal(period),
      salesTotal(localRange(previous.from, previous.to, tz)),
    ]);

    // ---- Profitability (net of VAT, after returns, at actual recorded cost) ----
    const [profit] = await this.prisma.$queryRaw<{ revenue: Prisma.Decimal; cost: Prisma.Decimal }[]>(S`
      SELECT COALESCE(SUM(si."netAmount"), 0) AS revenue, COALESCE(SUM(si."costTotal"), 0) AS cost
      FROM sale_items si JOIN sales s ON s.id = si."saleId"
      WHERE s."businessId" = ${businessId}::uuid AND s.status = 'COMPLETED'
        AND s."saleDate" >= ${period.gte} AND s."saleDate" < ${period.lt}
        ${branchCond('s."branchId"', scope)}`);
    const [returns] = await this.prisma.$queryRaw<{ revenue: Prisma.Decimal; cost: Prisma.Decimal }[]>(S`
      SELECT COALESCE(SUM(r.subtotal), 0) AS revenue, COALESCE(SUM(r."costTotal"), 0) AS cost
      FROM sales_returns r
      WHERE r."businessId" = ${businessId}::uuid AND r.status = 'POSTED'
        AND r."postedAt" >= ${period.gte} AND r."postedAt" < ${period.lt}
        ${branchCond('r."branchId"', scope)}`);
    const [opex] = await this.prisma.$queryRaw<{ total: Prisma.Decimal }[]>(S`
      SELECT COALESCE(SUM(e.amount), 0) AS total
      FROM expenses e
      WHERE e."businessId" = ${businessId}::uuid AND e.status = 'POSTED'
        AND e."expenseDate" >= ${from}::date AND e."expenseDate" <= ${to}::date
        ${branchCond('e."branchId"', scope)}`);
    const netRevenue = dec(profit.revenue).minus(dec(returns.revenue));
    const cogs = dec(profit.cost).minus(dec(returns.cost));
    const grossProfit = netRevenue.minus(cogs);
    const netProfit = grossProfit.minus(dec(opex.total));

    const [receivables] = await this.prisma.$queryRaw<{ total: Prisma.Decimal; count: bigint }[]>(S`
      SELECT COALESCE(SUM(s."amountDue"), 0) AS total, COUNT(*) FILTER (WHERE s."amountDue" > 0) AS count
      FROM sales s
      WHERE s."businessId" = ${businessId}::uuid AND s.status = 'COMPLETED' AND s."amountDue" > 0
        ${branchCond('s."branchId"', scope)}`);
    const [payables] = await this.prisma.$queryRaw<{ total: Prisma.Decimal; overdue: Prisma.Decimal }[]>(S`
      SELECT COALESCE(SUM(i."amountDue"), 0) AS total,
             COALESCE(SUM(i."amountDue") FILTER (WHERE i."dueDate" < ${today}::date), 0) AS overdue
      FROM supplier_invoices i
      WHERE i."businessId" = ${businessId}::uuid AND i.status IN ('POSTED', 'PARTIALLY_PAID')
        ${branchCond('i."branchId"', scope)}`);

    // ---- Inventory ----
    const [stock] = await this.prisma.$queryRaw<{ value: Prisma.Decimal }[]>(S`
      SELECT COALESCE(SUM(ib."totalValue"), 0) AS value
      FROM inventory_balances ib
      JOIN locations l ON l.id = ib."locationId"
      JOIN products p ON p.id = ib."productId"
      WHERE ib."businessId" = ${businessId}::uuid
        ${branchCond('l."branchId"', scope)} ${categoryCond('p."categoryId"', q.categoryId)}`);
    // Stock value when the period began = today's value minus every movement since then.
    const [sinceStart] = await this.prisma.$queryRaw<{ value: Prisma.Decimal }[]>(S`
      SELECT COALESCE(SUM(sm."totalCost"), 0) AS value
      FROM stock_movements sm JOIN products p ON p.id = sm."productId"
      WHERE sm."businessId" = ${businessId}::uuid AND sm."occurredAt" >= ${period.gte}
        ${branchCond('sm."branchId"', scope)} ${categoryCond('p."categoryId"', q.categoryId)}`);
    const [levels] = await this.prisma.$queryRaw<{ products: bigint; low: bigint; out: bigint }[]>(S`
      SELECT COUNT(*) AS products,
             COUNT(*) FILTER (WHERE COALESCE(b.qty, 0) > 0 AND COALESCE(b.qty, 0) <= p."reorderLevel") AS low,
             COUNT(*) FILTER (WHERE p."trackInventory" AND COALESCE(b.qty, 0) <= 0) AS out
      FROM products p
      LEFT JOIN (
        SELECT ib."productId", SUM(ib.quantity) AS qty
        FROM inventory_balances ib JOIN locations l ON l.id = ib."locationId"
        WHERE ib."businessId" = ${businessId}::uuid ${branchCond('l."branchId"', scope)}
        GROUP BY ib."productId"
      ) b ON b."productId" = p.id
      WHERE p."businessId" = ${businessId}::uuid AND p.status = 'ACTIVE'
        ${categoryCond('p."categoryId"', q.categoryId)}`);
    const [expiring] = await this.prisma.$queryRaw<{ count: bigint; value: Prisma.Decimal }[]>(S`
      SELECT COUNT(DISTINCT il."productId") AS count, COALESCE(SUM(il."remainingQuantity" * il."unitCost"), 0) AS value
      FROM inventory_layers il JOIN locations l ON l.id = il."locationId"
      WHERE il."businessId" = ${businessId}::uuid AND il."remainingQuantity" > 0
        AND il."expiryDate" IS NOT NULL AND il."expiryDate" <= ${addDays(today, 30)}::date
        ${branchCond('l."branchId"', scope)}`);
    const [damaged] = await this.prisma.$queryRaw<{ value: Prisma.Decimal }[]>(S`
      SELECT COALESCE(SUM(ABS(sm."totalCost")), 0) AS value
      FROM stock_movements sm
      WHERE sm."businessId" = ${businessId}::uuid AND sm.type IN ('DAMAGE', 'EXPIRY', 'LOSS')
        AND sm."occurredAt" >= ${period.gte} AND sm."occurredAt" < ${period.lt}
        ${branchCond('sm."branchId"', scope)}`);

    // ---- Inventory statistics: the last 12 months of stock in, stock out and closing value ----
    const monthStarts: string[] = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 - i, 1));
      monthStarts.push(d.toISOString().slice(0, 10));
    }
    const statsRange = localRange(monthStarts[0]!, today, tz);
    const statRows = await this.prisma.$queryRaw<{ month: string; inQty: Prisma.Decimal; outQty: Prisma.Decimal; inValue: Prisma.Decimal; outValue: Prisma.Decimal; net: Prisma.Decimal }[]>(S`
      SELECT to_char(sm."occurredAt" AT TIME ZONE ${tz}, 'YYYY-MM') AS month,
             COALESCE(SUM(sm.quantity) FILTER (WHERE sm.quantity > 0), 0) AS "inQty",
             COALESCE(-SUM(sm.quantity) FILTER (WHERE sm.quantity < 0), 0) AS "outQty",
             COALESCE(SUM(sm."totalCost") FILTER (WHERE sm.quantity > 0), 0) AS "inValue",
             COALESCE(-SUM(sm."totalCost") FILTER (WHERE sm.quantity < 0), 0) AS "outValue",
             COALESCE(SUM(sm."totalCost"), 0) AS net
      FROM stock_movements sm JOIN products p ON p.id = sm."productId"
      WHERE sm."businessId" = ${businessId}::uuid AND sm."occurredAt" >= ${statsRange.gte}
        ${branchCond('sm."branchId"', scope)} ${categoryCond('p."categoryId"', q.categoryId)}
      GROUP BY 1`);
    const statByMonth = new Map(statRows.map((r) => [r.month, r]));
    // Closing value of each month = today's value minus everything that moved after that month.
    let after = dec(0);
    const inventoryStats = monthStarts.slice().reverse().map((start) => {
      const r = statByMonth.get(start.slice(0, 7));
      const closing = dec(stock.value).minus(after);
      after = after.plus(dec(r?.net));
      return {
        month: start.slice(0, 7),
        stockIn: dec(r?.inQty).toString(), stockOut: dec(r?.outQty).toString(),
        stockInValue: fin(m(r?.inValue)), stockOutValue: fin(m(r?.outValue)), stockValue: fin(m(closing)),
      };
    }).reverse();
    const [productsBefore] = await this.prisma.$queryRaw<{ count: bigint }[]>(S`
      SELECT COUNT(*) AS count FROM products p
      WHERE p."businessId" = ${businessId}::uuid AND p.status = 'ACTIVE' AND p."createdAt" < ${monthRange.gte}
        ${categoryCond('p."categoryId"', q.categoryId)}`);
    // Products worth acting on when there are no sales yet: the biggest stock holdings.
    const stockLeaders = await this.prisma.$queryRaw<{ id: string; name: string; sku: string; retailPrice: Prisma.Decimal; quantity: Prisma.Decimal; unit: string }[]>(S`
      SELECT p.id, p.name, p.sku, p."retailPrice", SUM(ib.quantity) AS quantity, u.abbreviation AS unit
      FROM products p
      JOIN inventory_balances ib ON ib."productId" = p.id
      JOIN locations l ON l.id = ib."locationId"
      JOIN units_of_measure u ON u.id = p."baseUnitId"
      WHERE p."businessId" = ${businessId}::uuid AND p.status = 'ACTIVE' AND ib.quantity > 0
        ${branchCond('l."branchId"', scope)} ${categoryCond('p."categoryId"', q.categoryId)}
      GROUP BY p.id, u.abbreviation ORDER BY SUM(ib."totalValue") DESC LIMIT 3`);

    // ---- Trend (daily sales across the period, gaps filled) ----
    const trendRows = await this.prisma.$queryRaw<{ day: string; total: Prisma.Decimal; count: bigint }[]>(S`
      SELECT to_char(s."saleDate" AT TIME ZONE ${tz}, 'YYYY-MM-DD') AS day, SUM(s.total) AS total, COUNT(*) AS count
      FROM sales s
      WHERE s."businessId" = ${businessId}::uuid AND s.status = 'COMPLETED'
        AND s."saleDate" >= ${period.gte} AND s."saleDate" < ${period.lt}
        ${branchCond('s."branchId"', scope)}
      GROUP BY 1 ORDER BY 1`);
    const byDay = new Map(trendRows.map((r) => [r.day, r]));
    const trend: { date: string; total: string; count: number }[] = [];
    for (let d = from, i = 0; d <= to && i < 400; d = addDays(d, 1), i++) {
      const r = byDay.get(d);
      trend.push({ date: d, total: m(r?.total), count: n(r?.count) });
    }

    // ---- Rankings ----
    const topProducts = await this.prisma.$queryRaw<{ id: string; name: string; sku: string; retailPrice: Prisma.Decimal; orders: bigint; quantity: Prisma.Decimal; revenue: Prisma.Decimal; profit: Prisma.Decimal }[]>(S`
      SELECT p.id, p.name, p.sku, p."retailPrice", COUNT(DISTINCT s.id) AS orders, SUM(si."baseQuantity") AS quantity, SUM(si."netAmount") AS revenue,
             SUM(si."netAmount" - si."costTotal") AS profit
      FROM sale_items si JOIN sales s ON s.id = si."saleId" JOIN products p ON p.id = si."productId"
      WHERE s."businessId" = ${businessId}::uuid AND s.status = 'COMPLETED'
        AND s."saleDate" >= ${period.gte} AND s."saleDate" < ${period.lt}
        ${branchCond('s."branchId"', scope)} ${categoryCond('p."categoryId"', q.categoryId)}
      GROUP BY p.id ORDER BY revenue DESC LIMIT 8`);
    const slowMoving = await this.prisma.$queryRaw<{ id: string; name: string; sku: string; quantity: Prisma.Decimal; value: Prisma.Decimal; lastSold: Date | null }[]>(S`
      SELECT p.id, p.name, p.sku, SUM(ib.quantity) AS quantity, SUM(ib."totalValue") AS value,
             (SELECT MAX(s2."saleDate") FROM sale_items si2 JOIN sales s2 ON s2.id = si2."saleId"
               WHERE si2."productId" = p.id AND s2.status = 'COMPLETED') AS "lastSold"
      FROM products p
      JOIN inventory_balances ib ON ib."productId" = p.id
      JOIN locations l ON l.id = ib."locationId"
      WHERE p."businessId" = ${businessId}::uuid AND p.status = 'ACTIVE' AND ib.quantity > 0
        ${branchCond('l."branchId"', scope)} ${categoryCond('p."categoryId"', q.categoryId)}
        AND NOT EXISTS (
          SELECT 1 FROM sale_items si JOIN sales s ON s.id = si."saleId"
          WHERE si."productId" = p.id AND s.status = 'COMPLETED' AND s."saleDate" >= ${localRange(addDays(today, -30), today, tz).gte}
        )
      GROUP BY p.id ORDER BY value DESC LIMIT 8`);
    const branches = await this.prisma.$queryRaw<{ id: string; name: string; sales: Prisma.Decimal; count: bigint; profit: Prisma.Decimal }[]>(S`
      SELECT b.id, b.name, COALESCE(SUM(s.total), 0) AS sales, COUNT(s.id) AS count,
             COALESCE((SELECT SUM(si."netAmount" - si."costTotal") FROM sale_items si JOIN sales s3 ON s3.id = si."saleId"
                        WHERE s3."branchId" = b.id AND s3.status = 'COMPLETED' AND s3."saleDate" >= ${period.gte} AND s3."saleDate" < ${period.lt}), 0) AS profit
      FROM branches b
      LEFT JOIN sales s ON s."branchId" = b.id AND s.status = 'COMPLETED' AND s."saleDate" >= ${period.gte} AND s."saleDate" < ${period.lt}
      WHERE b."businessId" = ${businessId}::uuid AND b."isActive" ${branchCond('b.id', scope)}
      GROUP BY b.id ORDER BY sales DESC`);
    const cashiers = await this.prisma.$queryRaw<{ id: string; name: string; sales: Prisma.Decimal; count: bigint }[]>(S`
      SELECT u.id, u."fullName" AS name, SUM(s.total) AS sales, COUNT(*) AS count
      FROM sales s JOIN users u ON u.id = s."cashierId"
      WHERE s."businessId" = ${businessId}::uuid AND s.status = 'COMPLETED'
        AND s."saleDate" >= ${period.gte} AND s."saleDate" < ${period.lt}
        ${branchCond('s."branchId"', scope)}
      GROUP BY u.id ORDER BY sales DESC LIMIT 8`);

    // ---- Activity ----
    const branchWhere = scope ? { branchId: { in: scope } } : {};
    const [recentSales, recentPurchases, pendingApprovals, pendingCount] = await Promise.all([
      this.prisma.sale.findMany({
        where: { businessId, ...branchWhere },
        orderBy: { saleDate: 'desc' },
        take: 8,
        select: { id: true, number: true, saleDate: true, total: true, paymentStatus: true, status: true, kind: true, customer: { select: { name: true } } },
      }),
      this.prisma.goodsReceipt.findMany({
        where: { businessId, status: 'POSTED', ...branchWhere },
        orderBy: { receivedAt: 'desc' },
        take: 6,
        select: { id: true, number: true, receivedAt: true, total: true, supplier: { select: { name: true } } },
      }),
      this.prisma.approvalRequest.findMany({
        where: { businessId, status: 'PENDING', ...(scope ? { OR: [{ branchId: null }, { branchId: { in: scope } }] } : {}) },
        orderBy: { requestedAt: 'desc' },
        take: 6,
      }),
      this.prisma.approvalRequest.count({ where: { businessId, status: 'PENDING', ...(scope ? { OR: [{ branchId: null }, { branchId: { in: scope } }] } : {}) } }),
    ]);

    // Recent activity from the audit trail: everyone sees their own; auditors see the whole business.
    const activity = await this.prisma.auditLog.findMany({
      where: {
        businessId,
        NOT: [{ action: { startsWith: 'auth.' } }],
        ...(ctx.can('audit.view') ? {} : { userId: ctx.userId }),
        ...(scope ? { OR: [{ branchId: null }, { branchId: { in: scope } }] } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 6,
      select: { id: true, action: true, entityType: true, summary: true, createdAt: true, userId: true },
    });
    const actors = await this.prisma.user.findMany({ where: { id: { in: [...new Set(activity.map((a) => a.userId).filter((v): v is string => !!v))] } }, select: { id: true, fullName: true } });
    const actorName = new Map(actors.map((u) => [u.id, u.fullName]));
    const settings = await this.prisma.businessSettings.findUnique({ where: { businessId }, select: { monthlySalesTarget: true } });

    const margin = netRevenue.isZero() ? '0.0' : grossProfit.div(netRevenue).times(100).toFixed(1);

    return {
      range: { from, to, today },
      branchId: q.branchId ?? null,
      showFinancials,
      sales: {
        today: salesToday, week: salesWeek, month: salesMonth, period: salesPeriod,
        previous: { ...salesPrevious, from: previous.from, to: previous.to },
        averageBasket: salesPeriod.count ? money(dec(salesPeriod.total).div(salesPeriod.count)).toFixed(2) : '0.00',
      },
      financials: fin({
        netRevenue: m(netRevenue), costOfSales: m(cogs), grossProfit: m(grossProfit), grossMargin: margin,
        operatingExpenses: m(opex.total), netProfit: m(netProfit),
        receivables: m(receivables.total), receivableInvoices: n(receivables.count),
        payables: m(payables.total), payablesOverdue: m(payables.overdue),
      }),
      inventory: {
        stockValue: fin(m(stock.value)),
        stockValueAtStart: fin(m(dec(stock.value).minus(dec(sinceStart.value)))),
        products: n(levels.products), productsAtMonthStart: n(productsBefore.count), lowStock: n(levels.low), outOfStock: n(levels.out),
        expiringSoon: n(expiring.count), expiringValue: fin(m(expiring.value)),
        damagedValue: fin(m(damaged.value)),
      },
      trend,
      topProducts: topProducts.map((p) => ({ ...p, retailPrice: m(p.retailPrice), orders: n(p.orders), quantity: dec(p.quantity).toString(), revenue: m(p.revenue), profit: fin(m(p.profit)) })),
      stockLeaders: stockLeaders.map((p) => ({ ...p, retailPrice: m(p.retailPrice), quantity: dec(p.quantity).toString() })),
      inventoryStats,
      slowMoving: slowMoving.map((p) => ({ ...p, quantity: dec(p.quantity).toString(), value: fin(m(p.value)) })),
      branches: branches.map((b) => ({ ...b, sales: m(b.sales), count: n(b.count), profit: fin(m(b.profit)) })),
      cashiers: cashiers.map((c) => ({ ...c, sales: m(c.sales), count: n(c.count) })),
      recentSales,
      recentPurchases,
      approvals: { pending: pendingCount, items: pendingApprovals },
      activity: activity.map(({ userId, ...a }) => ({ ...a, userName: userId ? actorName.get(userId) ?? 'Unknown' : 'System' })),
      target: { monthly: settings?.monthlySalesTarget ? m(settings.monthlySalesTarget) : null, achieved: salesMonth.total, count: salesMonth.count },
    };
  }
}
