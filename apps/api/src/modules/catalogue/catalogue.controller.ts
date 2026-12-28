import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { brandSchema, categorySchema, unitSchema } from '@bunora/shared';
import { Ctx, RequireAnyPermission, RequirePermissions } from '../../common/auth/decorators';
import type { AuthContext } from '../../common/auth/auth-context';
import { ZodPipe } from '../../common/http/zod.pipe';
import { CatalogueService } from './catalogue.service';

/** Reference data for products. Readable by anyone who works with products or stock. */
@Controller('catalogue')
export class CatalogueController {
  constructor(private readonly catalogue: CatalogueService) {}

  @Get('categories')
  @RequireAnyPermission('products.view', 'inventory.view', 'pos.access')
  categories(@Ctx() ctx: AuthContext) {
    return this.catalogue.listCategories(ctx);
  }

  @Post('categories')
  @RequirePermissions('products.manage')
  createCategory(@Ctx() ctx: AuthContext, @Body(new ZodPipe(categorySchema)) body: any) {
    return this.catalogue.createCategory(ctx, body);
  }

  @Put('categories/:id')
  @RequirePermissions('products.manage')
  updateCategory(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(categorySchema)) body: any) {
    return this.catalogue.updateCategory(ctx, id, body);
  }

  @Get('brands')
  @RequireAnyPermission('products.view', 'inventory.view', 'pos.access')
  brands(@Ctx() ctx: AuthContext) {
    return this.catalogue.listBrands(ctx);
  }

  @Post('brands')
  @RequirePermissions('products.manage')
  createBrand(@Ctx() ctx: AuthContext, @Body(new ZodPipe(brandSchema)) body: any) {
    return this.catalogue.createBrand(ctx, body);
  }

  @Put('brands/:id')
  @RequirePermissions('products.manage')
  updateBrand(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(brandSchema)) body: any) {
    return this.catalogue.updateBrand(ctx, id, body);
  }

  @Get('units')
  @RequireAnyPermission('products.view', 'inventory.view', 'pos.access')
  units(@Ctx() ctx: AuthContext) {
    return this.catalogue.listUnits(ctx);
  }

  @Post('units')
  @RequirePermissions('products.manage')
  createUnit(@Ctx() ctx: AuthContext, @Body(new ZodPipe(unitSchema)) body: any) {
    return this.catalogue.createUnit(ctx, body);
  }

  @Put('units/:id')
  @RequirePermissions('products.manage')
  updateUnit(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(unitSchema)) body: any) {
    return this.catalogue.updateUnit(ctx, id, body);
  }
}
