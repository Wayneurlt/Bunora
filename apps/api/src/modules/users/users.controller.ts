import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { employeeCreateSchema, employeeStatusSchema, employeeUpdateSchema, permissionOverridesSchema, resetPasswordSchema } from '@bunora/shared';
import { Ctx, RequirePermissions } from '../../common/auth/decorators';
import type { AuthContext } from '../../common/auth/auth-context';
import { ZodPipe } from '../../common/http/zod.pipe';
import { listQuerySchema } from '../../common/http/pagination';
import { UsersService } from './users.service';

const userListQuery = listQuerySchema.extend({
  status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  roleId: z.string().uuid().optional(),
  branchId: z.string().uuid().optional(),
});

@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @RequirePermissions('users.view')
  list(@Ctx() ctx: AuthContext, @Query(new ZodPipe(userListQuery)) q: any) {
    return this.users.list(ctx, q);
  }

  @Get(':id')
  @RequirePermissions('users.view')
  get(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.users.get(ctx, id);
  }

  @Post()
  @RequirePermissions('users.manage')
  create(@Ctx() ctx: AuthContext, @Body(new ZodPipe(employeeCreateSchema)) body: any) {
    return this.users.create(ctx, body);
  }

  @Put(':id')
  @RequirePermissions('users.manage')
  update(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(employeeUpdateSchema)) body: any) {
    return this.users.update(ctx, id, body);
  }

  @Put(':id/status')
  @RequirePermissions('users.manage')
  status(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(employeeStatusSchema)) body: { status: 'ACTIVE' | 'SUSPENDED' }) {
    return this.users.setStatus(ctx, id, body.status);
  }

  @Post(':id/reset-password')
  @RequirePermissions('users.manage')
  resetPassword(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(resetPasswordSchema)) body: { temporaryPassword: string }) {
    return this.users.resetPassword(ctx, id, body.temporaryPassword);
  }

  @Put(':id/permissions')
  @RequirePermissions('users.manage', 'roles.manage')
  overrides(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(permissionOverridesSchema)) body: any) {
    return this.users.setOverrides(ctx, id, body.overrides);
  }
}
