import type { INestApplication } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { Request } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { env } from './config/env';

/** Shared HTTP configuration for the server and the integration tests. */
export function configureApp(app: INestApplication) {
  app.setGlobalPrefix('api');
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.use(cookieParser());
  const origin = env().WEB_ORIGIN;
  if (origin) {
    app.enableCors({ origin: origin.split(',').map((o) => o.trim()), credentials: true, allowedHeaders: ['content-type', 'x-bunora-request'] });
  }
  const http = app.getHttpAdapter().getInstance();
  // On Vercel the platform's edge sets X-Forwarded-For; locally only a proxy on this machine is trusted.
  http.set('trust proxy', process.env.VERCEL ? true : 'loopback');
  http.disable('x-powered-by');
  const secret = env().PROXY_SECRET;
  if (secret) app.use(clientIpFromProxy(secret));
  return app;
}

/**
 * When the web app proxies /api requests from its own server, the API sees
 * that server's address instead of the visitor's, so rate limits and audit
 * entries would lump everyone together. The web proxy sends the visitor's IP
 * with a shared secret; the IP is trusted only when the secret matches.
 */
export function clientIpFromProxy(secret: string) {
  const expected = Buffer.from(secret);
  return (req: Request, _res: unknown, next: () => void) => {
    const given = Buffer.from(String(req.headers[PROXY_SECRET_HEADER] ?? ''));
    const ip = String(req.headers[CLIENT_IP_HEADER] ?? '').trim();
    if (ip && isIP(ip) && given.length === expected.length && timingSafeEqual(given, expected)) {
      Object.defineProperty(req, 'ip', { value: ip, configurable: true });
      Object.defineProperty(req, 'ips', { value: [ip], configurable: true });
    }
    delete req.headers[PROXY_SECRET_HEADER];
    next();
  };
}

const PROXY_SECRET_HEADER = 'x-bunora-proxy-secret';
const CLIENT_IP_HEADER = 'x-bunora-client-ip';
