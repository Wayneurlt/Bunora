import { HttpStatus, Injectable } from '@nestjs/common';
import { PERMISSION_INDEX, type Permission } from '@bunora/shared';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../common/audit.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { SessionService } from '../../common/auth/session.service';
import { BusinessRuleError, Conflict, Forbidden, NotFound } from '../../common/http/errors';
import { orderBy, paginate, toPage, type ListQuery } from '../../common/http/pagination';
import { PasswordService } from '../auth/password.service';

interface EmployeeData {
  fullName: string; email: string; phone?: string; jobTitle?: string;
  roleIds: string[]; allBranches: boolean; branchIds: string[];
}

const SAFE_SELECT = {
  id: true, email: true, fullName: true, phone: true, jobTitle: true, status: true, allBranches: true,
  mustChangePassword: true, lastLoginAt: true, lockedUntil: true, createdAt: true,
  roles: { select: { role: { select: { id: true, name: true, key: true } } } },
  branches: { select: { branch: { select: { id: true, name: true, code: true } } } },
} satisfies Prisma.UserSelect;

type SafeUser = Prisma.UserGetPayload<{ select: typeof SAFE_SELECT }>;

function shape(u: SafeUser) {
  return { ...u, roles: u.roles.map((r) => r.role), branches: u.branches.map((b) => b.branch) };
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
  ) {}

  /** Employees visible to the caller: all-branch users see everyone, others see colleagues in their branches. */
  private visibility(ctx: AuthContext): Prisma.UserWhereInput {
    const base: Prisma.UserWhereInput = { businessId: ctx.businessId };
    if (ctx.allBranches) return base;
    return { ...base, OR: [{ id: ctx.userId }, { allBranches: false, branches: { some: { branchId: { in: [...ctx.branchIds] } } } }] };
  }

  async list(ctx: AuthContext, q: ListQuery & { status?: string; roleId?: string; branchId?: string }) {
    const where: Prisma.UserWhereInput = {
      AND: [
        this.visibility(ctx),
        q.search ? { OR: [{ fullName: { contains: q.search, mode: 'insensitive' } }, { email: { contains: q.search, mode: 'insensitive' } }, { phone: { contains: q.search } }] } : {},
        q.status === 'ACTIVE' || q.status === 'SUSPENDED' ? { status: q.status } : {},
        q.roleId ? { roles: { some: { roleId: q.roleId } } } : {},
        q.branchId ? { OR: [{ allBranches: true }, { branches: { some: { branchId: q.branchId } } }] } : {},
      ],
    };
    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({ where, select: SAFE_SELECT, orderBy: orderBy(q, ['fullName', 'email', 'createdAt', 'lastLoginAt'] as const, 'fullName'), ...paginate(q) }),
      this.prisma.user.count({ where }),
    ]);
    return toPage(rows.map(shape), total, q);
  }

  async get(ctx: AuthContext, id: string) {
    const user = await this.prisma.user.findFirst({
      where: { AND: [{ id }, this.visibility(ctx)] },
      select: { ...SAFE_SELECT, permissionOverrides: { select: { permission: true, effect: true } } },
    });
    if (!user) throw new NotFound('Employee');
    const recentLogins = await this.prisma.loginAttempt.findMany({
      where: { userId: id },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: { id: true, success: true, reason: true, ip: true, userAgent: true, createdAt: true },
    });
    return { ...shape(user), permissionOverrides: user.permissionOverrides, recentLogins };
  }

  async create(ctx: AuthContext, input: EmployeeData & { temporaryPassword: string }) {
    const passwordHash = await this.passwords.hash(input.temporaryPassword);
    return this.prisma.tx(async (tx) => {
      await this.assertAssignable(tx, ctx, input);
      const exists = await tx.user.findUnique({ where: { email: input.email }, select: { id: true } });
      if (exists) throw new Conflict('Another account already uses this email.', 'EMAIL_TAKEN', { fieldErrors: { email: 'Another account already uses this email.' } });
      const user = await tx.user.create({
        data: {
          businessId: ctx.businessId, email: input.email, fullName: input.fullName, phone: input.phone, jobTitle: input.jobTitle,
          passwordHash, mustChangePassword: true, allBranches: input.allBranches,
          roles: { createMany: { data: input.roleIds.map((roleId) => ({ roleId })) } },
          branches: { createMany: { data: (input.allBranches ? [] : input.branchIds).map((branchId) => ({ branchId })) } },
        },
        select: SAFE_SELECT,
      });
      await this.audit.log(ctx, { action: 'user.created', entityType: 'User', entityId: user.id, summary: `Added employee ${user.fullName}`, after: shape(user) }, tx);
      return shape(user);
    });
  }

  async update(ctx: AuthContext, id: string, input: EmployeeData) {
    return this.prisma.tx(async (tx) => {
      const before = await this.loadManageable(tx, ctx, id);
      await this.assertAssignable(tx, ctx, input);
      const ownerRole = await tx.role.findFirst({ where: { businessId: ctx.businessId, key: 'owner' }, select: { id: true } });
      const wasOwner = before.roles.some((r) => r.role.key === 'owner');
      if (wasOwner && !input.roleIds.includes(ownerRole!.id)) await this.assertNotLastOwner(tx, ctx, id);
      if (id === ctx.userId && wasOwner && !input.allBranches) {
        throw new BusinessRuleError('OWNER_BRANCHES', 'A business owner must keep access to all branches.');
      }
      const clash = await tx.user.findFirst({ where: { email: input.email, id: { not: id } }, select: { id: true } });
      if (clash) throw new Conflict('Another account already uses this email.', 'EMAIL_TAKEN', { fieldErrors: { email: 'Another account already uses this email.' } });

      await tx.userRole.deleteMany({ where: { userId: id } });
      await tx.userBranch.deleteMany({ where: { userId: id } });
      const after = await tx.user.update({
        where: { id },
        data: {
          email: input.email, fullName: input.fullName, phone: input.phone ?? null, jobTitle: input.jobTitle ?? null, allBranches: input.allBranches,
          roles: { createMany: { data: input.roleIds.map((roleId) => ({ roleId })) } },
          branches: { createMany: { data: (input.allBranches ? [] : input.branchIds).map((branchId) => ({ branchId })) } },
        },
        select: SAFE_SELECT,
      });
      await this.audit.log(ctx, { action: 'user.updated', entityType: 'User', entityId: id, summary: `Updated employee ${after.fullName}`, before: shape(before), after: shape(after) }, tx);
      return shape(after);
    });
  }

  async setStatus(ctx: AuthContext, id: string, status: 'ACTIVE' | 'SUSPENDED') {
    if (id === ctx.userId) throw new BusinessRuleError('SELF', 'You cannot change the status of your own account.');
    const result = await this.prisma.tx(async (tx) => {
      const before = await this.loadManageable(tx, ctx, id);
      if (status === 'SUSPENDED' && before.roles.some((r) => r.role.key === 'owner')) await this.assertNotLastOwner(tx, ctx, id);
      const after = await tx.user.update({ where: { id }, data: { status, ...(status === 'ACTIVE' ? { failedLoginCount: 0, lockedUntil: null } : {}) }, select: SAFE_SELECT });
      await this.audit.log(ctx, { action: status === 'SUSPENDED' ? 'user.suspended' : 'user.reactivated', entityType: 'User', entityId: id, summary: `${status === 'SUSPENDED' ? 'Suspended' : 'Reactivated'} ${after.fullName}`, before: { status: before.status }, after: { status } }, tx);
      return shape(after);
    });
    if (status === 'SUSPENDED') await this.sessions.revokeAllForUser(id);
    return result;
  }

  async resetPassword(ctx: AuthContext, id: string, temporaryPassword: string) {
    if (id === ctx.userId) throw new BusinessRuleError('SELF', 'Use “Change password” to change your own password.');
    const passwordHash = await this.passwords.hash(temporaryPassword);
    await this.prisma.tx(async (tx) => {
      const user = await this.loadManageable(tx, ctx, id);
      await tx.user.update({ where: { id }, data: { passwordHash, mustChangePassword: true, failedLoginCount: 0, lockedUntil: null } });
      await this.audit.log(ctx, { action: 'user.password_reset', entityType: 'User', entityId: id, summary: `Reset password for ${user.fullName}` }, tx);
    });
    await this.sessions.revokeAllForUser(id);
    return { ok: true };
  }

  async setOverrides(ctx: AuthContext, id: string, overrides: { permission: Permission; effect: 'GRANT' | 'DENY' }[]) {
    ctx.assert('roles.manage');
    for (const o of overrides) {
      if (o.effect === 'GRANT' && !ctx.can(o.permission)) {
        throw new Forbidden(`You cannot grant “${PERMISSION_INDEX[o.permission]?.label ?? o.permission}” because you do not hold it.`, 'ESCALATION');
      }
    }
    return this.prisma.tx(async (tx) => {
      const user = await this.loadManageable(tx, ctx, id);
      if (id === ctx.userId) throw new BusinessRuleError('SELF', 'You cannot change your own permissions.');
      const before = await tx.userPermissionOverride.findMany({ where: { userId: id }, select: { permission: true, effect: true } });
      await tx.userPermissionOverride.deleteMany({ where: { userId: id } });
      const unique = new Map(overrides.map((o) => [o.permission, o.effect]));
      if (unique.size) await tx.userPermissionOverride.createMany({ data: [...unique].map(([permission, effect]) => ({ userId: id, permission, effect })) });
      await this.audit.log(ctx, { action: 'user.permissions_changed', entityType: 'User', entityId: id, summary: `Changed individual permissions for ${user.fullName}`, before, after: [...unique].map(([permission, effect]) => ({ permission, effect })) }, tx);
      return { ok: true };
    });
  }

  // ---------------------------------------------------------------- guards

  /** Loads a user the caller may manage. Owners can only be managed by owners. */
  private async loadManageable(tx: Tx, ctx: AuthContext, id: string) {
    const user = await tx.user.findFirst({ where: { AND: [{ id }, this.visibility(ctx)] }, select: SAFE_SELECT });
    if (!user) throw new NotFound('Employee');
    if (user.roles.some((r) => r.role.key === 'owner') && !(await this.isOwner(tx, ctx))) {
      throw new Forbidden('Only a business owner can change another owner’s account.');
    }
    if (!ctx.allBranches && user.allBranches) throw new Forbidden('You cannot manage an employee with access to all branches.');
    return user;
  }

  /** Prevents privilege escalation through role or branch assignment. */
  private async assertAssignable(tx: Tx, ctx: AuthContext, input: EmployeeData) {
    const roles = await tx.role.findMany({
      where: { id: { in: input.roleIds }, businessId: ctx.businessId },
      include: { permissions: true },
    });
    if (roles.length !== new Set(input.roleIds).size) {
      throw new BusinessRuleError('INVALID_ROLE', 'One or more roles do not exist.', HttpStatus.UNPROCESSABLE_ENTITY, { fieldErrors: { roleIds: 'Select valid roles.' } });
    }
    if (roles.some((r) => r.key === 'owner') && !(await this.isOwner(tx, ctx))) {
      throw new Forbidden('Only a business owner can assign the Business Owner role.');
    }
    for (const role of roles) {
      const missing = role.permissions.find((p) => !ctx.can(p.permission as Permission));
      if (missing) throw new Forbidden(`You cannot assign the role “${role.name}” because it includes permissions you do not hold.`, 'ESCALATION');
    }
    if (input.allBranches && !ctx.allBranches) throw new Forbidden('You cannot grant access to all branches.');
    if (!input.allBranches) {
      const branches = await tx.branch.count({ where: { businessId: ctx.businessId, id: { in: input.branchIds } } });
      if (branches !== new Set(input.branchIds).size) {
        throw new BusinessRuleError('INVALID_BRANCH', 'One or more branches do not exist.', HttpStatus.UNPROCESSABLE_ENTITY, { fieldErrors: { branchIds: 'Select valid branches.' } });
      }
      for (const b of input.branchIds) ctx.assertBranch(b);
    }
  }

  private async isOwner(tx: Tx, ctx: AuthContext) {
    return (await tx.userRole.count({ where: { userId: ctx.userId, role: { key: 'owner', businessId: ctx.businessId } } })) > 0;
  }

  private async assertNotLastOwner(tx: Tx, ctx: AuthContext, userId: string) {
    const others = await tx.user.count({
      where: { businessId: ctx.businessId, id: { not: userId }, status: 'ACTIVE', roles: { some: { role: { key: 'owner' } } } },
    });
    if (others === 0) throw new BusinessRuleError('LAST_OWNER', 'The business must keep at least one active owner.');
  }
}
