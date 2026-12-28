/**
 * Sample catalogue and stock for the demo business (run after prisma/seed.ts).
 *
 * Goes through the real services, signed in as real demo users, so products,
 * opening stock, journals, approvals and the audit trail are all genuine.
 * Opening stock posts journal entries, which cannot be deleted afterwards.
 * Safe to re-run: existing categories, brands and products are reused, and
 * stock is only posted while the business has no stock documents yet.
 *
 *   npm run db:seed:stock -w apps/api
 *
 * Product and brand names are fictional.
 */
import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { openingStockSchema, productSchema, stockAdjustmentSchema } from '@bunora/shared';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { SessionService } from '../src/common/auth/session.service';
import { CatalogueService } from '../src/modules/catalogue/catalogue.service';
import { ProductsService } from '../src/modules/products/products.service';
import { InventoryService } from '../src/modules/inventory/inventory.service';

const OWNER_EMAIL = 'owner@mwangaza-demo.example';
const STOREKEEPER_EMAIL = 'hassan@mwangaza-demo.example';
const OPENING_DATE = process.env.SEED_OPENING_DATE ?? '2026-12-01';

const CATEGORIES: [string, string[]][] = [
  ['Food & groceries', ['Flour & grains', 'Cooking oil', 'Sugar & salt']],
  ['Beverages', ['Tea & coffee', 'Soft drinks & water']],
  ['Household & cleaning', ['Detergents', 'Paper products']],
  ['Personal care', ['Soap & bathing', 'Oral care']],
  ['Stationery', []],
];
const BRANDS = ['Shamba Gold', 'Mlima Fresh', 'Pwani Pure', 'Safi Home', 'Nyota', 'Kilele'];

interface Seed {
  name: string; category: string; brand?: string; unit: string; cost: string; retail: string; wholesale?: string;
  reorder: string; barcode?: string; vat?: 'VAT' | 'ZERO' | 'EXEMPT';
  pack?: { unit: string; factor: string; retail?: string; wholesale?: string };
  /** Opening quantity by location code; omitted locations start empty. */
  stock: Record<string, string>;
}

