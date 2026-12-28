import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { branchSchema, locationSchema } from '@bunora/shared';
import { Ctx, RequirePermissions } from '../../common/auth/decorators';
import type { AuthContext } from '../../common/auth/auth-context';
import { ZodPipe } from '../../common/http/zod.pipe';
import { BranchesService } from './branches.service';

@Controller('branches')
export class BranchesController {
  constructor(private readonly branches: BranchesService) {}

  @Get()
  @RequirePermissions('branches.view')
  list(@Ctx() ctx: AuthContext, @Query('includeInactive') includeInactive?: string) {
    return this.branches.list(ctx, { includeInactive: includeInactive === 'true' });
  }

  @Get(':id')
  @RequirePermissions('branches.view')
  get(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.branches.get(ctx, id);
  }

  @Post()
  @RequirePermissions('branches.manage')
  create(@Ctx() ctx: AuthContext, @Body(new ZodPipe(branchSchema)) body: any) {
    return this.branches.create(ctx, body);
  }

  @Put(':id')
  @RequirePermissions('branches.manage')
  update(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(branchSchema)) body: any) {
    return this.branches.update(ctx, id, body);
  }

  @Post(':id/locations')
  @RequirePermissions('branches.manage')
  createLocation(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(locationSchema)) body: any) {
    return this.branches.createLocation(ctx, id, body);
  }

  @Put('locations/:locationId')
  @RequirePermissions('branches.manage')
  updateLocation(@Ctx() ctx: AuthContext, @Param('locationId', ParseUUIDPipe) id: string, @Body(new ZodPipe(locationSchema)) body: any) {
    return this.branches.updateLocation(ctx, id, body);
  }
}
