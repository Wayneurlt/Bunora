import { HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { PERMISSION_INDEX, type ChangePasswordInput, type LoginInput } from '@bunora/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { SessionService } from '../../common/auth/session.service';
import { AuditService } from '../../common/audit.service';
import { BusinessRuleError } from '../../common/http/errors';
import type { AuthContext } from '../../common/auth/auth-context';
import { env } from '../../config/env';
import { PasswordService } from './password.service';

const INVALID = { code: 'INVALID_CREDENTIALS', message: 'The email or password is incorrect.' };

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
  ) {}

  async login(input: Required<LoginInput>, meta: { ip?: string; userAgent?: string }) {
    const user = await this.prisma.user.findUnique({
      where: { email: input.email },
      include: { business: { select: { status: true } } },
    });
    const record = (success: boolean, reason?: string) =>
      this.prisma.loginAttempt.create({
        data: { email: input.email, userId: user?.id, success, reason, ip: meta.ip, userAgent: meta.userAgent?.slice(0, 400) },
      });

    const now = new Date();
    if (user?.lockedUntil && user.lockedUntil > now) {
      await this.passwords.verify(null, input.password);
      await record(false, 'LOCKED');
      const minutes = Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 60000);
      throw new BusinessRuleError('ACCOUNT_LOCKED', `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`, HttpStatus.TOO_MANY_REQUESTS);
    }

    const ok = await this.passwords.verify(user?.passwordHash ?? null, input.password);
    if (!user || !ok) {
      if (user) {
        const failed = user.failedLoginCount + 1;
        const lock = failed >= env().LOGIN_MAX_ATTEMPTS;
        await this.prisma.user.update({
          where: { id: user.id },
          data: {
            failedLoginCount: lock ? 0 : failed,
            lockedUntil: lock ? new Date(now.getTime() + env().LOGIN_LOCK_MINUTES * 60000) : null,
          },
        });
        await record(false, lock ? 'BAD_PASSWORD_LOCKED' : 'BAD_PASSWORD');
      } else {
        await record(false, 'UNKNOWN_EMAIL');
      }
      throw new UnauthorizedException(INVALID);
    }

    if (user.status !== 'ACTIVE') {
      await record(false, 'SUSPENDED');
      throw new BusinessRuleError('ACCOUNT_SUSPENDED', 'This account has been suspended. Contact your administrator.', HttpStatus.FORBIDDEN);
    }
    if (!user.isPlatformAdmin && user.business?.status !== 'ACTIVE') {
      await record(false, 'BUSINESS_SUSPENDED');
      throw new BusinessRuleError('BUSINESS_SUSPENDED', 'This business account is suspended. Contact Bunora support.', HttpStatus.FORBIDDEN);
    }

    await this.prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: now } });
    await record(true);
    const { token } = await this.sessions.create(user.id, meta);
    return { token, userId: user.id };
  }

  async changePassword(ctx: AuthContext, input: ChangePasswordInput) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: ctx.userId } });
    if (!(await this.passwords.verify(user.passwordHash, input.currentPassword))) {
      throw new BusinessRuleError('INVALID_PASSWORD', 'Your current password is incorrect.', HttpStatus.UNPROCESSABLE_ENTITY, {
        fieldErrors: { currentPassword: 'Your current password is incorrect.' },
      });
    }
    await this.prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await this.passwords.hash(input.newPassword), mustChangePassword: false, passwordChangedAt: new Date() },
    });
    // Sign out every other device.
    await this.sessions.revokeAllForUser(user.id, ctx.sessionId);
    await this.audit.log(ctx, { action: 'auth.password_changed', entityType: 'User', entityId: user.id, summary: 'Changed own password' });
  }

  /** Everything the web app needs to render the shell for the signed-in user. */
  async me(ctx: AuthContext) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: ctx.userId },
      select: {
        id: true, email: true, fullName: true, phone: true, jobTitle: true, isPlatformAdmin: true,
        mustChangePassword: true, allBranches: true, lastLoginAt: true,
        roles: { select: { role: { select: { id: true, name: true, key: true } } } },
      },
    });
    const business = ctx.hasBusiness
      ? await this.prisma.business.findUnique({
          where: { id: ctx.businessId },
          select: {
            id: true, name: true, businessType: true, currency: true, timezone: true, logoPath: true,
            kraPin: true, vatRegistered: true, financialYearStartMonth: true,
            settings: { select: { pricesIncludeTax: true, inventoryCostingMethod: true, maxDiscountPercent: true, allowCreditSales: true } },
          },
        })
      : null;
    const branches = ctx.hasBusiness
      ? await this.prisma.branch.findMany({
          where: { businessId: ctx.businessId, id: { in: [...ctx.branchIds] } },
          select: { id: true, code: true, name: true, isHeadOffice: true },
          orderBy: [{ isHeadOffice: 'desc' }, { name: 'asc' }],
        })
      : [];
    return {
      user: { ...user, roles: user.roles.map((r) => r.role) },
      business: business && { ...business, hasLogo: !!business.logoPath, logoPath: undefined },
      branches,
      permissions: [...ctx.permissions].filter((p) => PERMISSION_INDEX[p]).sort(),
    };
  }

  listSessions(ctx: AuthContext) {
    return this.prisma.session
      .findMany({
        where: { userId: ctx.userId, revokedAt: null, expiresAt: { gt: new Date() } },
        select: { id: true, ip: true, userAgent: true, createdAt: true, lastSeenAt: true },
        orderBy: { lastSeenAt: 'desc' },
      })
      .then((rows) => rows.map((r) => ({ ...r, current: r.id === ctx.sessionId })));
  }

  async revokeSession(ctx: AuthContext, sessionId: string) {
    const res = await this.prisma.session.updateMany({
      where: { id: sessionId, userId: ctx.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { revoked: res.count };
  }
}
