<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui';
import type { InventoryPoint } from '~/components/InventoryBars.vue';

definePageMeta({ permissions: ['dashboard.view'] });
useHead({ title: 'Dashboard · Bunora' });

interface Agg { total: string; count: number }
interface Summary {
  range: { from: string; to: string; today: string };
  showFinancials: boolean;
  sales: { month: Agg; period: Agg };
  inventory: { stockValue: string | null; stockValueAtStart: string | null; products: number; productsAtMonthStart: number; lowStock: number; outOfStock: number; expiringSoon: number };
  inventoryStats: { month: string; stockIn: string; stockOut: string; stockInValue: string | null; stockOutValue: string | null; stockValue: string | null }[];
  topProducts: { id: string; name: string; sku: string; retailPrice: string; orders: number; quantity: string }[];
  stockLeaders: { id: string; name: string; sku: string; retailPrice: string; quantity: string; unit: string }[];
  approvals: { pending: number };
  activity: { id: string; action: string; entityType: string; summary: string | null; createdAt: string; userName: string }[];
  target: { monthly: string | null; achieved: string; count: number };
}

const session = useSessionStore();
const route = useRoute();
const toast = useToast();
const currency = computed(() => session.currency);
const today = todayYmd();

// The KPI cards compare with last month, so the dashboard always covers this month.
const query = computed(() => ({ from: `${today.slice(0, 8)}01`, to: today, ...(session.branchId ? { branchId: session.branchId } : {}) }));
const { data, status, error, refresh } = useAsyncData('dashboard', () => useApi()<Summary>('/dashboard', { query: query.value }), { watch: [query] });
const loading = computed(() => status.value === 'pending' && !data.value);

onMounted(() => {
  if (route.query.denied) toast.add({ title: 'Access restricted', description: 'You do not have permission to open that page.', color: 'warning', icon: 'i-lucide-lock' });
});

const money = (v: string | number | null | undefined, compact = false) => formatMoney(v == null ? v : String(v), currency.value, { compact });
const firstName = computed(() => session.me?.user.fullName.split(' ')[0] ?? '');

/** Percentage change, or null when there is no fair base to compare with. */
function change(now: number | string | null | undefined, before: number | string | null | undefined) {
  const a = Number(now ?? 0);
  const b = Number(before ?? 0);
  return b ? ((a - b) / Math.abs(b)) * 100 : null;
}

// ---- Inventory statistics ----
const span = ref<'12' | '6'>('12');
const spanItems = [{ label: 'Monthly · 12 months', value: '12' }, { label: 'Monthly · 6 months', value: '6' }];
const byValue = computed(() => !!data.value?.showFinancials);
const statPoints = computed<InventoryPoint[]>(() => (data.value?.inventoryStats ?? []).slice(-Number(span.value)).map((s) => ({
  label: formatDate(`${s.month}-01`, { month: 'short' }),
  title: formatDate(`${s.month}-01`, { month: 'long', year: 'numeric' }),
  // Without cost access the chart shows quantities, and the bar is the units received.
  value: byValue.value ? Number(s.stockValue) : Number(s.stockIn),
  stockIn: byValue.value ? Number(s.stockInValue) : Number(s.stockIn),
  stockOut: byValue.value ? Number(s.stockOutValue) : Number(s.stockOut),
})));
const hasMovement = computed(() => statPoints.value.some((p) => p.value || p.stockIn || p.stockOut));
const axisFormat = new Intl.NumberFormat('en-KE', { notation: 'compact', maximumFractionDigits: 1 });
/** Axis labels are short numbers (the legend says what they measure); tooltips show full amounts. */
const formatStat = (v: number, compact = false) => (compact ? axisFormat.format(v) : byValue.value ? money(v) : formatNumber(v, 2));
const showTable = ref(false);
const chartMenu = computed<DropdownMenuItem[]>(() => [
  { label: showTable.value ? 'Show as chart' : 'Show as table', icon: showTable.value ? 'i-lucide-chart-column' : 'i-lucide-table-2', onSelect: () => { showTable.value = !showTable.value; } },
  { label: 'Download CSV', icon: 'i-lucide-download', disabled: !data.value, onSelect: exportCsv },
  { label: 'Open stock movements', icon: 'i-lucide-arrow-left-right', to: '/inventory/movements' },
]);
function exportCsv() {
  downloadCsv(`bunora-inventory-statistics-${today}.csv`, [
    ['Month', byValue.value ? 'Closing stock value' : 'Units received', 'Stock in', 'Stock out'],
    ...statPoints.value.map((p) => [p.title, p.value, p.stockIn, p.stockOut]),
  ]);
}

