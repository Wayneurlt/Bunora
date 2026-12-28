import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { changePasswordSchema, loginSchema } from '@bunora/shared';
import { AllowPendingPasswordChange, Ctx, Public } from '../../common/auth/decorators';
import type { AuthContext } from '../../common/auth/auth-context';
import { SessionService } from '../../common/auth/session.service';
import { ZodPipe } from '../../common/http/zod.pipe';
import { AuthService } from './auth.service';
import { clearSessionCookie, setSessionCookie } from './cookies';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
  ) {}

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('login')
  @HttpCode(200)
  async login(@Body(new ZodPipe(loginSchema)) body: { email: string; password: string }, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { token } = await this.auth.login(body, { ip: req.ip, userAgent: req.header('user-agent') });
    setSessionCookie(res, token);
    return { ok: true };
  }

  @AllowPendingPasswordChange()
  @Post('logout')
  @HttpCode(200)
  async logout(@Ctx() ctx: AuthContext, @Res({ passthrough: true }) res: Response) {
    await this.sessions.revoke(ctx.sessionId);
    clearSessionCookie(res);
    return { ok: true };
  }

  @AllowPendingPasswordChange()
  @Get('me')
  me(@Ctx() ctx: AuthContext) {
    return this.auth.me(ctx);
  }

  @AllowPendingPasswordChange()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('change-password')
  @HttpCode(200)
  async changePassword(@Ctx() ctx: AuthContext, @Body(new ZodPipe(changePasswordSchema)) body: { currentPassword: string; newPassword: string }) {
    await this.auth.changePassword(ctx, body);
    return { ok: true };
  }

  @Get('sessions')
  sessionsList(@Ctx() ctx: AuthContext) {
    return this.auth.listSessions(ctx);
  }

  @Delete('sessions/:id')
  revoke(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.auth.revokeSession(ctx, id);
  }
}
