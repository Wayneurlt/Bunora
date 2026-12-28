import type { Response } from 'express';
import { env } from '../../config/env';
import { SESSION_COOKIE } from '../../common/auth/session.service';

export function setSessionCookie(res: Response, token: string) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env().COOKIE_SECURE,
    path: '/',
    maxAge: env().SESSION_TTL_HOURS * 60 * 60 * 1000 * 2,
  });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(SESSION_COOKIE, { path: '/', httpOnly: true, sameSite: 'lax', secure: env().COOKIE_SECURE });
}
