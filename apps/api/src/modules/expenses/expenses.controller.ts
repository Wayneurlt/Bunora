import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { expenseCategorySchema, expenseSchema, voidExpenseSchema } from '@bunora/shared';
import { Ctx, RequireAnyPermission, RequirePermissions } from '../../common/auth/decorators';
import type { AuthContext } from '../../common/auth/auth-context';
import { ZodPipe } from '../../common/http/zod.pipe';
import { listQuerySchema } from '../../common/http/pagination';
import { isYmd } from '../../common/util/dates';
import { ExpensesService } from './expenses.service';

const expensesQuery = listQuerySchema.extend({
  branchId: z.string().uuid().optional(),
  categoryId: z.string().uuid().optional(),
  status: z.enum(['POSTED', 'CANCELLED']).optional(),
  from: z.string().refine(isYmd).optional(),
  to: z.string().refine(isYmd).optional(),
});

@Controller('expenses')
export class ExpensesController {
  constructor(private readonly expenses: ExpensesService) {}

  @Get('context')
  @RequireAnyPermission('expenses.view', 'expenses.create')
  context(@Ctx() ctx: AuthContext) {
    return this.expenses.context(ctx);
  }

  @Get()
  @RequirePermissions('expenses.view')
  list(@Ctx() ctx: AuthContext, @Query(new ZodPipe(expensesQuery)) q: z.infer<typeof expensesQuery>) {
    return this.expenses.list(ctx, q);
  }

  @Get(':id')
  @RequireAnyPermission('expenses.view', 'expenses.create')
  get(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.expenses.get(ctx, id);
  }

  @Post()
  @RequirePermissions('expenses.create')
  record(@Ctx() ctx: AuthContext, @Body(new ZodPipe(expenseSchema)) body: any) {
    return this.expenses.record(ctx, body);
  }

  @Post(':id/cancel')
  @RequirePermissions('expenses.approve')
  cancel(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(voidExpenseSchema)) body: { reason: string }) {
    return this.expenses.cancel(ctx, id, body.reason);
  }
}

@Controller('expense-categories')
export class ExpenseCategoriesController {
  constructor(private readonly expenses: ExpensesService) {}

  @Get()
  @RequireAnyPermission('expenses.view', 'expenses.create')
  list(@Ctx() ctx: AuthContext) {
    return this.expenses.categories(ctx);
  }

  @Post()
  @RequireAnyPermission('accounting.accounts', 'expenses.approve')
  create(@Ctx() ctx: AuthContext, @Body(new ZodPipe(expenseCategorySchema)) body: any) {
    return this.expenses.createCategory(ctx, body);
  }
}
