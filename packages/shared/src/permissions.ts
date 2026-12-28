/**
 * Bunora permission catalogue.
 *
 * Permissions are the unit of authorisation. Roles are named bundles of
 * permissions, and individual employees can additionally be granted or denied
 * specific permissions (overrides). The API checks permissions, never role
 * names, so a business owner can reshape roles freely.
 */

export interface PermissionDefinition {
  key: string;
  label: string;
  description: string;
  /** Sensitive permissions are highlighted in the role editor. */
  sensitive?: boolean;
}

export interface PermissionGroup {
  key: string;
  label: string;
  permissions: PermissionDefinition[];
}

export const PERMISSION_GROUPS = [
  {
    key: 'dashboard',
    label: 'Dashboard',
    permissions: [
      { key: 'dashboard.view', label: 'View dashboard', description: 'Open the business dashboard for accessible branches.' },
      { key: 'dashboard.financials', label: 'View financial figures', description: 'See revenue, profit, margins and debt balances on the dashboard.', sensitive: true },
    ],
  },
  {
    key: 'organisation',
    label: 'Organisation',
    permissions: [
      { key: 'branches.view', label: 'View branches', description: 'See branches and stock locations.' },
      { key: 'branches.manage', label: 'Manage branches', description: 'Create and edit branches, warehouses and stock locations.', sensitive: true },
      { key: 'users.view', label: 'View employees', description: 'See the employee directory.' },
      { key: 'users.manage', label: 'Manage employees', description: 'Invite, edit, suspend employees and reset their passwords.', sensitive: true },
      { key: 'roles.manage', label: 'Manage roles & permissions', description: 'Create roles and change what each role or employee may do.', sensitive: true },
      { key: 'settings.view', label: 'View settings', description: 'See business, tax and numbering settings.' },
      { key: 'settings.manage', label: 'Manage settings', description: 'Change business, tax, inventory, sales and accounting settings.', sensitive: true },
      { key: 'audit.view', label: 'View audit trail', description: 'See the audit log and login history.', sensitive: true },
      { key: 'approvals.view', label: 'View approvals', description: 'See the approval queue for actions you are allowed to approve.' },
    ],
  },
  {
    key: 'catalogue',
    label: 'Products & pricing',
    permissions: [
      { key: 'products.view', label: 'View products', description: 'See the product catalogue.' },
      { key: 'products.manage', label: 'Manage products', description: 'Create, edit and archive products, categories, brands and units.' },
      { key: 'products.import', label: 'Import products', description: 'Bulk-import and bulk-update products from spreadsheets.' },
      { key: 'products.costs.view', label: 'View product costs', description: 'See purchase costs and margins.', sensitive: true },
      { key: 'pricing.manage', label: 'Manage prices', description: 'Change selling prices, price lists and quantity price tiers.', sensitive: true },
    ],
  },
  {
    key: 'inventory',
    label: 'Inventory',
    permissions: [
      { key: 'inventory.view', label: 'View stock', description: 'See stock levels, movements and valuation.' },
      { key: 'inventory.adjust', label: 'Request stock adjustments', description: 'Record damaged, expired, lost or corrected stock for approval.' },
      { key: 'inventory.adjust.approve', label: 'Approve stock adjustments', description: 'Approve or reject stock adjustments and write-offs.', sensitive: true },
      { key: 'inventory.transfer', label: 'Transfer stock', description: 'Create, dispatch and receive stock transfers.' },
      { key: 'inventory.transfer.approve', label: 'Approve transfers', description: 'Approve or reject stock transfers.' },
      { key: 'inventory.count', label: 'Stock counts', description: 'Start stock counts and record physical quantities.' },
    ],
  },
  {
    key: 'sales',
    label: 'Sales & POS',
    permissions: [
      { key: 'pos.access', label: 'Record sales', description: 'Enter sales, one receipt at a time or as a day summary.' },
      { key: 'sales.view', label: 'View own sales', description: 'See sales you processed.' },
      { key: 'sales.view.all', label: 'View all sales', description: 'See every sale in accessible branches.' },
      { key: 'sales.wholesale', label: 'Wholesale pricing', description: 'Sell at wholesale or distributor prices.' },
      { key: 'sales.discount', label: 'Give discounts', description: 'Apply discounts up to the configured limit.' },
      { key: 'sales.discount.override', label: 'Approve large discounts', description: 'Apply or approve discounts above the configured limit.', sensitive: true },
      { key: 'sales.price.override', label: 'Override prices', description: 'Change a selling price at the point of sale, with a reason.', sensitive: true },
      { key: 'sales.credit', label: 'Credit sales', description: 'Sell on credit to registered customers.' },
      { key: 'sales.void', label: 'Void sales', description: 'Void a sale through a controlled reversal.', sensitive: true },
      { key: 'sales.returns', label: 'Process returns', description: 'Record customer returns.' },
      { key: 'sales.refund.approve', label: 'Approve refunds', description: 'Approve customer refunds and credit notes.', sensitive: true },
      { key: 'sales.quotations', label: 'Quotations & orders', description: 'Create quotations, proforma invoices and sales orders.' },
      { key: 'shifts.manage', label: 'Count cash', description: 'Record the end-of-day cash count for a branch.' },
      { key: 'shifts.supervise', label: 'Review cash counts', description: 'See every branch’s cash counts and shortages.' },
    ],
  },
  {
    key: 'customers',
    label: 'Customers',
    permissions: [
      { key: 'customers.view', label: 'View customers', description: 'See customers and their statements.' },
      { key: 'customers.manage', label: 'Manage customers', description: 'Register and edit customers.' },
      { key: 'customers.credit', label: 'Manage credit', description: 'Set credit limits, payment terms and credit holds.', sensitive: true },
      { key: 'customers.receipts', label: 'Record customer payments', description: 'Receive payments against customer invoices.' },
    ],
  },
  {
    key: 'procurement',
    label: 'Suppliers & procurement',
    permissions: [
      { key: 'suppliers.view', label: 'View suppliers', description: 'See suppliers and their statements.' },
      { key: 'suppliers.manage', label: 'Manage suppliers', description: 'Register and edit suppliers.' },
      { key: 'purchasing.requisitions', label: 'Purchase requisitions', description: 'Request products for replenishment.' },
      { key: 'purchasing.orders', label: 'Purchase orders', description: 'Create purchase orders and record supplier quotations.' },
      { key: 'purchasing.orders.approve', label: 'Approve purchase orders', description: 'Approve or reject purchase orders.', sensitive: true },
      { key: 'purchasing.receive', label: 'Receive goods (GRN)', description: 'Record goods received notes and update stock.' },
      { key: 'purchasing.invoices', label: 'Supplier invoices', description: 'Record supplier invoices against received goods.' },
      { key: 'purchasing.returns', label: 'Supplier returns', description: 'Return goods to suppliers.' },
      { key: 'payables.pay', label: 'Record supplier payments', description: 'Record payments made to suppliers.' },
      { key: 'payables.pay.approve', label: 'Approve supplier payments', description: 'Approve supplier payments before they are posted.', sensitive: true },
    ],
  },
  {
    key: 'accounting',
    label: 'Accounting & finance',
    permissions: [
      { key: 'accounting.view', label: 'View accounting', description: 'See the chart of accounts, journals and ledgers.' },
      { key: 'accounting.journals', label: 'Manual journals', description: 'Create manual journal entries.', sensitive: true },
      { key: 'accounting.journals.approve', label: 'Approve journals', description: 'Approve and post manual journals; reverse posted journals.', sensitive: true },
      { key: 'accounting.accounts', label: 'Chart of accounts', description: 'Create and edit ledger accounts and cash/bank accounts.', sensitive: true },
      { key: 'accounting.periods', label: 'Accounting periods', description: 'Lock periods and perform year-end closing.', sensitive: true },
      { key: 'accounting.reconcile', label: 'Reconciliation', description: 'Perform cash, M-Pesa and bank reconciliations.' },
      { key: 'expenses.view', label: 'View expenses', description: 'See recorded expenses.' },
      { key: 'expenses.create', label: 'Record expenses', description: 'Record expenses and attach supporting documents.' },
      { key: 'expenses.approve', label: 'Approve expenses', description: 'Approve or reject expenses.', sensitive: true },
    ],
  },
  {
    key: 'reports',
    label: 'Reports',
    permissions: [
      { key: 'reports.sales', label: 'Sales reports', description: 'Run sales reports.' },
      { key: 'reports.inventory', label: 'Inventory reports', description: 'Run stock and valuation reports.' },
      { key: 'reports.purchasing', label: 'Purchasing reports', description: 'Run purchasing and supplier reports.' },
      { key: 'reports.financial', label: 'Financial statements', description: 'Run profit & loss, balance sheet, cash flow and ledgers.', sensitive: true },
      { key: 'reports.management', label: 'Management reports', description: 'Run profitability and performance reports.', sensitive: true },
      { key: 'reports.export', label: 'Export reports', description: 'Export reports to PDF and Excel.' },
    ],
  },
] as const satisfies readonly PermissionGroup[];

