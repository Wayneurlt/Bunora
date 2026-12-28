import { Injectable } from '@nestjs/common';
import type { BranchInput, LocationInput } from '@bunora/shared';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../common/audit.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { BusinessRuleError, NotFound } from '../../common/http/errors';

type Branch = Required<Pick<BranchInput, 'name' | 'code' | 'isActive'>> & Omit<BranchInput, 'name' | 'code' | 'isActive'>;
type Location = Required<LocationInput>;

@Injectable()
export class BranchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Branches visible to the user, with location and staff counts. */
  async list(ctx: AuthContext, opts: { includeInactive?: boolean } = {}) {
    const scope = ctx.branchScope();
    const branches = await this.prisma.branch.findMany({
      where: {
        businessId: ctx.businessId,
        ...(scope ? { id: { in: scope } } : {}),
        ...(opts.includeInactive ? {} : { isActive: true }),
      },
      include: {
        locations: { orderBy: [{ isDefault: 'desc' }, { name: 'asc' }] },
        _count: { select: { userBranches: true } },
      },
      orderBy: [{ isHeadOffice: 'desc' }, { name: 'asc' }],
    });
    return branches.map(({ _count, ...b }) => ({ ...b, staffCount: _count.userBranches }));
  }

  async get(ctx: AuthContext, id: string) {
    const branch = await this.prisma.branch.findFirst({
      where: { id, businessId: ctx.businessId },
      include: { locations: { orderBy: [{ isDefault: 'desc' }, { name: 'asc' }] }, moneyAccounts: true },
    });
    if (!branch) throw new NotFound('Branch');
    ctx.assertBranch(branch.id);
    const staff = await this.prisma.user.findMany({
      where: { businessId: ctx.businessId, OR: [{ allBranches: true }, { branches: { some: { branchId: id } } }] },
      select: { id: true, fullName: true, jobTitle: true, status: true, allBranches: true, roles: { select: { role: { select: { name: true } } } } },
      orderBy: { fullName: 'asc' },
    });
    return { ...branch, staff: staff.map((s) => ({ ...s, roles: s.roles.map((r) => r.role.name) })) };
  }

  async create(ctx: AuthContext, input: Branch) {
    return this.prisma.tx(async (tx) => {
      const branch = await tx.branch.create({
        data: { businessId: ctx.businessId, ...input },
      });
      await tx.location.create({
        data: { businessId: ctx.businessId, branchId: branch.id, code: `${branch.code}-SF`, name: `${branch.name} Shop Floor`, type: 'SHOP_FLOOR', isDefault: true },
      });
      const till = await tx.account.findUnique({ where: { businessId_systemKey: { businessId: ctx.businessId, systemKey: 'till_cash' } } });
      const cash = await tx.account.findUnique({ where: { businessId_systemKey: { businessId: ctx.businessId, systemKey: 'cash' } } });
      if (till && cash) {
        await tx.moneyAccount.createMany({
          data: [
            { businessId: ctx.businessId, branchId: branch.id, name: `${branch.name} Till 1`, type: 'TILL', accountId: till.id },
            { businessId: ctx.businessId, branchId: branch.id, name: `${branch.name} Cash Safe`, type: 'CASH', accountId: cash.id },
          ],
        });
      }
      await this.audit.log(ctx, { action: 'branch.created', entityType: 'Branch', entityId: branch.id, branchId: branch.id, summary: `Created branch ${branch.name}`, after: branch }, tx);
      return branch;
    });
  }

  async update(ctx: AuthContext, id: string, input: Branch) {
    return this.prisma.tx(async (tx) => {
      const before = await this.load(tx, ctx, id);
      if (before.isHeadOffice && input.isActive === false) {
        throw new BusinessRuleError('HEAD_OFFICE', 'The head-office branch cannot be deactivated.');
      }
      const after = await tx.branch.update({
        where: { id },
        data: { ...input, address: input.address ?? null, city: input.city ?? null, phone: input.phone ?? null, email: input.email ?? null },
      });
      await this.audit.log(ctx, { action: 'branch.updated', entityType: 'Branch', entityId: id, branchId: id, summary: `Updated branch ${after.name}`, before, after }, tx);
      return after;
    });
  }

  async createLocation(ctx: AuthContext, branchId: string, input: Location) {
    return this.prisma.tx(async (tx) => {
      await this.load(tx, ctx, branchId);
      if (input.isDefault) await tx.location.updateMany({ where: { branchId }, data: { isDefault: false } });
      const hasDefault = await tx.location.count({ where: { branchId, isDefault: true } });
      const loc = await tx.location.create({
        data: { businessId: ctx.businessId, branchId, ...input, isDefault: input.isDefault || hasDefault === 0 },
      });
      await this.audit.log(ctx, { action: 'location.created', entityType: 'Location', entityId: loc.id, branchId, summary: `Created stock location ${loc.name}`, after: loc }, tx);
      return loc;
    });
  }

  async updateLocation(ctx: AuthContext, locationId: string, input: Location) {
    return this.prisma.tx(async (tx) => {
      const before = await tx.location.findFirst({ where: { id: locationId, businessId: ctx.businessId } });
      if (!before) throw new NotFound('Location');
      ctx.assertBranch(before.branchId);
      if (before.isDefault && (!input.isDefault || !input.isActive)) {
        throw new BusinessRuleError('DEFAULT_LOCATION', 'Make another location the default before changing this one.');
      }
      if (!input.isActive) {
        const stock = await tx.inventoryBalance.count({ where: { locationId, quantity: { not: 0 } } });
        if (stock > 0) throw new BusinessRuleError('LOCATION_HAS_STOCK', 'This location still holds stock. Transfer or adjust it before deactivating.');
      }
      if (input.isDefault && !before.isDefault) {
        await tx.location.updateMany({ where: { branchId: before.branchId }, data: { isDefault: false } });
      }
      const after = await tx.location.update({ where: { id: locationId }, data: input });
      await this.audit.log(ctx, { action: 'location.updated', entityType: 'Location', entityId: locationId, branchId: before.branchId, summary: `Updated stock location ${after.name}`, before, after }, tx);
      return after;
    });
  }

  private async load(tx: Tx, ctx: AuthContext, id: string) {
    const branch = await tx.branch.findFirst({ where: { id, businessId: ctx.businessId } });
    if (!branch) throw new NotFound('Branch');
    ctx.assertBranch(branch.id);
    return branch;
  }
}
