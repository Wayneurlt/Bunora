import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { z } from 'zod';
import { ROLE_TEMPLATES, type registerBusinessSchema } from '@bunora/shared';
import type { Tx } from '../../prisma/prisma.service';
import { SEQUENCE_DEFAULTS } from '../../common/sequence.service';
import { dateOnly } from '../../common/util/dates';
import { APPROVAL_RULES, CHART_OF_ACCOUNTS, DEFAULT_UNITS, EXPENSE_CATEGORIES } from './templates';
import { planFiscalYear } from './fiscal';

export type RegisterBusiness = z.output<typeof registerBusinessSchema>;

function slugify(name: string) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'business';
  return `${base}-${randomBytes(3).toString('hex')}`;
}

/**
 * Creates a complete, ready-to-trade business in one transaction:
 * business + settings, head-office branch and stock locations, role set,
 * owner account, tax rates, chart of accounts, money accounts (cash, till,
 * M-Pesa, bank), fiscal year and periods, numbering, expense categories,
 * units of measure, default price lists, walk-in customer and approval rules.
 */
@Injectable()
export class ProvisioningService {
  async provision(tx: Tx, input: RegisterBusiness, ownerPasswordHash: string, now = new Date()) {
    const { owner, business: b, tax, branch: br } = input;

    const business = await tx.business.create({
      data: {
        name: b.name, legalName: b.legalName, slug: slugify(b.name), businessType: b.businessType,
        registrationNumber: b.registrationNumber, kraPin: b.kraPin, vatRegistered: b.vatRegistered,
        address: b.address, city: b.city, phone: b.phone, email: b.email,
        currency: b.currency ?? 'KES', financialYearStartMonth: b.financialYearStartMonth ?? 1,
        settings: { create: { pricesIncludeTax: tax.pricesIncludeTax } },
      },
    });
    const businessId = business.id;

    const branch = await tx.branch.create({
      data: { businessId, code: br.code, name: br.name, address: br.address ?? b.address, city: b.city, phone: br.phone ?? b.phone, isHeadOffice: true },
    });
    await tx.location.createMany({
      data: [
        { businessId, branchId: branch.id, code: `${br.code}-SF`, name: `${br.name} Shop Floor`, type: 'SHOP_FLOOR', isDefault: true },
        { businessId, branchId: branch.id, code: `${br.code}-ST`, name: `${br.name} Store`, type: 'STORE' },
      ],
    });

    // Roles
    const roleIds: Record<string, string> = {};
    for (const t of ROLE_TEMPLATES) {
      const role = await tx.role.create({
        data: {
          businessId, key: t.key, name: t.name, description: t.description, isLocked: !!t.locked,
          permissions: { createMany: { data: t.permissions.map((permission) => ({ permission })) } },
        },
      });
      roleIds[t.key] = role.id;
    }

    const user = await tx.user.create({
      data: {
        businessId, email: owner.email, passwordHash: ownerPasswordHash, fullName: owner.fullName, phone: owner.phone,
        jobTitle: 'Owner', allBranches: true, passwordChangedAt: now,
        roles: { create: { roleId: roleIds.owner } },
        branches: { create: { branchId: branch.id } },
      },
    });

    // Tax categories. KRA standard VAT is configurable; validate rates before production use.
    const std = tax.standardVatRate ?? '16';
    await tx.taxRate.createMany({
      data: [
        { businessId, code: 'VAT', name: `VAT ${std}%`, kind: 'STANDARD', rate: std, isDefault: b.vatRegistered },
        { businessId, code: 'ZERO', name: 'Zero-rated (0%)', kind: 'ZERO_RATED', rate: '0' },
        { businessId, code: 'EXEMPT', name: 'VAT exempt', kind: 'EXEMPT', rate: '0' },
        { businessId, code: 'NONVAT', name: 'Not subject to VAT', kind: 'OTHER', rate: '0', isDefault: !b.vatRegistered },
      ],
    });

    // Chart of accounts
    await tx.account.createMany({ data: CHART_OF_ACCOUNTS.map((a) => ({ businessId, ...a })) });
    const accounts = await tx.account.findMany({ where: { businessId }, select: { id: true, code: true } });
    const acc = Object.fromEntries(accounts.map((a) => [a.code, a.id]));

    await tx.moneyAccount.createMany({
      data: [
        { businessId, branchId: branch.id, name: `${br.name} Till 1`, type: 'TILL', accountId: acc['1015'] },
        { businessId, branchId: branch.id, name: `${br.name} Cash Safe`, type: 'CASH', accountId: acc['1010'] },
        { businessId, branchId: branch.id, name: `${br.name} Petty Cash`, type: 'PETTY_CASH', accountId: acc['1020'] },
        { businessId, name: 'M-Pesa Till', type: 'MOBILE_MONEY', accountId: acc['1030'] },
        { businessId, name: 'Main Bank Account', type: 'BANK', accountId: acc['1040'] },
      ],
    });

    await tx.expenseCategory.createMany({
      data: EXPENSE_CATEGORIES.map(([name, code]) => ({ businessId, name, accountId: acc[code] })),
    });

    // Fiscal year & monthly periods
    const fy = planFiscalYear(now, business.timezone, business.financialYearStartMonth);
    await tx.fiscalYear.create({
      data: {
        businessId, name: fy.name, startDate: dateOnly(fy.start), endDate: dateOnly(fy.end),
        periods: { createMany: { data: fy.periods.map((p) => ({ businessId, name: p.name, startDate: dateOnly(p.start), endDate: dateOnly(p.end) })) } },
      },
    });

    await tx.documentSequence.createMany({
      data: Object.entries(SEQUENCE_DEFAULTS).map(([type, d]) => ({ businessId, type, prefix: d.prefix, padding: d.padding, nextNumber: 1 })),
    });

    await tx.unitOfMeasure.createMany({ data: DEFAULT_UNITS.map((u) => ({ businessId, ...u })) });

    await tx.priceList.createMany({
      data: [
        { businessId, name: 'Retail', type: 'RETAIL', isDefault: true },
        { businessId, name: 'Wholesale', type: 'WHOLESALE' },
        { businessId, name: 'Distributor', type: 'DISTRIBUTOR' },
      ],
    });

    await tx.customer.create({ data: { businessId, code: 'WALKIN', name: 'Walk-in Customer', type: 'WALK_IN' } });

    await tx.approvalRule.createMany({
      data: APPROVAL_RULES.map((r) => ({ businessId, type: r.type, enabled: r.enabled, thresholdAmount: r.thresholdAmount })),
    });

    return { business, branch, user };
  }
}