// ---- Sales overview (this month against the monthly goal in Settings) ----
const goalPercent = computed(() => {
  const t = data.value?.target;
  if (!t?.monthly || !Number(t.monthly)) return null;
  return (Number(t.achieved) / Number(t.monthly)) * 100;
});
const salesMenu = computed<DropdownMenuItem[]>(() => [
  ...(session.can('settings.manage') ? [{ label: 'Change sales goal', icon: 'i-lucide-target', to: '/settings?tab=preferences' }] : []),
  { label: `Goal for ${formatDate(today, { month: 'long' })}: ${data.value?.target.monthly ? money(data.value.target.monthly) : 'not set'}`, icon: 'i-lucide-info', disabled: true },
]);

// ---- Recent activities ----
function activityStyle(action: string) {
  const [area, verb = ''] = action.split('.');
  if (area === 'inventory') {
    if (verb.includes('rejected')) return { icon: 'i-lucide-circle-x', tint: 'bg-rose-500/10 text-rose-500' };
    if (verb.includes('posted')) return { icon: 'i-lucide-circle-check', tint: 'bg-emerald-500/10 text-emerald-600' };
    if (verb.includes('opening')) return { icon: 'i-lucide-package-plus', tint: 'bg-violet-500/10 text-violet-500' };
    return { icon: 'i-lucide-clipboard-list', tint: 'bg-amber-500/10 text-amber-600' };
  }
  switch (area) {
    case 'product': case 'category': case 'brand': case 'unit': return { icon: 'i-lucide-package', tint: 'bg-sky-500/10 text-sky-500' };
    case 'user': case 'role': return { icon: 'i-lucide-user-round', tint: 'bg-indigo-500/10 text-indigo-500' };
    case 'branch': case 'location': return { icon: 'i-lucide-store', tint: 'bg-emerald-500/10 text-emerald-600' };
    default: return { icon: 'i-lucide-settings-2', tint: 'bg-slate-500/10 text-slate-500' };
  }
}
/** Short, plain titles for audit actions; anything unlisted falls back to "Entity verb". */
const ACTIVITY_TITLES: Record<string, string> = {
  'inventory.adjustment_requested': 'Stock adjustment requested', 'inventory.adjustment_posted': 'Stock adjustment posted',
  'inventory.adjustment_rejected': 'Stock adjustment rejected', 'inventory.opening_stock': 'Opening stock recorded',
  'business.registered': 'Business registered', 'business.logo_updated': 'Logo updated', 'business.updated': 'Business details updated',
  'settings.updated': 'Settings changed', 'settings.sequence_updated': 'Numbering changed',
  'user.created': 'Employee added', 'user.updated': 'Employee updated', 'user.password_reset': 'Password reset', 'user.permissions_changed': 'Permissions changed',
  'product.status_changed': 'Product status changed',
};
const activityTitle = (a: { action: string; entityType: string }) => {
  if (ACTIVITY_TITLES[a.action]) return ACTIVITY_TITLES[a.action]!;
  const entity = a.entityType.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return `${entity} ${a.action.split('.').pop()!.replace(/_/g, ' ')}`.replace(/^./, (c) => c.toUpperCase());
};
const timeOf = (iso: string) => {
  const tz = session.me?.business?.timezone ?? 'Africa/Nairobi';
  const sameDay = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(iso)) === today;
  return sameDay
    ? new Intl.DateTimeFormat('en-KE', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: tz }).format(new Date(iso)).toUpperCase()
    : formatDate(iso, { day: 'numeric', month: 'short' });
};
const activityMenu = computed<DropdownMenuItem[]>(() => [
  session.can('audit.view') ? { label: 'Open audit trail', icon: 'i-lucide-scroll-text', to: '/audit' } : { label: 'Showing your own activity', icon: 'i-lucide-info', disabled: true },
]);

