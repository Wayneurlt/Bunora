import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_PERMISSIONS,
  ROLE_TEMPLATES,
  resolvePermissions,
  registerBusinessSchema,
  normalisePhone,
  kraPinSchema,
  decimalString,
  employeeCreateSchema,
} from '../index';

test('permission keys are unique', () => {
  assert.equal(new Set(ALL_PERMISSIONS).size, ALL_PERMISSIONS.length);
});

test('role templates only reference known permissions and owner has all', () => {
  const known = new Set<string>(ALL_PERMISSIONS);
  for (const role of ROLE_TEMPLATES) {
    for (const p of role.permissions) assert.ok(known.has(p), `${role.key} references unknown ${p}`);
    assert.equal(new Set(role.permissions).size, role.permissions.length, `${role.key} has duplicates`);
  }
  const owner = ROLE_TEMPLATES.find((r) => r.key === 'owner')!;
  assert.equal(owner.permissions.length, ALL_PERMISSIONS.length);
});

test('resolvePermissions: grants add, denials always win, unknown keys ignored', () => {
  const set = resolvePermissions(['pos.access', 'sales.view', 'bogus.key'], [
    { permission: 'sales.credit', effect: 'GRANT' },
    { permission: 'sales.view', effect: 'DENY' },
    { permission: 'sales.view', effect: 'GRANT' },
  ]);
  assert.deepEqual([...set].sort(), ['pos.access', 'sales.credit']);
});

test('phone numbers normalise to +254', () => {
  assert.equal(normalisePhone('0712 345 678'), '+254712345678');
  assert.equal(normalisePhone('254112345678'), '+254112345678');
  assert.equal(normalisePhone('+254 712-345-678'), '+254712345678');
});

test('KRA PIN validation', () => {
  assert.equal(kraPinSchema.parse(' p051234567q '), 'P051234567Q');
  assert.equal(kraPinSchema.safeParse('X12345').success, false);
});

test('decimal strings reject floats beyond scale and garbage', () => {
  const s = decimalString({ min: 0, scale: 2 });
  assert.equal(s.parse('150.50'), '150.50');
  assert.equal(s.parse(12), '12');
  assert.equal(s.safeParse('1.234').success, false);
  assert.equal(s.safeParse('-1').success, false);
  assert.equal(s.safeParse('1e5').success, false);
});

const validRegistration = {
  owner: { fullName: 'Achieng Odhiambo', email: 'Owner@Example.co.ke', phone: '0712345678', password: 'Secret123' },
  business: {
    name: 'Mwangaza Traders', businessType: 'RETAIL_WHOLESALE', address: 'Moi Avenue', city: 'Nairobi',
    phone: '0722000000', email: 'info@mwangaza.co.ke', vatRegistered: true, kraPin: 'p051234567q',
  },
  tax: { pricesIncludeTax: true, standardVatRate: '16' },
  branch: { name: 'Nairobi CBD', code: 'nbo' },
};

test('registration schema normalises and validates', () => {
  const parsed = registerBusinessSchema.parse(validRegistration);
  assert.equal(parsed.owner.email, 'owner@example.co.ke');
  assert.equal(parsed.business.kraPin, 'P051234567Q');
  assert.equal(parsed.business.currency, 'KES');
  assert.equal(parsed.branch.code, 'NBO');
});

test('VAT-registered business must provide KRA PIN', () => {
  const bad = structuredClone(validRegistration);
  delete (bad.business as Record<string, unknown>).kraPin;
  assert.equal(registerBusinessSchema.safeParse(bad).success, false);
});

test('employee needs branch access', () => {
  const base = {
    fullName: 'Juma Kariuki', email: 'juma@example.co.ke', temporaryPassword: 'Welcome123',
    roleIds: ['5f1d7c1e-3b0a-4a8e-9a57-6a6b6f4c2d10'],
  };
  assert.equal(employeeCreateSchema.safeParse(base).success, false);
  assert.equal(employeeCreateSchema.safeParse({ ...base, allBranches: true }).success, true);
});

import { priceLine, sumLines, applyTender } from '../pricing';

test('priceLine: VAT-inclusive price splits net and tax', () => {
  const l = priceLine({ quantity: 2, unitPrice: '116.00', taxRate: 16, pricesIncludeTax: true });
  assert.deepEqual(l, { gross: '232.00', discount: '0.00', net: '200.00', tax: '32.00', total: '232.00' });
});

test('priceLine: VAT-exclusive price adds tax; discount capped at gross', () => {
  const l = priceLine({ quantity: 1, unitPrice: '100', discount: '10', taxRate: 16, pricesIncludeTax: false });
  assert.deepEqual(l, { gross: '100.00', discount: '10.00', net: '90.00', tax: '14.40', total: '104.40' });
  assert.equal(priceLine({ quantity: 1, unitPrice: 5, discount: 9, taxRate: 0, pricesIncludeTax: true }).total, '0.00');
});

test('sumLines and applyTender', () => {
  const t = sumLines([
    priceLine({ quantity: 1, unitPrice: 100, taxRate: 16, pricesIncludeTax: true }),
    priceLine({ quantity: 3, unitPrice: '33.33', taxRate: 0, pricesIncludeTax: true }),
  ]);
  assert.equal(t.total, '199.99');
  const r = applyTender(t.total, [{ method: 'CASH', amount: 500 }, { method: 'MPESA', amount: 100 }]);
  assert.deepEqual(r.applied, ['99.99', '100.00']);
  assert.equal(r.change, '400.01');
  assert.equal(r.due, '0.00');
  assert.equal(applyTender(100, [{ method: 'CARD', amount: 150 }]).overpaid, true);
  assert.equal(applyTender(100, [{ method: 'MPESA', amount: 40 }]).due, '60.00');
});

import { channelPrice } from '../pricing';
test('channelPrice falls back pack → product × factor → retail', () => {
  const p = { retailPrice: '50', wholesalePrice: '45', distributorPrice: null };
  assert.equal(channelPrice(p, null, 'WHOLESALE'), '45.00');
  assert.equal(channelPrice(p, null, 'DISTRIBUTOR'), '50.00');
  assert.equal(channelPrice(p, { conversionFactor: '24', retailPrice: '1150', wholesalePrice: null }, 'WHOLESALE'), '1080.00');
  assert.equal(channelPrice(p, { conversionFactor: '24', retailPrice: '1150' }, 'RETAIL'), '1150.00');
  assert.equal(channelPrice({ retailPrice: '10' }, { conversionFactor: '12', retailPrice: null }, 'DISTRIBUTOR'), '120.00');
});
