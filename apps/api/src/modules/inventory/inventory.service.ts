import { HttpStatus, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import type { openingStockSchema, stockAdjustmentSchema } from '@bunora/shared';
import { Prisma, type StockMovementType } from '../../generated/prisma/client';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../common/audit.service';
import { SequenceService } from '../../common/sequence.service';
import { PostingService } from '../../common/accounting/posting.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { BusinessRuleError, Forbidden, NotFound } from '../../common/http/errors';
import { paginate, toPage, type ListQuery } from '../../common/http/pagination';
import { dateOnly, localDateString, localRange, startOfLocalDay } from '../../common/util/dates';
import { dec, money, sum, unitCost, ZERO } from '../../common/util/money';
import { StockLedgerService } from './stock-ledger.service';
import { locationScope, usableLocation } from './scope';

type OpeningStock = z.output<typeof openingStockSchema>;
type Adjustment = z.output<typeof stockAdjustmentSchema>;

const OUT_TYPE: Record<Adjustment['reason'], StockMovementType> = { DAMAGE: 'DAMAGE', EXPIRY: 'EXPIRY', LOSS: 'LOSS', CORRECTION: 'ADJUSTMENT_OUT' };
const LOSS_ACCOUNT: Record<string, string> = { DAMAGE: 'inventory_damage', EXPIRY: 'inventory_damage', LOSS: 'inventory_loss', CORRECTION: 'inventory_loss', STOCK_COUNT: 'inventory_loss' };

const ADJUSTMENT_INCLUDE = {
  location: { select: { id: true, name: true, code: true, branch: { select: { id: true, name: true } } } },
  items: { include: { product: { select: { id: true, name: true, sku: true, baseUnit: { select: { abbreviation: true } } } } } },
} satisfies Prisma.StockAdjustmentInclude;

/** Stock documents can carry hundreds of lines; give them longer than the default transaction. */
const DOCUMENT_TX_TIMEOUT = 120_000;

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequenceService,
    private readonly posting: PostingService,
    private readonly ledger: StockLedgerService,
  ) {}

  private canCost(ctx: AuthContext) {
    return ctx.can('products.costs.view');
  }

  /** Products that may hold stock, keyed by id. All must belong to the business and track inventory. */
  private async stockProducts(tx: Tx, ctx: AuthContext, ids: string[]) {
    const products = await tx.product.findMany({
      where: { id: { in: ids }, businessId: ctx.businessId },
      select: { id: true, name: true, status: true, trackInventory: true, trackBatches: true, costPrice: true, baseUnit: { select: { allowsDecimal: true, name: true } } },
    });
    const map = new Map(products.map((p) => [p.id, p]));
    ids.forEach((id, i) => {
      const p = map.get(id);
      const err = (msg: string) => new BusinessRuleError('INVALID_PRODUCT', msg, HttpStatus.UNPROCESSABLE_ENTITY, { fieldErrors: { [`items.${i}.productId`]: msg } });
      if (!p) throw err('Choose a product from the list.');
      if (!p.trackInventory) throw err(`${p.name} does not track stock.`);
      if (p.status === 'ARCHIVED') throw err(`${p.name} is archived.`);
    });
    return map;
  }

  private checkWholeUnits(p: { name: string; baseUnit: { allowsDecimal: boolean; name: string } }, quantity: string, i: number, field: string) {
    if (!p.baseUnit.allowsDecimal && !dec(quantity).isInteger()) {
      const msg = `${p.name} is counted in whole ${p.baseUnit.name.toLowerCase()}s.`;
      throw new BusinessRuleError('WHOLE_UNITS', msg, HttpStatus.UNPROCESSABLE_ENTITY, { fieldErrors: { [`items.${i}.${field}`]: msg } });
    }
  }

  /** The business-local date to record against, refusing future dates. */
  private accountingDate(ctx: AuthContext, ymd?: string) {
    const today = localDateString(new Date(), ctx.timezone);
    const date = ymd ?? today;
    if (date > today) throw new BusinessRuleError('FUTURE_DATE', 'Stock cannot be recorded for a future date.', HttpStatus.UNPROCESSABLE_ENTITY, { fieldErrors: { date: 'Choose today or an earlier date.' } });
    // Today: the actual time. Earlier days: midday local time, so reports put it on the right day.
    const occurredAt = date === today ? new Date() : new Date(startOfLocalDay(date, ctx.timezone).getTime() + 12 * 3600_000);
    return { date, occurredAt };
  }

  // ------------------------------------------------------------------
  // Opening stock
  // ------------------------------------------------------------------

  /**
   * Records the stock a business already holds when it starts using Bunora.
   * Posts immediately: Dr Inventory / Cr Opening Balance Equity.
   * Refused for a product that already has stock history at the location —
   * later changes go through adjustments, which leave an approval trail.
   */
  async recordOpeningStock(ctx: AuthContext, input: OpeningStock) {
    const { date, occurredAt } = this.accountingDate(ctx, input.date);
    return this.prisma.tx(async (tx) => {
      const location = await usableLocation(tx, ctx, input.locationId);
      const ids = input.items.map((i) => i.productId);
      if (new Set(ids).size !== ids.length) throw new BusinessRuleError('DUPLICATE_PRODUCT', 'Each product can appear only once.');
      const products = await this.stockProducts(tx, ctx, ids);
      input.items.forEach((it, i) => this.checkWholeUnits(products.get(it.productId)!, it.quantity, i, 'quantity'));
      const existing = await tx.stockMovement.findMany({ where: { locationId: location.id, productId: { in: ids } }, select: { productId: true }, distinct: ['productId'] });
      if (existing.length) {
        const names = existing.map((e) => products.get(e.productId)!.name).join(', ');
        throw new BusinessRuleError('STOCK_HISTORY_EXISTS', `Opening stock can only be recorded once per location. ${names} already ${existing.length === 1 ? 'has' : 'have'} stock history at ${location.name}; use a stock adjustment instead.`, HttpStatus.CONFLICT);
      }

      const number = await this.sequences.next(tx, ctx.businessId, 'STOCK_ADJUSTMENT');
      const doc = await tx.stockAdjustment.create({
        data: {
          businessId: ctx.businessId, branchId: location.branchId, locationId: location.id, number, reason: 'OPENING', status: 'POSTED',
          notes: input.notes ?? 'Opening stock', requestedById: ctx.userId, approvedById: ctx.userId, postedAt: new Date(),
          items: { create: input.items.map((it) => ({ productId: it.productId, quantityChange: it.quantity, unitCost: it.unitCost, batchNumber: it.batchNumber ?? null, expiryDate: it.expiryDate ? dateOnly(it.expiryDate) : null })) },
        },
      });

      let total = ZERO;
      for (const it of input.items) {
        const r = await this.ledger.receive(tx, {
          businessId: ctx.businessId, branchId: location.branchId, locationId: location.id, productId: it.productId,
          type: 'OPENING', referenceType: 'StockAdjustment', referenceId: doc.id, occurredAt, createdById: ctx.userId,
          quantity: it.quantity, unitCost: it.unitCost, batchNumber: it.batchNumber, expiryDate: it.expiryDate ? dateOnly(it.expiryDate) : null, note: 'Opening stock',
        });
        total = total.plus(r.totalCost);
        if (dec(it.unitCost).gt(0)) await tx.product.update({ where: { id: it.productId }, data: { costPrice: it.unitCost } });
      }

      const journal = await this.posting.post(tx, {
        businessId: ctx.businessId, branchId: location.branchId, date, source: 'OPENING_BALANCE', sourceId: doc.id, sourceNumber: number,
        description: `Opening stock at ${location.name} (${number})`, createdById: ctx.userId, approvedById: ctx.userId,
        lines: [
          { account: { systemKey: 'inventory' }, debit: total, description: 'Opening stock' },
          { account: { systemKey: 'opening_equity' }, credit: total, description: 'Opening stock' },
        ],
      });
      if (journal) await tx.stockAdjustment.update({ where: { id: doc.id }, data: { journalEntryId: journal.id } });
      await this.audit.log(ctx, {
        action: 'inventory.opening_stock', entityType: 'StockAdjustment', entityId: doc.id, branchId: location.branchId,
        summary: `Recorded opening stock ${number} at ${location.name}: ${input.items.length} product(s), value ${money(total).toFixed(2)}`,
        after: { number, items: input.items, journal: journal?.number },
      }, tx);
      return this.getAdjustment(ctx, doc.id, tx);
    }, { timeout: DOCUMENT_TX_TIMEOUT });
  }

  // ------------------------------------------------------------------
  // Adjustments
  // ------------------------------------------------------------------

  /**
   * Creates a stock adjustment. If the business requires approval (approval
   * rule STOCK_ADJUSTMENT, optionally above a value threshold) and the
   * requester cannot approve adjustments, it waits for approval; otherwise
   * it posts at once.
   */
  async createAdjustment(ctx: AuthContext, input: Adjustment) {
    return this.prisma.tx(async (tx) => {
      const location = await usableLocation(tx, ctx, input.locationId);
      const products = await this.stockProducts(tx, ctx, input.items.map((i) => i.productId));
      input.items.forEach((it, i) => this.checkWholeUnits(products.get(it.productId)!, it.quantityChange.replace('-', ''), i, 'quantityChange'));
      if (input.items.some((i) => dec(i.quantityChange).gt(0) && i.unitCost !== undefined) && !this.canCost(ctx)) {
        throw new Forbidden('Setting a cost for added stock needs the “View product costs” permission. Leave the cost blank to use the current average cost.');
      }

      // Estimated value, for the approval threshold.
      const balances = await tx.inventoryBalance.findMany({ where: { locationId: location.id, productId: { in: [...products.keys()] } } });
      const avg = new Map(balances.map((b) => [b.productId, b.averageCost]));
      const estimate = money(sum(input.items.map((it) => {
        const p = products.get(it.productId)!;
        const cost = it.unitCost ?? (avg.get(it.productId)?.gt(0) ? avg.get(it.productId)! : p.costPrice);
        return dec(it.quantityChange).abs().times(cost);
      })));
      const rule = await tx.approvalRule.findUnique({ where: { businessId_type: { businessId: ctx.businessId, type: 'STOCK_ADJUSTMENT' } } });
      const needsApproval = !!rule?.enabled && (rule.thresholdAmount === null || estimate.gt(rule.thresholdAmount)) && !ctx.can('inventory.adjust.approve');

      const number = await this.sequences.next(tx, ctx.businessId, 'STOCK_ADJUSTMENT');
      const doc = await tx.stockAdjustment.create({
        data: {
          businessId: ctx.businessId, branchId: location.branchId, locationId: location.id, number, reason: input.reason,
          status: needsApproval ? 'PENDING_APPROVAL' : 'DRAFT', notes: input.notes ?? null, requestedById: ctx.userId,
          items: {
            create: input.items.map((it) => ({
              productId: it.productId, quantityChange: it.quantityChange, unitCost: it.unitCost ?? 0, note: it.note ?? null,
              batchNumber: it.batchNumber ?? null, expiryDate: it.expiryDate ? dateOnly(it.expiryDate) : null,
            })),
          },
        },
      });
      await this.audit.log(ctx, {
        action: 'inventory.adjustment_requested', entityType: 'StockAdjustment', entityId: doc.id, branchId: location.branchId,
        summary: `Requested stock adjustment ${number} (${input.reason.toLowerCase()}) at ${location.name}, est. value ${estimate.toFixed(2)}`,
        after: input,
      }, tx);

      if (needsApproval) {
        await tx.approvalRequest.create({
          data: {
            businessId: ctx.businessId, branchId: location.branchId, type: 'STOCK_ADJUSTMENT', entityType: 'StockAdjustment', entityId: doc.id,
            summary: `${number}: ${input.reason.toLowerCase()} at ${location.name}, ${input.items.length} product(s)`, amount: estimate, requestedById: ctx.userId,
          },
        });
      } else {
        await this.postAdjustment(tx, ctx, doc.id);
      }
      return this.getAdjustment(ctx, doc.id, tx);
    }, { timeout: DOCUMENT_TX_TIMEOUT });
  }

  /** Posts the adjustment to the stock ledger and the general ledger. */
  private async postAdjustment(tx: Tx, ctx: AuthContext, id: string) {
    const doc = await tx.stockAdjustment.findUniqueOrThrow({ where: { id }, include: { items: { include: { product: { select: { name: true, costPrice: true } } } }, location: true } });
    const { date, occurredAt } = this.accountingDate(ctx);
    let gains = ZERO;
    let losses = ZERO;
    for (const it of doc.items) {
      const base = {
        businessId: doc.businessId, branchId: doc.branchId, locationId: doc.locationId, productId: it.productId,
        referenceType: 'StockAdjustment', referenceId: doc.id, occurredAt, createdById: ctx.userId,
        batchNumber: it.batchNumber, expiryDate: it.expiryDate, note: it.note ?? doc.notes,
      };
      if (it.quantityChange.gt(0)) {
        let cost = it.unitCost;
        if (cost.isZero()) {
          const bal = await tx.inventoryBalance.findUnique({ where: { productId_locationId: { productId: it.productId, locationId: doc.locationId } } });
          cost = bal?.averageCost.gt(0) ? bal.averageCost : it.product.costPrice;
        }
        const r = await this.ledger.receive(tx, { ...base, type: 'ADJUSTMENT_IN', quantity: it.quantityChange, unitCost: cost });
        gains = gains.plus(r.totalCost);
        await tx.stockAdjustmentItem.update({ where: { id: it.id }, data: { unitCost: unitCost(cost) } });
      } else {
        const r = await this.ledger.issue(tx, { ...base, type: OUT_TYPE[doc.reason as Adjustment['reason']] ?? 'ADJUSTMENT_OUT', quantity: it.quantityChange.abs(), productName: it.product.name });
        losses = losses.plus(r.totalCost);
        await tx.stockAdjustmentItem.update({ where: { id: it.id }, data: { unitCost: r.unitCost } });
      }
    }
    const journal = await this.posting.post(tx, {
      businessId: doc.businessId, branchId: doc.branchId, date, source: 'STOCK_ADJUSTMENT', sourceId: doc.id, sourceNumber: doc.number,
      description: `Stock adjustment ${doc.number} (${doc.reason.toLowerCase()}) at ${doc.location.name}`,
      createdById: doc.requestedById, approvedById: ctx.userId,
      lines: [
        { account: { systemKey: 'inventory' }, debit: gains, description: 'Stock added' },
        { account: { systemKey: 'inventory_gain' }, credit: gains, description: 'Stock added' },
        { account: { systemKey: LOSS_ACCOUNT[doc.reason] ?? 'inventory_loss' }, debit: losses, description: 'Stock written off' },
        { account: { systemKey: 'inventory' }, credit: losses, description: 'Stock written off' },
      ],
    });
    await tx.stockAdjustment.update({
      where: { id },
      data: { status: 'POSTED', approvedById: ctx.userId, postedAt: new Date(), journalEntryId: journal?.id ?? null },
    });
    await this.audit.log(ctx, {
      action: 'inventory.adjustment_posted', entityType: 'StockAdjustment', entityId: id, branchId: doc.branchId,
      summary: `Posted stock adjustment ${doc.number}: ${[gains.gt(0) && `stock added worth ${money(gains).toFixed(2)}`, losses.gt(0) && `stock removed worth ${money(losses).toFixed(2)}`].filter(Boolean).join(', ') || 'no change in value'}${journal ? ` (journal ${journal.number})` : ''}`,
    }, tx);
  }

  private async loadForDecision(tx: Tx, ctx: AuthContext, id: string) {
    const doc = await tx.stockAdjustment.findFirst({ where: { id, businessId: ctx.businessId } });
    if (!doc) throw new NotFound('Stock adjustment');
    ctx.assertBranch(doc.branchId);
    // Serialise concurrent decisions on the same document.
    await tx.$queryRaw`SELECT id FROM stock_adjustments WHERE id = ${id}::uuid FOR UPDATE`;
    const fresh = await tx.stockAdjustment.findUniqueOrThrow({ where: { id } });
    if (fresh.status !== 'PENDING_APPROVAL') throw new BusinessRuleError('NOT_PENDING', `This adjustment is already ${fresh.status.toLowerCase().replace('_', ' ')}.`, HttpStatus.CONFLICT);
    if (fresh.requestedById === ctx.userId) throw new Forbidden('You cannot approve or reject your own adjustment.', 'SELF_APPROVAL');
    return fresh;
  }

  async approveAdjustment(ctx: AuthContext, id: string, comment?: string) {
    return this.prisma.tx(async (tx) => {
      await this.loadForDecision(tx, ctx, id);
      await this.postAdjustment(tx, ctx, id);
      await tx.approvalRequest.updateMany({ where: { entityType: 'StockAdjustment', entityId: id, status: 'PENDING' }, data: { status: 'APPROVED', decidedById: ctx.userId, decidedAt: new Date(), comment: comment ?? null } });
      return this.getAdjustment(ctx, id, tx);
    }, { timeout: DOCUMENT_TX_TIMEOUT });
  }

  async rejectAdjustment(ctx: AuthContext, id: string, comment: string) {
    return this.prisma.tx(async (tx) => {
      const doc = await this.loadForDecision(tx, ctx, id);
      await tx.stockAdjustment.update({ where: { id }, data: { status: 'REJECTED', approvedById: ctx.userId } });
      await tx.approvalRequest.updateMany({ where: { entityType: 'StockAdjustment', entityId: id, status: 'PENDING' }, data: { status: 'REJECTED', decidedById: ctx.userId, decidedAt: new Date(), comment } });
      await this.audit.log(ctx, { action: 'inventory.adjustment_rejected', entityType: 'StockAdjustment', entityId: id, branchId: doc.branchId, summary: `Rejected stock adjustment ${doc.number}: ${comment}` }, tx);
      return this.getAdjustment(ctx, id, tx);
    }, { timeout: DOCUMENT_TX_TIMEOUT });
  }

  async listAdjustments(ctx: AuthContext, q: ListQuery & { status?: string; branchId?: string; locationId?: string; reason?: string }) {
    const scope = await locationScope(this.prisma, ctx, q);
    const where: Prisma.StockAdjustmentWhereInput = {
      businessId: ctx.businessId,
      ...(scope ? { locationId: { in: scope } } : {}),
      ...(q.status ? { status: q.status as Prisma.StockAdjustmentWhereInput['status'] } : {}),
      ...(q.reason ? { reason: q.reason as Prisma.StockAdjustmentWhereInput['reason'] } : {}),
      ...(q.search ? { OR: [{ number: { contains: q.search, mode: 'insensitive' } }, { notes: { contains: q.search, mode: 'insensitive' } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.stockAdjustment.findMany({
        where, orderBy: { createdAt: 'desc' }, ...paginate(q),
        include: { location: { select: { name: true, branch: { select: { name: true } } } }, _count: { select: { items: true } } },
      }),
      this.prisma.stockAdjustment.count({ where }),
    ]);
    const users = await this.userNames(rows.flatMap((r) => [r.requestedById, r.approvedById]));
    return toPage(rows.map(({ _count, ...r }) => ({ ...r, itemCount: _count.items, requestedBy: users.get(r.requestedById) ?? null, approvedBy: r.approvedById ? users.get(r.approvedById) ?? null : null })), total, q);
  }

  async getAdjustment(ctx: AuthContext, id: string, tx: Tx | PrismaService = this.prisma) {
    const doc = await tx.stockAdjustment.findFirst({ where: { id, businessId: ctx.businessId }, include: ADJUSTMENT_INCLUDE });
    if (!doc) throw new NotFound('Stock adjustment');
    ctx.assertBranch(doc.branchId);
    const users = await this.userNames([doc.requestedById, doc.approvedById], tx);
    const approval = await tx.approvalRequest.findFirst({ where: { entityType: 'StockAdjustment', entityId: id }, orderBy: { requestedAt: 'desc' } });
    const journal = doc.journalEntryId && ctx.canAny('accounting.view', 'products.costs.view')
      ? await tx.journalEntry.findUnique({ where: { id: doc.journalEntryId }, select: { id: true, number: true, totalDebit: true } })
      : null;
    const canCost = this.canCost(ctx);
    return {
      ...doc,
      items: doc.items.map((i) => (canCost ? { ...i, value: money(i.quantityChange.times(i.unitCost)).toFixed(2) } : { ...i, unitCost: undefined })),
      requestedBy: users.get(doc.requestedById) ?? null,
      approvedBy: doc.approvedById ? users.get(doc.approvedById) ?? null : null,
      approval: approval && { status: approval.status, comment: approval.comment, decidedAt: approval.decidedAt },
      journal,
    };
  }

  private async userNames(ids: (string | null)[], db: Tx | PrismaService = this.prisma) {
    const unique = [...new Set(ids.filter((v): v is string => !!v))];
    const users = await db.user.findMany({ where: { id: { in: unique } }, select: { id: true, fullName: true } });
    return new Map(users.map((u) => [u.id, u.fullName]));
  }

  // ------------------------------------------------------------------
  // Read models
  // ------------------------------------------------------------------

  /** Locations the user may see or post stock to (for pickers). */
  async locations(ctx: AuthContext) {
    const scope = ctx.branchScope();
    return this.prisma.location.findMany({
      where: { businessId: ctx.businessId, isActive: true, branch: { isActive: true }, ...(scope ? { branchId: { in: scope } } : {}) },
      select: { id: true, name: true, code: true, type: true, isDefault: true, branch: { select: { id: true, name: true, isHeadOffice: true } } },
      orderBy: [{ branch: { isHeadOffice: 'desc' } }, { branch: { name: 'asc' } }, { isDefault: 'desc' }, { name: 'asc' }],
    });
  }

  /** Stock on hand per product and location. */
  async balances(ctx: AuthContext, q: ListQuery & { branchId?: string; locationId?: string; productId?: string; categoryId?: string; nonZero?: boolean }) {
    const scope = await locationScope(this.prisma, ctx, q);
    const where: Prisma.InventoryBalanceWhereInput = {
      businessId: ctx.businessId,
      ...(scope ? { locationId: { in: scope } } : {}),
      ...(q.productId ? { productId: q.productId } : {}),
      ...(q.nonZero ? { quantity: { not: 0 } } : {}),
      product: {
        ...(q.categoryId ? { OR: [{ categoryId: q.categoryId }, { category: { parentId: q.categoryId } }] } : {}),
        ...(q.search ? { AND: [{ OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { sku: { contains: q.search, mode: 'insensitive' } }, { barcode: q.search }] }] } : {}),
      },
    };
    const [rows, total, totals] = await Promise.all([
      this.prisma.inventoryBalance.findMany({
        where, ...paginate(q), orderBy: [{ product: { name: 'asc' } }, { location: { name: 'asc' } }],
        include: {
          product: { select: { id: true, name: true, sku: true, reorderLevel: true, status: true, baseUnit: { select: { abbreviation: true } } } },
          location: { select: { id: true, name: true, code: true, branch: { select: { id: true, name: true } } } },
        },
      }),
      this.prisma.inventoryBalance.count({ where }),
      this.prisma.inventoryBalance.aggregate({ where, _sum: { totalValue: true } }),
    ]);
    const canCost = this.canCost(ctx);
    const page = toPage(rows.map((b) => (canCost ? b : { ...b, averageCost: undefined, totalValue: undefined })), total, q);
    return { ...page, totalValue: canCost ? dec(totals._sum.totalValue).toFixed(2) : null };
  }

  /** The stock ledger: every movement, newest first. */
  async movements(ctx: AuthContext, q: ListQuery & { branchId?: string; locationId?: string; productId?: string; type?: string; from?: string; to?: string }) {
    const scope = await locationScope(this.prisma, ctx, q);
    const where: Prisma.StockMovementWhereInput = {
      businessId: ctx.businessId,
      ...(scope ? { locationId: { in: scope } } : {}),
      ...(q.productId ? { productId: q.productId } : {}),
      ...(q.type ? { type: q.type as StockMovementType } : {}),
      ...(q.from && q.to ? { occurredAt: localRange(q.from, q.to, ctx.timezone) } : {}),
      ...(q.search ? { product: { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { sku: { contains: q.search, mode: 'insensitive' } }] } } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.stockMovement.findMany({
        where, ...paginate(q), orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }],
        include: { product: { select: { id: true, name: true, sku: true, baseUnit: { select: { abbreviation: true } } } }, location: { select: { id: true, name: true } } },
      }),
      this.prisma.stockMovement.count({ where }),
    ]);
    const users = await this.userNames(rows.map((r) => r.createdById));
    const canCost = this.canCost(ctx);
    return toPage(rows.map((m) => ({ ...(canCost ? m : { ...m, unitCost: undefined, totalCost: undefined }), createdBy: m.createdById ? users.get(m.createdById) ?? null : null })), total, q);
  }

  /** Stock value by location (needs "View product costs"). */
  async valuation(ctx: AuthContext, q: { branchId?: string }) {
    if (!this.canCost(ctx)) throw new Forbidden('Stock valuation needs the “View product costs” permission.');
    const scope = await locationScope(this.prisma, ctx, q);
    const groups = await this.prisma.inventoryBalance.groupBy({
      by: ['locationId'],
      where: { businessId: ctx.businessId, ...(scope ? { locationId: { in: scope } } : {}) },
      _sum: { totalValue: true, quantity: true },
      _count: { productId: true },
    });
    const locations = await this.prisma.location.findMany({ where: { id: { in: groups.map((g) => g.locationId) } }, select: { id: true, name: true, code: true, branch: { select: { id: true, name: true } } } });
    const byId = new Map(locations.map((l) => [l.id, l]));
    const rows = groups.map((g) => ({ location: byId.get(g.locationId)!, products: g._count.productId, value: dec(g._sum.totalValue).toFixed(2) })).sort((a, b) => a.location.name.localeCompare(b.location.name));
    return { locations: rows, totalValue: sum(rows.map((r) => r.value)).toFixed(2) };
  }
}

