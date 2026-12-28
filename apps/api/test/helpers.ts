import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';

export async function createApp() {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = configureApp(moduleRef.createNestApplication({ logger: ['error'] }));
  await app.init();
  return { app, prisma: app.get(PrismaService) };
}

/** Empties every application table (keeps the migration history). */
export async function resetDatabase(prisma: PrismaService) {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length) {
    await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"public"."${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  }
}

/** A cookie-keeping HTTP client that sends the CSRF header on every request. */
export function client(app: INestApplication) {
  const agent = request.agent(app.getHttpServer());
  const h = (r: request.Test) => r.set('X-Bunora-Request', '1');
  return {
    get: (url: string) => h(agent.get(`/api${url}`)),
    post: (url: string, body?: object) => h(agent.post(`/api${url}`)).send(body ?? {}),
    put: (url: string, body?: object) => h(agent.put(`/api${url}`)).send(body ?? {}),
    delete: (url: string) => h(agent.delete(`/api${url}`)),
    raw: agent,
  };
}

export type Client = ReturnType<typeof client>;

let counter = 0;
export function registration(overrides: { email?: string; name?: string; branchCode?: string } = {}) {
  counter++;
  return {
    owner: { fullName: 'Achieng Odhiambo', email: overrides.email ?? `owner${counter}@example.co.ke`, phone: '0712345678', password: 'Secret123' },
    business: {
      name: overrides.name ?? `Mwangaza Traders ${counter}`, businessType: 'RETAIL_WHOLESALE', address: 'Moi Avenue', city: 'Nairobi',
      phone: '0722000000', email: `info${counter}@example.co.ke`, vatRegistered: true, kraPin: 'P051234567Q', financialYearStartMonth: 7,
    },
    tax: { pricesIncludeTax: true, standardVatRate: '16' },
    branch: { name: 'Nairobi CBD', code: overrides.branchCode ?? 'NBO' },
  };
}

/** Registers a business and returns a signed-in owner client plus ids. */
export async function registerOwner(app: INestApplication, overrides?: Parameters<typeof registration>[0]) {
  const c = client(app);
  const body = registration(overrides);
  const res = await c.post('/onboarding/register', body).expect(201);
  const me = await c.get('/auth/me').expect(200);
  return { c, businessId: res.body.businessId as string, me: me.body, email: body.owner.email, password: body.owner.password };
}

/** Creates an employee with the given role key and signs them in (temporary password already changed). */
export async function createEmployee(
  app: INestApplication,
  owner: Client,
  opts: { roleKey: string; email: string; branchIds?: string[]; allBranches?: boolean },
) {
  const roles = (await owner.get('/roles').expect(200)).body as { id: string; key: string }[];
  const role = roles.find((r) => r.key === opts.roleKey)!;
  const created = await owner
    .post('/users', {
      fullName: `Test ${opts.roleKey}`, email: opts.email, temporaryPassword: 'Welcome123',
      roleIds: [role.id], branchIds: opts.branchIds ?? [], allBranches: opts.allBranches ?? false,
    })
    .expect(201);
  const c = client(app);
  await c.post('/auth/login', { email: opts.email, password: 'Welcome123' }).expect(200);
  await c.post('/auth/change-password', { currentPassword: 'Welcome123', newPassword: 'Changed123' }).expect(200);
  return { c, id: created.body.id as string };
}
