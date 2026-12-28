import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { PrismaService } from '../src/prisma/prisma.service';
import { dec, sum } from '../src/common/util/money';
import { localDateString } from '../src/common/util/dates';
import { createApp, createEmployee, registerOwner, resetDatabase } from './helpers';

async function assertBooksBalance(prisma: PrismaService, businessId: string) {
  const journals = await prisma.journalEntry.findMany({ where: { businessId }, include: { lines: true } });
  for (const j of journals) expect(sum(j.lines.map((l) => l.debit)).toFixed(2)).toBe(sum(j.lines.map((l) => l.credit)).toFixed(2));
  const inv = await prisma.account.findFirstOrThrow({ where: { businessId, systemKey: 'inventory' } });
  const gl = await prisma.journalLine.aggregate({ where: { accountId: inv.id }, _sum: { debit: true, credit: true } });
  const sub = await prisma.inventoryBalance.aggregate({ where: { businessId }, _sum: { totalValue: true } });
  expect(dec(gl._sum.debit).minus(dec(gl._sum.credit)).toFixed(2)).toBe(dec(sub._sum.totalValue).toFixed(2));
}

async function accountBalance(prisma: PrismaService, businessId: string, where: { systemKey?: string; id?: string }) {
  const acc = await prisma.account.findFirstOrThrow({ where: { businessId, ...where } });
  const a = await prisma.journalLine.aggregate({ where: { accountId: acc.id }, _sum: { debit: true, credit: true } });
  return dec(a._sum.debit).minus(dec(a._sum.credit)).toFixed(2);
}

