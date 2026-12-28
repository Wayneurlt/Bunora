import { HttpStatus, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import type { productSchema } from '@bunora/shared';
import { Prisma, type PriceType } from '../../generated/prisma/client';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../common/audit.service';
import { SequenceService } from '../../common/sequence.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { BusinessRuleError, Forbidden, NotFound } from '../../common/http/errors';
import { orderBy, paginate, toPage, type ListQuery } from '../../common/http/pagination';
import { dec } from '../../common/util/money';
import { locationScope } from '../inventory/scope';

export type ProductData = z.output<typeof productSchema>;
export interface ProductListQuery extends ListQuery {
  categoryId?: string; brandId?: string; status?: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED' | 'ALL';
  stock?: 'low' | 'out' | 'in'; branchId?: string; locationId?: string;
}

const PRICE_FIELDS = [
  ['retailPrice', 'RETAIL'], ['wholesalePrice', 'WHOLESALE'], ['distributorPrice', 'DISTRIBUTOR'], ['minimumPrice', 'MINIMUM'], ['costPrice', 'COST'],
] as const satisfies readonly (readonly [keyof ProductData, PriceType])[];

const DETAIL_INCLUDE = {
  category: { select: { id: true, name: true } },
  brand: { select: { id: true, name: true } },
  taxRate: { select: { id: true, name: true, code: true, rate: true, kind: true } },
  baseUnit: { select: { id: true, name: true, abbreviation: true, allowsDecimal: true } },
  units: { where: { isActive: true }, include: { unit: { select: { id: true, name: true, abbreviation: true } } }, orderBy: { conversionFactor: 'asc' } },
} satisfies Prisma.ProductInclude;

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequenceService,
  ) {}

  /** Strips purchase costs for users without "View product costs". */
  private redact<T extends Record<string, any>>(ctx: AuthContext, p: T): T {
    if (ctx.can('products.costs.view')) return p;
    const { costPrice: _c, stockValue: _v, averageCost: _a, ...rest } = p;
    return rest as T;
  }

  async list(ctx: AuthContext, q: ProductListQuery) {
    const scope = await locationScope(this.prisma, ctx, q);
    const where: Prisma.ProductWhereInput = {
      businessId: ctx.businessId,
      variantOfId: null,
      ...(q.status && q.status !== 'ALL' ? { status: q.status } : q.status === 'ALL' ? {} : { status: { not: 'ARCHIVED' } }),
      ...(q.categoryId ? { OR: [{ categoryId: q.categoryId }, { category: { parentId: q.categoryId } }] } : {}),
      ...(q.brandId ? { brandId: q.brandId } : {}),
      ...(q.search
        ? { AND: [{ OR: [
            { name: { contains: q.search, mode: 'insensitive' } }, { sku: { contains: q.search, mode: 'insensitive' } },
            { barcode: q.search }, { units: { some: { barcode: q.search } } },
          ] }] }
        : {}),
    };
    if (q.stock) {
      const ids = await this.idsByStock(ctx.businessId, scope, q.stock);
      where.id = { in: ids };
    }
    const [rows, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        include: { category: { select: { id: true, name: true } }, brand: { select: { id: true, name: true } }, baseUnit: { select: { id: true, abbreviation: true } }, taxRate: { select: { rate: true, isActive: true } } },
        orderBy: orderBy(q, ['name', 'sku', 'retailPrice', 'createdAt', 'updatedAt'] as const, 'name'),
        ...paginate(q),
      }),
      this.prisma.product.count({ where }),
    ]);
    const stock = await this.prisma.inventoryBalance.groupBy({
      by: ['productId'],
      where: { productId: { in: rows.map((r) => r.id) }, ...(scope ? { locationId: { in: scope } } : {}) },
      _sum: { quantity: true, totalValue: true },
    });
    const byProduct = new Map(stock.map((s) => [s.productId, s._sum]));
    return toPage(
      rows.map((p) => {
        const s = byProduct.get(p.id);
        const onHand = dec(s?.quantity);
        return this.redact(ctx, {
          ...p,
          onHand: onHand.toFixed(4),
          stockValue: dec(s?.totalValue).toFixed(2),
          stockStatus: !p.trackInventory ? 'untracked' : onHand.lte(0) ? 'out' : onHand.lte(p.reorderLevel) ? 'low' : 'ok',
        });
      }),
      total,
      q,
    );
  }

  /** Product ids by stock position across the given locations (null = whole business). */
  private async idsByStock(businessId: string, scope: string[] | null, filter: 'low' | 'out' | 'in') {
    const locFilter = scope ? Prisma.sql`AND ib."locationId" IN (${Prisma.join(scope.length ? scope.map((s) => Prisma.sql`${s}::uuid`) : [Prisma.sql`NULL`])})` : Prisma.empty;
    const having =
      filter === 'out' ? Prisma.sql`COALESCE(b.qty, 0) <= 0`
      : filter === 'low' ? Prisma.sql`COALESCE(b.qty, 0) > 0 AND COALESCE(b.qty, 0) <= p."reorderLevel"`
      : Prisma.sql`COALESCE(b.qty, 0) > 0`;
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT p.id FROM products p
      LEFT JOIN (
        SELECT ib."productId", SUM(ib.quantity) AS qty FROM inventory_balances ib
        WHERE ib."businessId" = ${businessId}::uuid ${locFilter}
        GROUP BY ib."productId"
      ) b ON b."productId" = p.id
      WHERE p."businessId" = ${businessId}::uuid AND p."trackInventory" = true AND ${having}`;
    return rows.map((r) => r.id);
  }

  async get(ctx: AuthContext, id: string) {
    const p = await this.prisma.product.findFirst({ where: { id, businessId: ctx.businessId }, include: DETAIL_INCLUDE });
    if (!p) throw new NotFound('Product');
    const scope = await locationScope(this.prisma, ctx, {});
    const [balances, movements, priceHistory] = await Promise.all([
      this.prisma.inventoryBalance.findMany({
        where: { productId: id, ...(scope ? { locationId: { in: scope } } : {}) },
        include: { location: { select: { id: true, name: true, code: true, type: true, branch: { select: { id: true, name: true } } } } },
        orderBy: { location: { name: 'asc' } },
      }),
      ctx.can('inventory.view')
        ? this.prisma.stockMovement.findMany({
            where: { productId: id, ...(scope ? { locationId: { in: scope } } : {}) },
            include: { location: { select: { name: true } } },
            orderBy: { occurredAt: 'desc' },
            take: 15,
          })
        : Promise.resolve([]),
      this.prisma.productPriceHistory.findMany({
        where: { productId: id, ...(ctx.can('products.costs.view') ? {} : { priceType: { not: 'COST' } }) },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
    ]);
    const canCost = ctx.can('products.costs.view');
    return this.redact(ctx, {
      ...p,
      stock: balances.map((b) => ({
        location: b.location,
        quantity: b.quantity,
        ...(canCost ? { averageCost: b.averageCost, totalValue: b.totalValue } : {}),
      })),
      movements: movements.map((m) => (canCost ? m : { ...m, unitCost: undefined, totalCost: undefined })),
      priceHistory,
    });
  }

  /** Finds a product by barcode or SKU (for scanners and quick entry). Packaging barcodes return that unit. */
  async lookup(ctx: AuthContext, code: string) {
    const c = code.trim();
    if (!c) throw new NotFound('Product');
    const byProduct = await this.prisma.product.findFirst({
      where: { businessId: ctx.businessId, status: 'ACTIVE', OR: [{ barcode: c }, { sku: c.toUpperCase() }] },
      include: DETAIL_INCLUDE,
    });
    if (byProduct) return { product: this.redact(ctx, byProduct), unit: null };
    const pu = await this.prisma.productUnit.findFirst({
      where: { barcode: c, isActive: true, product: { businessId: ctx.businessId, status: 'ACTIVE' } },
      include: { product: { include: DETAIL_INCLUDE }, unit: true },
    });
    if (!pu) throw new NotFound('Product');
    const { product, ...unit } = pu;
    return { product: this.redact(ctx, product), unit };
  }

  /** References must belong to this business. */
  private async checkRefs(tx: Tx, ctx: AuthContext, d: ProductData) {
    const bad = (field: string, msg: string) => new BusinessRuleError('INVALID_REFERENCE', msg, HttpStatus.UNPROCESSABLE_ENTITY, { fieldErrors: { [field]: msg } });
    const unitIds = [d.baseUnitId, ...d.units.map((u) => u.unitId)];
    const [cat, brand, tax, units] = await Promise.all([
      d.categoryId ? tx.category.findFirst({ where: { id: d.categoryId, businessId: ctx.businessId } }) : null,
      d.brandId ? tx.brand.findFirst({ where: { id: d.brandId, businessId: ctx.businessId } }) : null,
      d.taxRateId ? tx.taxRate.findFirst({ where: { id: d.taxRateId, businessId: ctx.businessId } }) : null,
      tx.unitOfMeasure.findMany({ where: { id: { in: unitIds }, businessId: ctx.businessId } }),
    ]);
    if (d.categoryId && !cat) throw bad('categoryId', 'Choose a category from the list.');
    if (d.brandId && !brand) throw bad('brandId', 'Choose a brand from the list.');
    if (d.taxRateId && !tax) throw bad('taxRateId', 'Choose a tax rate from the list.');
    if (units.length !== new Set(unitIds).size) throw bad('baseUnitId', 'Choose units from the list.');
    const base = units.find((u) => u.id === d.baseUnitId)!;
    if (!base.allowsDecimal) {
      for (const [i, u] of d.units.entries()) {
        if (!dec(u.conversionFactor).isInteger()) throw bad(`units.${i}.conversionFactor`, `${base.name} is counted in whole units, so this must be a whole number.`);
      }
    }
  }

  private async nextSku(tx: Tx, businessId: string) {
    for (let i = 0; i < 20; i++) {
      const sku = await this.sequences.next(tx, businessId, 'PRODUCT');
      if (!(await tx.product.findFirst({ where: { businessId, sku }, select: { id: true } }))) return sku;
    }
    throw new BusinessRuleError('SKU_EXHAUSTED', 'Could not assign a product code. Enter one yourself.');
  }

  async create(ctx: AuthContext, d: ProductData) {
    if (!ctx.can('products.costs.view')) d.costPrice = '0';
    return this.prisma.tx(async (tx) => {
      await this.checkRefs(tx, ctx, d);
      const sku = d.sku ?? (await this.nextSku(tx, ctx.businessId));
      const product = await tx.product.create({
        data: {
          businessId: ctx.businessId, name: d.name, sku, barcode: d.barcode ?? null, description: d.description ?? null,
          categoryId: d.categoryId ?? null, brandId: d.brandId ?? null, taxRateId: d.taxRateId ?? null, baseUnitId: d.baseUnitId,
          trackInventory: d.trackInventory, trackBatches: d.trackBatches,
          costPrice: d.costPrice, retailPrice: d.retailPrice, wholesalePrice: d.wholesalePrice ?? null,
          distributorPrice: d.distributorPrice ?? null, minimumPrice: d.minimumPrice ?? null,
          reorderLevel: d.reorderLevel, reorderQuantity: d.reorderQuantity,
          units: {
            create: [
              { unitId: d.baseUnitId, conversionFactor: 1, isDefaultSale: !d.units.some((u) => u.isDefaultSale), isDefaultPurchase: !d.units.some((u) => u.isDefaultPurchase) },
              ...d.units.map((u) => ({ ...u, barcode: u.barcode ?? null, retailPrice: u.retailPrice ?? null, wholesalePrice: u.wholesalePrice ?? null, distributorPrice: u.distributorPrice ?? null })),
            ],
          },
        },
        include: DETAIL_INCLUDE,
      });
      await this.audit.log(ctx, { action: 'product.created', entityType: 'Product', entityId: product.id, summary: `Created product ${product.name} (${product.sku})`, after: { ...d, sku } }, tx);
      return this.redact(ctx, product);
    });
  }

  async update(ctx: AuthContext, id: string, d: ProductData) {
    return this.prisma.tx(async (tx) => {
      const before = await tx.product.findFirst({ where: { id, businessId: ctx.businessId }, include: { units: true } });
      if (!before) throw new NotFound('Product');
      if (!ctx.can('products.costs.view')) d.costPrice = before.costPrice.toFixed(4); // Hidden from this user: keep as is.
      await this.checkRefs(tx, ctx, d);

      // Price changes need "Manage prices" and are kept in the price history.
      const changes = PRICE_FIELDS.filter(([f]) => {
        const old = before[f as keyof typeof before] as Prisma.Decimal | null;
        const now = d[f] as string | undefined;
        return (old === null ? null : old.toFixed(4)) !== (now === undefined ? null : dec(now).toFixed(4));
      });
      const unitPriceChanged = d.units.some((u) => {
        const old = before.units.find((x) => x.unitId === u.unitId);
        const fmt = (v: Prisma.Decimal | string | null | undefined) => (v === null || v === undefined ? null : dec(v).toFixed(2));
        return !old || fmt(old.retailPrice) !== fmt(u.retailPrice) || fmt(old.wholesalePrice) !== fmt(u.wholesalePrice) || fmt(old.distributorPrice) !== fmt(u.distributorPrice);
      });
      const sellingChanges = changes.filter(([, t]) => t !== 'COST');
      if ((sellingChanges.length || unitPriceChanged) && !ctx.can('pricing.manage')) {
        throw new Forbidden('Changing selling prices needs the “Manage prices” permission.', 'PRICING_FORBIDDEN');
      }
      if (d.baseUnitId !== before.baseUnitId && (await tx.stockMovement.count({ where: { productId: id } })) > 0) {
        throw new BusinessRuleError('BASE_UNIT_LOCKED', 'The stock unit cannot change once stock has been recorded for this product.', HttpStatus.UNPROCESSABLE_ENTITY, { fieldErrors: { baseUnitId: 'Locked: stock already recorded.' } });
      }
      if (before.trackInventory && !d.trackInventory) {
        const onHand = await tx.inventoryBalance.aggregate({ where: { productId: id }, _sum: { quantity: true } });
        if (!dec(onHand._sum.quantity).isZero()) throw new BusinessRuleError('STOCK_ON_HAND', 'Stop tracking stock only after the remaining stock has been adjusted to zero.');
      }

      const after = await tx.product.update({
        where: { id },
        data: {
          name: d.name, sku: d.sku ?? before.sku, barcode: d.barcode ?? null, description: d.description ?? null,
          categoryId: d.categoryId ?? null, brandId: d.brandId ?? null, taxRateId: d.taxRateId ?? null, baseUnitId: d.baseUnitId,
          trackInventory: d.trackInventory, trackBatches: d.trackBatches, costPrice: d.costPrice, retailPrice: d.retailPrice,
          wholesalePrice: d.wholesalePrice ?? null, distributorPrice: d.distributorPrice ?? null, minimumPrice: d.minimumPrice ?? null,
          reorderLevel: d.reorderLevel, reorderQuantity: d.reorderQuantity,
        },
      });

      // Packaging units: upsert those given, deactivate the rest (documents may still reference them).
      const keep = new Set([d.baseUnitId, ...d.units.map((u) => u.unitId)]);
      await tx.productUnit.updateMany({ where: { productId: id, unitId: { notIn: [...keep] } }, data: { isActive: false, isDefaultSale: false, isDefaultPurchase: false } });
      await tx.productUnit.upsert({
        where: { productId_unitId: { productId: id, unitId: d.baseUnitId } },
        create: { productId: id, unitId: d.baseUnitId, conversionFactor: 1 },
        update: { conversionFactor: 1, isActive: true, retailPrice: null, wholesalePrice: null, distributorPrice: null },
      });
      for (const u of d.units) {
        const data = { conversionFactor: u.conversionFactor, barcode: u.barcode ?? null, retailPrice: u.retailPrice ?? null, wholesalePrice: u.wholesalePrice ?? null, distributorPrice: u.distributorPrice ?? null, isDefaultSale: u.isDefaultSale, isDefaultPurchase: u.isDefaultPurchase, isActive: true };
        await tx.productUnit.upsert({ where: { productId_unitId: { productId: id, unitId: u.unitId } }, create: { productId: id, unitId: u.unitId, ...data }, update: data });
      }
      await tx.productUnit.update({
        where: { productId_unitId: { productId: id, unitId: d.baseUnitId } },
        data: { isDefaultSale: !d.units.some((u) => u.isDefaultSale), isDefaultPurchase: !d.units.some((u) => u.isDefaultPurchase) },
      });

      if (changes.length) {
        await tx.productPriceHistory.createMany({
          data: changes.map(([f, type]) => ({
            productId: id, priceType: type,
            oldPrice: before[f as keyof typeof before] as Prisma.Decimal | null,
            newPrice: (d[f] as string | undefined) ?? '0',
            reason: d.priceChangeReason ?? null, changedById: ctx.userId,
          })),
        });
      }
      const { units: _u, ...beforeFlat } = before;
      await this.audit.log(ctx, { action: 'product.updated', entityType: 'Product', entityId: id, summary: `Updated product ${after.name}${changes.length ? ' (prices changed)' : ''}`, before: beforeFlat, after }, tx);
      return this.get(ctx, id);
    });
  }

  async setStatus(ctx: AuthContext, id: string, status: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED') {
    return this.prisma.tx(async (tx) => {
      const before = await tx.product.findFirst({ where: { id, businessId: ctx.businessId } });
      if (!before) throw new NotFound('Product');
      if (status === 'ARCHIVED') {
        const onHand = await tx.inventoryBalance.aggregate({ where: { productId: id }, _sum: { quantity: true } });
        if (!dec(onHand._sum.quantity).isZero()) throw new BusinessRuleError('STOCK_ON_HAND', 'Archive a product only after its remaining stock has been sold or written off.');
      }
      const after = await tx.product.update({ where: { id }, data: { status } });
      await this.audit.log(ctx, { action: 'product.status_changed', entityType: 'Product', entityId: id, summary: `${before.name}: ${before.status} → ${status}`, before: { status: before.status }, after: { status } }, tx);
      return after;
    });
  }
}
