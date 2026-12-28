import { Controller, Get, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Ctx } from '../../common/auth/decorators';
import type { AuthContext } from '../../common/auth/auth-context';

/** The signed-in user's notifications plus the approvals waiting for them (header bell). */
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(@Ctx() ctx: AuthContext) {
    if (!ctx.hasBusiness) return { unread: 0, items: [], approvals: { pending: 0, items: [] } };
    const canApprove = ctx.canAny('approvals.view', 'inventory.adjust.approve', 'inventory.transfer.approve', 'sales.refund.approve', 'accounting.journals.approve');
    const scope = ctx.branchScope();
    const approvalWhere = { businessId: ctx.businessId, status: 'PENDING' as const, requestedById: { not: ctx.userId }, ...(scope ? { OR: [{ branchId: null }, { branchId: { in: scope } }] } : {}) };
    const [items, unread, pending, pendingItems] = await Promise.all([
      this.prisma.notification.findMany({ where: { userId: ctx.userId }, orderBy: { createdAt: 'desc' }, take: 15 }),
      this.prisma.notification.count({ where: { userId: ctx.userId, readAt: null } }),
      canApprove ? this.prisma.approvalRequest.count({ where: approvalWhere }) : 0,
      canApprove ? this.prisma.approvalRequest.findMany({ where: approvalWhere, orderBy: { requestedAt: 'desc' }, take: 5, select: { id: true, type: true, entityType: true, entityId: true, summary: true, amount: true, requestedAt: true } }) : [],
    ]);
    return { unread, items, approvals: { pending, items: pendingItems } };
  }

  @Put('read-all')
  async readAll(@Ctx() ctx: AuthContext) {
    const res = await this.prisma.notification.updateMany({ where: { userId: ctx.userId, readAt: null }, data: { readAt: new Date() } });
    return { updated: res.count };
  }

  @Put(':id/read')
  async read(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    const res = await this.prisma.notification.updateMany({ where: { id, userId: ctx.userId, readAt: null }, data: { readAt: new Date() } });
    return { updated: res.count };
  }
}