const PRODUCTS: Seed[] = [
  { name: 'Maize flour 2 kg', category: 'Flour & grains', brand: 'Shamba Gold', unit: 'pc', cost: '148', retail: '185', wholesale: '170', reorder: '40', barcode: '6160000000011', vat: 'ZERO', pack: { unit: 'bale', factor: '12', wholesale: '2000' }, stock: { 'HQ-SF': '96', 'HQ-ST': '240', 'NKR-SF': '60', 'MSA-WH': '480' } },
  { name: 'Wheat flour 2 kg', category: 'Flour & grains', brand: 'Shamba Gold', unit: 'pc', cost: '172', retail: '215', wholesale: '198', reorder: '30', barcode: '6160000000028', vat: 'ZERO', pack: { unit: 'bale', factor: '12', wholesale: '2340' }, stock: { 'HQ-SF': '48', 'HQ-ST': '120', 'NKR-SF': '36' } },
  { name: 'Long grain rice 1 kg', category: 'Flour & grains', brand: 'Kilele', unit: 'pc', cost: '165', retail: '210', wholesale: '192', reorder: '25', barcode: '6160000000035', vat: 'VAT', stock: { 'HQ-SF': '18', 'NKR-SF': '40', 'MSA-WH': '200' } },
  { name: 'Vegetable cooking oil 1 L', category: 'Cooking oil', brand: 'Pwani Pure', unit: 'btl', cost: '255', retail: '320', wholesale: '295', reorder: '24', barcode: '6160000000042', vat: 'VAT', pack: { unit: 'ctn', factor: '12', wholesale: '3480' }, stock: { 'HQ-SF': '60', 'HQ-ST': '144', 'NKR-SF': '30', 'MSA-WH': '288' } },
  { name: 'Vegetable cooking oil 5 L', category: 'Cooking oil', brand: 'Pwani Pure', unit: 'pc', cost: '1180', retail: '1450', wholesale: '1350', reorder: '10', barcode: '6160000000059', vat: 'VAT', stock: { 'HQ-SF': '14', 'NKR-SF': '6', 'MSA-WH': '40' } },
  { name: 'White sugar 1 kg', category: 'Sugar & salt', brand: 'Mlima Fresh', unit: 'pc', cost: '150', retail: '185', wholesale: '172', reorder: '50', barcode: '6160000000066', vat: 'VAT', pack: { unit: 'bale', factor: '24', wholesale: '4080' }, stock: { 'HQ-SF': '120', 'HQ-ST': '240', 'NKR-SF': '35', 'MSA-WH': '600' } },
  { name: 'Table salt 500 g', category: 'Sugar & salt', brand: 'Pwani Pure', unit: 'pkt', cost: '22', retail: '35', wholesale: '30', reorder: '60', barcode: '6160000000073', vat: 'EXEMPT', stock: { 'HQ-SF': '150', 'NKR-SF': '80' } },
  { name: 'Black tea leaves 500 g', category: 'Tea & coffee', brand: 'Kilele', unit: 'pkt', cost: '235', retail: '295', wholesale: '270', reorder: '20', barcode: '6160000000080', vat: 'VAT', stock: { 'HQ-SF': '45', 'NKR-SF': '12', 'MSA-WH': '120' } },
  { name: 'Instant coffee 100 g', category: 'Tea & coffee', brand: 'Kilele', unit: 'pc', cost: '410', retail: '520', reorder: '10', barcode: '6160000000097', vat: 'VAT', stock: { 'HQ-SF': '8', 'NKR-SF': '5' } },
  { name: 'Drinking water 500 ml', category: 'Soft drinks & water', brand: 'Mlima Fresh', unit: 'btl', cost: '28', retail: '50', wholesale: '40', reorder: '48', barcode: '6160000000103', vat: 'VAT', pack: { unit: 'ctn', factor: '24', wholesale: '936' }, stock: { 'HQ-SF': '240', 'NKR-SF': '96', 'MSA-WH': '720' } },
  { name: 'Orange soda 500 ml', category: 'Soft drinks & water', brand: 'Nyota', unit: 'btl', cost: '52', retail: '80', wholesale: '70', reorder: '48', barcode: '6160000000110', vat: 'VAT', pack: { unit: 'crt', factor: '24', wholesale: '1650' }, stock: { 'HQ-SF': '72', 'NKR-SF': '24' } },
  { name: 'Laundry powder 1 kg', category: 'Detergents', brand: 'Safi Home', unit: 'pkt', cost: '265', retail: '340', wholesale: '310', reorder: '20', barcode: '6160000000127', vat: 'VAT', stock: { 'HQ-SF': '40', 'HQ-ST': '60', 'MSA-WH': '150' } },
  { name: 'Dishwashing liquid 750 ml', category: 'Detergents', brand: 'Safi Home', unit: 'btl', cost: '145', retail: '195', wholesale: '178', reorder: '15', barcode: '6160000000134', vat: 'VAT', stock: { 'HQ-SF': '9', 'NKR-SF': '20' } },
  { name: 'Toilet paper 10-pack', category: 'Paper products', brand: 'Safi Home', unit: 'pkt', cost: '320', retail: '420', wholesale: '385', reorder: '15', barcode: '6160000000141', vat: 'VAT', stock: { 'HQ-SF': '30', 'NKR-SF': '18', 'MSA-WH': '90' } },
  { name: 'Bathing soap 225 g', category: 'Soap & bathing', brand: 'Nyota', unit: 'pc', cost: '78', retail: '110', wholesale: '98', reorder: '36', barcode: '6160000000158', vat: 'VAT', pack: { unit: 'dz', factor: '12', wholesale: '1140' }, stock: { 'HQ-SF': '84', 'NKR-SF': '48', 'MSA-WH': '240' } },
  { name: 'Toothpaste 100 ml', category: 'Oral care', brand: 'Nyota', unit: 'pc', cost: '135', retail: '180', wholesale: '165', reorder: '24', barcode: '6160000000165', vat: 'VAT', stock: { 'HQ-SF': '20', 'NKR-SF': '30' } },
  { name: 'Exercise book 96 pages', category: 'Stationery', unit: 'pc', cost: '38', retail: '60', wholesale: '50', reorder: '100', barcode: '6160000000172', vat: 'EXEMPT', pack: { unit: 'dz', factor: '12', wholesale: '580' }, stock: { 'HQ-SF': '300', 'NKR-SF': '144' } },
  { name: 'Ballpoint pen, blue', category: 'Stationery', unit: 'pc', cost: '12', retail: '20', wholesale: '16', reorder: '100', barcode: '6160000000189', vat: 'VAT', pack: { unit: 'pkt', factor: '50', wholesale: '760' }, stock: { 'HQ-SF': '400' } },
  // Deliberately out of stock everywhere so the dashboard and filters have something to show.
  { name: 'Brown sugar 1 kg', category: 'Sugar & salt', brand: 'Mlima Fresh', unit: 'pc', cost: '160', retail: '200', reorder: '20', barcode: '6160000000196', vat: 'VAT', stock: {} },
  { name: 'Mineral water 5 L', category: 'Soft drinks & water', brand: 'Mlima Fresh', unit: 'btl', cost: '165', retail: '230', wholesale: '210', reorder: '12', barcode: '6160000000202', vat: 'VAT', stock: {} },
];

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const sessions = app.get(SessionService);
  const opened: string[] = [];
  try {
    const prisma = app.get(PrismaService);
    const owner = await prisma.user.findUnique({ where: { email: OWNER_EMAIL } });
    if (!owner?.businessId) throw new Error('Demo business not found. Run prisma/seed.ts first.');
    const businessId = owner.businessId;
    if (await prisma.stockAdjustment.count({ where: { businessId } })) {
      console.log('Demo business already has stock — nothing to do.');
      return;
    }

    const signIn = async (userId: string) => {
      const { token } = await sessions.create(userId, { userAgent: 'bunora-seed' });
      const ctx = await sessions.resolve(token, {});
      if (!ctx) throw new Error('Could not open a seed session');
      opened.push(ctx.sessionId);
      return ctx;
    };
    const ctx = await signIn(owner.id);

    // Catalogue
    const catalogue = app.get(CatalogueService);
    const categoryId = new Map<string, string>();
    const existingCats = new Map((await prisma.category.findMany({ where: { businessId } })).map((c) => [c.name, c.id]));
    for (const [parent, children] of CATEGORIES) {
      const pid = existingCats.get(parent) ?? (await catalogue.createCategory(ctx, { name: parent, isActive: true })).id;
      categoryId.set(parent, pid);
      for (const child of children) categoryId.set(child, existingCats.get(child) ?? (await catalogue.createCategory(ctx, { name: child, parentId: pid, isActive: true })).id);
    }
    const existingBrands = new Map((await prisma.brand.findMany({ where: { businessId } })).map((b) => [b.name, b.id]));
    const brandId = new Map<string, string>();
    for (const b of BRANDS) brandId.set(b, existingBrands.get(b) ?? (await catalogue.createBrand(ctx, { name: b, isActive: true })).id);
    const unitId = new Map((await prisma.unitOfMeasure.findMany({ where: { businessId } })).map((u) => [u.abbreviation, u.id]));
    const taxId = new Map((await prisma.taxRate.findMany({ where: { businessId } })).map((t) => [t.code, t.id]));
    console.log(`Created ${categoryId.size} categories and ${brandId.size} brands`);

    // Products
    const products = app.get(ProductsService);
    const productId = new Map((await prisma.product.findMany({ where: { businessId }, select: { id: true, name: true } })).map((p) => [p.name, p.id]));
    for (const s of PRODUCTS) {
      if (productId.has(s.name)) continue;
      const input = productSchema.parse({
        name: s.name, barcode: s.barcode, categoryId: categoryId.get(s.category), brandId: s.brand ? brandId.get(s.brand) : undefined,
        taxRateId: s.vat ? taxId.get(s.vat) : undefined, baseUnitId: unitId.get(s.unit),
        costPrice: s.cost, retailPrice: s.retail, wholesalePrice: s.wholesale,
        reorderLevel: s.reorder, reorderQuantity: String(Number(s.reorder) * 3),
        units: s.pack ? [{ unitId: unitId.get(s.pack.unit), conversionFactor: s.pack.factor, retailPrice: s.pack.retail, wholesalePrice: s.pack.wholesale, isDefaultPurchase: true }] : [],
      });
      productId.set(s.name, (await products.create(ctx, input)).id);
    }
    console.log(`${productId.size} products ready`);

    // Opening stock, one document per location
    const inventory = app.get(InventoryService);
    const locations = await prisma.location.findMany({ where: { businessId }, select: { id: true, code: true } });
    let docs = 0;
    for (const loc of locations) {
      const items = PRODUCTS.filter((s) => s.stock[loc.code]).map((s) => ({ productId: productId.get(s.name)!, quantity: s.stock[loc.code]!, unitCost: s.cost }));
      if (!items.length) continue;
      await inventory.recordOpeningStock(ctx, openingStockSchema.parse({ locationId: loc.id, date: OPENING_DATE, notes: 'Opening stock take', items }));
      docs++;
      console.log(`  opening stock at ${loc.code}: ${items.length} products`);
    }
    console.log(`Posted opening stock at ${docs} locations`);

    // A posted write-off by the owner …
    const loc = (code: string) => locations.find((l) => l.code === code)!.id;
    await inventory.createAdjustment(ctx, stockAdjustmentSchema.parse({
      locationId: loc('HQ-SF'), reason: 'DAMAGE', notes: 'Water leak in the store room',
      items: [
        { productId: productId.get('Maize flour 2 kg'), quantityChange: '-4', note: 'Bags soaked' },
        { productId: productId.get('Wheat flour 2 kg'), quantityChange: '-2', note: 'Bags soaked' },
      ],
    }));
    // … and one from the Mombasa storekeeper, left waiting for a manager's approval.
    const storekeeper = await prisma.user.findUnique({ where: { email: STOREKEEPER_EMAIL } });
    if (storekeeper) {
      const sk = await signIn(storekeeper.id);
      await inventory.createAdjustment(sk, stockAdjustmentSchema.parse({
        locationId: loc('MSA-WH'), reason: 'EXPIRY', notes: 'Found during shelf check',
        items: [{ productId: productId.get('Long grain rice 1 kg'), quantityChange: '-6', note: 'Past best-before date' }],
      }));
    }
    console.log('Recorded one posted and one pending stock adjustment');
  } finally {
    for (const id of opened) await sessions.revoke(id).catch(() => undefined);
    await app.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
