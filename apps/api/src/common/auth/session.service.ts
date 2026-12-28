import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { resolvePermissions } from '@bunora/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { env } from '../../config/env';
import { AuthContext } from './auth-context';

export const SESSION_COOKIE = 'bunora_session';
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class SessionService {
  constructor(private readonly prisma: PrismaService) {}

  ttlMs() {
    return env().SESSION_TTL_HOURS * 60 * 60 * 1000;
  }

  /** Creates a session and returns the opaque token (only its hash is stored). */
  async create(userId: string, meta: { ip?: string; userAgent?: string }) {
    const token = randomBytes(32).toString('base64url');
    const session = await this.prisma.session.create({
      data: {
        userId,
        tokenHash: hashToken(token),
        ip: meta.ip,
        userAgent: meta.userAgent?.slice(0, 400),
        expiresAt: new Date(Date.now() + this.ttlMs()),
      },
    });
    return { token, session };
  }

  async revoke(sessionId: string) {
    await this.prisma.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async revokeAllForUser(userId: string, exceptSessionId?: string) {
    await this.prisma.session.updateMany({
      where: { userId, revokedAt: null, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
      data: { revokedAt: new Date() },
    });
  }

  /** Resolves a token into an AuthContext, or null if the session is invalid. */
  async resolve(token: string, meta: { ip?: string; userAgent?: string }): Promise<AuthContext | null> {
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hashToken(token) },
      include: {
        user: {
          include: {
            business: { select: { id: true, status: true, timezone: true } },
            roles: { include: { role: { include: { permissions: true } } } },
            permissionOverrides: true,
            branches: { include: { branch: { select: { id: true, isActive: true } } } },
          },
        },
      },
    });
    const now = new Date();
    if (!session || session.revokedAt || session.expiresAt <= now) return null;
    const user = session.user;
    if (user.status !== 'ACTIVE') return null;
    if (!user.isPlatformAdmin && (!user.business || user.business.status !== 'ACTIVE')) return null;

    // Sliding expiry, written at most every few minutes.
    if (now.getTime() - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
      await this.prisma.session.update({
        where: { id: session.id },
        data: { lastSeenAt: now, expiresAt: new Date(now.getTime() + this.ttlMs()) },
      });
    }

    const permissions = user.isPlatformAdmin
      ? new Set<never>()
      : resolvePermissions(
          user.roles.flatMap((ur) => ur.role.permissions.map((p) => p.permission)),
          user.permissionOverrides,
        );

    let branchIds: string[];
    if (user.allBranches && user.businessId) {
      const branches = await this.prisma.branch.findMany({ where: { businessId: user.businessId }, select: { id: true } });
      branchIds = branches.map((b) => b.id);
    } else {
      branchIds = user.branches.filter((ub) => ub.branch.isActive).map((ub) => ub.branchId);
    }

    return new AuthContext(
      session.id,
      user.id,
      user.fullName,
      user.email,
      user.businessId,
      user.business?.timezone ?? 'Africa/Nairobi',
      user.isPlatformAdmin,
      permissions,
      user.allBranches,
      branchIds,
      user.mustChangePassword,
      meta.ip,
      meta.userAgent,
    );
  }
}