describe('Receiving stock from suppliers', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    await resetDatabase(prisma);
  });
  afterAll(() => app.close());

  /** A VAT-registered business (16%) with one product and no stock yet. */
  async function setup() {
    const owner = await registerOwner(app);
    const { c, businessId } = owner;
    const units = (await c.get('/catalogue/units').expect(200)).body as { id: string; name: string }[];
    const piece = units.find((u) => u.name === 'Piece')!;
    const product = (await c.post('/products', { name: 'Soda 500ml', baseUnitId: piece.id, retailPrice: '116' }).expect(201)).body;
    const ctx0 = (await c.get('/pos/context').expect(200)).body;
    const location = ctx0.locations.find((l: { isDefault: boolean }) => l.isDefault);
    const branchId = location.branch.id as string;
    const till = await prisma.moneyAccount.findFirstOrThrow({ where: { businessId, branchId, type: 'TILL' } });
    const supplier = (await c.post('/suppliers', { name: 'Kenya Soft Drinks Ltd', phone: '0711222333' }).expect(201)).body;
    return { ...owner, c, businessId, product, location, branchId, till, supplier };
  }

  it('receives stock on credit: stock up at cost, VAT claimable, supplier owed the total', async () => {
    const { c, businessId, product, location, supplier } = await setup();
    const res = await c.post('/goods-receipts', {
      locationId: location.id, supplierId: supplier.id, supplierRef: 'INV-7781', vatCharged: true,
      items: [{ productId: product.id, quantity: '48', unitCost: '50' }],
    }).expect(201);
    const grn = res.body;
    expect(grn.number).toBe('GRN-000001');
    expect(grn.net).toBe('2400.00');
    expect(grn.vat).toBe('384.00');
    expect(grn.total).toBe('2784.00');
    expect(grn.payment).toBeNull();
    expect(grn.supplierBalance).toBe('2784.00');
    expect(grn.journals).toHaveLength(1);

    const bal = await prisma.inventoryBalance.findFirstOrThrow({ where: { productId: product.id, locationId: location.id } });
    expect(bal.quantity.toString()).toBe('48');
    expect(bal.totalValue.toFixed(2)).toBe('2400.00');
    const p = await prisma.product.findUniqueOrThrow({ where: { id: product.id } });
    expect(p.costPrice.toString()).toBe('50');
    expect(await accountBalance(prisma, businessId, { systemKey: 'vat_input' })).toBe('384.00');
    expect(await accountBalance(prisma, businessId, { systemKey: 'accounts_payable' })).toBe('-2784.00');

    const list = (await c.get('/goods-receipts').expect(200)).body;
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toMatchObject({ number: 'GRN-000001', total: '2784.00', paid: false, supplierRef: 'INV-7781' });
    const suppliers = (await c.get('/suppliers?search=kenya').expect(200)).body;
    expect(suppliers.items[0].balance).toBe('2784.00');
    await assertBooksBalance(prisma, businessId);
  });

  it('records a payment on delivery from the till, which the cash count then expects out of the drawer', async () => {
    const { c, businessId, product, location, branchId, till, supplier } = await setup();
    const ctx = (await c.get('/goods-receipts/context').expect(200)).body;
    expect(ctx.can.pay).toBe(true);
    expect(ctx.payAccounts.map((a: { id: string }) => a.id)).toContain(till.id);

    // A cash sale puts 1,160 in the till; the supplier is then paid 600 from it.
    await c.post('/inventory/opening-stock', { locationId: location.id, items: [{ productId: product.id, quantity: '20', unitCost: '50' }] }).expect(201);
    await c.post('/sales', { idempotencyKey: randomUUID(), locationId: location.id, items: [{ productId: product.id, quantity: '10' }], payments: [{ method: 'CASH', amount: '1160' }] }).expect(201);
    const grn = (await c.post('/goods-receipts', {
      locationId: location.id, supplierId: supplier.id, vatCharged: false, paidFromAccountId: till.id,
      items: [{ productId: product.id, quantity: '12', unitCost: '50' }],
    }).expect(201)).body;
    expect(grn.total).toBe('600.00');
    expect(grn.payment).toMatchObject({ number: 'SPAY-000001', amount: '600.00', method: 'CASH' });
    expect(grn.supplierBalance).toBe('0.00');
    expect(grn.journals).toHaveLength(2);
    expect(await accountBalance(prisma, businessId, { systemKey: 'accounts_payable' })).toBe('0.00');
    expect(await accountBalance(prisma, businessId, { id: till.accountId })).toBe('560.00');

    const today = localDateString(new Date(), 'Africa/Nairobi');
    const day = (await c.get(`/cash-counts/day?branchId=${branchId}&date=${today}`).expect(200)).body;
    expect(day.paidOut).toBe('600.00');
    expect(day.expectedCash).toBe('560.00');
    await c.post('/cash-counts', { branchId, date: today, countedCash: '560' }).expect(201);
    expect(await accountBalance(prisma, businessId, { id: till.accountId })).toBe('0.00');

    // Once the day is counted, its till cannot pay suppliers any more.
    const late = await c.post('/goods-receipts', {
      locationId: location.id, supplierId: supplier.id, paidFromAccountId: till.id, items: [{ productId: product.id, quantity: '1', unitCost: '50' }],
    }).expect(409);
    expect(late.body.code).toBe('CASH_COUNTED');
    expect((await c.get('/goods-receipts').expect(200)).body.items[0].paid).toBe(true);
    await assertBooksBalance(prisma, businessId);
  });

  it('refuses bad input and keeps payment rights separate from receiving', async () => {
    const { c, product, location, branchId, till, supplier } = await setup();
    const base = { locationId: location.id, supplierId: supplier.id, items: [{ productId: product.id, quantity: '5', unitCost: '50' }] };
    const future = await c.post('/goods-receipts', { ...base, date: '2999-01-01' }).expect(422);
    expect(future.body.code).toBe('FUTURE_DATE');
    await c.post('/goods-receipts', { ...base, items: [{ productId: product.id, quantity: '0', unitCost: '50' }] }).expect(400);
    await c.post('/goods-receipts', { ...base, items: [base.items[0], base.items[0]] }).expect(400);
    await c.post('/goods-receipts', { ...base, supplierId: randomUUID() }).expect(422);
    const dupe = await c.post('/suppliers', { name: 'kenya soft drinks ltd' }).expect(409);
    expect(dupe.body.code).toBe('DUPLICATE_SUPPLIER');

    // A storekeeper can receive stock and add suppliers, but not pay them.
    const keeper = await createEmployee(app, c, { roleKey: 'storekeeper', email: `keeper-${Date.now()}@example.co.ke`, branchIds: [branchId] });
    const kctx = (await keeper.c.get('/goods-receipts/context').expect(200)).body;
    expect(kctx.can.pay).toBe(false);
    expect(kctx.payAccounts).toEqual([]);
    const refused = await keeper.c.post('/goods-receipts', { ...base, paidFromAccountId: till.id }).expect(403);
    expect(refused.body.code).toBe('CANNOT_PAY');
    await keeper.c.post('/goods-receipts', base).expect(201);
    await keeper.c.post('/suppliers', { name: 'Unga Millers' }).expect(201);
  });

  it('keeps each business’s suppliers and deliveries separate', async () => {
    const a = await setup();
    const b = await setup();
    const grn = (await a.c.post('/goods-receipts', { locationId: a.location.id, supplierId: a.supplier.id, items: [{ productId: a.product.id, quantity: '1', unitCost: '10' }] }).expect(201)).body;
    await b.c.get(`/goods-receipts/${grn.id}`).expect(404);
    await b.c.post('/goods-receipts', { locationId: b.location.id, supplierId: a.supplier.id, items: [{ productId: b.product.id, quantity: '1', unitCost: '10' }] }).expect(422);
    expect((await b.c.get('/goods-receipts').expect(200)).body.items).toHaveLength(0);
  });
});
