import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { businessStatusSchema, resetPasswordSchema } from '@bunora/shared';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PasswordService } from '../auth/password.service';
import { platformToday, subscriptionView } from './platform-util';
import { AuditService } from '../../common/audit.service';
import { SessionService } from '../../common/auth/session.service';
import { Ctx, PlatformAdminOnly } from '../../common/auth/decorators';
import type { AuthContext } from '../../common/auth/auth-context';
import { ZodPipe } from '../../common/http/zod.pipe';
import { NotFound } from '../../common/http/errors';
import { listQuerySchema, paginate, toPage, type ListQuery } from '../../common/http/pagination';

/** Super-administrator console: business accounts and platform activity. */
@Controller('platform')
@PlatformAdminOnly()
export class PlatformController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sessions: SessionService,
    private readonly passwords: PasswordService,
  ) {}

  @Get('overview')
  async overview() {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [businesses, active, users, logins24h, failed24h] = await Promise.all([
      this.prisma.business.count(),
      this.prisma.business.count({ where: { status: 'ACTIVE' } }),
      this.prisma.user.count({ where: { isPlatformAdmin: false } }),
      this.prisma.loginAttempt.count({ where: { success: true, createdAt: { gte: since } } }),
      this.prisma.loginAttempt.count({ where: { success: false, createdAt: { gte: since } } }),
    ]);
    return { businesses, activeBusinesses: active, suspendedBusinesses: businesses - active, users, logins24h, failedLogins24h: failed24h };
  }

  @Get('businesses')
  async businesses(@Query(new ZodPipe(listQuerySchema)) q: ListQuery) {
    const where: Prisma.BusinessWhereInput = q.search
      ? { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { email: { contains: q.search, mode: 'insensitive' } }, { kraPin: { contains: q.search.toUpperCase() } }] }
      : {};
    const [rows, total] = await Promise.all([
      this.prisma.business.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true, name: true, businessType: true, city: true, email: true, phone: true, kraPin: true, status: true, statusReason: true, createdAt: true,
          _count: { select: { branches: true, users: true } },
          subscription: { include: { plan: true } },
        },
        ...paginate(q),
      }),
      this.prisma.business.count({ where }),
    ]);
    const today = platformToday();
    return toPage(rows.map(({ _count, subscription, ...b }) => ({ ...b, branchCount: _count.branches, userCount: _count.users, subscription: subscriptionView(subscription, today) })), total, q);
  }

  /**
   * One business account: profile, branches, employees and usage counts. Counts only:
   * a platform administrator never sees a business's sales values, stock or books.
   */
  @Get('businesses/:id')
  async business(@Param('id', ParseUUIDPipe) id: string) {
    const b = await this.prisma.business.findUnique({
      where: { id },
      select: {
        id: true, name: true, legalName: true, businessType: true, registrationNumber: true, kraPin: true, vatRegistered: true,
        address: true, city: true, phone: true, email: true, currency: true, status: true, statusReason: true, createdAt: true,
        branches: { select: { id: true, name: true, code: true, city: true, isHeadOffice: true, isActive: true }, orderBy: [{ isHeadOffice: 'desc' }, { name: 'asc' }] },
        users: {
          select: {
            id: true, fullName: true, email: true, phone: true, jobTitle: true, status: true, lastLoginAt: true, lockedUntil: true, mustChangePassword: true, createdAt: true,
            roles: { select: { role: { select: { key: true, name: true } } } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!b) throw new NotFound('Business');
    const since30 = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const [products, customers, sales30, lastSale, lastSignIn, history] = await Promise.all([
      this.prisma.product.count({ where: { businessId: id } }),
      this.prisma.customer.count({ where: { businessId: id } }),
      this.prisma.sale.count({ where: { businessId: id, saleDate: { gte: since30 } } }),
      this.prisma.sale.findFirst({ where: { businessId: id }, orderBy: { saleDate: 'desc' }, select: { saleDate: true } }),
      this.prisma.loginAttempt.findFirst({ where: { success: true, user: { businessId: id } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
      this.prisma.auditLog.findMany({
        where: { businessId: id, OR: [{ action: 'business.registered' }, { action: { startsWith: 'platform.' } }] },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: { id: true, action: true, summary: true, after: true, createdAt: true, userId: true },
      }),
    ]);
    const actorIds = [...new Set(history.map((h) => h.userId).filter((v): v is string => !!v))];
    const actors = actorIds.length ? await this.prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, fullName: true } }) : [];
    const actorName = new Map(actors.map((a) => [a.id, a.fullName]));
    const { users, ...profile } = b;
    return {
      ...profile,
      users: users.map(({ roles, ...u }) => ({ ...u, roles: roles.map((r) => r.role), isOwner: roles.some((r) => r.role.key === 'owner') })),
      usage: { products, customers, sales30d: sales30, lastSaleAt: lastSale?.saleDate ?? null, lastSignInAt: lastSignIn?.createdAt ?? null },
      history: history.map(({ userId, ...h }) => ({ ...h, by: userId ? (actorName.get(userId) ?? null) : null })),
    };
  }

  /** Sets a temporary password for one of the business's employees (usually a locked-out owner). */
  @Post('businesses/:id/users/:userId/reset-password')
  @HttpCode(200)
  async resetPassword(
    @Ctx() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body(new ZodPipe(resetPasswordSchema)) body: { temporaryPassword: string },
  ) {
    const user = await this.prisma.user.findFirst({ where: { id: userId, businessId: id }, select: { id: true, fullName: true } });
    if (!user) throw new NotFound('Employee');
    const passwordHash = await this.passwords.hash(body.temporaryPassword);
    await this.prisma.tx(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { passwordHash, mustChangePassword: true, failedLoginCount: 0, lockedUntil: null } });
      await this.audit.log({ userId: ctx.userId, businessId: id, ip: ctx.ip }, {
        action: 'platform.password_reset', entityType: 'User', entityId: user.id,
        summary: `Temporary password set for ${user.fullName} by platform administrator`,
      }, tx);
    });
    await this.sessions.revokeAllForUser(user.id);
    return { ok: true };
  }

  @Put('businesses/:id/status')
  async setStatus(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(businessStatusSchema)) body: { status: 'ACTIVE' | 'SUSPENDED'; reason?: string }) {
    const before = await this.prisma.business.findUnique({ where: { id } });
    if (!before) throw new NotFound('Business');
    const after = await this.prisma.business.update({ where: { id }, data: { status: body.status, statusReason: body.reason ?? null } });
    await this.audit.log({ userId: ctx.userId, businessId: id, ip: ctx.ip }, {
      action: body.status === 'SUSPENDED' ? 'platform.business_suspended' : 'platform.business_reactivated',
      entityType: 'Business', entityId: id, summary: `${body.status === 'SUSPENDED' ? 'Suspended' : 'Reactivated'} by platform administrator`,
      before: { status: before.status }, after: { status: after.status, reason: body.reason },
    });
    if (body.status === 'SUSPENDED') {
      const users = await this.prisma.user.findMany({ where: { businessId: id }, select: { id: true } });
      for (const u of users) await this.sessions.revokeAllForUser(u.id);
    }
    return after;
  }

  @Get('activity')
  async activity(@Query(new ZodPipe(listQuerySchema)) q: ListQuery) {
    const [rows, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where: { action: { in: ['business.registered', 'platform.business_suspended', 'platform.business_reactivated'] } },
        orderBy: { createdAt: 'desc' },
        include: { business: { select: { name: true } } },
        ...paginate(q),
      }),
      this.prisma.auditLog.count({ where: { action: { in: ['business.registered', 'platform.business_suspended', 'platform.business_reactivated'] } } }),
    ]);
    return toPage(rows, total, q);
  }
}
