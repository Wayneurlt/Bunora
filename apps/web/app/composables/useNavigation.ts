import type { Permission } from '@bunora/shared';

export interface NavPage {
  label: string;
  to: string;
  icon: string;
  /** Visible when the user has ANY of these. */
  permissions?: Permission[];
  description?: string;
}

export interface NavModule {
  key: string;
  label: string;
  icon: string;
  pages: NavPage[];
}

/**
 * Single source of truth for navigation. Modules form the icon rail on the
 * left; a module's pages are the tabs in the top bar.
 */
export const NAV_MODULES: NavModule[] = [
  {
    key: 'dashboard', label: 'Dashboard', icon: 'i-lucide-layout-grid',
    pages: [{ label: 'Dashboard overview', to: '/', icon: 'i-lucide-layout-grid', permissions: ['dashboard.view'], description: 'Sales, stock and activity at a glance' }],
  },
  {
    key: 'sales', label: 'Sales', icon: 'i-lucide-shopping-cart',
    pages: [
      { label: 'Record sales', to: '/pos', icon: 'i-lucide-scan-barcode', permissions: ['pos.access'], description: 'Enter the day’s sales, one receipt or a day summary' },
      { label: 'Sales', to: '/sales', icon: 'i-lucide-receipt-text', permissions: ['sales.view', 'sales.view.all'], description: 'Receipts, balances on account and voids' },
      { label: 'Cash count', to: '/cash-count', icon: 'i-lucide-hand-coins', permissions: ['shifts.manage', 'shifts.supervise'], description: 'Count each day’s cash against recorded sales' },
    ],
  },
  {
    key: 'expenses', label: 'Expenses', icon: 'i-lucide-wallet-cards',
    pages: [{ label: 'Expenses', to: '/expenses', icon: 'i-lucide-wallet-cards', permissions: ['expenses.view', 'expenses.create'], description: 'Rent, electricity, water, salaries and other running costs' }],
  },
  {
    key: 'reports', label: 'Reports', icon: 'i-lucide-chart-column',
    pages: [{ label: 'Reports', to: '/reports', icon: 'i-lucide-chart-column', permissions: ['reports.sales', 'reports.inventory', 'reports.financial'], description: 'Sales, products, profit, income statement, payments and stock' }],
  },
  {
    key: 'products', label: 'Products', icon: 'i-lucide-package',
    pages: [
      { label: 'Products', to: '/products', icon: 'i-lucide-package', permissions: ['products.view', 'inventory.view'], description: 'Catalogue, prices and packaging units' },
      { label: 'Categories & units', to: '/catalogue', icon: 'i-lucide-tags', permissions: ['products.view'], description: 'Categories, brands and units of measure' },
    ],
  },
  {
    key: 'inventory', label: 'Stock', icon: 'i-lucide-warehouse',
    pages: [
      { label: 'Stock levels', to: '/inventory', icon: 'i-lucide-boxes', permissions: ['inventory.view'], description: 'What is on hand at every location' },
      { label: 'Receive stock', to: '/inventory/receipts', icon: 'i-lucide-truck', permissions: ['purchasing.receive', 'suppliers.view'], description: 'Deliveries from suppliers: add stock and record what you owe or paid' },
      { label: 'Movements', to: '/inventory/movements', icon: 'i-lucide-arrow-left-right', permissions: ['inventory.view'], description: 'The stock ledger: every change, in order' },
      { label: 'Adjustments', to: '/inventory/adjustments', icon: 'i-lucide-clipboard-pen', permissions: ['inventory.adjust', 'inventory.adjust.approve', 'inventory.view'], description: 'Damage, expiry, loss and corrections' },
    ],
  },
  {
    key: 'organisation', label: 'Organisation', icon: 'i-lucide-store',
    pages: [
      { label: 'Branches', to: '/branches', icon: 'i-lucide-store', permissions: ['branches.view'], description: 'Branches, warehouses and stock locations' },
      { label: 'Employees', to: '/employees', icon: 'i-lucide-users', permissions: ['users.view'], description: 'Staff accounts, roles and branch access' },
      { label: 'Roles & permissions', to: '/roles', icon: 'i-lucide-shield-check', permissions: ['roles.manage'], description: 'What each role is allowed to do' },
    ],
  },
  {
    key: 'admin', label: 'Administration', icon: 'i-lucide-settings-2',
    pages: [
      { label: 'Settings', to: '/settings', icon: 'i-lucide-settings-2', permissions: ['settings.view'], description: 'Business profile, tax, numbering and preferences' },
      { label: 'Audit trail', to: '/audit', icon: 'i-lucide-scroll-text', permissions: ['audit.view'], description: 'Who changed what, and sign-in history' },
    ],
  },
];

const PLATFORM_MODULE: NavModule = {
  key: 'platform', label: 'Platform', icon: 'i-lucide-building-2',
  pages: [
    { label: 'Overview', to: '/platform', icon: 'i-lucide-layout-dashboard', description: 'Growth and usage across Bunora' },
    { label: 'Businesses', to: '/platform/businesses', icon: 'i-lucide-building-2', description: 'Business accounts on Bunora' },
    { label: 'Plans & payments', to: '/platform/billing', icon: 'i-lucide-receipt', description: 'Plans, trials and payments recorded by hand' },
    { label: 'Team & security', to: '/platform/team', icon: 'i-lucide-shield-check', description: 'Platform administrators, failed sign-ins and locked accounts' },
    { label: 'Audit log', to: '/platform/audit', icon: 'i-lucide-scroll-text', description: 'Everything platform administrators did' },
  ],
};
const ACCOUNT_MODULE: NavModule = {
  key: 'account', label: 'My account', icon: 'i-lucide-circle-user',
  pages: [{ label: 'My account', to: '/account', icon: 'i-lucide-circle-user' }, { label: 'Change password', to: '/change-password', icon: 'i-lucide-key-round' }],
};

function matches(path: string, to: string) {
  return to === '/' ? path === '/' : path === to || path.startsWith(`${to}/`);
}

export function useNavigation() {
  const session = useSessionStore();
  const route = useRoute();

  const modules = computed<NavModule[]>(() => {
    if (session.me?.user.isPlatformAdmin) return [PLATFORM_MODULE];
    return NAV_MODULES.map((m) => ({ ...m, pages: m.pages.filter((p) => !p.permissions || session.canAny(...p.permissions)) })).filter((m) => m.pages.length);
  });

  /** The module and page for the current route (longest matching path wins). */
  const active = computed(() => {
    let best: { module: NavModule; page: NavPage; len: number } | null = null;
    for (const m of [...modules.value, ACCOUNT_MODULE]) {
      for (const p of m.pages) {
        if (matches(route.path, p.to) && (!best || p.to.length > best.len)) best = { module: m, page: p, len: p.to.length };
      }
    }
    return best;
  });

  const searchGroups = computed(() => [
    {
      id: 'pages',
      label: 'Go to',
      items: modules.value.flatMap((m) => m.pages.map((p) => ({ label: p.label, suffix: p.description, icon: p.icon, to: p.to }))),
    },
    {
      id: 'account',
      label: 'Account',
      items: [
        { label: 'My account', icon: 'i-lucide-circle-user', to: '/account' },
        { label: 'Sign out', icon: 'i-lucide-log-out', onSelect: () => session.logout() },
      ],
    },
  ]);

  return { modules, active, searchGroups, firstPage: (m: NavModule) => m.pages[0]!.to };
}
