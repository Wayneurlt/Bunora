import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { productSchema, productStatusSchema } from '@bunora/shared';
import { Ctx, RequireAnyPermission, RequirePermissions } from '../../common/auth/decorators';
import type { AuthContext } from '../../common/auth/auth-context';
import { ZodPipe } from '../../common/http/zod.pipe';
import { listQuerySchema } from '../../common/http/pagination';
import { ProductsService } from './products.service';

const productListQuery = listQuerySchema.extend({
  categoryId: z.string().uuid().optional(),
  brandId: z.string().uuid().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'ARCHIVED', 'ALL']).optional(),
  stock: z.enum(['low', 'out', 'in']).optional(),
  branchId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
});

@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  @RequireAnyPermission('products.view', 'inventory.view', 'pos.access')
  list(@Ctx() ctx: AuthContext, @Query(new ZodPipe(productListQuery)) q: z.infer<typeof productListQuery>) {
    return this.products.list(ctx, q);
  }

  @Get('lookup')
  @RequireAnyPermission('products.view', 'inventory.view', 'pos.access')
  lookup(@Ctx() ctx: AuthContext, @Query('code') code = '') {
    return this.products.lookup(ctx, code);
  }

  @Get(':id')
  @RequireAnyPermission('products.view', 'inventory.view', 'pos.access')
  get(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.products.get(ctx, id);
  }

  @Post()
  @RequirePermissions('products.manage')
  create(@Ctx() ctx: AuthContext, @Body(new ZodPipe(productSchema)) body: any) {
    return this.products.create(ctx, body);
  }

  @Put(':id')
  @RequirePermissions('products.manage')
  update(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(productSchema)) body: any) {
    return this.products.update(ctx, id, body);
  }

  @Put(':id/status')
  @RequirePermissions('products.manage')
  status(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(productStatusSchema)) body: { status: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED' }) {
    return this.products.setStatus(ctx, id, body.status);
  }
}