// ---- Alerts & notifications (always tinted, as status rows) ----
const alerts = computed(() => {
  const inv = data.value?.inventory;
  const c = (v: number | undefined) => v ?? 0;
  const items = (count: number, one: string, many: string, none: string) => (count ? `${formatNumber(count)} ${count === 1 ? one : many}` : none);
  return [
    { key: 'out', title: 'Out of stock alert', text: items(c(inv?.outOfStock), 'product is out of stock', 'products are out of stock', 'Every product is in stock'), icon: 'i-lucide-package-x', row: 'bg-rose-500/[0.07] hover:bg-rose-500/[0.11]', badge: 'text-rose-500', to: '/products?stock=out' },
    { key: 'exp', title: 'Expiring soon', text: items(c(inv?.expiringSoon), 'product expires within 30 days', 'products expire within 30 days', 'Nothing expires in the next 30 days'), icon: 'i-lucide-timer', row: 'bg-emerald-500/[0.07] hover:bg-emerald-500/[0.11]', badge: 'text-emerald-600', to: '/inventory' },
    { key: 'low', title: 'Low stock alert', text: items(c(inv?.lowStock), 'product is running low', 'products are running low', 'No products below reorder level'), icon: 'i-lucide-triangle-alert', row: 'bg-amber-500/[0.09] hover:bg-amber-500/[0.13]', badge: 'text-amber-600', to: '/products?stock=low' },
    { key: 'appr', title: 'Pending approvals', text: items(c(data.value?.approvals.pending), 'request is waiting', 'requests are waiting', 'Nothing waiting for approval'), icon: 'i-lucide-loader', row: 'bg-sky-500/[0.07] hover:bg-sky-500/[0.11]', badge: 'text-sky-500', to: '/inventory/adjustments?status=PENDING_APPROVAL' },
  ];
});
const alertMenu = computed<DropdownMenuItem[]>(() => [
  { label: 'Refresh', icon: 'i-lucide-refresh-cw', onSelect: () => refresh() },
  { label: 'Stock levels', icon: 'i-lucide-boxes', to: '/inventory' },
  { label: 'Stock adjustments', icon: 'i-lucide-sliders-horizontal', to: '/inventory/adjustments' },
]);

// ---- Top products: best sellers this month, or the biggest stock holdings before any sales ----
const topList = computed(() => {
  const d = data.value;
  if (!d) return { mode: 'sales' as const, items: [] as { id: string; name: string; sku: string; price: string; detail: string }[] };
  if (d.topProducts.length) {
    return { mode: 'sales' as const, items: d.topProducts.slice(0, 3).map((p) => ({ id: p.id, name: p.name, sku: p.sku, price: p.retailPrice, detail: `${formatNumber(p.orders)} ${p.orders === 1 ? 'order' : 'orders'}` })) };
  }
  return { mode: 'stock' as const, items: d.stockLeaders.map((p) => ({ id: p.id, name: p.name, sku: p.sku, price: p.retailPrice, detail: `${formatNumber(p.quantity)} ${p.unit} in stock` })) };
});
const tints = ['bg-sky-500/10 text-sky-600', 'bg-violet-500/10 text-violet-600', 'bg-amber-500/10 text-amber-600', 'bg-emerald-500/10 text-emerald-600'];
const productMenu = computed<DropdownMenuItem[]>(() => [{ label: 'All products', icon: 'i-lucide-package', to: '/products' }, { label: 'Low stock', icon: 'i-lucide-triangle-alert', to: '/products?stock=low' }]);
</script>

