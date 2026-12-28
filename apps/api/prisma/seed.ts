/**
 * Demo data for development and demonstrations.
 *
 * Runs through the real application services (the same validation,
 * permission checks, document numbering and audit trail as the web app),
 * signed in as the demo owner. Safe to re-run: it does nothing if the demo
 * business already exists.
 *
 *   npm run db:seed -w apps/api                 # uses DATABASE_URL
 *   SEED_PASSWORD=... npm run db:seed -w apps/api
 *
 * All people, phone numbers and the business are fictional.
 */
import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { registerBusinessSchema } from '@bunora/shared';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { SessionService } from '../src/common/auth/session.service';
import { AuditService } from '../src/common/audit.service';
import { PasswordService } from '../src/modules/auth/password.service';
import { ProvisioningService } from '../src/modules/onboarding/provisioning.service';
import { BranchesService } from '../src/modules/branches/branches.service';
import { UsersService } from '../src/modules/users/users.service';

const PASSWORD = process.env.SEED_PASSWORD ?? 'Bunora2026';
const DOMAIN = 'mwangaza-demo.example';
const OWNER_EMAIL = `owner@${DOMAIN}`;
const ADMIN_EMAIL = 'platform-admin@bunora-demo.example';

const EXTRA_BRANCHES = [
  { name: 'Nakuru Town', code: 'NKR', address: 'Kenyatta Avenue, Nakuru', city: 'Nakuru', phone: '0711 000 201', isActive: true },
  { name: 'Mombasa Depot', code: 'MSA', address: 'Moi Avenue, Mombasa', city: 'Mombasa', phone: '0711 000 301', isActive: true },
];

