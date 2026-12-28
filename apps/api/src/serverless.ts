import 'reflect-metadata';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap';

/**
 * Entry point for serverless hosting (Vercel functions). The Nest app is
 * created once per function instance and reused across requests; each
 * request is handed straight to the underlying Express app.
 */
type Handler = (req: IncomingMessage, res: ServerResponse) => void;

let ready: Promise<Handler> | undefined;

async function create(): Promise<Handler> {
  const app = configureApp(await NestFactory.create(AppModule, { bufferLogs: false }));
  await app.init();
  return app.getHttpAdapter().getInstance() as Handler;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  ready ??= create().catch((err) => {
    ready = undefined; // let the next request retry a failed start
    throw err;
  });
  const app = await ready;
  app(req, res);
}
