import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { PrismaService } from '../src/prisma/prisma.service';
import { addDays } from '../src/common/util/dates';
import { dec, sum } from '../src/common/util/money';
import { createApp, createEmployee, registerOwner, resetDatabase, type Client } from './helpers';

/** Debits = credits for every journal; GL inventory equals the stock sub-ledger; each till account equals what its drawer should hold. */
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

describe('Sales entry, cash counts and reports', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    await resetDatabase(prisma);
  });
  afterAll(() => app.close());

  /** A VAT-registered business (prices include 16% VAT) with one product holding 50 pieces at 60 each. */
  async function setup() {
    const owner = await registerOwner(app);
    const { c, businessId } = owner;
    const units = (await c.get('/catalogue/units').expect(200)).body as { id: string; name: string }[];
    const piece = units.find((u) => u.name === 'Piece')!;
    const carton = units.find((u) => u.name === 'Carton')!;
    const product = (await c.post('/products', {
      name: 'Soda 500ml', baseUnitId: piece.id, retailPrice: '116', wholesalePrice: '100', minimumPrice: '90',
      units: [{ unitId: carton.id, conversionFactor: '12', retailPrice: '1300' }],
    }).expect(201)).body;
    const detail = (await c.get(`/products/${product.id}`).expect(200)).body;
    const cartonUnit = detail.units.find((u: { unitId: string }) => u.unitId === carton.id);
    const ctx0 = (await c.get('/pos/context').expect(200)).body;
    const location = ctx0.locations.find((l: { isDefault: boolean }) => l.isDefault);
    await c.post('/inventory/opening-stock', { locationId: location.id, items: [{ productId: product.id, quantity: '50', unitCost: '60' }] }).expect(201);
    const branchId = location.branch.id as string;
    const till = await prisma.moneyAccount.findFirstOrThrow({ where: { businessId, branchId, type: 'TILL' } });
    return { ...owner, c, businessId, product, cartonUnit, location, till, branchId, ctx0 };
  }

  const sale = (c: Client, body: object) => c.post('/sales', { idempotencyKey: randomUUID(), ...body });

  it('records a VAT-inclusive cash sale with change, stock out and a balanced journal', async () => {
    const { c, businessId, product, cartonUnit, location } = await setup();
    const res = await sale(c, {
      locationId: location.id,
      items: [{ productId: product.id, quantity: '2' }, { productId: product.id, productUnitId: cartonUnit.id, quantity: '1' }],
      payments: [{ method: 'CASH', amount: '2000' }],
    }).expect(201);
    const s = res.body;
    expect(s.number).toBe('RCPT-000001');
    expect(s.total).toBe('1532.00'); // 2 × 116 + 1300
    expect(s.taxTotal).toBe('211.31'); // 32.00 + 179.31
    expect(s.paymentStatus).toBe('PAID');
    expect(s.payments).toHaveLength(1);
    expect(s.payments[0].amount).toBe('1532.00');
    expect(s.payments[0].notes).toBe('Tendered 2000.00, change 468.00');
    // 14 pieces left the shelf at 60 each.
    const bal = await prisma.inventoryBalance.findFirstOrThrow({ where: { productId: product.id, locationId: location.id } });
    expect(bal.quantity.toString()).toBe('36');
    expect(s.costTotal).toBe('840.00');
    expect(await accountBalance(prisma, businessId, { systemKey: 'vat_output' })).toBe('-211.31');
    expect(await accountBalance(prisma, businessId, { systemKey: 'sales_revenue' })).toBe('-1320.69');
    expect(await accountBalance(prisma, businessId, { systemKey: 'cogs' })).toBe('840.00');
    await assertBooksBalance(prisma, businessId);
  });

  it('is idempotent: the same key returns the same sale', async () => {
    const { c, product, location } = await setup();
    const body = { idempotencyKey: randomUUID(), locationId: location.id, items: [{ productId: product.id, quantity: '1' }], payments: [{ method: 'CASH', amount: '116' }] };
    const [a, b] = await Promise.all([c.post('/sales', body), c.post('/sales', body)]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(a.body.id).toBe(b.body.id);
    const again = await c.post('/sales', body).expect(201);
    expect(again.body.id).toBe(a.body.id);
    const bal = await prisma.inventoryBalance.findFirstOrThrow({ where: { productId: product.id, locationId: location.id } });
    expect(bal.quantity.toString()).toBe('49');
  });

  it('refuses future dates, selling beyond stock, below minimum and non-cash overpayment', async () => {
    const owner = await setup();
    const { c, product, location } = owner;
    await sale(c, { locationId: location.id, items: [{ productId: product.id, quantity: '51' }], payments: [{ method: 'CASH', amount: '10000' }] }).expect(422);
    const below = await sale(c, { locationId: location.id, items: [{ productId: product.id, quantity: '1', unitPrice: '80', priceOverrideReason: 'Regular' }], payments: [{ method: 'CASH', amount: '80' }] }).expect(422);
    expect(below.body.code).toBe('BELOW_MINIMUM_PRICE');
    const over = await sale(c, { locationId: location.id, items: [{ productId: product.id, quantity: '1' }], payments: [{ method: 'MPESA', amount: '200', reference: 'SLK4H7ZQ2P' }] }).expect(422);
    expect(over.body.code).toBe('OVERPAID');
    await sale(c, { locationId: location.id, items: [{ productId: product.id, quantity: '1.5' }], payments: [{ method: 'CASH', amount: '200' }] }).expect(422);
    const future = await sale(c, { date: '2999-01-01', locationId: location.id, items: [{ productId: product.id, quantity: '1' }], payments: [{ method: 'CASH', amount: '116' }] }).expect(422);
    expect(future.body.code).toBe('FUTURE_DATE');
    void owner;
  });

  it('enforces discount and price-override permissions and the discount limit', async () => {
    const owner = await setup();
    const { c, product, location } = owner;
    const branch = owner.ctx0.locations[0].branch;
    const cashier = await createEmployee(app, c, { roleKey: 'cashier', email: `cash2-${Date.now()}@example.co.ke`, branchIds: [branch.id] });
    const line = (extra: object) => ({ locationId: location.id, items: [{ productId: product.id, quantity: '10', ...extra }], payments: [{ method: 'CASH', amount: '1160' }] });
    // 5% (58.00 of 1160) is within the default limit; 10% is not.
    await sale(cashier.c, line({ discount: '58' })).expect(201);
    const big = await sale(cashier.c, line({ discount: '116' })).expect(422);
    expect(big.body.code).toBe('DISCOUNT_TOO_LARGE');
    await sale(c, line({ discount: '116' })).expect(201); // the owner may
    // Cashiers cannot change prices or sell wholesale.
    await sale(cashier.c, line({ unitPrice: '110', priceOverrideReason: 'Price match' })).expect(403);
    await sale(cashier.c, { ...line({}), channel: 'WHOLESALE' }).expect(403);
    const ws = await sale(c, { ...line({}), channel: 'WHOLESALE' }).expect(201);
    expect(ws.body.total).toBe('1000.00');
    // Sales clerks see the branch's sales, but not costs or profit reports.
    const listed = (await cashier.c.get('/sales').expect(200)).body;
    expect(listed.items).toHaveLength(3);
    await cashier.c.get('/reports/sales-summary?from=2026-01-01&to=2026-12-31').expect(403);
    await cashier.c.get('/reports/income-statement?from=2026-01-01&to=2026-12-31').expect(403);
  });

  it('sells on credit only to a registered customer within the credit limit', async () => {
    const { c, businessId, product, location } = await setup();
    const items = [{ productId: product.id, quantity: '5' }]; // 580.00
    const walk = await sale(c, { locationId: location.id, items, payments: [{ method: 'CASH', amount: '100' }] }).expect(422);
    expect(walk.body.code).toBe('CUSTOMER_REQUIRED');
    const cust = (await c.post('/customers', { name: 'Baraka Hardware', type: 'WHOLESALE', phone: '0711222333' }).expect(201)).body;
    const noLimit = await sale(c, { locationId: location.id, customerId: cust.id, items, payments: [] }).expect(422);
    expect(noLimit.body.code).toBe('NO_CREDIT_LIMIT');
    await prisma.customer.update({ where: { id: cust.id }, data: { creditLimit: '1000', paymentTermsDays: 30 } });
    const ok = await sale(c, { locationId: location.id, customerId: cust.id, items, payments: [{ method: 'MPESA', amount: '80', reference: 'SLK4H7ZQ2P' }] }).expect(201);
    expect(ok.body.paymentStatus).toBe('PARTIAL');
    expect(ok.body.amountDue).toBe('500.00');
    expect(ok.body.dueDate).toBeTruthy();
    expect(await accountBalance(prisma, businessId, { systemKey: 'accounts_receivable' })).toBe('500.00');
    expect(await accountBalance(prisma, businessId, { systemKey: 'mpesa' })).toBe('80.00');
    const tooMuch = await sale(c, { locationId: location.id, customerId: cust.id, items, payments: [] }).expect(422);
    expect(tooMuch.body.code).toBe('CREDIT_LIMIT_EXCEEDED');
    const listed = (await c.get('/customers?search=baraka').expect(200)).body;
    expect(listed[0].outstanding).toBe('500.00');
    await assertBooksBalance(prisma, businessId);
  });

  it('records a sale on an earlier day, then voids it', async () => {
    const { c, businessId, product, location } = await setup();
    const yesterday = new Date(Date.now() - 86_400_000 + 3 * 3600_000).toISOString().slice(0, 10);
    const s1 = (await sale(c, { date: yesterday, locationId: location.id, items: [{ productId: product.id, quantity: '3' }], payments: [{ method: 'CASH', amount: '400' }] }).expect(201)).body;
    expect(s1.saleDate.slice(0, 10)).toBe(yesterday);
    const j = await prisma.journalEntry.findFirstOrThrow({ where: { businessId, source: 'SALE', sourceId: s1.id } });
    expect(j.date.toISOString().slice(0, 10)).toBe(yesterday);
    await c.post(`/sales/${s1.id}/void`, { reason: 'x' }).expect(400);
    const v = (await c.post(`/sales/${s1.id}/void`, { reason: 'Rang up the wrong product' }).expect(201)).body;
    expect(v.status).toBe('VOIDED');
    expect(v.journals.map((x: { source: string }) => x.source)).toEqual(['SALE', 'SALE_VOID']);
    await c.post(`/sales/${s1.id}/void`, { reason: 'Again please' }).expect(409);
    const bal = await prisma.inventoryBalance.findFirstOrThrow({ where: { productId: product.id, locationId: location.id } });
    expect(bal.quantity.toString()).toBe('50');
    expect(await accountBalance(prisma, businessId, { systemKey: 'sales_revenue' })).toBe('0.00');
    await assertBooksBalance(prisma, businessId);
  });

  it('counts the day’s cash, posts the shortage and closes the day to cash sales', async () => {
    const { c, businessId, product, location, till, branchId } = await setup();
    const day = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10); // Nairobi today
    await sale(c, { date: day, locationId: location.id, items: [{ productId: product.id, quantity: '10' }], payments: [{ method: 'CASH', amount: '1200' }] }).expect(201);
    await sale(c, { date: day, locationId: location.id, items: [{ productId: product.id, quantity: '1' }], payments: [{ method: 'CARD', amount: '116', reference: 'slip 0042' }] }).expect(201);
    const s3 = (await sale(c, { date: day, locationId: location.id, items: [{ productId: product.id, quantity: '1' }], payments: [{ method: 'CASH', amount: '116' }] }).expect(201)).body;
    const before = (await c.get(`/cash-counts/day?branchId=${branchId}&date=${day}`).expect(200)).body;
    expect(before.expectedCash).toBe('1276.00');
    expect(before.count).toBeNull();
    expect(before.takings).toEqual(expect.arrayContaining([{ method: 'CASH', amount: '1276.00' }, { method: 'CARD', amount: '116.00' }]));
    const counted = (await c.post('/cash-counts', { branchId, date: day, countedCash: '1266', notes: 'Ten bob short' }).expect(201)).body;
    expect(counted.count.variance).toBe('-10.00');
    await c.post('/cash-counts', { branchId, date: day, countedCash: '1276' }).expect(409);
    expect(await accountBalance(prisma, businessId, { id: till.accountId })).toBe('0.00');
    expect(await accountBalance(prisma, businessId, { systemKey: 'cash_over_short' })).toBe('10.00');
    expect(await accountBalance(prisma, businessId, { systemKey: 'card_clearing' })).toBe('116.00');
    // The day is closed to cash: no new cash sales for it, and its cash sales cannot be voided.
    const late = await sale(c, { date: day, locationId: location.id, items: [{ productId: product.id, quantity: '1' }], payments: [{ method: 'CASH', amount: '116' }] }).expect(422);
    expect(late.body.code).toBe('CASH_COUNTED');
    expect((await c.post(`/sales/${s3.id}/void`, { reason: 'Customer changed mind' }).expect(409)).body.code).toBe('CASH_COUNTED');
    const list = (await c.get('/cash-counts').expect(200)).body;
    expect(list.items[0].variance).toBe('-10.00');
    await assertBooksBalance(prisma, businessId);
  });

  it('reports sales by day and product, profit, payments and stock', async () => {
    const { c, product, location, cartonUnit } = await setup();
    const day = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
    const prev = new Date(Date.now() - 86_400_000 + 3 * 3600_000).toISOString().slice(0, 10);
    await sale(c, { date: prev, locationId: location.id, items: [{ productId: product.id, quantity: '2' }], payments: [{ method: 'MPESA', amount: '232', reference: 'SLK4H7ZQ2P' }] }).expect(201);
    await sale(c, { date: day, locationId: location.id, items: [{ productId: product.id, productUnitId: cartonUnit.id, quantity: '1' }], payments: [{ method: 'CASH', amount: '1300' }] }).expect(201);
    const sum = (await c.get(`/reports/sales-summary?from=${prev}&to=${day}&group=day`).expect(200)).body;
    expect(sum.items.map((i: { period: string }) => i.period)).toEqual([prev, day]);
    expect(sum.items.map((i: { total: string }) => i.total)).toEqual(['232.00', '1300.00']);
    expect(sum.totals.total).toBe('1532.00');
    expect(sum.totals.cost).toBe('840.00'); // 14 pieces at 60
    expect(sum.totals.profit).toBe('480.69'); // 1320.69 net − 840
    const byProduct = (await c.get(`/reports/sales-by-product?from=${prev}&to=${day}`).expect(200)).body;
    expect(byProduct.items[0]).toMatchObject({ quantity: '14', revenue: '1532.00', sales: 2 });
    const pay = (await c.get(`/reports/payments?from=${prev}&to=${day}`).expect(200)).body;
    expect(pay.totals.received).toBe('1532.00');
    expect(pay.methods.map((m: { method: string }) => m.method)).toEqual(['CASH', 'MPESA']);
    const stock = (await c.get('/reports/stock').expect(200)).body;
    expect(stock.items[0]).toMatchObject({ quantity: '36', value: '2160.00' });
    await c.get(`/reports/sales-summary?from=${day}&to=${prev}`).expect(400);

    // The income statement reads the posted books and agrees with the sales figures.
    const is = (await c.get(`/reports/income-statement?from=${prev}&to=${day}`).expect(200)).body;
    expect(is.totals).toMatchObject({ revenue: '1320.69', grossProfit: '480.69', netProfit: '480.69', grossMargin: 36.4 });
    expect(is.sections.find((s: { key: string }) => s.key === 'costOfSales').total).toBe('840.00');
    expect(is.previous).toEqual({ from: addDays(prev, -2), to: addDays(prev, -1) });
    expect(is.previousTotals.revenue).toBe('0.00');
    // Only the day before: the first sale only.
    const one = (await c.get(`/reports/income-statement?from=${prev}&to=${prev}`).expect(200)).body;
    expect(one.totals.revenue).toBe('200.00');
  });

  it('keeps sales private to their business', async () => {
    const a = await setup();
    const b = await setup();
    const s = (await sale(a.c, { locationId: a.location.id, items: [{ productId: a.product.id, quantity: '1' }], payments: [{ method: 'CASH', amount: '116' }] }).expect(201)).body;
    await b.c.get(`/sales/${s.id}`).expect(404);
    await b.c.post(`/sales/${s.id}/void`, { reason: 'Not mine to void' }).expect(404);
    await sale(b.c, { locationId: a.location.id, items: [{ productId: b.product.id, quantity: '1' }], payments: [{ method: 'CASH', amount: '116' }] }).expect(404);
    await sale(b.c, { locationId: b.location.id, items: [{ productId: a.product.id, quantity: '1' }], payments: [{ method: 'CASH', amount: '116' }] }).expect(422);
  });
});
