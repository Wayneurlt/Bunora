import type { INestApplication } from '@nestjs/common';
import type { PrismaService } from '../src/prisma/prisma.service';
import { SequenceService } from '../src/common/sequence.service';
import { planFiscalYear } from '../src/modules/onboarding/fiscal';
import { localRange, startOfLocalDay } from '../src/common/util/dates';
import { money, sum, dec } from '../src/common/util/money';
import { createApp, registerOwner, resetDatabase } from './helpers';

describe('Foundation services', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    await resetDatabase(prisma);
  });
  afterAll(() => app.close());

  it('issues gap-free, unique document numbers under concurrency', async () => {
    const { businessId } = await registerOwner(app);
    const seq = app.get(SequenceService);
    const numbers = await Promise.all(
      Array.from({ length: 20 }, () => prisma.$transaction((tx) => seq.next(tx, businessId, 'SALE'))),
    );
    expect(new Set(numbers).size).toBe(20);
    expect([...numbers].sort()).toEqual(Array.from({ length: 20 }, (_, i) => `RCPT-${String(i + 1).padStart(6, '0')}`));
  });

  it('returns the number when the transaction rolls back', async () => {
    const { businessId } = await registerOwner(app);
    const seq = app.get(SequenceService);
    await expect(prisma.$transaction(async (tx) => { await seq.next(tx, businessId, 'INVOICE'); throw new Error('boom'); })).rejects.toThrow('boom');
    expect(await prisma.$transaction((tx) => seq.next(tx, businessId, 'INVOICE'))).toBe('INV-000001');
  });

  it('plans fiscal years for any start month', () => {
    const fy = planFiscalYear(new Date('2026-03-15T09:00:00Z'), 'Africa/Nairobi', 7);
    expect(fy.name).toBe('FY 2025/26');
    expect(fy.start).toBe('2025-07-01');
    expect(fy.end).toBe('2026-06-30');
    expect(fy.periods[7]).toEqual({ name: 'Feb 2026', start: '2026-02-01', end: '2026-02-28' });
    const jan = planFiscalYear(new Date('2028-12-31T22:30:00Z'), 'Africa/Nairobi', 1);
    expect(jan.name).toBe('FY 2029'); // 01:30 on 1 Jan in Nairobi
  });

  it('computes business days in the business time zone', () => {
    expect(startOfLocalDay('2026-12-28', 'Africa/Nairobi').toISOString()).toBe('2026-12-27T21:00:00.000Z');
    const r = localRange('2026-12-01', '2026-12-31', 'Africa/Nairobi');
    expect(r.lt.toISOString()).toBe('2026-12-31T21:00:00.000Z');
  });

  it('does money arithmetic in decimal, never floating point', () => {
    expect(sum(['0.1', '0.2']).toString()).toBe('0.3');
    expect(money('2.005').toFixed(2)).toBe('2.01');
    expect(money(dec('150').times('0.16').div('1.16')).toFixed(2)).toBe('20.69');
  });

  it('returns an empty but complete dashboard for a new business', async () => {
    const { c } = await registerOwner(app);
    const res = await c.get('/dashboard?from=2026-12-01&to=2026-12-28').expect(200);
    expect(res.body.trend).toHaveLength(28);
    expect(res.body.sales.period).toEqual({ total: '0.00', count: 0 });
    expect(res.body.financials.netProfit).toBe('0.00');
    expect(res.body.inventory.products).toBe(0);
    await c.get('/dashboard?from=2026-12-28&to=2026-12-01').expect(400);
  });
});
