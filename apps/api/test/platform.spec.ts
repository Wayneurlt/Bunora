import type { INestApplication } from '@nestjs/common';
import type { PrismaService } from '../src/prisma/prisma.service';
import { PasswordService } from '../src/modules/auth/password.service';
import { client, createApp, registerOwner, resetDatabase } from './helpers';

describe('Platform administration', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    await resetDatabase(prisma);
  });
  afterAll(() => app.close());

  it('lets a super administrator suspend a business, which ends its sessions', async () => {
    const biz = await registerOwner(app);
    await prisma.user.create({
      data: { email: 'admin@bunora.app', fullName: 'Platform Admin', isPlatformAdmin: true, passwordHash: await new PasswordService().hash('Admin1234') },
    });
    const admin = client(app);
    await admin.post('/auth/login', { email: 'admin@bunora.app', password: 'Admin1234' }).expect(200);
    const overview = await admin.get('/platform/overview').expect(200);
    expect(overview.body.businesses).toBe(1);
    // A platform admin owns no business data.
    await admin.get('/branches').expect(403);

    await admin.put(`/platform/businesses/${biz.businessId}/status`, { status: 'SUSPENDED', reason: 'Subscription lapsed' }).expect(200);
    await biz.c.get('/auth/me').expect(401);
    const res = await client(app).post('/auth/login', { email: biz.email, password: biz.password }).expect(403);
    expect(res.body.code).toBe('BUSINESS_SUSPENDED');

    await admin.put(`/platform/businesses/${biz.businessId}/status`, { status: 'ACTIVE' }).expect(200);
    await client(app).post('/auth/login', { email: biz.email, password: biz.password }).expect(200);
  });

  async function signedInAdmin(email: string) {
    if (!(await prisma.user.findUnique({ where: { email } }))) {
      await prisma.user.create({ data: { email, fullName: `Admin ${email}`, isPlatformAdmin: true, passwordHash: await new PasswordService().hash('Admin1234') } });
    }
    const c = client(app);
    await c.post('/auth/login', { email, password: 'Admin1234' }).expect(200);
    return c;
  }

  it('shows a business in detail without its sales values, and resets an owner password', async () => {
    const biz = await registerOwner(app);
    const admin = await signedInAdmin('detail@bunora.app');
    const res = await admin.get(`/platform/businesses/${biz.businessId}`).expect(200);
    expect(res.body.branches).toHaveLength(1);
    expect(res.body.users[0].isOwner).toBe(true);
    expect(res.body.usage).toEqual(expect.objectContaining({ products: 0, sales30d: 0 }));
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash/);
    await admin.get('/platform/businesses/00000000-0000-4000-8000-000000000000').expect(404);

    const ownerId = res.body.users[0].id;
    await admin.post(`/platform/businesses/${biz.businessId}/users/${ownerId}/reset-password`, { temporaryPassword: 'Temp12345' }).expect(200);
    await biz.c.get('/auth/me').expect(401);
    const owner = client(app);
    await owner.post('/auth/login', { email: biz.email, password: 'Temp12345' }).expect(200);
    expect((await owner.get('/auth/me').expect(200)).body.user.mustChangePassword).toBe(true);
    // An employee of another business cannot be reached through this business.
    const other = await registerOwner(app);
    const otherOwner = (await admin.get(`/platform/businesses/${other.businessId}`)).body.users[0].id;
    await admin.post(`/platform/businesses/${biz.businessId}/users/${otherOwner}/reset-password`, { temporaryPassword: 'Temp12345' }).expect(404);
  });

  it('reports growth and usage from real records', async () => {
    const admin = await signedInAdmin('growth@bunora.app');
    const res = await admin.get('/platform/insights?months=6').expect(200);
    expect(res.body.months).toHaveLength(6);
    const total = await prisma.business.count();
    expect(res.body.months.at(-1).totalBusinesses).toBe(total);
    const u = res.body.usage;
    expect(u.selling + u.signingInOnly + u.idle + u.suspended).toBe(total);
    expect(res.body.byType.reduce((s: number, t: { count: number }) => s + t.count, 0)).toBe(total);
  });

  it('manages the admin team and never leaves the platform without an administrator', async () => {
    await prisma.user.updateMany({ where: { isPlatformAdmin: true }, data: { status: 'SUSPENDED' } });
    const me = await signedInAdmin('team@bunora.app');
    await prisma.user.update({ where: { email: 'team@bunora.app' }, data: { status: 'ACTIVE' } });
    const created = await me.post('/platform/admins', { fullName: 'Second Admin', email: 'second@bunora.app', temporaryPassword: 'Second123' }).expect(201);
    await me.post('/platform/admins', { fullName: 'Dup', email: 'second@bunora.app', temporaryPassword: 'Second123' }).expect(409);
    const second = client(app);
    await second.post('/auth/login', { email: 'second@bunora.app', password: 'Second123' }).expect(200);
    expect((await second.get('/auth/me')).body.user.mustChangePassword).toBe(true);

    const meId = (await me.get('/auth/me')).body.user.id;
    await me.put(`/platform/admins/${meId}/status`, { status: 'SUSPENDED' }).expect(422);
    await me.put(`/platform/admins/${created.body.id}/status`, { status: 'SUSPENDED' }).expect(200);
    await second.get('/auth/me').expect(401);
    // Now the only active admin is me; a second admin cannot remove me either way.
    const list = (await me.get('/platform/admins').expect(200)).body as { id: string; status: string; isYou: boolean }[];
    expect(list.filter((a) => a.status === 'ACTIVE').map((a) => a.isYou)).toEqual([true]);
    const kinds = (await me.get('/platform/audit?kind=team').expect(200)).body.items.map((i: { action: string }) => i.action);
    expect(kinds).toEqual(expect.arrayContaining(['platform.admin_added', 'platform.admin_removed']));
  });

  it('lists failed sign-ins and unlocks a locked account', async () => {
    const biz = await registerOwner(app);
    for (let i = 0; i < 6; i++) await client(app).post('/auth/login', { email: biz.email, password: 'Wrong1234' });
    const admin = await signedInAdmin('security@bunora.app');
    const sec = (await admin.get('/platform/security').expect(200)).body;
    expect(sec.failed24h).toBeGreaterThanOrEqual(5);
    const locked = sec.locked.find((l: { email: string }) => l.email === biz.email);
    expect(locked).toBeTruthy();
    await admin.post(`/platform/users/${locked.id}/unlock`).expect(200);
    await client(app).post('/auth/login', { email: biz.email, password: biz.password }).expect(200);
  });

  it('records subscription payments by hand and steps paid-until back when the latest is voided', async () => {
    const biz = await registerOwner(app);
    const admin = await signedInAdmin('billing@bunora.app');
    const plan = (await admin.post('/platform/plans', { name: 'Standard', monthlyPrice: '2500' }).expect(201)).body;
    await admin.post('/platform/plans', { name: 'standard', monthlyPrice: '1000' }).expect(409);
    const base = `/platform/businesses/${biz.businessId}`;
    await admin.post(`${base}/payments`, { amount: '2500', months: 1, paidAt: '2026-01-05', method: 'MPESA' }).expect(422);

    await admin.put(`${base}/subscription`, { planId: plan.id, trialEndsAt: null }).expect(200);
    const p1 = (await admin.post(`${base}/payments`, { amount: '2500', months: 1, paidAt: '2026-01-31', method: 'MPESA', reference: 'SAB1CD2EF3' }).expect(201)).body;
    expect(p1).toEqual(expect.objectContaining({ coversFrom: '2026-01-31', coversTo: '2026-02-27' }));
    // A second payment continues from the day after the first one ends.
    const p2 = (await admin.post(`${base}/payments`, { amount: '7500', months: 3, paidAt: '2026-02-10', method: 'BANK_TRANSFER' }).expect(201)).body;
    expect(p2).toEqual(expect.objectContaining({ coversFrom: '2026-02-28', coversTo: '2026-05-27' }));
    await admin.post(`${base}/payments`, { amount: '1', months: 1, paidAt: '2999-01-01', method: 'CASH' }).expect(422);

    let sub = (await admin.get(`${base}/subscription`).expect(200)).body;
    expect(sub.paidUntil).toBe('2026-05-27');
    expect(sub.payments.map((p: { canVoid: boolean }) => p.canVoid)).toEqual([true, false]);
    await admin.post(`${base}/payments/${p1.id}/void`, { reason: 'Entered twice' }).expect(422);
    await admin.post(`${base}/payments/${p2.id}/void`, { reason: 'Cheque bounced' }).expect(201);
    sub = (await admin.get(`${base}/subscription`).expect(200)).body;
    expect(sub.paidUntil).toBe('2026-02-27');
    expect(sub.state).toBe('OVERDUE');

    const billing = (await admin.get('/platform/billing').expect(200)).body;
    expect(billing.attention.map((a: { id: string }) => a.id)).toContain(biz.businessId);
    const listed = (await admin.get('/platform/businesses?pageSize=100').expect(200)).body.items.find((b: { id: string }) => b.id === biz.businessId);
    expect(listed.subscription).toEqual(expect.objectContaining({ state: 'OVERDUE', paidUntil: '2026-02-27' }));
  });

  it('blocks business users from the platform console', async () => {
    const biz = await registerOwner(app);
    await biz.c.get('/platform/businesses').expect(403);
    for (const path of ['/platform/insights', '/platform/admins', '/platform/security', '/platform/audit', '/platform/plans', '/platform/billing']) await biz.c.get(path).expect(403);
  });
});