type Groups = typeof PERMISSION_GROUPS;
export type Permission = Groups[number]['permissions'][number]['key'];

export const ALL_PERMISSIONS: Permission[] = PERMISSION_GROUPS.flatMap((g) =>
  g.permissions.map((p) => p.key),
) as Permission[];

const PERMISSION_SET = new Set<string>(ALL_PERMISSIONS);

export function isPermission(value: string): value is Permission {
  return PERMISSION_SET.has(value);
}

export const PERMISSION_INDEX: Record<string, PermissionDefinition> = Object.fromEntries(
  PERMISSION_GROUPS.flatMap((g) => g.permissions.map((p) => [p.key, p as PermissionDefinition])),
);

/**
 * Resolves the effective permission set: union of role permissions,
 * plus explicit grants, minus explicit denials. A denial always wins.
 */
export function resolvePermissions(
  rolePermissions: Iterable<string>,
  overrides: Iterable<{ permission: string; effect: 'GRANT' | 'DENY' }> = [],
): Set<Permission> {
  const result = new Set<Permission>();
  for (const p of rolePermissions) if (isPermission(p)) result.add(p);
  const denied: string[] = [];
  for (const o of overrides) {
    if (!isPermission(o.permission)) continue;
    if (o.effect === 'GRANT') result.add(o.permission);
    else denied.push(o.permission);
  }
  for (const d of denied) result.delete(d as Permission);
  return result;
}
