import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { cashCountSchema, customerQuickSchema, saleSchema, voidSaleSchema } from '@bunora/shared';
import { Ctx, RequireAnyPermission, RequirePermissions } from '../../common/auth/decorators';
import type { AuthContext } from '../../common/auth/auth-context';
import { ZodPipe } from '../../common/http/zod.pipe';
import { listQuerySchema } from '../../common/http/pagination';
import { isYmd } from '../../common/util/dates';
import { PosService } from './pos.service';
import { SalesService } from './sales.service';
import { CashCountService } from './cash-count.service';

const limit = z.coerce.number().int().min(1).max(200).default(48);
const productsQuery = z.object({ search: z.string().trim().max(120).optional(), categoryId: z.string().uuid().optional(), locationId: z.string().uuid().optional(), limit });
const lookupQuery = z.object({ code: z.string().trim().min(1).max(120), locationId: z.string().uuid().optional() });
const customersQuery = z.object({ search: z.string().trim().max(120).optional(), limit: limit.default(20) });
const salesQuery = listQuerySchema.extend({
  order: z.enum(['asc', 'desc']).default('desc'),
  status: z.enum(['COMPLETED', 'VOIDED']).optional(),
  paymentStatus: z.enum(['UNPAID', 'PARTIAL', 'PAID', 'PARTIALLY_REFUNDED', 'REFUNDED']).optional(),
  channel: z.enum(['RETAIL', 'WHOLESALE', 'DISTRIBUTOR']).optional(),
  branchId: z.string().uuid().optional(),
  cashierId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  outstanding: z.enum(['true', 'false']).optional().transform((v) => v === 'true'),
  from: z.string().refine(isYmd).optional(),
  to: z.string().refine(isYmd).optional(),
});
const countsQuery = listQuerySchema.extend({ branchId: z.string().uuid().optional() });
const dayQuery = z.object({ branchId: z.string().uuid(), date: z.string().refine(isYmd, 'Use a date like 2026-01-31') });

@Controller('pos')
export class PosController {
  constructor(private readonly pos: PosService) {}

  @Get('context')
  @RequirePermissions('pos.access')
  context(@Ctx() ctx: AuthContext) {
    return this.pos.context(ctx);
  }

  @Get('products')
  @RequirePermissions('pos.access')
  products(@Ctx() ctx: AuthContext, @Query(new ZodPipe(productsQuery)) q: z.infer<typeof productsQuery>) {
    return this.pos.products(ctx, q);
  }

  @Get('lookup')
  @RequirePermissions('pos.access')
  lookup(@Ctx() ctx: AuthContext, @Query(new ZodPipe(lookupQuery)) q: z.infer<typeof lookupQuery>) {
    return this.pos.lookup(ctx, q.code, q.locationId);
  }
}

@Controller('customers')
export class CustomersController {
  constructor(private readonly pos: PosService) {}

  @Get()
  @RequireAnyPermission('customers.view', 'pos.access')
  list(@Ctx() ctx: AuthContext, @Query(new ZodPipe(customersQuery)) q: z.infer<typeof customersQuery>) {
    return this.pos.customers(ctx, q);
  }

  @Post()
  @RequirePermissions('customers.manage')
  create(@Ctx() ctx: AuthContext, @Body(new ZodPipe(customerQuickSchema)) body: any) {
    return this.pos.createCustomer(ctx, body);
  }
}

@Controller('sales')
export class SalesController {
  constructor(private readonly sales: SalesService) {}

  @Get()
  @RequireAnyPermission('sales.view', 'sales.view.all')
  list(@Ctx() ctx: AuthContext, @Query(new ZodPipe(salesQuery)) q: z.infer<typeof salesQuery>) {
    return this.sales.list(ctx, q);
  }

  @Get(':id')
  @RequireAnyPermission('sales.view', 'sales.view.all', 'pos.access')
  get(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.sales.get(ctx, id);
  }

  @Post()
  @RequirePermissions('pos.access')
  create(@Ctx() ctx: AuthContext, @Body(new ZodPipe(saleSchema)) body: any) {
    return this.sales.create(ctx, body);
  }

  @Post(':id/void')
  @RequirePermissions('sales.void')
  void(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(voidSaleSchema)) body: { reason: string }) {
    return this.sales.void(ctx, id, body.reason);
  }
}

@Controller('cash-counts')
export class CashCountController {
  constructor(private readonly counts: CashCountService) {}

  @Get()
  @RequireAnyPermission('shifts.manage', 'shifts.supervise')
  list(@Ctx() ctx: AuthContext, @Query(new ZodPipe(countsQuery)) q: z.infer<typeof countsQuery>) {
    return this.counts.list(ctx, q);
  }

  /** The day's cash sales for a branch, and its count if done. */
  @Get('day')
  @RequireAnyPermission('shifts.manage', 'shifts.supervise')
  day(@Ctx() ctx: AuthContext, @Query(new ZodPipe(dayQuery)) q: z.infer<typeof dayQuery>) {
    return this.counts.day(ctx, q.branchId, q.date);
  }

  @Post()
  @RequirePermissions('shifts.manage')
  create(@Ctx() ctx: AuthContext, @Body(new ZodPipe(cashCountSchema)) body: any) {
    return this.counts.create(ctx, body);
  }
}
