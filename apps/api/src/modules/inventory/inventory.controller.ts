import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { approvalDecisionSchema, openingStockSchema, rejectionSchema, stockAdjustmentSchema } from '@bunora/shared';
import { Ctx, RequireAnyPermission, RequirePermissions } from '../../common/auth/decorators';
import type { AuthContext } from '../../common/auth/auth-context';
import { ZodPipe } from '../../common/http/zod.pipe';
import { listQuerySchema } from '../../common/http/pagination';
import { isYmd } from '../../common/util/dates';
import { InventoryService } from './inventory.service';

const scopeQuery = { branchId: z.string().uuid().optional(), locationId: z.string().uuid().optional() };
const balancesQuery = listQuerySchema.extend({ ...scopeQuery, productId: z.string().uuid().optional(), categoryId: z.string().uuid().optional(), nonZero: z.enum(['true', 'false']).optional().transform((v) => v === 'true') });
const movementsQuery = listQuerySchema.extend({
  ...scopeQuery,
  productId: z.string().uuid().optional(),
  type: z.string().max(40).optional(),
  from: z.string().refine(isYmd).optional(),
  to: z.string().refine(isYmd).optional(),
});
const adjustmentsQuery = listQuerySchema.extend({
  ...scopeQuery,
  status: z.enum(['DRAFT', 'PENDING_APPROVAL', 'POSTED', 'REJECTED', 'CANCELLED']).optional(),
  reason: z.enum(['DAMAGE', 'EXPIRY', 'LOSS', 'CORRECTION', 'STOCK_COUNT', 'OPENING']).optional(),
});

@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Get('locations')
  @RequireAnyPermission('inventory.view', 'inventory.adjust', 'inventory.adjust.approve', 'products.view')
  locations(@Ctx() ctx: AuthContext) {
    return this.inventory.locations(ctx);
  }

  @Get('balances')
  @RequirePermissions('inventory.view')
  balances(@Ctx() ctx: AuthContext, @Query(new ZodPipe(balancesQuery)) q: z.infer<typeof balancesQuery>) {
    return this.inventory.balances(ctx, q);
  }

  @Get('movements')
  @RequirePermissions('inventory.view')
  movements(@Ctx() ctx: AuthContext, @Query(new ZodPipe(movementsQuery)) q: z.infer<typeof movementsQuery>) {
    return this.inventory.movements(ctx, q);
  }

  @Get('valuation')
  @RequirePermissions('inventory.view', 'products.costs.view')
  valuation(@Ctx() ctx: AuthContext, @Query('branchId', new ParseUUIDPipe({ optional: true })) branchId?: string) {
    return this.inventory.valuation(ctx, { branchId });
  }

  /** Opening stock posts straight to the books, so it needs the approver permission. */
  @Post('opening-stock')
  @RequirePermissions('inventory.adjust', 'inventory.adjust.approve')
  openingStock(@Ctx() ctx: AuthContext, @Body(new ZodPipe(openingStockSchema)) body: any) {
    return this.inventory.recordOpeningStock(ctx, body);
  }

  @Get('adjustments')
  @RequireAnyPermission('inventory.adjust', 'inventory.adjust.approve', 'inventory.view')
  adjustments(@Ctx() ctx: AuthContext, @Query(new ZodPipe(adjustmentsQuery)) q: z.infer<typeof adjustmentsQuery>) {
    return this.inventory.listAdjustments(ctx, q);
  }

  @Get('adjustments/:id')
  @RequireAnyPermission('inventory.adjust', 'inventory.adjust.approve', 'inventory.view')
  adjustment(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.inventory.getAdjustment(ctx, id);
  }

  @Post('adjustments')
  @RequirePermissions('inventory.adjust')
  createAdjustment(@Ctx() ctx: AuthContext, @Body(new ZodPipe(stockAdjustmentSchema)) body: any) {
    return this.inventory.createAdjustment(ctx, body);
  }

  @Post('adjustments/:id/approve')
  @RequirePermissions('inventory.adjust.approve')
  approve(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(approvalDecisionSchema)) body: { comment?: string }) {
    return this.inventory.approveAdjustment(ctx, id, body.comment);
  }

  @Post('adjustments/:id/reject')
  @RequirePermissions('inventory.adjust.approve')
  reject(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(rejectionSchema)) body: { comment: string }) {
    return this.inventory.rejectAdjustment(ctx, id, body.comment);
  }
}
