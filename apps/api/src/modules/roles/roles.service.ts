import { Injectable } from '@nestjs/common';
import { PERMISSION_GROUPS, PERMISSION_INDEX, type Permission } from '@bunora/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../common/audit.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { BusinessRuleError, Forbidden, NotFound } from '../../common/http/errors';

interface RoleData { name: string; description?: string; permissions: Permission[] }

@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  catalogue() {
    return PERMISSION_GROUPS;
  }

  async list(ctx: AuthContext) {
    const roles = await this.prisma.role.findMany({
      where: { businessId: ctx.businessId },
      include: { permissions: { select: { permission: true } }, _count: { select: { users: true } } },
      orderBy: [{ isLocked: 'desc' }, { name: 'asc' }],
    });
    return roles.map(({ permissions, _count, ...r }) => ({ ...r, permissions: permissions.map((p) => p.permission), userCount: _count.users }));
  }

  async create(ctx: AuthContext, input: RoleData) {
    this.assertGrantable(ctx, input.permissions);
    return this.prisma.tx(async (tx) => {
      const role = await tx.role.create({
        data: {
          businessId: ctx.businessId, name: input.name, description: input.description,
          permissions: { createMany: { data: [...new Set(input.permissions)].map((permission) => ({ permission })) } },
        },
      });
      await this.audit.log(ctx, { action: 'role.created', entityType: 'Role', entityId: role.id, summary: `Created role ${role.name}`, after: input }, tx);
      return role;
    });
  }

  async update(ctx: AuthContext, id: string, input: RoleData) {
    this.assertGrantable(ctx, input.permissions);
    return this.prisma.tx(async (tx) => {
      const before = await tx.role.findFirst({ where: { id, businessId: ctx.businessId }, include: { permissions: true } });
      if (!before) throw new NotFound('Role');
      if (before.isLocked) throw new BusinessRuleError('ROLE_LOCKED', 'The Business Owner role always has full access and cannot be edited.');
      await tx.rolePermission.deleteMany({ where: { roleId: id } });
      const after = await tx.role.update({
        where: { id },
        data: {
          name: input.name, description: input.description ?? null,
          permissions: { createMany: { data: [...new Set(input.permissions)].map((permission) => ({ permission })) } },
        },
      });
      await this.audit.log(ctx, {
        action: 'role.updated', entityType: 'Role', entityId: id, summary: `Updated role ${after.name}`,
        before: { name: before.name, permissions: before.permissions.map((p) => p.permission) },
        after: input,
      }, tx);
      return after;
    });
  }

  async remove(ctx: AuthContext, id: string) {
    return this.prisma.tx(async (tx) => {
      const role = await tx.role.findFirst({ where: { id, businessId: ctx.businessId }, include: { _count: { select: { users: true } } } });
      if (!role) throw new NotFound('Role');
      if (role.isLocked) throw new BusinessRuleError('ROLE_LOCKED', 'The Business Owner role cannot be deleted.');
      if (role._count.users > 0) throw new BusinessRuleError('ROLE_IN_USE', `This role is assigned to ${role._count.users} employee(s). Reassign them first.`);
      await tx.role.delete({ where: { id } });
      await this.audit.log(ctx, { action: 'role.deleted', entityType: 'Role', entityId: id, summary: `Deleted role ${role.name}`, before: role }, tx);
      return { ok: true };
    });
  }

  /** A user may only put permissions they hold themselves into a role. */
  private assertGrantable(ctx: AuthContext, permissions: Permission[]) {
    const missing = permissions.filter((p) => !ctx.can(p));
    if (missing.length) {
      throw new Forbidden(`You cannot grant permissions you do not hold: ${missing.map((p) => PERMISSION_INDEX[p]?.label ?? p).join(', ')}.`, 'ESCALATION');
    }
  }
}
