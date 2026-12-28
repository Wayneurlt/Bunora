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

  it('blocks business users from the platform console', async () => {
    const biz = await registerOwner(app);
    await biz.c.get('/platform/businesses').expect(403);
  });
});
