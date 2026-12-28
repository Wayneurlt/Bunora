import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { goodsReceiptSchema, supplierQuickSchema } from '@bunora/shared';
import { Ctx, RequireAnyPermission, RequirePermissions } from '../../common/auth/decorators';
import type { AuthContext } from '../../common/auth/auth-context';
import { ZodPipe } from '../../common/http/zod.pipe';
import { listQuerySchema } from '../../common/http/pagination';
import { isYmd } from '../../common/util/dates';
import { PurchasingService } from './purchasing.service';

const receiptsQuery = listQuerySchema.extend({
  branchId: z.string().uuid().optional(),
  supplierId: z.string().uuid().optional(),
  from: z.string().refine(isYmd).optional(),
  to: z.string().refine(isYmd).optional(),
});

@Controller('suppliers')
export class SuppliersController {
  constructor(private readonly purchasing: PurchasingService) {}

  @Get()
  @RequireAnyPermission('suppliers.view', 'purchasing.receive')
  list(@Ctx() ctx: AuthContext, @Query(new ZodPipe(listQuerySchema)) q: z.infer<typeof listQuerySchema>) {
    return this.purchasing.suppliers(ctx, q);
  }

  @Post()
  @RequireAnyPermission('suppliers.manage', 'purchasing.receive')
  create(@Ctx() ctx: AuthContext, @Body(new ZodPipe(supplierQuickSchema)) body: any) {
    return this.purchasing.createSupplier(ctx, body);
  }
}

@Controller('goods-receipts')
export class GoodsReceiptsController {
  constructor(private readonly purchasing: PurchasingService) {}

  @Get('context')
  @RequirePermissions('purchasing.receive')
  context(@Ctx() ctx: AuthContext) {
    return this.purchasing.context(ctx);
  }

  @Get()
  @RequireAnyPermission('purchasing.receive', 'suppliers.view')
  list(@Ctx() ctx: AuthContext, @Query(new ZodPipe(receiptsQuery)) q: z.infer<typeof receiptsQuery>) {
    return this.purchasing.list(ctx, q);
  }

  @Get(':id')
  @RequireAnyPermission('purchasing.receive', 'suppliers.view')
  get(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.purchasing.get(ctx, id);
  }

  @Post()
  @RequirePermissions('purchasing.receive')
  receive(@Ctx() ctx: AuthContext, @Body(new ZodPipe(goodsReceiptSchema)) body: any) {
    return this.purchasing.receive(ctx, body);
  }
}
