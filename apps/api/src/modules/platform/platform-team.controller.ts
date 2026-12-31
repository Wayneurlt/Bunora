import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { platformAdminSchema, platformAdminStatusSchema, resetPasswordSchema } from '@bunora/shared';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../common/audit.service';
import { SessionService } from '../../common/auth/session.service';
import { Ctx, PlatformAdminOnly } from '../../common/auth/decorators';
import type { AuthContext } from '../../common/auth/auth-context';
import { ZodPipe } from '../../common/http/zod.pipe';
import { BusinessRuleError, Conflict, NotFound } from '../../common/http/errors';
import { listQuerySchema, paginate, toPage, type ListQuery } from '../../common/http/pagination';
import { PasswordService } from '../auth/password.service';

const ADMIN_SELECT = {
  id: true, fullName: true, email: true, status: true, lastLoginAt: true, lockedUntil: true, mustChangePassword: true, createdAt: true,
} satisfies Prisma.UserSelect;

const auditQuerySchema = listQuerySchema.extend({
  /** business = sign-ups, suspensions and reactivations; team = administrators; billing = plans and payments; security = resets and unlocks. */
  kind: z.enum(['all', 'business', 'team', 'billing', 'security']).optional().default('all'),
});
const AUDIT_KINDS: Record<string, Prisma.AuditLogWhereInput> = {
  all: { OR: [{ action: 'business.registered' }, { action: { startsWith: 'platform.' } }] },
  business: { action: { in: ['business.registered', 'platform.business_suspended', 'platform.business_reactivated'] } },
  team: { action: { startsWith: 'platform.admin_' } },
  billing: { action: { in: ['platform.plan_created', 'platform.plan_updated', 'platform.subscription_updated', 'platform.payment_recorded', 'platform.payment_voided'] } },
  security: { action: { in: ['platform.password_reset', 'platform.account_unlocked'] } },
};

