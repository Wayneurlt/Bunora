import type { INestApplication } from '@nestjs/common';
import type { PrismaService } from '../src/prisma/prisma.service';
import { dec, sum } from '../src/common/util/money';
import { client, createApp, createEmployee, registerOwner, resetDatabase, type Client } from './helpers';

/** Debits = credits for every journal, and the GL inventory account equals the stock sub-ledger. */
async function assertBooksBalance(prisma: PrismaService, businessId: string) {
  const journals = await prisma.journalEntry.findMany({ where: { businessId }, include: { lines: true } });
  for (const j of journals) {
    expect(sum(j.lines.map((l) => l.debit)).toFixed(2)).toBe(sum(j.lines.map((l) => l.credit)).toFixed(2));
    expect(j.status).toBe('POSTED');
  }
  const inv = await prisma.account.findFirstOrThrow({ where: { businessId, systemKey: 'inventory' } });
  const gl = await prisma.journalLine.aggregate({ where: { accountId: inv.id }, _sum: { debit: true, credit: true } });
  const sub = await prisma.inventoryBalance.aggregate({ where: { businessId }, _sum: { totalValue: true } });
  expect(dec(gl._sum.debit).minus(dec(gl._sum.credit)).toFixed(2)).toBe(dec(sub._sum.totalValue).toFixed(2));
}

