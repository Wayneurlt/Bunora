import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { roleSchema } from '@bunora/shared';
import { Ctx, RequireAnyPermission, RequirePermissions } from '../../common/auth/decorators';
import type { AuthContext } from '../../common/auth/auth-context';
import { ZodPipe } from '../../common/http/zod.pipe';
import { RolesService } from './roles.service';

@Controller('roles')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get('permissions')
  @RequireAnyPermission('roles.manage', 'users.view')
  catalogue() {
    return this.roles.catalogue();
  }

  @Get()
  @RequireAnyPermission('roles.manage', 'users.view')
  list(@Ctx() ctx: AuthContext) {
    return this.roles.list(ctx);
  }

  @Post()
  @RequirePermissions('roles.manage')
  create(@Ctx() ctx: AuthContext, @Body(new ZodPipe(roleSchema)) body: any) {
    return this.roles.create(ctx, body);
  }

  @Put(':id')
  @RequirePermissions('roles.manage')
  update(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(roleSchema)) body: any) {
    return this.roles.update(ctx, id, body);
  }

  @Delete(':id')
  @RequirePermissions('roles.manage')
  remove(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.roles.remove(ctx, id);
  }
}
