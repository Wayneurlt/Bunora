import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { Ctx, RequirePermissions } from '../../common/auth/decorators';
import type { AuthContext } from '../../common/auth/auth-context';
import { ZodPipe } from '../../common/http/zod.pipe';
import { isYmd } from '../../common/util/dates';
import { ReportsService } from './reports.service';

const ymd = z.string().refine(isYmd, 'Use a date like 2026-01-31');
const range = z
  .object({ from: ymd, to: ymd, branchId: z.string().uuid().optional(), categoryId: z.string().uuid().optional() })
  .refine((r) => r.from <= r.to, { message: 'The start date must be on or before the end date', path: ['from'] })
  .refine((r) => (Date.parse(r.to) - Date.parse(r.from)) / 86_400_000 <= 731, { message: 'Choose a period of at most two years', path: ['from'] });
const summaryQuery = range.and(z.object({ group: z.enum(['day', 'week', 'month']).default('day') }));
const stockQuery = z.object({ branchId: z.string().uuid().optional(), categoryId: z.string().uuid().optional() });

@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('sales-summary')
  @RequirePermissions('reports.sales')
  salesSummary(@Ctx() ctx: AuthContext, @Query(new ZodPipe(summaryQuery)) q: z.infer<typeof summaryQuery>) {
    return this.reports.salesSummary(ctx, q);
  }

  @Get('sales-by-product')
  @RequirePermissions('reports.sales')
  salesByProduct(@Ctx() ctx: AuthContext, @Query(new ZodPipe(range)) q: z.infer<typeof range>) {
    return this.reports.salesByProduct(ctx, q);
  }

  @Get('payments')
  @RequirePermissions('reports.sales')
  payments(@Ctx() ctx: AuthContext, @Query(new ZodPipe(range)) q: z.infer<typeof range>) {
    return this.reports.payments(ctx, q);
  }

  @Get('income-statement')
  @RequirePermissions('reports.financial')
  incomeStatement(@Ctx() ctx: AuthContext, @Query(new ZodPipe(range)) q: z.infer<typeof range>) {
    return this.reports.incomeStatement(ctx, q);
  }

  @Get('stock')
  @RequirePermissions('reports.inventory')
  stock(@Ctx() ctx: AuthContext, @Query(new ZodPipe(stockQuery)) q: z.infer<typeof stockQuery>) {
    return this.reports.stock(ctx, q);
  }
}
