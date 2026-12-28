import { Global, Injectable, Module } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService, Tx } from '../prisma/prisma.service';
import type { AuthContext } from './auth/auth-context';

const REDACT = new Set(['passwordHash', 'password', 'temporaryPassword', 'tokenHash', 'currentPassword', 'newPassword']);

function sanitise(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  return JSON.parse(
    JSON.stringify(value, (key, v) => (REDACT.has(key) ? '[redacted]' : v)),
  ) as Prisma.InputJsonValue;
}

export interface AuditEntry {
  action: string;
  entityType: string;
  entityId?: string | null;
  summary?: string;
  branchId?: string | null;
  before?: unknown;
  after?: unknown;
}

/** Append-only audit trail. Pass the transaction client so the log commits with the change. */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(ctx: AuthContext | { userId: string | null; businessId: string | null; ip?: string }, entry: AuditEntry, tx?: Tx) {
    const db = tx ?? this.prisma;
    const businessId = 'hasBusiness' in ctx ? (ctx.hasBusiness ? ctx.businessId : null) : ctx.businessId;
    await db.auditLog.create({
      data: {
        businessId,
        userId: ctx.userId,
        ip: ctx.ip,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        summary: entry.summary,
        branchId: entry.branchId ?? null,
        before: sanitise(entry.before),
        after: sanitise(entry.after),
      },
    });
  }
}

@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditCoreModule {}
