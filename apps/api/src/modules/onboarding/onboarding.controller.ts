import { Body, Controller, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { registerBusinessSchema } from '@bunora/shared';
import { Public } from '../../common/auth/decorators';
import { ZodPipe } from '../../common/http/zod.pipe';
import { Conflict } from '../../common/http/errors';
import { PrismaService } from '../../prisma/prisma.service';
import { SessionService } from '../../common/auth/session.service';
import { AuditService } from '../../common/audit.service';
import { PasswordService } from '../auth/password.service';
import { setSessionCookie } from '../auth/cookies';
import { ProvisioningService, type RegisterBusiness } from './provisioning.service';

@Controller('onboarding')
export class OnboardingController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly provisioning: ProvisioningService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  /** Self-service sign-up: creates the business, its owner and all defaults, then signs the owner in. */
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('register')
  async register(@Body(new ZodPipe(registerBusinessSchema)) body: RegisterBusiness, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const existing = await this.prisma.user.findUnique({ where: { email: body.owner.email }, select: { id: true } });
    if (existing) {
      throw new Conflict('An account with this email already exists. Sign in instead.', 'EMAIL_TAKEN', {
        fieldErrors: { 'owner.email': 'An account with this email already exists.' },
      });
    }
    const passwordHash = await this.passwords.hash(body.owner.password);
    const result = await this.prisma.tx(async (tx) => {
      const r = await this.provisioning.provision(tx, body, passwordHash);
      await this.audit.log(
        { userId: r.user.id, businessId: r.business.id, ip: req.ip },
        { action: 'business.registered', entityType: 'Business', entityId: r.business.id, summary: `Registered ${r.business.name}`, after: { business: body.business, branch: body.branch } },
        tx,
      );
      return r;
    });
    const { token } = await this.sessions.create(result.user.id, { ip: req.ip, userAgent: req.header('user-agent') });
    setSessionCookie(res, token);
    return { businessId: result.business.id };
  }
}
