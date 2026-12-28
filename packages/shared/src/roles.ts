import { ALL_PERMISSIONS, type Permission } from './permissions';

/**
 * Role templates copied into every new business during onboarding.
 * After onboarding, the business owns its roles and may edit them
 * (except the Business Owner role, which always holds every permission).
 */
export interface RoleTemplate {
  key: RoleKey;
  name: string;
  description: string;
  /** Owner role cannot be edited or deleted and always has all permissions. */
  locked?: boolean;
  /** Whether employees holding this role see every branch by default. */
  allBranches?: boolean;
  permissions: Permission[];
}

export type RoleKey =
  | 'owner'
  | 'branch_manager'
  | 'accountant'
  | 'cashier'
  | 'storekeeper'
  | 'procurement_officer'
  | 'salesperson';

export const ROLE_TEMPLATES: RoleTemplate[] = [
  {
    key: 'owner',
    name: 'Business Owner',
    description: 'Full access to every branch, module and setting.',
    locked: true,
    allBranches: true,
    permissions: [...ALL_PERMISSIONS],
  },
  {
    key: 'branch_manager',
    name: 'Branch Manager',
    description: 'Runs day-to-day operations of assigned branches.',
    permissions: [
      'dashboard.view', 'dashboard.financials',
      'branches.view', 'users.view', 'settings.view', 'approvals.view',
      'products.view', 'products.manage', 'products.costs.view',
      'inventory.view', 'inventory.adjust', 'inventory.adjust.approve', 'inventory.transfer', 'inventory.transfer.approve', 'inventory.count',
      'pos.access', 'sales.view', 'sales.view.all', 'sales.wholesale', 'sales.discount', 'sales.discount.override', 'sales.price.override',
      'sales.credit', 'sales.void', 'sales.returns', 'sales.refund.approve', 'sales.quotations', 'shifts.manage', 'shifts.supervise',
      'customers.view', 'customers.manage', 'customers.receipts',
      'suppliers.view', 'purchasing.requisitions', 'purchasing.orders', 'purchasing.orders.approve', 'purchasing.receive',
      'expenses.view', 'expenses.create',
      'reports.sales', 'reports.inventory', 'reports.purchasing', 'reports.management', 'reports.export',
    ],
  },
  {
    key: 'accountant',
    name: 'Accountant',
    description: 'Manages the books, payables, receivables, expenses and reconciliations.',
    allBranches: true,
    permissions: [
      'dashboard.view', 'dashboard.financials', 'branches.view', 'settings.view', 'approvals.view', 'audit.view',
      'products.view', 'products.costs.view', 'inventory.view',
      'sales.view', 'sales.view.all', 'sales.refund.approve', 'shifts.supervise',
      'customers.view', 'customers.credit', 'customers.receipts',
      'suppliers.view', 'suppliers.manage', 'purchasing.invoices', 'payables.pay', 'payables.pay.approve',
      'accounting.view', 'accounting.journals', 'accounting.journals.approve', 'accounting.accounts', 'accounting.periods', 'accounting.reconcile',
      'expenses.view', 'expenses.create', 'expenses.approve',
      'reports.sales', 'reports.inventory', 'reports.purchasing', 'reports.financial', 'reports.management', 'reports.export',
    ],
  },
  {
    key: 'cashier',
    name: 'Sales Clerk',
    description: 'Records the day’s sales after each shift and counts the cash.',
    permissions: [
      'pos.access', 'sales.view', 'sales.view.all', 'sales.discount', 'sales.returns', 'shifts.manage',
      'products.view', 'customers.view', 'customers.manage', 'customers.receipts',
    ],
  },
  {
    key: 'storekeeper',
    name: 'Storekeeper',
    description: 'Receives goods, transfers stock and runs stock counts.',
    permissions: [
      'branches.view', 'products.view', 'products.manage',
      'inventory.view', 'inventory.adjust', 'inventory.transfer', 'inventory.count',
      'suppliers.view', 'purchasing.requisitions', 'purchasing.receive', 'purchasing.returns',
      'reports.inventory',
    ],
  },
  {
    key: 'procurement_officer',
    name: 'Procurement Officer',
    description: 'Manages suppliers, requisitions, purchase orders and deliveries.',
    permissions: [
      'dashboard.view', 'branches.view', 'approvals.view',
      'products.view', 'products.costs.view', 'inventory.view',
      'suppliers.view', 'suppliers.manage', 'purchasing.requisitions', 'purchasing.orders', 'purchasing.receive',
      'purchasing.invoices', 'purchasing.returns', 'payables.pay',
      'reports.purchasing', 'reports.inventory', 'reports.export',
    ],
  },
  {
    key: 'salesperson',
    name: 'Salesperson',
    description: 'Sells to assigned customers, prepares quotations and tracks own performance.',
    permissions: [
      'pos.access', 'sales.view', 'sales.wholesale', 'sales.discount', 'sales.credit', 'sales.quotations', 'shifts.manage',
      'products.view', 'customers.view', 'customers.manage', 'customers.receipts',
    ],
  },
];
