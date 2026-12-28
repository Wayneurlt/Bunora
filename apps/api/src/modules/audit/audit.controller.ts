import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { Ctx, RequirePermissions } from '../../common/auth/decorators';
import type { AuthContext } from '../../common/auth/auth-context';
import { ZodPipe } from '../../common/http/zod.pipe';
import { listQuerySchema, paginate, toPage } from '../../common/http/pagination';
import { isYmd, localRange } from '../../common/util/dates';

const auditQuery = listQuerySchema.extend({
  entityType: z.string().max(60).optional(),
  entityId: z.string().max(60).optional(),
  userId: z.string().uuid().optional(),
  action: z.string().max(80).optional(),
  from: z.string().refine(isYmd).optional(),
  to: z.string().refine(isYmd).optional(),
});

const loginQuery = listQuerySchema.extend({
  success: z.enum(['true', 'false']).optional(),
  from: z.string().refine(isYmd).optional(),
  to: z.string().refine(isYmd).optional(),
});

@Controller('audit')
export class AuditController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @RequirePermissions('audit.view')
  async list(@Ctx() ctx: AuthContext, @Query(new ZodPipe(auditQuery)) q: z.infer<typeof auditQuery>) {
    const where: Prisma.AuditLogWhereInput = {
      businessId: ctx.businessId,
      ...(q.entityType ? { entityType: q.entityType } : {}),
      ...(q.entityId ? { entityId: q.entityId } : {}),
      ...(q.userId ? { userId: q.userId } : {}),
      ...(q.action ? { action: { startsWith: q.action } } : {}),
      ...(q.from && q.to ? { createdAt: localRange(q.from, q.to, ctx.timezone) } : {}),
      ...(q.search ? { summary: { contains: q.search, mode: 'insensitive' } } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, ...paginate(q) }),
      this.prisma.auditLog.count({ where }),
    ]);
    const users = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.userId).filter((v): v is string => !!v))] } },
      select: { id: true, fullName: true },
    });
    const names = new Map(users.map((u) => [u.id, u.fullName]));
    return toPage(rows.map((r) => ({ ...r, userName: r.userId ? names.get(r.userId) ?? 'Unknown' : 'System' })), total, q);
  }

  /** Login history and failed-login monitoring for the business's employees. */
  @Get('logins')
  @RequirePermissions('audit.view')
  async logins(@Ctx() ctx: AuthContext, @Query(new ZodPipe(loginQuery)) q: z.infer<typeof loginQuery>) {
    const where: Prisma.LoginAttemptWhereInput = {
      user: { businessId: ctx.businessId },
      ...(q.success ? { success: q.success === 'true' } : {}),
      ...(q.from && q.to ? { createdAt: localRange(q.from, q.to, ctx.timezone) } : {}),
      ...(q.search ? { email: { contains: q.search, mode: 'insensitive' } } : {}),
    };
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [rows, total, failed24h, locked] = await Promise.all([
      this.prisma.loginAttempt.findMany({ where, orderBy: { createdAt: 'desc' }, include: { user: { select: { fullName: true } } }, ...paginate(q) }),
      this.prisma.loginAttempt.count({ where }),
      this.prisma.loginAttempt.count({ where: { user: { businessId: ctx.businessId }, success: false, createdAt: { gte: since } } }),
      this.prisma.user.count({ where: { businessId: ctx.businessId, lockedUntil: { gt: new Date() } } }),
    ]);
    return { ...toPage(rows, total, q), summary: { failedLast24h: failed24h, lockedAccounts: locked } };
  }
}
