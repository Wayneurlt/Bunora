import { Body, Controller, Get, Param, Put, Post, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { businessProfileSchema, businessSettingsSchema, documentSequenceSchema } from '@bunora/shared';
import { Ctx, RequirePermissions } from '../../common/auth/decorators';
import type { AuthContext } from '../../common/auth/auth-context';
import { ZodPipe } from '../../common/http/zod.pipe';
import { mimeFromPath } from '../../common/uploads';
import { BusinessService } from './business.service';

@Controller('business')
export class BusinessController {
  constructor(private readonly business: BusinessService) {}

  @Get()
  @RequirePermissions('settings.view')
  profile(@Ctx() ctx: AuthContext) {
    return this.business.getProfile(ctx);
  }

  @Put()
  @RequirePermissions('settings.manage')
  update(@Ctx() ctx: AuthContext, @Body(new ZodPipe(businessProfileSchema)) body: any) {
    return this.business.updateProfile(ctx, body);
  }

  @Put('settings')
  @RequirePermissions('settings.manage')
  updateSettings(@Ctx() ctx: AuthContext, @Body(new ZodPipe(businessSettingsSchema)) body: any) {
    return this.business.updateSettings(ctx, body);
  }

  @Get('sequences')
  @RequirePermissions('settings.view')
  sequences(@Ctx() ctx: AuthContext) {
    return this.business.listSequences(ctx);
  }

  @Put('sequences/:type')
  @RequirePermissions('settings.manage')
  updateSequence(@Ctx() ctx: AuthContext, @Param('type') type: string, @Body(new ZodPipe(documentSequenceSchema)) body: any) {
    return this.business.updateSequence(ctx, type, body);
  }

  @Get('tax-rates')
  taxRates(@Ctx() ctx: AuthContext) {
    return this.business.listTaxRates(ctx);
  }

  @Post('logo')
  @RequirePermissions('settings.manage')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 2 * 1024 * 1024, files: 1 } }))
  uploadLogo(@Ctx() ctx: AuthContext, @UploadedFile() file: Express.Multer.File) {
    return this.business.uploadLogo(ctx, file);
  }

  /** Any signed-in member of the business may load the logo (shown in the app shell and receipts). */
  @Get('logo')
  async logo(@Ctx() ctx: AuthContext, @Res() res: Response) {
    const logo = await this.business.logoLocation(ctx);
    res.setHeader('Cache-Control', 'private, max-age=300');
    if ('url' in logo) return res.redirect(302, logo.url);
    res.setHeader('Content-Type', mimeFromPath(logo.file));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(logo.file);
  }
}
