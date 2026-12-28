import { Body, Controller, Get, Param, ParseUUIDPipe, Put, Query } from '@nestjs/common';
import { businessStatusSchema } from '@bunora/shared';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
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
        },
        ...paginate(q),
      }),
      this.prisma.business.count({ where }),
    ]);
    return toPage(rows.map(({ _count, ...b }) => ({ ...b, branchCount: _count.branches, userCount: _count.users })), total, q);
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