/** The platform's own team, sign-in security and the platform audit log. */
@Controller('platform')
@PlatformAdminOnly()
export class PlatformTeamController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sessions: SessionService,
    private readonly passwords: PasswordService,
  ) {}

  @Get('admins')
  async admins(@Ctx() ctx: AuthContext) {
    const rows = await this.prisma.user.findMany({ where: { isPlatformAdmin: true }, select: ADMIN_SELECT, orderBy: { createdAt: 'asc' } });
    return rows.map((r) => ({ ...r, isYou: r.id === ctx.userId }));
  }

  @Post('admins')
  async addAdmin(@Ctx() ctx: AuthContext, @Body(new ZodPipe(platformAdminSchema)) body: { fullName: string; email: string; temporaryPassword: string }) {
    if (await this.prisma.user.findUnique({ where: { email: body.email }, select: { id: true } })) {
      throw new Conflict('That email already has a Bunora account.', 'EMAIL_TAKEN', { fieldErrors: { email: 'That email already has a Bunora account.' } });
    }
    const passwordHash = await this.passwords.hash(body.temporaryPassword);
    return this.prisma.tx(async (tx) => {
      const user = await tx.user.create({
        data: { email: body.email, fullName: body.fullName, passwordHash, isPlatformAdmin: true, mustChangePassword: true },
        select: ADMIN_SELECT,
      });
      await this.audit.log(ctx, { action: 'platform.admin_added', entityType: 'User', entityId: user.id, summary: `Added platform administrator ${user.fullName}`, after: { email: user.email } }, tx);
      return user;
    });
  }

  @Put('admins/:id/status')
  async setAdminStatus(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(platformAdminStatusSchema)) body: { status: 'ACTIVE' | 'SUSPENDED' }) {
    if (id === ctx.userId) throw new BusinessRuleError('SELF', 'You cannot change your own access. Ask another administrator.');
    const result = await this.prisma.tx(async (tx) => {
      // One administrator at a time, so two cannot remove each other and leave nobody.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('platform-admins'))`;
      const admin = await tx.user.findFirst({ where: { id, isPlatformAdmin: true }, select: ADMIN_SELECT });
      if (!admin) throw new NotFound('Administrator');
      if (body.status === 'SUSPENDED' && admin.status === 'ACTIVE') {
        const others = await tx.user.count({ where: { isPlatformAdmin: true, status: 'ACTIVE', id: { not: id } } });
        if (others === 0) throw new BusinessRuleError('LAST_ADMIN', 'Bunora needs at least one active platform administrator.');
      }
      const updated = await tx.user.update({ where: { id }, data: { status: body.status }, select: ADMIN_SELECT });
      await this.audit.log(ctx, {
        action: body.status === 'SUSPENDED' ? 'platform.admin_removed' : 'platform.admin_restored', entityType: 'User', entityId: id,
        summary: `${body.status === 'SUSPENDED' ? 'Removed access for' : 'Restored access for'} platform administrator ${admin.fullName}`,
        before: { status: admin.status }, after: { status: body.status },
      }, tx);
      return updated;
    });
    if (body.status === 'SUSPENDED') await this.sessions.revokeAllForUser(id);
    return result;
  }

  @Post('admins/:id/reset-password')
  @HttpCode(200)
  async resetAdminPassword(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(resetPasswordSchema)) body: { temporaryPassword: string }) {
    if (id === ctx.userId) throw new BusinessRuleError('SELF', 'Use Change password to change your own password.');
    const admin = await this.prisma.user.findFirst({ where: { id, isPlatformAdmin: true }, select: { id: true, fullName: true } });
    if (!admin) throw new NotFound('Administrator');
    const passwordHash = await this.passwords.hash(body.temporaryPassword);
    await this.prisma.tx(async (tx) => {
      await tx.user.update({ where: { id }, data: { passwordHash, mustChangePassword: true, failedLoginCount: 0, lockedUntil: null } });
      await this.audit.log(ctx, { action: 'platform.admin_password_reset', entityType: 'User', entityId: id, summary: `Temporary password set for platform administrator ${admin.fullName}` }, tx);
    });
    await this.sessions.revokeAllForUser(id);
    return { ok: true };
  }

  /** Failed sign-ins and locked accounts across Bunora. */
  @Get('security')
  async security() {
    const now = new Date();
    const day = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const week = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const [failed24h, failed7d, ok7d, locked, recent, topEmails] = await Promise.all([
      this.prisma.loginAttempt.count({ where: { success: false, createdAt: { gte: day } } }),
      this.prisma.loginAttempt.count({ where: { success: false, createdAt: { gte: week } } }),
      this.prisma.loginAttempt.count({ where: { success: true, createdAt: { gte: week } } }),
      this.prisma.user.findMany({
        where: { lockedUntil: { gt: now } },
        select: { id: true, fullName: true, email: true, lockedUntil: true, failedLoginCount: true, isPlatformAdmin: true, business: { select: { id: true, name: true } } },
        orderBy: { lockedUntil: 'desc' },
      }),
      this.prisma.loginAttempt.findMany({
        where: { success: false, createdAt: { gte: week } },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: { id: true, email: true, reason: true, ip: true, createdAt: true, user: { select: { fullName: true, business: { select: { id: true, name: true } } } } },
      }),
      this.prisma.loginAttempt.groupBy({
        by: ['email'], where: { success: false, createdAt: { gte: week } }, _count: { _all: true }, orderBy: { _count: { email: 'desc' } }, take: 5,
      }),
    ]);
    return {
      failed24h, failed7d, successful7d: ok7d,
      locked,
      recentFailures: recent,
      topFailedEmails: topEmails.map((t) => ({ email: t.email, count: t._count._all })),
    };
  }

  /** Lets a locked-out person try again now instead of waiting for the lock to expire. */
  @Post('users/:id/unlock')
  @HttpCode(200)
  async unlock(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    const user = await this.prisma.user.findUnique({ where: { id }, select: { id: true, fullName: true, businessId: true } });
    if (!user) throw new NotFound('Account');
    await this.prisma.tx(async (tx) => {
      await tx.user.update({ where: { id }, data: { lockedUntil: null, failedLoginCount: 0 } });
      await this.audit.log({ userId: ctx.userId, businessId: user.businessId, ip: ctx.ip }, {
        action: 'platform.account_unlocked', entityType: 'User', entityId: id, summary: `Unlocked sign-in for ${user.fullName}`,
      }, tx);
    });
    return { ok: true };
  }

  /** Everything platform administrators did, plus business sign-ups. */
  @Get('audit')
  async auditLog(@Query(new ZodPipe(auditQuerySchema)) q: ListQuery & { kind: keyof typeof AUDIT_KINDS }) {
    const where: Prisma.AuditLogWhereInput = {
      AND: [
        AUDIT_KINDS[q.kind]!,
        ...(q.search ? [{ OR: [{ summary: { contains: q.search, mode: 'insensitive' as const } }, { business: { name: { contains: q.search, mode: 'insensitive' as const } } }] }] : []),
      ],
    };
    const [rows, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where, orderBy: { createdAt: 'desc' }, ...paginate(q),
        select: { id: true, action: true, summary: true, ip: true, createdAt: true, userId: true, business: { select: { id: true, name: true } } },
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    const ids = [...new Set(rows.map((r) => r.userId).filter((v): v is string => !!v))];
    const people = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, isPlatformAdmin: true } }) : [];
    const byId = new Map(people.map((p) => [p.id, p]));
    return toPage(rows.map(({ userId, ...r }) => ({ ...r, by: userId ? (byId.get(userId) ?? null) : null })), total, q);
  }
}
