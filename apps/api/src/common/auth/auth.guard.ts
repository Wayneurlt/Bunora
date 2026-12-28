import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { Permission } from '@bunora/shared';
import { Forbidden } from '../http/errors';
import {
  ALLOW_PENDING_PASSWORD,
  ANY_PERMISSIONS,
  IS_PUBLIC,
  PERMISSIONS,
  PLATFORM_ADMIN,
} from './decorators';
import { SESSION_COOKIE, SessionService } from './session.service';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
export const CSRF_HEADER = 'x-bunora-request';

/**
 * Global guard, in order:
 *  1. CSRF: state-changing requests must carry the X-Bunora-Request header,
 *     which browsers refuse to send cross-site without a CORS pre-flight.
 *  2. Authentication via the httpOnly session cookie.
 *  3. Forced password change for temporary passwords.
 *  4. Platform-admin and permission checks declared on the route.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request & { auth?: unknown }>();
    const meta = <T>(key: string) => this.reflector.getAllAndOverride<T>(key, [context.getHandler(), context.getClass()]);

    if (!SAFE_METHODS.has(req.method) && req.header(CSRF_HEADER) !== '1') {
      throw new Forbidden('Request rejected: missing request verification header.', 'CSRF');
    }

    if (meta<boolean>(IS_PUBLIC)) return true;

    const token = req.cookies?.[SESSION_COOKIE];
    if (!token) throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'Please sign in to continue.' });

    const auth = await this.sessions.resolve(token, { ip: req.ip, userAgent: req.header('user-agent') });
    if (!auth) throw new UnauthorizedException({ code: 'SESSION_EXPIRED', message: 'Your session has ended. Please sign in again.' });
    req.auth = auth;

    if (auth.mustChangePassword && !meta<boolean>(ALLOW_PENDING_PASSWORD)) {
      throw new Forbidden('Please change your temporary password to continue.', 'PASSWORD_CHANGE_REQUIRED');
    }

    if (meta<boolean>(PLATFORM_ADMIN)) {
      if (!auth.isPlatformAdmin) throw new Forbidden();
      return true;
    }

    const all = meta<Permission[]>(PERMISSIONS);
    if (all?.length && !all.every((p) => auth.can(p))) throw new Forbidden();
    const any = meta<Permission[]>(ANY_PERMISSIONS);
    if (any?.length && !any.some((p) => auth.can(p))) throw new Forbidden();

    return true;
  }
}
