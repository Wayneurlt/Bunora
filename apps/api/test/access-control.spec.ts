import type { INestApplication } from '@nestjs/common';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createApp, createEmployee, registerOwner, resetDatabase } from './helpers';

describe('Permissions, branch restrictions and tenant isolation', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let a: Awaited<ReturnType<typeof registerOwner>>;
  let b: Awaited<ReturnType<typeof registerOwner>>;
  let nairobi: string;
  let mombasa: string;

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    await resetDatabase(prisma);
    a = await registerOwner(app, { name: 'Alpha Wholesalers' });
    b = await registerOwner(app, { name: 'Beta Supermarket' });
    nairobi = a.me.branches[0].id;
    const res = await a.c.post('/branches', { name: 'Mombasa Road', code: 'MSA', city: 'Mombasa' }).expect(201);
    mombasa = res.body.id;
  });
  afterAll(() => app.close());

  describe('tenant isolation', () => {
    it('never exposes another business’s branches or employees', async () => {
      await b.c.get(`/branches/${nairobi}`).expect(404);
      await b.c.put(`/branches/${nairobi}`, { name: 'Hijacked', code: 'NBO' }).expect(404);
      const users = await b.c.get('/users').expect(200);
      expect(users.body.items.every((u: { email: string }) => u.email !== a.email)).toBe(true);
      const aOwner = await prisma.user.findUniqueOrThrow({ where: { email: a.email } });
      await b.c.get(`/users/${aOwner.id}`).expect(404);
      await b.c.put(`/users/${aOwner.id}/status`, { status: 'SUSPENDED' }).expect(404);
    });

    it('rejects assigning another business’s role or branch', async () => {
      const aRoles = (await a.c.get('/roles')).body as { id: string; key: string }[];
      const res = await b.c.post('/users', {
        fullName: 'Intruder', email: 'intruder@example.co.ke', temporaryPassword: 'Welcome123',
        roleIds: [aRoles.find((r) => r.key === 'cashier')!.id], allBranches: true,
      }).expect(422);
      expect(res.body.code).toBe('INVALID_ROLE');
      const bRoles = (await b.c.get('/roles')).body as { id: string; key: string }[];
      await b.c.post('/users', {
        fullName: 'Intruder', email: 'intruder@example.co.ke', temporaryPassword: 'Welcome123',
        roleIds: [bRoles.find((r) => r.key === 'cashier')!.id], branchIds: [nairobi],
      }).expect(422);
    });

    it('scopes audit logs and the dashboard to the business', async () => {
      const logs = await b.c.get('/audit').expect(200);
      expect(logs.body.items.every((l: { businessId: string }) => l.businessId === b.businessId)).toBe(true);
      await b.c.get(`/dashboard?branchId=${nairobi}`).expect(403);
    });
  });

  describe('role permissions', () => {
    it('blocks a cashier from management endpoints', async () => {
      const cashier = await createEmployee(app, a.c, { roleKey: 'cashier', email: 'cashier.a@example.co.ke', branchIds: [nairobi] });
      await cashier.c.get('/users').expect(403);
      await cashier.c.post('/branches', { name: 'Rogue', code: 'RG' }).expect(403);
      await cashier.c.get('/audit').expect(403);
      await cashier.c.get('/dashboard').expect(403);
      await cashier.c.put('/business/settings', {}).expect(403);
      await cashier.c.get('/platform/overview').expect(403);
    });

    it('honours individual grants and denials immediately', async () => {
      const cashier = await createEmployee(app, a.c, { roleKey: 'cashier', email: 'cashier.b@example.co.ke', branchIds: [nairobi] });
      await cashier.c.get('/dashboard').expect(403);
      await a.c.put(`/users/${cashier.id}/permissions`, { overrides: [{ permission: 'dashboard.view', effect: 'GRANT' }] }).expect(200);
      const dash = await cashier.c.get('/dashboard').expect(200);
      expect(dash.body.showFinancials).toBe(false);
      expect(dash.body.financials).toBeNull();
      expect(dash.body.inventory.stockValue).toBeNull();
      await a.c.put(`/users/${cashier.id}/permissions`, { overrides: [{ permission: 'pos.access', effect: 'DENY' }] }).expect(200);
      const me = await cashier.c.get('/auth/me').expect(200);
      expect(me.body.permissions).not.toContain('pos.access');
      expect(me.body.permissions).not.toContain('dashboard.view');
    });

    it('prevents privilege escalation by managers', async () => {
      const manager = await createEmployee(app, a.c, { roleKey: 'branch_manager', email: 'mgr@example.co.ke', branchIds: [nairobi] });
      await a.c.put(`/users/${manager.id}/permissions`, { overrides: [{ permission: 'users.manage', effect: 'GRANT' }] }).expect(200);
      const roles = (await manager.c.get('/roles').expect(200)).body as { id: string; key: string }[];
      // Cannot assign the owner role, or roles with permissions they lack (accountant has journals).
      for (const key of ['owner', 'accountant']) {
        const res = await manager.c.post('/users', {
          fullName: 'Promoted', email: `promoted.${key}@example.co.ke`, temporaryPassword: 'Welcome123',
          roleIds: [roles.find((r) => r.key === key)!.id], branchIds: [nairobi],
        }).expect(403);
        expect(res.body.message).toMatch(/owner|permissions you do not hold/i);
      }
      // Cannot hand out branches they do not have, nor all-branch access.
      const cashierRole = roles.find((r) => r.key === 'cashier')!.id;
      await manager.c.post('/users', { fullName: 'Xavier', email: 'x1@example.co.ke', temporaryPassword: 'Welcome123', roleIds: [cashierRole], branchIds: [mombasa] }).expect(403);
      await manager.c.post('/users', { fullName: 'Xavier', email: 'x2@example.co.ke', temporaryPassword: 'Welcome123', roleIds: [cashierRole], allBranches: true }).expect(403);
      await manager.c.post('/users', { fullName: 'Okay', email: 'x3@example.co.ke', temporaryPassword: 'Welcome123', roleIds: [cashierRole], branchIds: [nairobi] }).expect(201);
      // Cannot touch the owner account.
      const owner = await prisma.user.findUniqueOrThrow({ where: { email: a.email } });
      await manager.c.put(`/users/${owner.id}/status`, { status: 'SUSPENDED' }).expect(404);
    });

    it('stops roles being created with permissions the creator lacks', async () => {
      const acct = await createEmployee(app, a.c, { roleKey: 'accountant', email: 'acct@example.co.ke', allBranches: true });
      await a.c.put(`/users/${acct.id}/permissions`, { overrides: [{ permission: 'roles.manage', effect: 'GRANT' }] }).expect(200);
      const res = await acct.c.post('/roles', { name: 'Super cashier', permissions: ['pos.access', 'users.manage'] }).expect(403);
      expect(res.body.code).toBe('ESCALATION');
    });

    it('protects the owner role and the last owner', async () => {
      const roles = (await a.c.get('/roles')).body as { id: string; key: string }[];
      const owner = roles.find((r) => r.key === 'owner')!;
      await a.c.put(`/roles/${owner.id}`, { name: 'Owner', permissions: ['pos.access'] }).expect(422);
      await a.c.delete(`/roles/${owner.id}`).expect(422);
      const me = await prisma.user.findUniqueOrThrow({ where: { email: a.email } });
      await a.c.put(`/users/${me.id}/status`, { status: 'SUSPENDED' }).expect(422);
      const res = await a.c.put(`/users/${me.id}`, {
        fullName: 'Owner', email: a.email, roleIds: [roles.find((r) => r.key === 'branch_manager')!.id], allBranches: true,
      }).expect(422);
      expect(res.body.code).toBe('LAST_OWNER');
    });
  });

  describe('branch restrictions', () => {
    it('limits a branch manager to assigned branches', async () => {
      const manager = await createEmployee(app, a.c, { roleKey: 'branch_manager', email: 'mgr.nbo@example.co.ke', branchIds: [nairobi] });
      const list = await manager.c.get('/branches').expect(200);
      expect(list.body.map((x: { id: string }) => x.id)).toEqual([nairobi]);
      await manager.c.get(`/branches/${mombasa}`).expect(403);
      await manager.c.get(`/dashboard?branchId=${mombasa}`).expect(403);
      await manager.c.get(`/dashboard?branchId=${nairobi}`).expect(200);
      const me = await manager.c.get('/auth/me').expect(200);
      expect(me.body.branches.map((x: { id: string }) => x.id)).toEqual([nairobi]);
    });

    it('owner sees every branch and new branches get a till and default location', async () => {
      const list = await a.c.get('/branches').expect(200);
      expect(list.body).toHaveLength(2);
      const msa = await a.c.get(`/branches/${mombasa}`).expect(200);
      expect(msa.body.locations.filter((l: { isDefault: boolean }) => l.isDefault)).toHaveLength(1);
      expect(msa.body.moneyAccounts.some((m: { type: string }) => m.type === 'TILL')).toBe(true);
    });

    it('refuses to deactivate the head office or the default location', async () => {
      await a.c.put(`/branches/${nairobi}`, { name: 'Nairobi CBD', code: 'NBO', isActive: false }).expect(422);
      const detail = await a.c.get(`/branches/${nairobi}`).expect(200);
      const def = detail.body.locations.find((l: { isDefault: boolean }) => l.isDefault);
      await a.c.put(`/branches/locations/${def.id}`, { name: def.name, code: def.code, type: def.type, isDefault: false, isActive: true }).expect(422);
    });

    it('rejects duplicate branch codes within a business but allows them across businesses', async () => {
      await a.c.post('/branches', { name: 'Another', code: 'msa' }).expect(409);
      await b.c.post('/branches', { name: 'Beta Mombasa', code: 'MSA' }).expect(201);
    });
  });
});
