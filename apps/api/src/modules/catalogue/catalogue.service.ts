import { HttpStatus, Injectable } from '@nestjs/common';
import type { BrandInput, CategoryInput, UnitInput } from '@bunora/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../common/audit.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { BusinessRuleError, NotFound } from '../../common/http/errors';

type Category = Required<Pick<CategoryInput, 'name' | 'isActive'>> & { parentId?: string };
type Brand = Required<BrandInput>;
type Unit = Required<UnitInput>;

/** Product categories (two levels deep), brands and units of measure. */
@Injectable()
export class CatalogueService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---- Categories ----
  async listCategories(ctx: AuthContext) {
    const rows = await this.prisma.category.findMany({
      where: { businessId: ctx.businessId },
      orderBy: { name: 'asc' },
      include: { _count: { select: { products: true } } },
    });
    return rows.map(({ _count, ...c }) => ({ ...c, productCount: _count.products }));
  }

  private async checkParent(ctx: AuthContext, parentId: string | undefined, selfId?: string) {
    if (!parentId) return;
    if (parentId === selfId) throw new BusinessRuleError('INVALID_PARENT', 'A category cannot be its own parent.');
    const parent = await this.prisma.category.findFirst({ where: { id: parentId, businessId: ctx.businessId } });
    if (!parent) throw new NotFound('Parent category');
    if (parent.parentId) throw new BusinessRuleError('CATEGORY_DEPTH', 'Sub-categories cannot have their own sub-categories.', HttpStatus.UNPROCESSABLE_ENTITY, { fieldErrors: { parentId: 'Choose a top-level category.' } });
    if (selfId && (await this.prisma.category.count({ where: { parentId: selfId } })) > 0) {
      throw new BusinessRuleError('CATEGORY_DEPTH', 'This category has sub-categories, so it must stay at the top level.');
    }
  }

  async createCategory(ctx: AuthContext, input: Category) {
    await this.checkParent(ctx, input.parentId);
    return this.prisma.tx(async (tx) => {
      const c = await tx.category.create({ data: { businessId: ctx.businessId, name: input.name, parentId: input.parentId ?? null, isActive: input.isActive } });
      await this.audit.log(ctx, { action: 'category.created', entityType: 'Category', entityId: c.id, summary: `Created category ${c.name}`, after: c }, tx);
      return c;
    });
  }

  async updateCategory(ctx: AuthContext, id: string, input: Category) {
    const before = await this.prisma.category.findFirst({ where: { id, businessId: ctx.businessId } });
    if (!before) throw new NotFound('Category');
    await this.checkParent(ctx, input.parentId, id);
    return this.prisma.tx(async (tx) => {
      const c = await tx.category.update({ where: { id }, data: { name: input.name, parentId: input.parentId ?? null, isActive: input.isActive } });
      await this.audit.log(ctx, { action: 'category.updated', entityType: 'Category', entityId: id, summary: `Updated category ${c.name}`, before, after: c }, tx);
      return c;
    });
  }

  // ---- Brands ----
  async listBrands(ctx: AuthContext) {
    const rows = await this.prisma.brand.findMany({ where: { businessId: ctx.businessId }, orderBy: { name: 'asc' }, include: { _count: { select: { products: true } } } });
    return rows.map(({ _count, ...b }) => ({ ...b, productCount: _count.products }));
  }

  async createBrand(ctx: AuthContext, input: Brand) {
    return this.prisma.tx(async (tx) => {
      const b = await tx.brand.create({ data: { businessId: ctx.businessId, ...input } });
      await this.audit.log(ctx, { action: 'brand.created', entityType: 'Brand', entityId: b.id, summary: `Created brand ${b.name}`, after: b }, tx);
      return b;
    });
  }

  async updateBrand(ctx: AuthContext, id: string, input: Brand) {
    const before = await this.prisma.brand.findFirst({ where: { id, businessId: ctx.businessId } });
    if (!before) throw new NotFound('Brand');
    return this.prisma.tx(async (tx) => {
      const b = await tx.brand.update({ where: { id }, data: input });
      await this.audit.log(ctx, { action: 'brand.updated', entityType: 'Brand', entityId: id, summary: `Updated brand ${b.name}`, before, after: b }, tx);
      return b;
    });
  }

  // ---- Units of measure ----
  async listUnits(ctx: AuthContext) {
    const rows = await this.prisma.unitOfMeasure.findMany({
      where: { businessId: ctx.businessId },
      orderBy: { name: 'asc' },
      include: { _count: { select: { baseProducts: true, productUnits: true } } },
    });
    return rows.map(({ _count, ...u }) => ({ ...u, productCount: _count.baseProducts + _count.productUnits }));
  }

  async createUnit(ctx: AuthContext, input: Unit) {
    return this.prisma.tx(async (tx) => {
      const u = await tx.unitOfMeasure.create({ data: { businessId: ctx.businessId, ...input } });
      await this.audit.log(ctx, { action: 'unit.created', entityType: 'UnitOfMeasure', entityId: u.id, summary: `Created unit ${u.name}`, after: u }, tx);
      return u;
    });
  }

  async updateUnit(ctx: AuthContext, id: string, input: Unit) {
    const before = await this.prisma.unitOfMeasure.findFirst({ where: { id, businessId: ctx.businessId } });
    if (!before) throw new NotFound('Unit');
    if (before.allowsDecimal && !input.allowsDecimal) {
      // Existing stock may already hold fractions of this unit.
      const used = await this.prisma.product.count({ where: { baseUnitId: id } });
      if (used) throw new BusinessRuleError('UNIT_IN_USE', 'Products already hold stock in fractions of this unit, so it must keep allowing decimals.');
    }
    return this.prisma.tx(async (tx) => {
      const u = await tx.unitOfMeasure.update({ where: { id }, data: input });
      await this.audit.log(ctx, { action: 'unit.updated', entityType: 'UnitOfMeasure', entityId: id, summary: `Updated unit ${u.name}`, before, after: u }, tx);
      return u;
    });
  }
}