<template>
  <AppPage>
    <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" title="Could not load the dashboard" :description="toApiError(error).message" :actions="[{ label: 'Try again', onClick: () => refresh() }]" />

    <template v-else>
      <!-- Row 1: welcome + three headline figures -->
      <section class="grid gap-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.15fr)_repeat(3,minmax(0,1fr))]" aria-label="Overview">
        <div class="flex flex-col justify-center gap-2 px-2 py-3 sm:col-span-2 xl:col-span-1">
          <h1 class="text-3xl font-semibold tracking-tight text-highlighted">Welcome back, {{ firstName }}!</h1>
          <p class="text-sm text-muted">Here's what's happening with your inventory today{{ session.currentBranch ? ` at ${session.currentBranch.name}` : '' }}.</p>
        </div>
        <KpiCard
          label="Total products" icon="i-lucide-package" accent="azure" :loading="loading"
          :value="formatNumber(data?.inventory.products ?? 0)"
          :change="change(data?.inventory.products, data?.inventory.productsAtMonthStart)"
          note="From last month"
        />
        <KpiCard
          v-if="data?.inventory.stockValue != null || loading"
          label="Total stock value" icon="i-lucide-layers" accent="violet" :loading="loading"
          :value="money(data?.inventory.stockValue)"
          :change="change(data?.inventory.stockValue, data?.inventory.stockValueAtStart)"
          note="From last month"
        />
        <KpiCard v-else label="Out of stock" icon="i-lucide-package-x" accent="violet" :value="formatNumber(data?.inventory.outOfStock ?? 0)" :higher-is-better="false" note="Active products with none on hand" />
        <KpiCard
          label="Low stock items" icon="i-lucide-triangle-alert" accent="cyan" :loading="loading"
          :value="formatNumber(data?.inventory.lowStock ?? 0)" :change="null" :higher-is-better="false"
          :note="data?.inventory.outOfStock ? `${formatNumber(data.inventory.outOfStock)} out of stock` : 'At or below reorder level'"
        />
      </section>

      <!-- Row 2: inventory statistics + sales overview -->
      <section class="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div class="bunora-card p-5 sm:p-6 min-w-0">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 class="text-lg font-semibold text-highlighted">Inventory statistics</h2>
              <p class="text-xs text-muted">{{ byValue ? `Values in ${currency}, at cost` : 'Quantities in stock units' }}</p>
            </div>
            <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
              <ul class="flex items-center gap-4 text-xs text-muted" aria-label="Legend">
                <li class="flex items-center gap-1.5"><span class="size-2.5 rounded-full bg-(--ui-chart-2)" />Stock in</li>
                <li class="flex items-center gap-1.5"><span class="size-2.5 rounded-full bg-(--ui-chart-3)" />Stock out</li>
                <li class="flex items-center gap-1.5"><span class="size-2.5 rounded-full bg-(--ui-chart-1)" />{{ byValue ? 'Stock value' : 'Units in' }}</li>
              </ul>
              <USelect v-model="span" :items="spanItems" value-key="value" size="sm" class="w-44 rounded-full" aria-label="Chart period" />
              <UDropdownMenu :items="chartMenu" :content="{ align: 'end' }">
                <UButton icon="i-lucide-ellipsis-vertical" color="neutral" variant="outline" size="sm" class="rounded-full" aria-label="Chart options" />
              </UDropdownMenu>
            </div>
          </div>
          <div class="mt-6">
            <USkeleton v-if="loading" class="h-[280px] rounded-xl" />
            <div v-else-if="!hasMovement" class="h-[280px] rounded-xl bg-elevated/50 grid place-items-center text-center px-6">
              <div>
                <UIcon name="i-lucide-chart-column" class="size-7 text-dimmed" />
                <p class="mt-2 text-sm font-medium text-highlighted">No stock movements yet</p>
                <p class="mt-1 text-sm text-muted">Opening stock, purchases, sales and adjustments appear here month by month.</p>
              </div>
            </div>
            <div v-else-if="showTable" class="max-h-[280px] overflow-auto">
              <table class="w-full text-sm">
                <caption class="sr-only">Inventory statistics by month</caption>
                <thead><tr class="text-left text-muted border-b border-default"><th class="py-2 font-medium">Month</th><th class="py-2 font-medium text-right">Stock in</th><th class="py-2 font-medium text-right">Stock out</th><th class="py-2 font-medium text-right">{{ byValue ? 'Closing value' : 'Units in' }}</th></tr></thead>
                <tbody class="divide-y divide-default">
                  <tr v-for="p in statPoints" :key="p.title"><td class="py-2">{{ p.title }}</td><td class="py-2 text-right tabular">{{ formatStat(p.stockIn) }}</td><td class="py-2 text-right tabular">{{ formatStat(p.stockOut) }}</td><td class="py-2 text-right tabular text-highlighted">{{ formatStat(p.value) }}</td></tr>
                </tbody>
              </table>
            </div>
            <InventoryBars v-else :points="statPoints" :format="formatStat" :value-label="byValue ? 'Stock value' : 'Units in'" />
          </div>
        </div>

        <div class="bunora-card p-5 sm:p-6 flex flex-col min-w-0">
          <div class="flex items-center justify-between gap-3">
            <h2 class="text-lg font-semibold text-highlighted">Sales overview</h2>
            <UDropdownMenu :items="salesMenu" :content="{ align: 'end' }">
              <UButton icon="i-lucide-ellipsis-vertical" color="neutral" variant="outline" size="sm" class="rounded-full" aria-label="Sales overview options" />
            </UDropdownMenu>
          </div>
          <div class="flex-1 grid place-items-center py-6">
            <USkeleton v-if="loading" class="h-40 w-64 rounded-xl" />
            <GoalGauge v-else :percent="goalPercent" :label="data?.target.monthly ? 'Sales goal' : 'No sales goal set'" />
          </div>
          <p v-if="!loading && !data?.target.monthly && session.can('settings.manage')" class="-mt-3 mb-4 text-center text-sm text-muted">
            <NuxtLink to="/settings?tab=preferences" class="text-primary font-medium hover:underline">Set a monthly goal</NuxtLink> to track progress.
          </p>
          <dl class="grid grid-cols-2 gap-3">
            <div><dt class="text-sm text-muted">Number of sales</dt><dd class="mt-1 text-xl font-semibold tabular text-highlighted">{{ formatNumber(data?.target.count ?? 0) }}</dd></div>
            <div class="text-right"><dt class="text-sm text-muted">Total sales</dt><dd class="mt-1 text-xl font-semibold tabular text-highlighted">{{ money(data?.target.achieved ?? 0) }}</dd></div>
          </dl>
        </div>
      </section>

      <!-- Row 3: activities, alerts, products -->
      <section class="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <div class="bunora-card p-5 sm:p-6 min-w-0">
          <div class="flex items-center justify-between gap-3 mb-4">
            <h2 class="text-lg font-semibold text-highlighted">Recent activities</h2>
            <UDropdownMenu :items="activityMenu" :content="{ align: 'end' }">
              <UButton icon="i-lucide-ellipsis-vertical" color="neutral" variant="outline" size="sm" class="rounded-full" aria-label="Activity options" />
            </UDropdownMenu>
          </div>
          <div v-if="loading" class="space-y-2"><USkeleton v-for="i in 4" :key="i" class="h-16 rounded-xl" /></div>
          <p v-else-if="!data?.activity.length" class="rounded-xl bg-elevated/50 px-4 py-10 text-center text-sm text-muted">No activity recorded yet.</p>
          <ul v-else class="space-y-2">
            <li v-for="a in data.activity.slice(0, 4)" :key="a.id" class="flex items-center gap-3 rounded-xl bg-elevated/50 px-3 py-3">
              <span class="size-10 shrink-0 rounded-full grid place-items-center" :class="activityStyle(a.action).tint"><UIcon :name="activityStyle(a.action).icon" class="size-5" /></span>
              <span class="flex-1 min-w-0">
                <span class="block text-sm font-medium text-highlighted truncate">{{ activityTitle(a) }}</span>
                <span class="block text-xs text-muted truncate" :title="a.summary ?? undefined">{{ a.summary ?? a.action }}</span>
              </span>
              <span class="text-xs text-muted shrink-0 tabular self-start pt-0.5" :title="`${formatDateTime(a.createdAt)} · ${a.userName}`">{{ timeOf(a.createdAt) }}</span>
            </li>
          </ul>
        </div>

        <div class="bunora-card p-5 sm:p-6 min-w-0">
          <div class="flex items-center justify-between gap-3 mb-4">
            <h2 class="text-lg font-semibold text-highlighted">Alerts &amp; notifications</h2>
            <UDropdownMenu :items="alertMenu" :content="{ align: 'end' }">
              <UButton icon="i-lucide-ellipsis-vertical" color="neutral" variant="outline" size="sm" class="rounded-full" aria-label="Alert options" />
            </UDropdownMenu>
          </div>
          <ul class="space-y-2">
            <li v-for="a in alerts" :key="a.key">
              <NuxtLink :to="a.to" class="flex items-center gap-3 rounded-xl px-3 py-3 transition-colors" :class="a.row">
                <span class="size-10 shrink-0 rounded-full bg-default grid place-items-center shadow-xs" :class="a.badge"><UIcon :name="a.icon" class="size-5" /></span>
                <span class="flex-1 min-w-0">
                  <span class="block text-sm font-medium text-highlighted">{{ a.title }}</span>
                  <span class="block text-xs text-muted truncate">{{ loading ? '…' : a.text }}</span>
                </span>
                <UIcon name="i-lucide-chevron-right" class="size-4 text-muted shrink-0" />
              </NuxtLink>
            </li>
          </ul>
        </div>

        <div class="bunora-card p-5 sm:p-6 min-w-0 lg:col-span-2 xl:col-span-1">
          <div class="flex items-center justify-between gap-3 mb-4">
            <div class="min-w-0">
              <h2 class="text-lg font-semibold text-highlighted">Top product recommendation</h2>
              <p v-if="!loading && topList.mode === 'stock' && topList.items.length" class="text-xs text-muted truncate">Largest stock holdings · no sales yet</p>
            </div>
            <UDropdownMenu :items="productMenu" :content="{ align: 'end' }">
              <UButton icon="i-lucide-ellipsis-vertical" color="neutral" variant="outline" size="sm" class="rounded-full" aria-label="Product options" />
            </UDropdownMenu>
          </div>
          <div v-if="loading" class="space-y-2"><USkeleton v-for="i in 3" :key="i" class="h-20 rounded-xl" /></div>
          <p v-else-if="!topList.items.length" class="rounded-xl bg-elevated/50 px-4 py-10 text-center text-sm text-muted">Add products and stock to see recommendations here.</p>
          <ul v-else class="space-y-2">
            <li v-for="(p, i) in topList.items" :key="p.id">
              <NuxtLink :to="`/products/${p.id}`" class="flex items-center gap-3 rounded-xl bg-elevated/50 p-3 hover:bg-elevated transition-colors">
                <span class="size-14 shrink-0 rounded-lg grid place-items-center text-base font-semibold" :class="tints[i % tints.length]">{{ initials(p.name) }}</span>
                <span class="flex-1 min-w-0">
                  <span class="block text-sm font-medium text-highlighted truncate">{{ p.name }}</span>
                  <span class="block text-xs text-muted">ID: {{ p.sku }}</span>
                </span>
                <span class="text-right shrink-0">
                  <span class="block text-base font-semibold tabular text-highlighted">{{ money(p.price) }}</span>
                  <span class="block text-xs text-muted">{{ p.detail }}</span>
                </span>
              </NuxtLink>
            </li>
          </ul>
        </div>
      </section>
    </template>
  </AppPage>
</template>
