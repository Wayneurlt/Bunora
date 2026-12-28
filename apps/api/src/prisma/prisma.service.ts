import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, Prisma } from '../generated/prisma/client';
import { env } from '../config/env';

/** Transaction client type used by services that participate in a caller's transaction. */
export type Tx = Prisma.TransactionClient;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor() {
    super({
      adapter: new PrismaPg({ connectionString: env().DATABASE_URL }),
      transactionOptions: { maxWait: 10_000, timeout: 30_000 },
    });
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }

  /**
   * Runs `fn` in a database transaction. All multi-step
   * financial and inventory operations go through here so they are atomic.
   * Multi-line stock documents pass a longer timeout: each line is several
   * locked writes, and a far-away database adds latency to every one.
   * The 30 s default allows for that latency on ordinary operations.
   */
  tx<T>(fn: (tx: Tx) => Promise<T>, opts?: { timeout?: number }): Promise<T> {
    return this.$transaction(fn, { maxWait: 10_000, timeout: 30_000, ...opts });
  }
}
