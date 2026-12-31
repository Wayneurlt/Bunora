import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { BUSINESS_TYPE_LABELS } from '@bunora/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { PlatformAdminOnly } from '../../common/auth/decorators';
import { ZodPipe } from '../../common/http/zod.pipe';
import { PLATFORM_TZ, platformToday } from './platform-util';

const insightsQuerySchema = z.object({ months: z.coerce.number().int().min(3).max(24).optional().default(12) });

/** Growth and usage across all businesses. Counts only, from the database; nothing estimated. */
@Controller('platform/insights')
@PlatformAdminOnly()
export class PlatformInsightsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async insights(@Query(new ZodPipe(insightsQuerySchema)) q: { months: number }) {
    // The last N calendar months in Kenyan time, oldest first, as YYYY-MM.
    const [y, m] = platformToday().split('-').map(Number) as [number, number];
    const months: string[] = [];
    for (let i = q.months - 1; i >= 0; i--) {
      const d = new Date(Date.UTC(y, m - 1 - i, 1));
      months.push(d.toISOString().slice(0, 7));
    }
    const fromMonth = `${months[0]}-01`;

    const [newRows, signInRows, before, typeRows, cityRows, activity] = await Promise.all([
      this.prisma.$queryRaw<{ month: string; n: bigint }[]>`
        SELECT to_char(date_trunc('month', "createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${PLATFORM_TZ}), 'YYYY-MM') AS month, count(*) AS n
        FROM businesses
        WHERE ("createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${PLATFORM_TZ}) >= ${fromMonth}::date
        GROUP BY 1`,
      this.prisma.$queryRaw<{ month: string; n: bigint; people: bigint }[]>`
        SELECT to_char(date_trunc('month', a."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${PLATFORM_TZ}), 'YYYY-MM') AS month,
               count(*) AS n, count(DISTINCT a."userId") AS people
        FROM login_attempts a JOIN users u ON u.id = a."userId"
        WHERE a.success AND NOT u."isPlatformAdmin"
          AND (a."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${PLATFORM_TZ}) >= ${fromMonth}::date
        GROUP BY 1`,
      this.prisma.$queryRaw<{ n: bigint }[]>`
        SELECT count(*) AS n FROM businesses WHERE ("createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${PLATFORM_TZ}) < ${fromMonth}::date`,
      this.prisma.business.groupBy({ by: ['businessType'], _count: { _all: true } }),
      this.prisma.$queryRaw<{ city: string; n: bigint }[]>`
        SELECT initcap(trim(city)) AS city, count(*) AS n FROM businesses GROUP BY 1 ORDER BY 2 DESC, 1`,
      // Activity in the last 30 days: selling (recorded a sale), signing in only, or idle.
      this.prisma.$queryRaw<{ id: string; status: string; sold: boolean; signed_in: boolean }[]>`
        SELECT b.id, b.status::text AS status,
          EXISTS (SELECT 1 FROM sales s WHERE s."businessId" = b.id AND s."saleDate" >= now() - interval '30 days') AS sold,
          EXISTS (SELECT 1 FROM login_attempts a JOIN users u ON u.id = a."userId"
                  WHERE u."businessId" = b.id AND a.success AND a."createdAt" >= now() - interval '30 days') AS signed_in
        FROM businesses b`,
    ]);

    const newBy = new Map(newRows.map((r) => [r.month, Number(r.n)]));
    const signBy = new Map(signInRows.map((r) => [r.month, { n: Number(r.n), people: Number(r.people) }]));
    let running = Number(before[0]?.n ?? 0);
    const series = months.map((month) => {
      const added = newBy.get(month) ?? 0;
      running += added;
      return { month, newBusinesses: added, totalBusinesses: running, signIns: signBy.get(month)?.n ?? 0, activeUsers: signBy.get(month)?.people ?? 0 };
    });

    const usage = { selling: 0, signingInOnly: 0, idle: 0, suspended: 0 };
    for (const b of activity) {
      if (b.status !== 'ACTIVE') usage.suspended++;
      else if (b.sold) usage.selling++;
      else if (b.signed_in) usage.signingInOnly++;
      else usage.idle++;
    }

    const TOP_CITIES = 6;
    const cities = cityRows.slice(0, TOP_CITIES).map((r) => ({ label: r.city || 'Not given', count: Number(r.n) }));
    const otherCities = cityRows.slice(TOP_CITIES).reduce((sum, r) => sum + Number(r.n), 0);
    if (otherCities) cities.push({ label: 'Other towns', count: otherCities });

    return {
      months: series,
      usage,
      byType: typeRows
        .map((r) => ({ key: r.businessType, label: BUSINESS_TYPE_LABELS[r.businessType as keyof typeof BUSINESS_TYPE_LABELS] ?? r.businessType, count: r._count._all }))
        .sort((a, b) => b.count - a.count),
      byCity: cities,
    };
  }
}