describe('Products & inventory', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    await resetDatabase(prisma);
  });
  afterAll(() => app.close());

  async function setup(opts: { fifo?: boolean } = {}) {
    const owner = await registerOwner(app);
    if (opts.fifo) await prisma.businessSettings.update({ where: { businessId: owner.businessId }, data: { inventoryCostingMethod: 'FIFO' } });
    const units = (await owner.c.get('/catalogue/units').expect(200)).body as { id: string; name: string }[];
    const piece = units.find((u) => u.name === 'Piece')!;
    const carton = units.find((u) => u.name === 'Carton')!;
    const branch = (await owner.c.get('/branches').expect(200)).body[0];
    const detail = (await owner.c.get(`/branches/${branch.id}`).expect(200)).body;
    const location = detail.locations.find((l: { isDefault: boolean }) => l.isDefault);
    return { ...owner, piece, carton, branch, location };
  }

  async function makeProduct(c: Client, baseUnitId: string, extra: object = {}) {
    const res = await c.post('/products', { name: 'Ketepa Tea 500g', baseUnitId, retailPrice: '350', wholesalePrice: '320', reorderLevel: '10', ...extra }).expect(201);
    return res.body as { id: string; sku: string };
  }

  it('creates products with auto SKUs, packaging units and validates references', async () => {
    const { c, piece, carton } = await setup();
    const p = await makeProduct(c, piece.id, { units: [{ unitId: carton.id, conversionFactor: '24', retailPrice: '8000', isDefaultPurchase: true }] });
    expect(p.sku).toBe('P00001');
    const detail = (await c.get(`/products/${p.id}`).expect(200)).body;
    expect(detail.units).toHaveLength(2);
    expect(detail.units.find((u: { unitId: string }) => u.unitId === carton.id).conversionFactor).toBe('24');
    // Base unit is whole pieces: fractional packs are refused.
    const bad = await c.post('/products', { name: 'Odd pack', baseUnitId: piece.id, retailPrice: '10', units: [{ unitId: carton.id, conversionFactor: '2.5' }] }).expect(422);
    expect(bad.body.fieldErrors['units.0.conversionFactor']).toBeDefined();
    // Duplicate SKU → 409.
    await c.post('/products', { name: 'Another', sku: p.sku, baseUnitId: piece.id, retailPrice: '10' }).expect(409);
    // Lookup by packaging barcode-less SKU.
    const found = (await c.get(`/products/lookup?code=${p.sku.toLowerCase()}`).expect(200)).body;
    expect(found.product.id).toBe(p.id);
  });

  it('refuses another business’s units and locations', async () => {
    const a = await setup();
    const b = await setup();
    await a.c.post('/products', { name: 'Foreign unit', baseUnitId: b.piece.id, retailPrice: '10' }).expect(422);
    const p = await makeProduct(a.c, a.piece.id);
    await a.c.post('/inventory/opening-stock', { locationId: b.location.id, items: [{ productId: p.id, quantity: '5', unitCost: '100' }] }).expect(404);
    await b.c.get(`/products/${p.id}`).expect(404);
  });

  it('records opening stock once, with a balanced journal (weighted average)', async () => {
    const { c, piece, location, businessId } = await setup();
    const p = await makeProduct(c, piece.id);
    const res = await c.post('/inventory/opening-stock', { locationId: location.id, items: [{ productId: p.id, quantity: '40', unitCost: '250' }] }).expect(201);
    expect(res.body.status).toBe('POSTED');
    expect(res.body.journal.totalDebit).toBe('10000');
    // A second opening entry for the same product/location is refused.
    await c.post('/inventory/opening-stock', { locationId: location.id, items: [{ productId: p.id, quantity: '1', unitCost: '250' }] }).expect(409);
    // Fractions of a piece are refused.
    const q = await makeProduct(c, piece.id, { name: 'Sugar 1kg' });
    await c.post('/inventory/opening-stock', { locationId: location.id, items: [{ productId: q.id, quantity: '1.5', unitCost: '10' }] }).expect(422);

    const product = (await c.get(`/products/${p.id}`).expect(200)).body;
    expect(product.stock[0].quantity).toBe('40');
    expect(product.costPrice).toBe('250');
    await assertBooksBalance(prisma, businessId);
  });

  it('values adjustments at weighted-average cost and keeps GL = sub-ledger', async () => {
    const { c, piece, location, businessId } = await setup();
    const p = await makeProduct(c, piece.id);
    await c.post('/inventory/opening-stock', { locationId: location.id, items: [{ productId: p.id, quantity: '10', unitCost: '100' }] }).expect(201);
    // Correction adds 10 @ 130 → avg 115.
    await c.post('/inventory/adjustments', { locationId: location.id, reason: 'CORRECTION', items: [{ productId: p.id, quantityChange: '10', unitCost: '130' }] }).expect(201);
    let bal = await prisma.inventoryBalance.findFirstOrThrow({ where: { productId: p.id } });
    expect(bal.averageCost.toFixed(2)).toBe('115.00');
    // Damage removes 3 at average cost: 345.
    const dmg = await c.post('/inventory/adjustments', { locationId: location.id, reason: 'DAMAGE', items: [{ productId: p.id, quantityChange: '-3' }] }).expect(201);
    expect(dmg.body.status).toBe('POSTED'); // the owner can approve, so it posts at once
    expect(dmg.body.items[0].unitCost).toBe('115');
    const journal = await prisma.journalEntry.findFirstOrThrow({ where: { sourceId: dmg.body.id }, include: { lines: { include: { account: true } } } });
    expect(journal.lines.find((l) => l.account.systemKey === 'inventory_damage')!.debit.toFixed(2)).toBe('345.00');
    // Removing everything clears the value exactly.
    await c.post('/inventory/adjustments', { locationId: location.id, reason: 'LOSS', items: [{ productId: p.id, quantityChange: '-17' }] }).expect(201);
    bal = await prisma.inventoryBalance.findFirstOrThrow({ where: { productId: p.id } });
    expect(bal.quantity.toFixed(0)).toBe('0');
    expect(bal.totalValue.toFixed(2)).toBe('0.00');
    // Cannot go below zero (negative stock disabled by default).
    const neg = await c.post('/inventory/adjustments', { locationId: location.id, reason: 'LOSS', items: [{ productId: p.id, quantityChange: '-1' }] }).expect(422);
    expect(neg.body.code).toBe('INSUFFICIENT_STOCK');
    // Damage cannot add stock.
    await c.post('/inventory/adjustments', { locationId: location.id, reason: 'DAMAGE', items: [{ productId: p.id, quantityChange: '2' }] }).expect(400);

    const moves = (await c.get(`/inventory/movements?productId=${p.id}`).expect(200)).body;
    expect(moves.items.map((m: { type: string }) => m.type)).toEqual(['LOSS', 'DAMAGE', 'ADJUSTMENT_IN', 'OPENING']);
    await assertBooksBalance(prisma, businessId);
  });

  it('costs issues from the oldest layers under FIFO', async () => {
    const { c, piece, location, businessId } = await setup({ fifo: true });
    const p = await makeProduct(c, piece.id);
    await c.post('/inventory/opening-stock', { locationId: location.id, items: [{ productId: p.id, quantity: '5', unitCost: '100' }] }).expect(201);
    await c.post('/inventory/adjustments', { locationId: location.id, reason: 'CORRECTION', items: [{ productId: p.id, quantityChange: '5', unitCost: '200' }] }).expect(201);
    // 7 out = 5 × 100 + 2 × 200 = 900.
    const out = await c.post('/inventory/adjustments', { locationId: location.id, reason: 'LOSS', items: [{ productId: p.id, quantityChange: '-7' }] }).expect(201);
    const mv = await prisma.stockMovement.findFirstOrThrow({ where: { referenceId: out.body.id } });
    expect(mv.totalCost.toFixed(2)).toBe('-900.00');
    const bal = await prisma.inventoryBalance.findFirstOrThrow({ where: { productId: p.id } });
    expect(bal.totalValue.toFixed(2)).toBe('600.00');
    expect(bal.averageCost.toFixed(2)).toBe('200.00');
    await assertBooksBalance(prisma, businessId);
  });

  it('routes a storekeeper’s adjustment through approval, with no self-approval', async () => {
    const { c, piece, location, branch, businessId } = await setup();
    const p = await makeProduct(c, piece.id);
    await c.post('/inventory/opening-stock', { locationId: location.id, items: [{ productId: p.id, quantity: '20', unitCost: '50' }] }).expect(201);
    const sk = await createEmployee(app, c, { roleKey: 'storekeeper', email: `sk-${Date.now()}@example.co.ke`, branchIds: [branch.id] });
    // Storekeepers cannot record opening stock or see costs.
    await sk.c.post('/inventory/opening-stock', { locationId: location.id, items: [{ productId: p.id, quantity: '1', unitCost: '1' }] }).expect(403);
    const listed = (await sk.c.get('/products').expect(200)).body.items[0];
    expect(listed.costPrice).toBeUndefined();
    expect(listed.onHand).toBe('20.0000');

    const req = await sk.c.post('/inventory/adjustments', { locationId: location.id, reason: 'EXPIRY', notes: 'Expired batch', items: [{ productId: p.id, quantityChange: '-4' }] }).expect(201);
    expect(req.body.status).toBe('PENDING_APPROVAL');
    expect(req.body.items[0].unitCost).toBeUndefined();
    let bal = await prisma.inventoryBalance.findFirstOrThrow({ where: { productId: p.id } });
    expect(bal.quantity.toFixed(0)).toBe('20'); // nothing moves until approved
    await sk.c.post(`/inventory/adjustments/${req.body.id}/approve`, {}).expect(403);

    const approved = await c.post(`/inventory/adjustments/${req.body.id}/approve`, { comment: 'Checked' }).expect(201);
    expect(approved.body.status).toBe('POSTED');
    expect(approved.body.approval.status).toBe('APPROVED');
    await c.post(`/inventory/adjustments/${req.body.id}/approve`, {}).expect(409);
    bal = await prisma.inventoryBalance.findFirstOrThrow({ where: { productId: p.id } });
    expect(bal.quantity.toFixed(0)).toBe('16');

    const req2 = await sk.c.post('/inventory/adjustments', { locationId: location.id, reason: 'LOSS', items: [{ productId: p.id, quantityChange: '-1' }] }).expect(201);
    await c.post(`/inventory/adjustments/${req2.body.id}/reject`, { comment: 'x' }).expect(400);
    const rejected = await c.post(`/inventory/adjustments/${req2.body.id}/reject`, { comment: 'Found on the shelf' }).expect(201);
    expect(rejected.body.status).toBe('REJECTED');
    await assertBooksBalance(prisma, businessId);
  });

  it('never oversells under concurrent issues', async () => {
    const { c, piece, location, businessId } = await setup();
    const p = await makeProduct(c, piece.id);
    await c.post('/inventory/opening-stock', { locationId: location.id, items: [{ productId: p.id, quantity: '5', unitCost: '10' }] }).expect(201);
    const results = await Promise.all(
      Array.from({ length: 8 }, () => c.post('/inventory/adjustments', { locationId: location.id, reason: 'LOSS', items: [{ productId: p.id, quantityChange: '-1' }] })),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(5);
    expect(results.filter((r) => r.status === 422)).toHaveLength(3);
    const bal = await prisma.inventoryBalance.findFirstOrThrow({ where: { productId: p.id } });
    expect(bal.quantity.toFixed(0)).toBe('0');
    await assertBooksBalance(prisma, businessId);
  });

  it('requires "Manage prices" to change selling prices and records price history', async () => {
    const { c, piece, branch } = await setup();
    const p = await makeProduct(c, piece.id);
    const base = { name: 'Ketepa Tea 500g', baseUnitId: piece.id, retailPrice: '350', wholesalePrice: '320', reorderLevel: '10' };
    await c.put(`/products/${p.id}`, { ...base, retailPrice: '360', priceChangeReason: 'Supplier increase' }).expect(200);
    const history = (await c.get(`/products/${p.id}`).expect(200)).body.priceHistory;
    expect(history[0]).toMatchObject({ priceType: 'RETAIL', oldPrice: '350', newPrice: '360', reason: 'Supplier increase' });

    // A role with products.manage but not pricing.manage.
    const role = (await c.post('/roles', { name: 'Catalogue clerk', permissions: ['products.view', 'products.manage'] }).expect(201)).body;
    const email = `clerk2-${Date.now()}@example.co.ke`;
    await c.post('/users', { fullName: 'Clerk Two', email, temporaryPassword: 'Welcome123', roleIds: [role.id], branchIds: [branch.id], allBranches: false }).expect(201);
    const k = client(app);
    await k.post('/auth/login', { email, password: 'Welcome123' }).expect(200);
    await k.post('/auth/change-password', { currentPassword: 'Welcome123', newPassword: 'Changed123' }).expect(200);
    await k.put(`/products/${p.id}`, { ...base, retailPrice: '999' }).expect(403);
    await k.put(`/products/${p.id}`, { ...base, retailPrice: '360', name: 'Ketepa Tea 500g Pack' }).expect(200);
  });

  it('refuses postings dated outside an open accounting period', async () => {
    const { c, piece, location } = await setup();
    const p = await makeProduct(c, piece.id);
    const res = await c.post('/inventory/opening-stock', { locationId: location.id, date: '2020-01-15', items: [{ productId: p.id, quantity: '1', unitCost: '1' }] }).expect(422);
    expect(res.body.code).toBe('NO_ACCOUNTING_PERIOD');
    await c.post('/inventory/opening-stock', { locationId: location.id, date: '2099-01-01', items: [{ productId: p.id, quantity: '1', unitCost: '1' }] }).expect(422);
  });
});
