import { HttpStatus, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import type { customerQuickSchema } from '@bunora/shared';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../common/audit.service';
import { SequenceService } from '../../common/sequence.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { BusinessRuleError, NotFound } from '../../common/http/errors';
import { dec, toMoneyString } from '../../common/util/money';
import { localDateString } from '../../common/util/dates';

type CustomerQuick = z.output<typeof customerQuickSchema>;

const POS_PRODUCT_SELECT = {
  id: true, name: true, sku: true, barcode: true, imagePath: true, categoryId: true, trackInventory: true,
  retailPrice: true, wholesalePrice: true, distributorPrice: true, minimumPrice: true,
  taxRate: { select: { id: true, rate: true, isActive: true } },
  baseUnit: { select: { id: true, name: true, abbreviation: true, allowsDecimal: true } },
  units: { where: { isActive: true }, select: { id: true, unitId: true, conversionFactor: true, barcode: true, retailPrice: true, wholesalePrice: true, distributorPrice: true, isDefaultSale: true, unit: { select: { name: true, abbreviation: true, allowsDecimal: true } } } },
} satisfies Prisma.ProductSelect;
type PosProductRow = Prisma.ProductGetPayload<{ select: typeof POS_PRODUCT_SELECT }>;

const s = (v: Prisma.Decimal | null | undefined) => (v === null || v === undefined ? null : v.toString());

/** What the till needs: where it can sell, the cashier's shift, tills, accounts and products. */
@Injectable()
export class PosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequenceService,
  ) {}

  async context(ctx: AuthContext) {
    const branches = ctx.branchScope();
    const branchWhere = branches ? { in: branches } : undefined;
    const [business, settings, locations, moneyAccounts, walkIn, defaultTax, categories] = await Promise.all([
      this.prisma.business.findUniqueOrThrow({ where: { id: ctx.businessId }, select: { name: true, vatRegistered: true, currency: true } }),
      this.prisma.businessSettings.findUniqueOrThrow({ where: { businessId: ctx.businessId } }),
      this.prisma.location.findMany({
        where: { businessId: ctx.businessId, isActive: true, branch: { isActive: true }, ...(branchWhere ? { branchId: branchWhere } : {}) },
        select: { id: true, name: true, code: true, type: true, isDefault: true, branch: { select: { id: true, name: true } } },
        orderBy: [{ branch: { isHeadOffice: 'desc' } }, { branch: { name: 'asc' } }, { isDefault: 'desc' }, { name: 'asc' }],
      }),
      this.prisma.moneyAccount.findMany({
        where: { businessId: ctx.businessId, isActive: true, type: { in: ['MOBILE_MONEY', 'BANK'] }, OR: [{ branchId: null }, ...(branchWhere ? [{ branchId: branchWhere }] : [{ branchId: { not: null } }])] },
        select: { id: true, name: true, type: true, branchId: true, mobileNumber: true, bankName: true },
        orderBy: [{ branch: { isHeadOffice: 'desc' } }, { name: 'asc' }],
      }),
      this.prisma.customer.findFirst({ where: { businessId: ctx.businessId, type: 'WALK_IN', isActive: true }, select: { id: true, name: true, code: true, type: true } }),
      this.prisma.taxRate.findFirst({ where: { businessId: ctx.businessId, isDefault: true, isActive: true }, select: { rate: true } }),
      this.prisma.category.findMany({ where: { businessId: ctx.businessId, isActive: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    ]);
    return {
      business: { name: business.name, vatRegistered: business.vatRegistered, currency: business.currency, defaultTaxRate: business.vatRegistered ? s(defaultTax?.rate) ?? '0' : '0' },
      settings: {
        pricesIncludeTax: settings.pricesIncludeTax, maxDiscountPercent: settings.maxDiscountPercent.toString(),
        allowCreditSales: settings.allowCreditSales, allowNegativeStock: settings.allowNegativeStock, receiptFooter: settings.receiptFooter,
      },
      today: localDateString(new Date(), ctx.timezone),
      locations,
      mpesaAccounts: moneyAccounts.filter((m) => m.type === 'MOBILE_MONEY').map((m) => ({ id: m.id, name: m.name, branchId: m.branchId, number: m.mobileNumber })),
      bankAccounts: moneyAccounts.filter((m) => m.type === 'BANK').map((m) => ({ id: m.id, name: m.name, branchId: m.branchId, bankName: m.bankName })),
      walkIn,
      categories,
      can: {
        wholesale: ctx.can('sales.wholesale'), discount: ctx.can('sales.discount'), discountOverride: ctx.can('sales.discount.override'),
        priceOverride: ctx.can('sales.price.override'), credit: ctx.can('sales.credit'), void: ctx.can('sales.void'),
        createCustomers: ctx.can('customers.manage'), countCash: ctx.can('shifts.manage'),
      },
    };
  }

  private async withStock(ctx: AuthContext, rows: PosProductRow[], locationId?: string) {
    let onHand = new Map<string, string>();
    if (locationId && rows.length) {
      const loc = await this.prisma.location.findFirst({ where: { id: locationId, businessId: ctx.businessId }, select: { branchId: true } });
      if (!loc) throw new NotFound('Location');
      ctx.assertBranch(loc.branchId);
      const bal = await this.prisma.inventoryBalance.findMany({ where: { locationId, productId: { in: rows.map((r) => r.id) } }, select: { productId: true, quantity: true } });
      onHand = new Map(bal.map((b) => [b.productId, b.quantity.toString()]));
    }
    return rows.map((p) => ({
      id: p.id, name: p.name, sku: p.sku, barcode: p.barcode, imagePath: p.imagePath, categoryId: p.categoryId, trackInventory: p.trackInventory,
      retailPrice: s(p.retailPrice)!, wholesalePrice: s(p.wholesalePrice), distributorPrice: s(p.distributorPrice), minimumPrice: s(p.minimumPrice),
      taxRate: p.taxRate?.isActive ? p.taxRate.rate.toString() : null,
      baseUnit: p.baseUnit,
      units: p.units.map((u) => ({
        id: u.id, unitId: u.unitId, name: u.unit.name, abbreviation: u.unit.abbreviation, allowsDecimal: u.unit.allowsDecimal && p.baseUnit.allowsDecimal,
        conversionFactor: u.conversionFactor.toString(), barcode: u.barcode, isDefaultSale: u.isDefaultSale,
        retailPrice: s(u.retailPrice), wholesalePrice: s(u.wholesalePrice), distributorPrice: s(u.distributorPrice),
      })).filter((u) => !dec(u.conversionFactor).equals(1) || u.unitId !== p.baseUnit.id),
      onHand: p.trackInventory ? onHand.get(p.id) ?? '0' : null,
    }));
  }

  async products(ctx: AuthContext, q: { search?: string; categoryId?: string; locationId?: string; limit: number }) {
    const term = q.search?.trim();
    const rows = await this.prisma.product.findMany({
      where: {
        businessId: ctx.businessId, status: 'ACTIVE',
        ...(q.categoryId ? { categoryId: q.categoryId } : {}),
        ...(term
          ? { OR: [{ name: { contains: term, mode: 'insensitive' } }, { sku: { contains: term, mode: 'insensitive' } }, { barcode: term }, { units: { some: { barcode: term } } }] }
          : {}),
      },
      select: POS_PRODUCT_SELECT,
      orderBy: { name: 'asc' },
      take: q.limit,
    });
    return this.withStock(ctx, rows, q.locationId);
  }

  /** Exact barcode or SKU, as a scanner sends it. A pack barcode selects that pack. */
  async lookup(ctx: AuthContext, code: string, locationId?: string) {
    const c = code.trim();
    if (!c) throw new NotFound('Product');
    let row = await this.prisma.product.findFirst({ where: { businessId: ctx.businessId, status: 'ACTIVE', OR: [{ barcode: c }, { sku: c.toUpperCase() }] }, select: POS_PRODUCT_SELECT });
    let productUnitId: string | null = null;
    if (!row) {
      const pu = await this.prisma.productUnit.findFirst({ where: { barcode: c, isActive: true, product: { businessId: ctx.businessId, status: 'ACTIVE' } }, select: { id: true, productId: true } });
      if (!pu) throw new NotFound('Product');
      row = await this.prisma.product.findUniqueOrThrow({ where: { id: pu.productId }, select: POS_PRODUCT_SELECT });
      productUnitId = pu.id;
    }
    const [product] = await this.withStock(ctx, [row], locationId);
    return { product, productUnitId };
  }

  // ------------------------------------------------------------------
  // Customers (the till's search and quick add)
  // ------------------------------------------------------------------

  async customers(ctx: AuthContext, q: { search?: string; limit: number }) {
    const term = q.search?.trim();
    const rows = await this.prisma.customer.findMany({
      where: {
        businessId: ctx.businessId, isActive: true,
        ...(term ? { OR: [{ name: { contains: term, mode: 'insensitive' } }, { code: { contains: term, mode: 'insensitive' } }, { phone: { contains: term.replace(/\s+/g, '') } }] } : {}),
      },
      orderBy: [{ type: 'asc' }, { name: 'asc' }],
      take: q.limit,
    });
    const owed = rows.length
      ? await this.prisma.sale.groupBy({ by: ['customerId'], where: { businessId: ctx.businessId, customerId: { in: rows.map((r) => r.id) }, status: 'COMPLETED', amountDue: { gt: 0 } }, _sum: { amountDue: true } })
      : [];
    return rows.map((r) => ({
      id: r.id, code: r.code, name: r.name, type: r.type, phone: r.phone, email: r.email, kraPin: r.kraPin,
      creditLimit: toMoneyString(r.creditLimit), paymentTermsDays: r.paymentTermsDays, onCreditHold: r.onCreditHold,
      outstanding: toMoneyString(owed.find((o) => o.customerId === r.id)?._sum.amountDue),
    }));
  }

  async createCustomer(ctx: AuthContext, input: CustomerQuick) {
    return this.prisma.tx(async (tx) => {
      if (input.phone) {
        const dupe = await tx.customer.findFirst({ where: { businessId: ctx.businessId, phone: input.phone }, select: { name: true } });
        if (dupe) throw new BusinessRuleError('DUPLICATE_PHONE', `${dupe.name} already uses this phone number.`, HttpStatus.CONFLICT, { fieldErrors: { phone: `Already used by ${dupe.name}` } });
      }
      const code = await this.sequences.next(tx, ctx.businessId, 'CUSTOMER');
      const c = await tx.customer.create({
        data: { businessId: ctx.businessId, code, name: input.name, type: input.type, phone: input.phone ?? null, email: input.email ?? null, kraPin: input.kraPin ?? null, address: input.address ?? null },
      });
      await this.audit.log(ctx, { action: 'customer.created', entityType: 'Customer', entityId: c.id, summary: `Registered customer ${c.name} (${code})`, after: input }, tx);
      return { id: c.id, code, name: c.name, type: c.type, phone: c.phone, email: c.email, kraPin: c.kraPin, creditLimit: '0.00', paymentTermsDays: 0, onCreditHold: false, outstanding: '0.00' };
    });
  }
}