/** One employee per role so every permission set can be tried out. */
const EMPLOYEES: { fullName: string; local: string; role: string; jobTitle: string; branches: string[] | 'all'; phone: string }[] = [
  { fullName: 'Grace Wanjiru', local: 'grace', role: 'branch_manager', jobTitle: 'Branch Manager, Nairobi', branches: ['HQ'], phone: '0722 100 001' },
  { fullName: 'Peter Otieno', local: 'peter', role: 'branch_manager', jobTitle: 'Branch Manager, Nakuru', branches: ['NKR'], phone: '0722 100 002' },
  { fullName: 'Faith Njeri', local: 'faith', role: 'accountant', jobTitle: 'Accountant', branches: 'all', phone: '0722 100 003' },
  { fullName: 'Brian Kiprotich', local: 'brian', role: 'cashier', jobTitle: 'Cashier', branches: ['HQ'], phone: '0722 100 004' },
  { fullName: 'Mercy Achieng', local: 'mercy', role: 'cashier', jobTitle: 'Cashier', branches: ['NKR'], phone: '0722 100 005' },
  { fullName: 'Hassan Omar', local: 'hassan', role: 'storekeeper', jobTitle: 'Storekeeper', branches: ['MSA'], phone: '0722 100 006' },
  { fullName: 'Lucy Muthoni', local: 'lucy', role: 'procurement_officer', jobTitle: 'Procurement Officer', branches: ['HQ', 'MSA'], phone: '0722 100 007' },
  { fullName: 'Kevin Mutua', local: 'kevin', role: 'salesperson', jobTitle: 'Wholesale Sales Rep', branches: ['HQ', 'NKR'], phone: '0722 100 008' },
];

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const prisma = app.get(PrismaService);
    const passwords = app.get(PasswordService);
    const hash = await passwords.hash(PASSWORD);

    // Platform administrator (no business).
    if (!(await prisma.user.findUnique({ where: { email: ADMIN_EMAIL } }))) {
      await prisma.user.create({ data: { email: ADMIN_EMAIL, fullName: 'Platform Administrator', passwordHash: hash, isPlatformAdmin: true, allBranches: false } });
      console.log(`Created platform administrator ${ADMIN_EMAIL}`);
    }

    if (await prisma.user.findUnique({ where: { email: OWNER_EMAIL } })) {
      console.log('Demo business already exists — nothing to do.');
      return;
    }

    // 1. Register the business exactly as the sign-up wizard does.
    const input = registerBusinessSchema.parse({
      owner: { fullName: 'Daniel Kamau', email: OWNER_EMAIL, phone: '0722 100 000', password: PASSWORD },
      business: {
        name: 'Mwangaza Supplies', legalName: 'Mwangaza Supplies Limited', businessType: 'RETAIL_WHOLESALE',
        registrationNumber: 'PVT-DEMO-0001', kraPin: 'P051234567X', vatRegistered: true,
        address: 'Tom Mboya Street, Nairobi CBD', city: 'Nairobi', phone: '0711 000 101', email: `hello@${DOMAIN}`,
        currency: 'KES', financialYearStartMonth: 1,
      },
      tax: { pricesIncludeTax: true, standardVatRate: '16' },
      branch: { name: 'Nairobi CBD', code: 'HQ', address: 'Tom Mboya Street, Nairobi CBD', phone: '0711 000 101' },
    });
    const { business, user: owner } = await prisma.tx(async (tx) => {
      const r = await app.get(ProvisioningService).provision(tx, input, hash);
      await app.get(AuditService).log(
        { userId: r.user.id, businessId: r.business.id },
        { action: 'business.registered', entityType: 'Business', entityId: r.business.id, summary: `Registered ${r.business.name} (demo seed)` },
        tx,
      );
      return r;
    });
    console.log(`Registered ${business.name}`);

    // 2. Act as the owner through a real session so every check applies.
    const sessions = app.get(SessionService);
    const { token } = await sessions.create(owner.id, { userAgent: 'bunora-seed' });
    const asOwner = async () => {
      const ctx = await sessions.resolve(token, {});
      if (!ctx) throw new Error('Could not open the seed session');
      return ctx;
    };

    const branches = app.get(BranchesService);
    for (const b of EXTRA_BRANCHES) await branches.create(await asOwner(), b);
    const msa = await prisma.branch.findFirstOrThrow({ where: { businessId: business.id, code: 'MSA' } });
    await branches.createLocation(await asOwner(), msa.id, { name: 'Bulk Warehouse', code: 'MSA-WH', type: 'WAREHOUSE', isDefault: false, isActive: true });
    console.log(`Created ${EXTRA_BRANCHES.length} more branches`);

    // 3. Employees (session re-resolved so it sees the new branches).
    const ctx = await asOwner();
    const branchIdByCode = new Map((await prisma.branch.findMany({ where: { businessId: business.id } })).map((b) => [b.code, b.id]));
    const roleIdByKey = new Map((await prisma.role.findMany({ where: { businessId: business.id } })).map((r) => [r.key, r.id]));
    const users = app.get(UsersService);
    for (const e of EMPLOYEES) {
      await users.create(ctx, {
        fullName: e.fullName, email: `${e.local}@${DOMAIN}`, phone: e.phone, jobTitle: e.jobTitle,
        roleIds: [roleIdByKey.get(e.role)!],
        allBranches: e.branches === 'all',
        branchIds: e.branches === 'all' ? [] : e.branches.map((c) => branchIdByCode.get(c)!),
        temporaryPassword: PASSWORD,
      });
    }
    // Demo accounts sign in directly instead of being forced to change the shared password.
    await prisma.user.updateMany({ where: { businessId: business.id }, data: { mustChangePassword: false } });
    await sessions.revoke(ctx.sessionId);
    console.log(`Created ${EMPLOYEES.length} employees`);

    console.log('\nDemo sign-ins (password for all: %s)', PASSWORD);
    console.log(`  Business owner      ${OWNER_EMAIL}`);
    for (const e of EMPLOYEES) console.log(`  ${e.jobTitle.padEnd(20)}${e.local}@${DOMAIN}`);
    console.log(`  Platform admin      ${ADMIN_EMAIL}`);
  } finally {
    await app.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
