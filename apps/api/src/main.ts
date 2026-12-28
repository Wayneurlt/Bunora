import 'dotenv/config';
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap';
import { env } from './config/env';

async function main() {
  const config = env();
  const app = configureApp(await NestFactory.create(AppModule, { bufferLogs: false }));
  app.enableShutdownHooks();
  await app.listen(config.PORT);
  Logger.log(`Bunora API listening on http://localhost:${config.PORT}/api`, 'Bootstrap');
}

void main();
