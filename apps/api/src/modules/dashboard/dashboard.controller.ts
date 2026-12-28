import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { Ctx, RequirePermissions } from '../../common/auth/decorators';
import type { AuthContext } from '../../common/auth/auth-context';
import { ZodPipe } from '../../common/http/zod.pipe';
import { isYmd } from '../../common/util/dates';
import { DashboardService } from './dashboard.service';

const dashboardQuery = z
  .object({
    from: z.string().refine(isYmd, 'Use YYYY-MM-DD').optional(),
    to: z.string().refine(isYmd, 'Use YYYY-MM-DD').optional(),
    branchId: z.string().uuid().optional(),
    categoryId: z.string().uuid().optional(),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, { message: 'Start date must be before end date', path: ['from'] })
  .refine((v) => !v.from || !v.to || (Date.parse(v.to) - Date.parse(v.from)) / 86400000 <= 366, { message: 'Choose a range of one year or less', path: ['to'] });

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  @RequirePermissions('dashboard.view')
  summary(@Ctx() ctx: AuthContext, @Query(new ZodPipe(dashboardQuery)) q: z.infer<typeof dashboardQuery>) {
    return this.dashboard.summary(ctx, q);
  }
}
