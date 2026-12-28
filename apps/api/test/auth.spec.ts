import type { INestApplication } from '@nestjs/common';
import { ALL_PERMISSIONS } from '@bunora/shared';
import type { PrismaService } from '../src/prisma/prisma.service';
import { client, createApp, createEmployee, registerOwner, registration, resetDatabase } from './helpers';

describe('Authentication & onboarding', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    await resetDatabase(prisma);
  });
  afterAll(() => app.close());

  it('provisions a complete, ready-to-trade business on registration', async () => {
    const { me, businessId } = await registerOwner(app, { email: 'founder@example.co.ke' });
    expect(me.user.email).toBe('founder@example.co.ke');
    expect(me.permissions).toHaveLength(ALL_PERMISSIONS.length);
    expect(me.branches).toHaveLength(1);
    expect(me.business.currency).toBe('KES');

    const [roles, accounts, taxRates, periods, fiscalYears, moneyAccounts, locations, sequences, units, walkIn, rules] = await Promise.all([
      prisma.role.count({ where: { businessId } }),
      prisma.account.findMany({ where: { businessId } }),
      prisma.taxRate.findMany({ where: { businessId } }),
      prisma.accountingPeriod.findMany({ where: { businessId }, orderBy: { startDate: 'asc' } }),
      prisma.fiscalYear.findMany({ where: { businessId } }),
      prisma.moneyAccount.count({ where: { businessId } }),
      prisma.location.findMany({ where: { businessId } }),
      prisma.documentSequence.count({ where: { businessId } }),
      prisma.unitOfMeasure.count({ where: { businessId } }),
      prisma.customer.findFirst({ where: { businessId, type: 'WALK_IN' } }),
      prisma.approvalRule.count({ where: { businessId } }),
    ]);
    expect(roles).toBe(7);
    for (const key of ['inventory', 'accounts_receivable', 'accounts_payable', 'sales_revenue', 'cogs', 'vat_output', 'vat_input', 'grni', 'retained_earnings']) {
      expect(accounts.some((a) => a.systemKey === key)).toBe(true);
    }
    expect(taxRates.find((t) => t.code === 'VAT')?.rate.toString()).toBe('16');
    expect(taxRates.find((t) => t.isDefault)?.code).toBe('VAT');
    // Financial year starts in July → 12 contiguous monthly periods starting 1 July.
    expect(fiscalYears).toHaveLength(1);
    expect(periods).toHaveLength(12);
    expect(periods[0].startDate.toISOString().slice(5, 10)).toBe('07-01');
    for (let i = 1; i < periods.length; i++) {
      const prevEnd = periods[i - 1].endDate.getTime();
      expect(periods[i].startDate.getTime() - prevEnd).toBe(86_400_000);
    }
    expect(moneyAccounts).toBe(5);
    expect(locations.filter((l) => l.isDefault)).toHaveLength(1);
    expect(sequences).toBeGreaterThan(15);
    expect(units).toBeGreaterThan(5);
    expect(walkIn).not.toBeNull();
    expect(rules).toBeGreaterThan(0);

    const audit = await prisma.auditLog.findFirst({ where: { businessId, action: 'business.registered' } });
    expect(audit).not.toBeNull();
  });

  it('rejects a duplicate owner email and invalid input with field errors', async () => {
    const dup = registration({ email: 'founder@example.co.ke' });
    const res = await client(app).post('/onboarding/register', dup).expect(409);
    expect(res.body.code).toBe('EMAIL_TAKEN');

    const bad = registration();
    bad.business.kraPin = 'NOTAPIN';
    const res2 = await client(app).post('/onboarding/register', bad).expect(400);
    expect(res2.body.fieldErrors['business.kraPin']).toMatch(/KRA PIN/);
  });

  it('requires the CSRF header on state-changing requests', async () => {
    const res = await client(app).raw.post('/api/auth/login').send({ email: 'x@y.z', password: 'x' }).expect(403);
    expect(res.body.code).toBe('CSRF');
  });

  it('signs in, exposes the session, and signs out', async () => {
    const c = client(app);
    await c.get('/auth/me').expect(401);
    await c.post('/auth/login', { email: 'founder@example.co.ke', password: 'Secret123' }).expect(200);
    const sessions = await c.get('/auth/sessions').expect(200);
    expect(sessions.body.some((s: { current: boolean }) => s.current)).toBe(true);
    await c.post('/auth/logout').expect(200);
    await c.get('/auth/me').expect(401);
  });

  it('uses one generic message for unknown email and wrong password, and records attempts', async () => {
    const a = await client(app).post('/auth/login', { email: 'nobody@example.co.ke', password: 'Secret123' }).expect(401);
    const b = await client(app).post('/auth/login', { email: 'founder@example.co.ke', password: 'Wrong999' }).expect(401);
    expect(a.body.message).toBe(b.body.message);
    const attempts = await prisma.loginAttempt.findMany({ where: { email: { in: ['nobody@example.co.ke', 'founder@example.co.ke'] }, success: false } });
    expect(attempts.map((x) => x.reason)).toEqual(expect.arrayContaining(['UNKNOWN_EMAIL', 'BAD_PASSWORD']));
  });

  it('locks the account after repeated failures, even for the right password', async () => {
    const { email } = await registerOwner(app, { email: 'locked@example.co.ke' });
    for (let i = 0; i < 5; i++) await client(app).post('/auth/login', { email, password: 'Wrong999' }).expect(401);
    const res = await client(app).post('/auth/login', { email, password: 'Secret123' }).expect(429);
    expect(res.body.code).toBe('ACCOUNT_LOCKED');
  });

  it('forces a temporary password to be changed before anything else', async () => {
    const owner = await registerOwner(app);
    const roles = (await owner.c.get('/roles')).body as { id: string; key: string }[];
    await owner.c.post('/users', {
      fullName: 'Juma Kariuki', email: 'juma@example.co.ke', temporaryPassword: 'Welcome123',
      roleIds: [roles.find((r) => r.key === 'cashier')!.id], branchIds: [owner.me.branches[0].id],
    }).expect(201);
    const c = client(app);
    await c.post('/auth/login', { email: 'juma@example.co.ke', password: 'Welcome123' }).expect(200);
    const me = await c.get('/auth/me').expect(200);
    expect(me.body.user.mustChangePassword).toBe(true);
    const blocked = await c.get('/auth/sessions').expect(403);
    expect(blocked.body.code).toBe('PASSWORD_CHANGE_REQUIRED');
    await c.post('/auth/change-password', { currentPassword: 'Welcome123', newPassword: 'Welcome123' }).expect(400);
    await c.post('/auth/change-password', { currentPassword: 'Welcome123', newPassword: 'Mpya2026x' }).expect(200);
    await c.get('/auth/sessions').expect(200);
  });

  it('ends all sessions of a suspended employee and blocks sign-in', async () => {
    const owner = await registerOwner(app);
    const emp = await createEmployee(app, owner.c, { roleKey: 'cashier', email: 'wanjiru@example.co.ke', branchIds: [owner.me.branches[0].id] });
    await emp.c.get('/auth/me').expect(200);
    await owner.c.put(`/users/${emp.id}/status`, { status: 'SUSPENDED' }).expect(200);
    await emp.c.get('/auth/me').expect(401);
    const res = await client(app).post('/auth/login', { email: 'wanjiru@example.co.ke', password: 'Changed123' }).expect(403);
    expect(res.body.code).toBe('ACCOUNT_SUSPENDED');
  });
});
