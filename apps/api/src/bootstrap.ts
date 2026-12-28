import type { INestApplication } from '@nestjs/common';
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
  http.set('trust proxy', 'loopback');
  http.disable('x-powered-by');
  return app;
}
