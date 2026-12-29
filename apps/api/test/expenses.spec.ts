import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { PrismaService } from '../src/prisma/prisma.service';
import { dec, sum } from '../src/common/util/money';
import { addDays, localDateString } from '../src/common/util/dates';
import { createApp, createEmployee, registerOwner, resetDatabase } from './helpers';

async function assertBalanced(prisma: PrismaService, businessId: string) {
  const journals = await prisma.journalEntry.findMany({ where: { businessId }, include: { lines: true } });
  for (const j of journals) expect(sum(j.lines.map((l) => l.debit)).toFixed(2)).toBe(sum(j.lines.map((l) => l.credit)).toFixed(2));
}

async function accountBalance(prisma: PrismaService, businessId: string, where: { systemKey?: string; id?: string }) {
  const acc = await prisma.account.findFirstOrThrow({ where: { businessId, ...where } });
  const a = await prisma.journalLine.aggregate({ where: { accountId: acc.id }, _sum: { debit: true, credit: true } });
  return dec(a._sum.debit).minus(dec(a._sum.credit)).toFixed(2);
}

describe('Expenses', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    await resetDatabase(prisma);
  });
  afterAll(() => app.close());

  async function setup() {
    const owner = await registerOwner(app);
    const { c, businessId } = owner;
    const ctx = (await c.get('/expenses/context').expect(200)).body;
    const branchId = ctx.branches[0].id as string;
    const cat = (name: string) => ctx.categories.find((x: { name: string }) => x.name === name);
    const till = await prisma.moneyAccount.findFirstOrThrow({ where: { businessId, branchId, type: 'TILL' } });
    const bank = await prisma.moneyAccount.findFirstOrThrow({ where: { businessId, type: 'BANK' } });
    return { ...owner, c, businessId, ctx, branchId, cat, till, bank };
  }

  it('records rent, electricity and water, which appear on the income statement', async () => {
    const { c, businessId, ctx, branchId, cat, bank } = await setup();
    expect(ctx.can).toMatchObject({ record: true, addCategory: true, cancel: true });
    expect(cat('Rent')).toBeTruthy();
    const today = localDateString(new Date(), 'Africa/Nairobi');

    const rent = (await c.post('/expenses', { branchId, categoryId: cat('Rent').id, description: 'Shop rent for the month', amount: '25000', paidFromAccountId: bank.id, reference: 'CHQ 00451' }).expect(201)).body;
    expect(rent).toMatchObject({ number: 'EXP-000001', status: 'POSTED', net: '25000.00', vat: '0.00', total: '25000.00' });
    expect(rent.journals).toHaveLength(1);
    // A VAT-registered business claims the VAT on a tax invoice.
    const power = (await c.post('/expenses', { branchId, categoryId: cat('Electricity').id, description: 'KPLC tokens', amount: '5800', vatAmount: '800', paidFromAccountId: bank.id }).expect(201)).body;
    expect(power).toMatchObject({ net: '5000.00', vat: '800.00', total: '5800.00' });
    await c.post('/expenses', { branchId, categoryId: cat('Water').id, description: 'Water bill', amount: '1200', paidFromAccountId: bank.id }).expect(201);

    expect(await accountBalance(prisma, businessId, { id: bank.accountId })).toBe('-32000.00');
    expect(await accountBalance(prisma, businessId, { systemKey: 'vat_input' })).toBe('800.00');

    const is = (await c.get(`/reports/income-statement?from=${today}&to=${today}`).expect(200)).body;
    const opex = is.sections.find((s: { key: string }) => s.key === 'operatingExpenses');
    expect(opex.accounts.map((a: { name: string; amount: string }) => [a.name, a.amount])).toEqual([['Rent', '25000.00'], ['Electricity', '5000.00'], ['Water', '1200.00']]);
    expect(opex.total).toBe('31200.00');
    expect(is.totals.netProfit).toBe('-31200.00');

    const list = (await c.get(`/expenses?from=${today}&to=${today}`).expect(200)).body;
    expect(list.items).toHaveLength(3);
    expect(list.summary).toMatchObject({ total: '32000.00', vat: '800.00', count: 3, topCategory: { name: 'Rent', total: '25000.00' } });

    // Cancelling reverses it on the same date, so the statement no longer shows it.
    await c.post(`/expenses/${rent.id}/cancel`, { reason: 'x' }).expect(400);
    const cancelled = (await c.post(`/expenses/${rent.id}/cancel`, { reason: 'Recorded twice' }).expect(201)).body;
    expect(cancelled.status).toBe('CANCELLED');
    expect(cancelled.cancellation.reason).toBe('Recorded twice');
    expect(cancelled.journals).toHaveLength(2);
    expect((await c.post(`/expenses/${rent.id}/cancel`, { reason: 'Recorded twice' }).expect(409)).body.code).toBe('NOT_POSTED');
    const after = (await c.get(`/reports/income-statement?from=${today}&to=${today}`).expect(200)).body;
    expect(after.sections.find((s: { key: string }) => s.key === 'operatingExpenses').total).toBe('6200.00');
    expect((await c.get(`/expenses?from=${today}&to=${today}`).expect(200)).body.summary.total).toBe('7000.00');
    await assertBalanced(prisma, businessId);
  });

  it('takes till-paid expenses out of the expected cash and closes counted days', async () => {
    const { c, businessId, branchId, cat, till } = await setup();
    const today = localDateString(new Date(), 'Africa/Nairobi');
    await c.post('/expenses', { branchId, categoryId: cat('Transport').id, description: 'Boda boda delivery', amount: '300', paidFromAccountId: till.id }).expect(201);
    const day = (await c.get(`/cash-counts/day?branchId=${branchId}&date=${today}`).expect(200)).body;
    expect(day).toMatchObject({ paidOut: '300.00', paidExpenses: '300.00', paidSuppliers: '0.00', expectedCash: '-300.00' });
    const exp = (await c.get('/expenses').expect(200)).body.items[0];
    // More paid out than taken in: the count still posts, and the till is cleared to zero.
    await c.post('/cash-counts', { branchId, date: today, countedCash: '0', notes: 'Paid transport from the float' }).expect(201);
    expect(await accountBalance(prisma, businessId, { id: till.accountId })).toBe('0.00');
    const late = await c.post('/expenses', { branchId, categoryId: cat('Transport').id, description: 'Another delivery', amount: '200', paidFromAccountId: till.id }).expect(409);
    expect(late.body.code).toBe('CASH_COUNTED');
    expect((await c.post(`/expenses/${exp.id}/cancel`, { reason: 'Wrong day' }).expect(409)).body.code).toBe('CASH_COUNTED');
    await assertBalanced(prisma, businessId);
  });

  it('refuses bad input, adds categories with their own account, and checks permissions', async () => {
    const { c, branchId, cat, bank } = await setup();
    const base = { branchId, categoryId: cat('Rent').id, description: 'Shop rent', amount: '1000', paidFromAccountId: bank.id };
    expect((await c.post('/expenses', { ...base, date: addDays(localDateString(new Date(), 'Africa/Nairobi'), 1) }).expect(422)).body.code).toBe('FUTURE_DATE');
    await c.post('/expenses', { ...base, amount: '0' }).expect(400);
    await c.post('/expenses', { ...base, vatAmount: '1000' }).expect(400);
    await c.post('/expenses', { ...base, categoryId: randomUUID() }).expect(422);
    await c.post('/expenses', { ...base, paidFromAccountId: randomUUID() }).expect(422);

    const security = (await c.post('/expense-categories', { name: 'Security' }).expect(201)).body;
    expect(security.account).toMatchObject({ name: 'Security' });
    expect(Number(security.account.code)).toBeGreaterThan(6130);
    expect(Number(security.account.code)).toBeLessThan(6900);
    expect((await c.post('/expense-categories', { name: 'security' }).expect(409)).body.code).toBe('DUPLICATE_CATEGORY');
    await c.post('/expenses', { ...base, categoryId: security.id, description: 'Night guard' }).expect(201);

    // A branch manager records expenses but cannot cancel them or add categories; a sales clerk cannot record them.
    const manager = await createEmployee(app, c, { roleKey: 'branch_manager', email: `mgr-${Date.now()}@example.co.ke`, branchIds: [branchId] });
    const mctx = (await manager.c.get('/expenses/context').expect(200)).body;
    expect(mctx.can).toMatchObject({ record: true, addCategory: false, cancel: false });
    const mine = (await manager.c.post('/expenses', { ...base, description: 'Cleaning materials', categoryId: cat('Rent').id }).expect(201)).body;
    await manager.c.post(`/expenses/${mine.id}/cancel`, { reason: 'Not allowed here' }).expect(403);
    await manager.c.post('/expense-categories', { name: 'Cleaning' }).expect(403);
    const clerk = await createEmployee(app, c, { roleKey: 'cashier', email: `clerk-${Date.now()}@example.co.ke`, branchIds: [branchId] });
    await clerk.c.post('/expenses', base).expect(403);
  });

  it('keeps each business’s expenses separate', async () => {
    const a = await setup();
    const b = await setup();
    const e = (await a.c.post('/expenses', { branchId: a.branchId, categoryId: a.cat('Rent').id, description: 'Shop rent', amount: '1000', paidFromAccountId: a.bank.id }).expect(201)).body;
    await b.c.get(`/expenses/${e.id}`).expect(404);
    await b.c.post(`/expenses/${e.id}/cancel`, { reason: 'Not my expense' }).expect(404);
    expect((await b.c.get('/expenses').expect(200)).body.items).toHaveLength(0);
    await b.c.post('/expenses', { branchId: b.branchId, categoryId: a.cat('Rent').id, description: 'Shop rent', amount: '1000', paidFromAccountId: b.bank.id }).expect(422);
  });
});
