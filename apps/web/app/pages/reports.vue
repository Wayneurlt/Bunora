<script setup lang="ts">
import { PAYMENT_METHOD_LABELS } from '@bunora/shared';
import { METHOD_ICONS } from '~/types/sales';

definePageMeta({ permissions: ['reports.sales', 'reports.inventory', 'reports.financial'] });
useHead({ title: 'Reports · Bunora' });

interface SummaryRow { period: string; sales: number; gross: string; discounts: string; net: string; tax: string; total: string; onAccount: string; cost?: string; profit?: string; margin?: number | null }
interface Summary { from: string; to: string; group: string; showProfit: boolean; items: SummaryRow[]; totals: Omit<SummaryRow, 'period'> & { average: string } }
interface ProductRow { id: string; name: string; sku: string; category: string | null; unit: string; quantity: string; sales: number; revenue: string; net: string; share: number; cost?: string; profit?: string; margin?: number | null }
interface ByProduct { showProfit: boolean; items: ProductRow[]; totals: { revenue: string; products: number }; unsold: { id: string; name: string; sku: string; category: string | null }[] }
interface Payments { methods: { method: string; amount: string; count: number; accounts: { name: string; amount: string; count: number }[] }[]; totals: { received: string; onAccount: string; onAccountSales: number } }
interface StockRow { id: string; name: string; sku: string; category: string | null; unit: string; quantity: string; reorderLevel: string; status: 'ok' | 'low' | 'out'; retailValue: string; value?: string }
interface IsAccount { id: string; code: string; name: string; amount: string; previous: string }
interface IsTotals { revenue: string; grossProfit: string; operatingProfit: string; netProfit: string; expenses: string; grossMargin: number | null; netMargin: number | null }
interface IncomeStatement { from: string; to: string; previous: { from: string; to: string }; sections: { key: string; label: string; total: string; previous: string; accounts: IsAccount[] }[]; totals: IsTotals; previousTotals: IsTotals }
interface Stock { showValue: boolean; items: StockRow[]; totals: { products: number; low: number; out: number; retailValue: string; value?: string } }

const session = useSessionStore();
const route = useRoute();
const router = useRouter();
const api = useApi();

const tabs = computed(() => [
  ...(session.can('reports.sales') ? [{ label: 'Sales', value: 'sales', icon: 'i-lucide-chart-column' }, { label: 'Products', value: 'products', icon: 'i-lucide-package' }] : []),
  ...(session.can('reports.management') ? [{ label: 'Profit', value: 'profit', icon: 'i-lucide-trending-up' }] : []),
  ...(session.can('reports.financial') ? [{ label: 'Income statement', value: 'income', icon: 'i-lucide-file-spreadsheet' }] : []),
  ...(session.can('reports.sales') ? [{ label: 'Payments', value: 'payments', icon: 'i-lucide-wallet' }] : []),
  ...(session.can('reports.inventory') ? [{ label: 'Stock', value: 'stock', icon: 'i-lucide-boxes' }] : []),
]);
const tab = ref(typeof route.query.tab === 'string' ? route.query.tab : '');
watch(tabs, (t) => { if (!t.some((x) => x.value === tab.value)) tab.value = t[0]?.value ?? ''; }, { immediate: true });

// ------------------------------------------------------------------
// Period
// ------------------------------------------------------------------
const today = todayYmd();
const startOfWeek = shiftYmd(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7));
const monthStart = `${today.slice(0, 8)}01`;
const lastMonthEnd = shiftYmd(monthStart, -1);
const presets = [
  { label: 'Today', value: 'today', from: today, to: today },
  { label: 'Yesterday', value: 'yesterday', from: shiftYmd(today, -1), to: shiftYmd(today, -1) },
  { label: 'This week', value: 'week', from: startOfWeek, to: today },
  { label: 'Last 7 days', value: '7d', from: shiftYmd(today, -6), to: today },
  { label: 'This month', value: 'month', from: monthStart, to: today },
  { label: 'Last month', value: 'lastmonth', from: `${lastMonthEnd.slice(0, 8)}01`, to: lastMonthEnd },
  { label: 'Last 30 days', value: '30d', from: shiftYmd(today, -29), to: today },
  { label: 'This year', value: 'year', from: `${today.slice(0, 4)}-01-01`, to: today },
  { label: 'Custom dates', value: 'custom', from: '', to: '' },
];
const preset = ref(typeof route.query.period === 'string' ? route.query.period : 'month');
const from = ref(typeof route.query.from === 'string' ? route.query.from : monthStart);
const to = ref(typeof route.query.to === 'string' ? route.query.to : today);
watch(preset, (p) => {
  const found = presets.find((x) => x.value === p);
  if (found && p !== 'custom') { from.value = found.from; to.value = found.to; }
}, { immediate: true });
const days = computed(() => Math.round((Date.parse(to.value) - Date.parse(from.value)) / 86_400_000) + 1);
const group = ref<'auto' | 'day' | 'week' | 'month'>('auto');
const effectiveGroup = computed(() => (group.value !== 'auto' ? group.value : days.value <= 45 ? 'day' : days.value <= 190 ? 'week' : 'month'));
const groupItems = [{ label: 'Automatic', value: 'auto' }, { label: 'By day', value: 'day' }, { label: 'By week', value: 'week' }, { label: 'By month', value: 'month' }];
const validRange = computed(() => !!from.value && !!to.value && from.value <= to.value);
watch([tab, preset, from, to], () => {
  router.replace({ query: { tab: tab.value, period: preset.value, ...(preset.value === 'custom' ? { from: from.value, to: to.value } : {}) } });
});

const branchLabel = computed(() => session.currentBranch?.name ?? 'All branches');
const periodLabel = computed(() => (from.value === to.value ? formatDate(from.value) : `${formatDate(from.value)} – ${formatDate(to.value)}`));
const rangeQuery = computed(() => ({ from: from.value, to: to.value, branchId: session.branchId ?? undefined }));

// ------------------------------------------------------------------
// Data (each tab loads only when shown)
// ------------------------------------------------------------------
const needsSummary = computed(() => validRange.value && (tab.value === 'sales' || tab.value === 'profit'));
const needsProducts = computed(() => validRange.value && (tab.value === 'products' || tab.value === 'profit'));
const summaryKey = computed(() => `rep-sum-${JSON.stringify(rangeQuery.value)}-${effectiveGroup.value}`);
const { data: summary, status: summaryStatus, error: summaryError } = useAsyncData(
  () => summaryKey.value,
  () => (needsSummary.value ? api<Summary>('/reports/sales-summary', { query: { ...rangeQuery.value, group: effectiveGroup.value } }) : Promise.resolve(null)),
  { watch: [summaryKey, needsSummary] },
);
const productsKey = computed(() => `rep-prod-${JSON.stringify(rangeQuery.value)}`);
const { data: byProduct, status: productsStatus, error: productsError } = useAsyncData(
  () => productsKey.value,
  () => (needsProducts.value ? api<ByProduct>('/reports/sales-by-product', { query: rangeQuery.value }) : Promise.resolve(null)),
  { watch: [productsKey, needsProducts] },
);
const paymentsKey = computed(() => `rep-pay-${JSON.stringify(rangeQuery.value)}`);
const { data: payments, status: paymentsStatus, error: paymentsError } = useAsyncData(
  () => paymentsKey.value,
  () => (validRange.value && tab.value === 'payments' ? api<Payments>('/reports/payments', { query: rangeQuery.value }) : Promise.resolve(null)),
  { watch: [paymentsKey, tab] },
);
const incomeKey = computed(() => `rep-is-${JSON.stringify(rangeQuery.value)}`);
const { data: income, status: incomeStatus, error: incomeError } = useAsyncData(
  () => incomeKey.value,
  () => (validRange.value && tab.value === 'income' ? api<IncomeStatement>('/reports/income-statement', { query: rangeQuery.value }) : Promise.resolve(null)),
  { watch: [incomeKey, tab] },
);
const incomeSection = (key: string) => income.value?.sections.find((s) => s.key === key);
/** Subtotal rows shown after a section: [label, key in totals]. */
const incomeSubtotals: Record<string, [string, keyof IsTotals][]> = {
  costOfSales: [['Gross profit', 'grossProfit']],
  operatingExpenses: [['Operating profit', 'operatingProfit']],
};
const visibleSections = computed(() => (income.value?.sections ?? []).filter((s) => s.accounts.length || s.key === 'revenue' || s.key === 'costOfSales' || s.key === 'operatingExpenses'));
const previousLabel = computed(() => (income.value ? (income.value.previous.from === income.value.previous.to ? formatDate(income.value.previous.from, { day: 'numeric', month: 'short' }) : `${formatDate(income.value.previous.from, { day: 'numeric', month: 'short' })} – ${formatDate(income.value.previous.to, { day: 'numeric', month: 'short', year: 'numeric' })}`) : 'Previous period'));
/** Change against the previous period, e.g. "+12.5%"; a dash when there is nothing to compare with. */
function change(cur: string, prev: string) {
  const c = Number(cur), p = Number(prev);
  if (!p) return '—';
  const v = ((c - p) / Math.abs(p)) * 100;
  return `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;
}
const stockStatus = ref<'all' | 'low' | 'out'>('all');
const { data: stock, status: stockLoad, error: stockError } = useAsyncData(
  () => `rep-stock-${session.branchId}`,
  () => (tab.value === 'stock' ? api<Stock>('/reports/stock', { query: { branchId: session.branchId ?? undefined } }) : Promise.resolve(null)),
  { watch: [tab, () => session.branchId] },
);
const stockRows = computed(() => (stock.value?.items ?? []).filter((r) => stockStatus.value === 'all' || (stockStatus.value === 'low' ? r.status === 'low' : r.status === 'out')));
const loadError = computed(() => summaryError.value ?? productsError.value ?? paymentsError.value ?? incomeError.value ?? stockError.value);

function periodLabelFor(p: string, short = false) {
  if (effectiveGroup.value === 'month') return formatDate(p, short ? { month: 'short' } : { month: 'long', year: 'numeric' });
  if (effectiveGroup.value === 'week') return `${short ? '' : 'Week of '}${formatDate(p, { day: 'numeric', month: 'short' })}`;
  return formatDate(p, short ? { day: 'numeric', month: 'short' } : { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}
const chartPoints = computed(() => (summary.value?.items ?? []).map((r) => ({ label: periodLabelFor(r.period, true), title: periodLabelFor(r.period), value: Number(r.total), count: r.sales })));
const chartFormat = (v: number, compact?: boolean) => (compact ? new Intl.NumberFormat('en-KE', { notation: 'compact', maximumFractionDigits: 1 }).format(v) : formatMoney(v));
const profitProducts = computed(() => [...(byProduct.value?.items ?? [])].sort((a, b) => Number(b.profit ?? 0) - Number(a.profit ?? 0)));
const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v.toFixed(1)}%`);
const loading = (s: string, d: unknown) => s === 'pending' && !d;

// ------------------------------------------------------------------
// Export
// ------------------------------------------------------------------
function exportCsv() {
  const name = `${tab.value}-${tab.value === 'stock' ? today : `${from.value}-to-${to.value}`}.csv`;
  let rows: (string | number | null | undefined)[][] = [];
  if (tab.value === 'sales' && summary.value) {
    rows = [['Period', 'Sales', 'Gross', 'Discounts', 'Net of VAT', 'VAT', 'Total', 'On account'], ...summary.value.items.map((r) => [periodLabelFor(r.period), r.sales, r.gross, r.discounts, r.net, r.tax, r.total, r.onAccount])];
  } else if (tab.value === 'products' && byProduct.value) {
    rows = [['Product', 'SKU', 'Category', 'Quantity', 'Unit', 'Sales', 'Revenue', 'Share %'], ...byProduct.value.items.map((r) => [r.name, r.sku, r.category, r.quantity, r.unit, r.sales, r.revenue, r.share])];
  } else if (tab.value === 'profit' && summary.value) {
    rows = [['Period', 'Net sales', 'Cost of goods', 'Gross profit', 'Margin %'], ...summary.value.items.map((r) => [periodLabelFor(r.period), r.net, r.cost, r.profit, r.margin ?? ''])];
  } else if (tab.value === 'payments' && payments.value) {
    rows = [['Method', 'Account', 'Payments', 'Amount'], ...payments.value.methods.flatMap((m) => m.accounts.map((a) => [PAYMENT_METHOD_LABELS[m.method] ?? m.method, a.name, a.count, a.amount]))];
  } else if (tab.value === 'income' && income.value) {
    const t = income.value.totals, pt = income.value.previousTotals;
    rows = [['Income statement', `${from.value} to ${to.value}`, `${income.value.previous.from} to ${income.value.previous.to}`]];
    for (const sec of visibleSections.value) {
      rows.push([sec.label]);
      for (const a of sec.accounts) rows.push([`  ${a.code} ${a.name}`, a.amount, a.previous]);
      rows.push([`Total ${sec.label.toLowerCase()}`, sec.total, sec.previous]);
      for (const [label, key] of incomeSubtotals[sec.key] ?? []) rows.push([label, t[key] as string, pt[key] as string]);
    }
    rows.push(['Net profit', t.netProfit, pt.netProfit]);
  } else if (tab.value === 'stock' && stock.value) {
    rows = [['Product', 'SKU', 'Category', 'On hand', 'Unit', 'Reorder level', 'Status', 'Value at retail', ...(stock.value.showValue ? ['Value at cost'] : [])], ...stockRows.value.map((r) => [r.name, r.sku, r.category, r.quantity, r.unit, r.reorderLevel, r.status, r.retailValue, ...(stock.value!.showValue ? [r.value] : [])])];
  }
  if (rows.length) downloadCsv(name, rows);
}
const canExport = computed(() => session.can('reports.export'));
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="Reports" :description="`${branchLabel}${tab === 'stock' ? ' · stock on hand now' : ` · ${periodLabel}`}. ${tab === 'income' ? 'Figures come from the posted books.' : 'Figures come from recorded sales and stock, by the day each sale happened.'}`">
        <template #right>
          <UButton v-if="canExport" color="neutral" variant="outline" class="bg-default" icon="i-lucide-download" label="Export CSV" @click="exportCsv" />
        </template>
      </PageHeader>
      <PageToolbar>
        <template #left>
          <UTabs v-model="tab" :items="tabs" variant="pill" :content="false" :ui="{ list: 'bg-default p-1.5 w-auto', trigger: 'px-4 flex-none' }" />
        </template>
        <template v-if="tab !== 'stock'" #right>
          <USelect v-model="preset" :items="presets.map((p) => ({ label: p.label, value: p.value }))" value-key="value" icon="i-lucide-calendar" class="w-44" aria-label="Period" />
          <template v-if="preset === 'custom'">
            <UInput v-model="from" type="date" :max="to" class="w-40" aria-label="From" />
            <UInput v-model="to" type="date" :min="from" :max="today" class="w-40" aria-label="To" />
          </template>
          <USelect v-if="tab === 'sales' || tab === 'profit'" v-model="group" :items="groupItems" value-key="value" class="w-36" aria-label="Group by" />
        </template>
        <template v-else #right>
          <USelect v-model="stockStatus" :items="[{ label: 'All products', value: 'all' }, { label: 'Low stock', value: 'low' }, { label: 'Out of stock', value: 'out' }]" value-key="value" class="w-40" aria-label="Stock status" />
        </template>
      </PageToolbar>
    </template>

    <template #body>
      <UAlert v-if="!validRange && tab !== 'stock'" color="warning" variant="subtle" icon="i-lucide-calendar-x" title="Choose a valid period" description="The start date must be on or before the end date." />
      <UAlert v-else-if="loadError" color="error" variant="subtle" icon="i-lucide-circle-alert" title="The report could not be loaded" :description="toApiError(loadError).message" />

      <!-- Sales summary -->
      <template v-else-if="tab === 'sales'">
        <div class="grid grid-cols-2 xl:grid-cols-5 gap-4 lg:gap-5">
          <StatTile label="Total sales" :value="formatMoney(summary?.totals.total ?? 0)" icon="i-lucide-banknote" hint="VAT included" :loading="loading(summaryStatus, summary)" />
          <StatTile label="Number of sales" :value="formatNumber(summary?.totals.sales ?? 0)" icon="i-lucide-receipt-text" :loading="loading(summaryStatus, summary)" />
          <StatTile label="Average sale" :value="formatMoney(summary?.totals.average ?? 0)" icon="i-lucide-calculator" :loading="loading(summaryStatus, summary)" />
          <StatTile label="VAT" :value="formatMoney(summary?.totals.tax ?? 0)" icon="i-lucide-landmark" :hint="`Net ${formatMoney(summary?.totals.net ?? 0)}`" :loading="loading(summaryStatus, summary)" />
          <StatTile label="Sold on account" :value="formatMoney(summary?.totals.onAccount ?? 0)" icon="i-lucide-notebook-pen" :tone="Number(summary?.totals.onAccount ?? 0) > 0 ? 'warning' : 'default'" hint="Still owed by customers" :loading="loading(summaryStatus, summary)" />
        </div>
        <section class="bunora-card p-5 sm:p-6">
          <div class="flex items-center justify-between gap-3 mb-4">
            <h2 class="font-semibold text-highlighted">Sales {{ effectiveGroup === 'day' ? 'per day' : effectiveGroup === 'week' ? 'per week' : 'per month' }}</h2>
            <span class="flex items-center gap-1.5 text-xs text-muted"><span class="size-2 rounded-full bg-(--ui-chart-1)" />Total sales, VAT included</span>
          </div>
          <USkeleton v-if="loading(summaryStatus, summary)" class="h-64 rounded-xl" />
          <SalesBars v-else :points="chartPoints" :format="chartFormat" :height="260" />
        </section>
        <section class="bunora-card overflow-hidden">
          <div class="overflow-x-auto">
            <table class="w-full text-sm">
              <thead>
                <tr class="text-left text-muted border-b border-default">
                  <th scope="col" class="font-medium px-5 sm:px-6 py-3">{{ effectiveGroup === 'day' ? 'Day' : effectiveGroup === 'week' ? 'Week' : 'Month' }}</th>
                  <th scope="col" class="font-medium px-3 py-3 text-right">Sales</th>
                  <th scope="col" class="font-medium px-3 py-3 text-right hidden md:table-cell">Discounts</th>
                  <th scope="col" class="font-medium px-3 py-3 text-right hidden lg:table-cell">Net of VAT</th>
                  <th scope="col" class="font-medium px-3 py-3 text-right hidden lg:table-cell">VAT</th>
                  <th scope="col" class="font-medium px-3 py-3 text-right hidden md:table-cell">On account</th>
                  <th scope="col" class="font-medium px-5 sm:px-6 py-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-default">
                <tr v-for="r in summary?.items ?? []" :key="r.period" :class="r.sales ? '' : 'text-dimmed'">
                  <td class="px-5 sm:px-6 py-2.5 whitespace-nowrap">{{ periodLabelFor(r.period) }}</td>
                  <td class="px-3 py-2.5 text-right tabular">{{ r.sales }}</td>
                  <td class="px-3 py-2.5 text-right tabular hidden md:table-cell">{{ formatMoney(r.discounts) }}</td>
                  <td class="px-3 py-2.5 text-right tabular hidden lg:table-cell">{{ formatMoney(r.net) }}</td>
                  <td class="px-3 py-2.5 text-right tabular hidden lg:table-cell">{{ formatMoney(r.tax) }}</td>
                  <td class="px-3 py-2.5 text-right tabular hidden md:table-cell">{{ formatMoney(r.onAccount) }}</td>
                  <td class="px-5 sm:px-6 py-2.5 text-right tabular font-medium" :class="r.sales ? 'text-highlighted' : ''">{{ formatMoney(r.total) }}</td>
                </tr>
              </tbody>
              <tfoot v-if="summary">
                <tr class="border-t border-default font-semibold text-highlighted">
                  <td class="px-5 sm:px-6 py-3">Total</td>
                  <td class="px-3 py-3 text-right tabular">{{ summary.totals.sales }}</td>
                  <td class="px-3 py-3 text-right tabular hidden md:table-cell">{{ formatMoney(summary.totals.discounts) }}</td>
                  <td class="px-3 py-3 text-right tabular hidden lg:table-cell">{{ formatMoney(summary.totals.net) }}</td>
                  <td class="px-3 py-3 text-right tabular hidden lg:table-cell">{{ formatMoney(summary.totals.tax) }}</td>
                  <td class="px-3 py-3 text-right tabular hidden md:table-cell">{{ formatMoney(summary.totals.onAccount) }}</td>
                  <td class="px-5 sm:px-6 py-3 text-right tabular">{{ formatMoney(summary.totals.total) }}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      </template>

      <!-- Sales by product -->
      <template v-else-if="tab === 'products'">
        <div class="grid grid-cols-2 xl:grid-cols-4 gap-4 lg:gap-5">
          <StatTile label="Products sold" :value="formatNumber(byProduct?.totals.products ?? 0)" icon="i-lucide-package-check" :loading="loading(productsStatus, byProduct)" />
          <StatTile label="Revenue" :value="formatMoney(byProduct?.totals.revenue ?? 0)" icon="i-lucide-banknote" hint="VAT included" :loading="loading(productsStatus, byProduct)" />
          <StatTile label="Best seller" :value="byProduct?.items[0]?.name ?? '—'" icon="i-lucide-trophy" :hint="byProduct?.items[0] ? `${formatMoney(byProduct.items[0].revenue)} · ${byProduct.items[0].share}% of revenue` : undefined" :loading="loading(productsStatus, byProduct)" />
          <StatTile label="Not sold" :value="formatNumber(byProduct?.unsold.length ?? 0)" icon="i-lucide-package-x" :tone="(byProduct?.unsold.length ?? 0) > 0 ? 'warning' : 'default'" hint="Active products with no sales" :loading="loading(productsStatus, byProduct)" />
        </div>
        <section class="bunora-card overflow-hidden">
          <div v-if="loading(productsStatus, byProduct)" class="p-6 space-y-3"><USkeleton v-for="i in 6" :key="i" class="h-10 rounded-lg" /></div>
          <p v-else-if="!byProduct?.items.length" class="px-6 py-12 text-center text-sm text-muted">No sales in this period.</p>
          <div v-else class="overflow-x-auto">
            <table class="w-full text-sm">
              <thead>
                <tr class="text-left text-muted border-b border-default">
                  <th scope="col" class="font-medium px-5 sm:px-6 py-3 w-10">#</th>
                  <th scope="col" class="font-medium px-3 py-3">Product</th>
                  <th scope="col" class="font-medium px-3 py-3 hidden lg:table-cell">Category</th>
                  <th scope="col" class="font-medium px-3 py-3 text-right">Quantity</th>
                  <th scope="col" class="font-medium px-3 py-3 text-right hidden md:table-cell">Sales</th>
                  <th scope="col" class="font-medium px-3 py-3 text-right">Revenue</th>
                  <th scope="col" class="font-medium px-5 sm:px-6 py-3 w-48 hidden md:table-cell">Share of revenue</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-default">
                <tr v-for="(r, i) in byProduct.items" :key="r.id">
                  <td class="px-5 sm:px-6 py-2.5 text-muted tabular">{{ i + 1 }}</td>
                  <td class="px-3 py-2.5"><NuxtLink :to="`/products/${r.id}`" class="font-medium text-highlighted hover:text-primary">{{ r.name }}</NuxtLink><span class="block text-xs text-muted font-mono">{{ r.sku }}</span></td>
                  <td class="px-3 py-2.5 text-muted hidden lg:table-cell">{{ r.category ?? '—' }}</td>
                  <td class="px-3 py-2.5 text-right tabular whitespace-nowrap">{{ formatNumber(r.quantity, 3) }} {{ r.unit }}</td>
                  <td class="px-3 py-2.5 text-right tabular hidden md:table-cell">{{ r.sales }}</td>
                  <td class="px-3 py-2.5 text-right tabular font-medium text-highlighted">{{ formatMoney(r.revenue) }}</td>
                  <td class="px-5 sm:px-6 py-2.5 hidden md:table-cell">
                    <span class="flex items-center gap-2">
                      <span class="flex-1 h-1.5 rounded-full bg-elevated overflow-hidden"><span class="block h-full rounded-full bg-(--ui-chart-1)" :style="{ width: `${Math.max(r.share, 1)}%` }" /></span>
                      <span class="w-12 text-right text-xs text-muted tabular">{{ r.share }}%</span>
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
        <section v-if="byProduct?.unsold.length" class="bunora-card p-5 sm:p-6">
          <h2 class="font-semibold text-highlighted">Not sold in this period</h2>
          <p class="text-sm text-muted">Active products with no sales between these dates: slow movers to review.</p>
          <ul class="mt-4 flex flex-wrap gap-2">
            <li v-for="u in byProduct.unsold" :key="u.id"><NuxtLink :to="`/products/${u.id}`" class="inline-flex rounded-full bg-elevated/70 px-3 py-1 text-sm hover:bg-elevated">{{ u.name }}</NuxtLink></li>
          </ul>
        </section>
      </template>

      <!-- Profit -->
      <template v-else-if="tab === 'profit'">
        <div class="grid grid-cols-2 xl:grid-cols-4 gap-4 lg:gap-5">
          <StatTile label="Net sales" :value="formatMoney(summary?.totals.net ?? 0)" icon="i-lucide-banknote" hint="Excluding VAT" :loading="loading(summaryStatus, summary)" />
          <StatTile label="Cost of goods sold" :value="formatMoney(summary?.totals.cost ?? 0)" icon="i-lucide-package" :loading="loading(summaryStatus, summary)" />
          <StatTile label="Gross profit" :value="formatMoney(summary?.totals.profit ?? 0)" icon="i-lucide-trending-up" :tone="Number(summary?.totals.profit ?? 0) < 0 ? 'critical' : 'good'" :hint="Number(summary?.totals.profit ?? 0) < 0 ? 'A loss in this period' : 'Before expenses'" :loading="loading(summaryStatus, summary)" />
          <StatTile label="Gross margin" :value="pct(summary?.totals.margin)" icon="i-lucide-percent" hint="Profit ÷ net sales" :loading="loading(summaryStatus, summary)" />
        </div>
        <div class="grid xl:grid-cols-2 gap-5 items-start">
          <section class="bunora-card overflow-hidden">
            <div class="px-5 sm:px-6 py-4"><h2 class="font-semibold text-highlighted">By {{ effectiveGroup }}</h2></div>
            <div class="overflow-x-auto">
              <table class="w-full text-sm">
                <thead>
                  <tr class="text-left text-muted border-y border-default">
                    <th scope="col" class="font-medium px-5 sm:px-6 py-2.5">Period</th>
                    <th scope="col" class="font-medium px-3 py-2.5 text-right">Net sales</th>
                    <th scope="col" class="font-medium px-3 py-2.5 text-right hidden sm:table-cell">Cost</th>
                    <th scope="col" class="font-medium px-3 py-2.5 text-right">Profit</th>
                    <th scope="col" class="font-medium px-5 sm:px-6 py-2.5 text-right">Margin</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-default">
                  <tr v-for="r in summary?.items ?? []" :key="r.period" :class="r.sales ? '' : 'text-dimmed'">
                    <td class="px-5 sm:px-6 py-2.5 whitespace-nowrap">{{ periodLabelFor(r.period) }}</td>
                    <td class="px-3 py-2.5 text-right tabular">{{ formatMoney(r.net) }}</td>
                    <td class="px-3 py-2.5 text-right tabular hidden sm:table-cell">{{ formatMoney(r.cost) }}</td>
                    <td class="px-3 py-2.5 text-right tabular font-medium" :class="Number(r.profit) < 0 ? 'text-rose-600' : r.sales ? 'text-highlighted' : ''">{{ formatMoney(r.profit) }}</td>
                    <td class="px-5 sm:px-6 py-2.5 text-right tabular">{{ pct(r.margin) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
          <section class="bunora-card overflow-hidden">
            <div class="px-5 sm:px-6 py-4"><h2 class="font-semibold text-highlighted">By product</h2></div>
            <p v-if="!profitProducts.length" class="px-6 pb-8 text-sm text-muted">No sales in this period.</p>
            <div v-else class="overflow-x-auto">
              <table class="w-full text-sm">
                <thead>
                  <tr class="text-left text-muted border-y border-default">
                    <th scope="col" class="font-medium px-5 sm:px-6 py-2.5">Product</th>
                    <th scope="col" class="font-medium px-3 py-2.5 text-right hidden sm:table-cell">Net sales</th>
                    <th scope="col" class="font-medium px-3 py-2.5 text-right">Profit</th>
                    <th scope="col" class="font-medium px-5 sm:px-6 py-2.5 text-right">Margin</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-default">
                  <tr v-for="r in profitProducts" :key="r.id">
                    <td class="px-5 sm:px-6 py-2.5 font-medium text-highlighted">{{ r.name }}</td>
                    <td class="px-3 py-2.5 text-right tabular hidden sm:table-cell">{{ formatMoney(r.net) }}</td>
                    <td class="px-3 py-2.5 text-right tabular font-medium" :class="Number(r.profit) < 0 ? 'text-rose-600' : 'text-highlighted'">{{ formatMoney(r.profit) }}</td>
                    <td class="px-5 sm:px-6 py-2.5 text-right tabular">{{ pct(r.margin) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </div>
        <p class="px-1 text-xs text-muted">Gross profit is net sales minus the cost of the stock sold, at the cost recorded when it left the shelf. Expenses are not deducted.</p>
      </template>

      <!-- Income statement -->
      <template v-else-if="tab === 'income'">
        <div class="grid grid-cols-2 xl:grid-cols-4 gap-4 lg:gap-5">
          <StatTile label="Revenue" :value="formatMoney(income?.totals.revenue ?? 0)" icon="i-lucide-banknote" hint="Net sales, excluding VAT" :loading="loading(incomeStatus, income)" />
          <StatTile label="Gross profit" :value="formatMoney(income?.totals.grossProfit ?? 0)" icon="i-lucide-trending-up" :tone="Number(income?.totals.grossProfit ?? 0) < 0 ? 'critical' : 'default'" :hint="`Gross margin ${pct(income?.totals.grossMargin)}`" :loading="loading(incomeStatus, income)" />
          <StatTile label="Costs and expenses" :value="formatMoney(income?.totals.expenses ?? 0)" icon="i-lucide-receipt" hint="Cost of sales and expenses" :loading="loading(incomeStatus, income)" />
          <StatTile :label="Number(income?.totals.netProfit ?? 0) < 0 ? 'Net loss' : 'Net profit'" :value="formatMoney(income?.totals.netProfit ?? 0)" icon="i-lucide-scale" :tone="Number(income?.totals.netProfit ?? 0) < 0 ? 'critical' : 'good'" :hint="`Net margin ${pct(income?.totals.netMargin)}`" :loading="loading(incomeStatus, income)" />
        </div>
        <section class="bunora-card overflow-hidden">
          <div class="px-5 sm:px-6 py-4">
            <h2 class="font-semibold text-highlighted">Income statement</h2>
            <p class="text-sm text-muted">{{ session.me?.business?.name }} · {{ branchLabel }} · {{ periodLabel }}</p>
          </div>
          <div v-if="loading(incomeStatus, income)" class="p-6 space-y-3"><USkeleton v-for="i in 8" :key="i" class="h-8 rounded-lg" /></div>
          <div v-else-if="income" class="overflow-x-auto">
            <table class="w-full text-sm">
              <thead>
                <tr class="text-left text-muted border-y border-default">
                  <th scope="col" class="font-medium px-5 sm:px-6 py-2.5">Account</th>
                  <th scope="col" class="font-medium px-3 py-2.5 text-right whitespace-nowrap">This period</th>
                  <th scope="col" class="font-medium px-3 py-2.5 text-right whitespace-nowrap hidden sm:table-cell">{{ previousLabel }}</th>
                  <th scope="col" class="font-medium px-5 sm:px-6 py-2.5 text-right hidden md:table-cell">Change</th>
                </tr>
              </thead>
              <tbody>
                <template v-for="sec in visibleSections" :key="sec.key">
                  <tr><th scope="rowgroup" colspan="4" class="text-left font-semibold text-highlighted px-5 sm:px-6 pt-5 pb-1.5">{{ sec.label }}</th></tr>
                  <tr v-if="!sec.accounts.length"><td colspan="4" class="px-5 sm:px-6 py-2 pl-9 sm:pl-10 text-muted">Nothing posted</td></tr>
                  <tr v-for="a in sec.accounts" :key="a.id">
                    <td class="px-5 sm:px-6 py-2 pl-9 sm:pl-10"><span class="font-mono text-xs text-muted mr-2">{{ a.code }}</span>{{ a.name }}</td>
                    <td class="px-3 py-2 text-right tabular">{{ formatMoney(a.amount) }}</td>
                    <td class="px-3 py-2 text-right tabular text-muted hidden sm:table-cell">{{ formatMoney(a.previous) }}</td>
                    <td class="px-5 sm:px-6 py-2 text-right tabular text-muted hidden md:table-cell">{{ change(a.amount, a.previous) }}</td>
                  </tr>
                  <tr class="border-t border-default font-medium text-highlighted">
                    <td class="px-5 sm:px-6 py-2.5">Total {{ sec.label.toLowerCase() }}</td>
                    <td class="px-3 py-2.5 text-right tabular">{{ formatMoney(sec.total) }}</td>
                    <td class="px-3 py-2.5 text-right tabular text-muted hidden sm:table-cell">{{ formatMoney(sec.previous) }}</td>
                    <td class="px-5 sm:px-6 py-2.5 text-right tabular text-muted hidden md:table-cell">{{ change(sec.total, sec.previous) }}</td>
                  </tr>
                  <tr v-for="[label, key] in incomeSubtotals[sec.key] ?? []" :key="key" class="bg-elevated/50 font-semibold text-highlighted">
                    <td class="px-5 sm:px-6 py-3">{{ label }}</td>
                    <td class="px-3 py-3 text-right tabular" :class="Number(income.totals[key]) < 0 ? 'text-rose-600' : ''">{{ formatMoney(income.totals[key] as string) }}</td>
                    <td class="px-3 py-3 text-right tabular text-muted hidden sm:table-cell">{{ formatMoney(income.previousTotals[key] as string) }}</td>
                    <td class="px-5 sm:px-6 py-3 text-right tabular text-muted font-normal hidden md:table-cell">{{ change(income.totals[key] as string, income.previousTotals[key] as string) }}</td>
                  </tr>
                </template>
              </tbody>
              <tfoot>
                <tr class="border-t-2 border-default text-base font-semibold text-highlighted">
                  <td class="px-5 sm:px-6 py-4">{{ Number(income.totals.netProfit) < 0 ? 'Net loss' : 'Net profit' }}</td>
                  <td class="px-3 py-4 text-right tabular" :class="Number(income.totals.netProfit) < 0 ? 'text-rose-600' : ''">{{ formatMoney(income.totals.netProfit) }}</td>
                  <td class="px-3 py-4 text-right tabular text-muted hidden sm:table-cell">{{ formatMoney(income.previousTotals.netProfit) }}</td>
                  <td class="px-5 sm:px-6 py-4 text-right tabular text-muted font-normal text-sm hidden md:table-cell">{{ change(income.totals.netProfit, income.previousTotals.netProfit) }}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
        <p class="px-1 text-xs text-muted">Read from posted journals on income and expense accounts, by journal date. Revenue excludes VAT; returns and discounts reduce it. Compared with the {{ days === 1 ? 'day' : `${days} days` }} just before. With one branch chosen, business-wide entries are left out.</p>
      </template>

      <!-- Payments -->
      <template v-else-if="tab === 'payments'">
        <div v-if="loading(paymentsStatus, payments)" class="grid grid-cols-2 xl:grid-cols-4 gap-4"><USkeleton v-for="i in 4" :key="i" class="h-32 rounded-2xl" /></div>
        <template v-else-if="payments">
          <div class="grid grid-cols-2 xl:grid-cols-4 gap-4 lg:gap-5">
            <StatTile label="Money received" :value="formatMoney(payments.totals.received)" icon="i-lucide-wallet" hint="All methods" />
            <StatTile v-for="mth in payments.methods" :key="mth.method" :label="PAYMENT_METHOD_LABELS[mth.method] ?? mth.method" :value="formatMoney(mth.amount)" :icon="METHOD_ICONS[mth.method]" :hint="`${mth.count} payment${mth.count === 1 ? '' : 's'}`" />
            <StatTile label="Sold on account" :value="formatMoney(payments.totals.onAccount)" icon="i-lucide-notebook-pen" :tone="Number(payments.totals.onAccount) > 0 ? 'warning' : 'default'" :hint="`${payments.totals.onAccountSales} sale${payments.totals.onAccountSales === 1 ? '' : 's'} not fully paid`" />
          </div>
          <section class="bunora-card overflow-hidden">
            <p v-if="!payments.methods.length" class="px-6 py-12 text-center text-sm text-muted">No payments recorded in this period.</p>
            <table v-else class="w-full text-sm">
              <thead>
                <tr class="text-left text-muted border-b border-default">
                  <th scope="col" class="font-medium px-5 sm:px-6 py-3">Method</th>
                  <th scope="col" class="font-medium px-3 py-3">Received into</th>
                  <th scope="col" class="font-medium px-3 py-3 text-right">Payments</th>
                  <th scope="col" class="font-medium px-5 sm:px-6 py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-default">
                <template v-for="mth in payments.methods" :key="mth.method">
                  <tr v-for="(a, i) in mth.accounts" :key="`${mth.method}-${a.name}`">
                    <td class="px-5 sm:px-6 py-3">
                      <span v-if="i === 0" class="flex items-center gap-2 font-medium text-highlighted"><UIcon :name="METHOD_ICONS[mth.method] ?? 'i-lucide-wallet'" class="size-4 text-muted" />{{ PAYMENT_METHOD_LABELS[mth.method] ?? mth.method }}</span>
                    </td>
                    <td class="px-3 py-3 text-muted">{{ a.name }}</td>
                    <td class="px-3 py-3 text-right tabular">{{ a.count }}</td>
                    <td class="px-5 sm:px-6 py-3 text-right tabular font-medium">{{ formatMoney(a.amount) }}</td>
                  </tr>
                </template>
              </tbody>
              <tfoot>
                <tr class="border-t border-default font-semibold text-highlighted">
                  <td class="px-5 sm:px-6 py-3" colspan="3">Total received</td>
                  <td class="px-5 sm:px-6 py-3 text-right tabular">{{ formatMoney(payments.totals.received) }}</td>
                </tr>
              </tfoot>
            </table>
          </section>
          <p class="px-1 text-xs text-muted">Payments are counted on the day of the sale they paid for. M-Pesa, card and bank amounts are what staff recorded; check them against your statements.</p>
        </template>
      </template>

      <!-- Stock -->
      <template v-else-if="tab === 'stock'">
        <div class="grid grid-cols-2 xl:grid-cols-4 gap-4 lg:gap-5">
          <StatTile label="Products tracked" :value="formatNumber(stock?.totals.products ?? 0)" icon="i-lucide-boxes" :loading="loading(stockLoad, stock)" />
          <StatTile v-if="stock?.showValue" label="Stock value at cost" :value="formatMoney(stock?.totals.value ?? 0)" icon="i-lucide-warehouse" :hint="`At retail ${formatMoney(stock?.totals.retailValue ?? 0)}`" :loading="loading(stockLoad, stock)" />
          <StatTile v-else label="Stock value at retail" :value="formatMoney(stock?.totals.retailValue ?? 0)" icon="i-lucide-warehouse" :loading="loading(stockLoad, stock)" />
          <StatTile label="Low stock" :value="formatNumber(stock?.totals.low ?? 0)" icon="i-lucide-triangle-alert" :tone="(stock?.totals.low ?? 0) > 0 ? 'warning' : 'good'" hint="At or below reorder level" :loading="loading(stockLoad, stock)" />
          <StatTile label="Out of stock" :value="formatNumber(stock?.totals.out ?? 0)" icon="i-lucide-package-x" :tone="(stock?.totals.out ?? 0) > 0 ? 'critical' : 'good'" :loading="loading(stockLoad, stock)" />
        </div>
        <section class="bunora-card overflow-hidden">
          <div v-if="loading(stockLoad, stock)" class="p-6 space-y-3"><USkeleton v-for="i in 6" :key="i" class="h-10 rounded-lg" /></div>
          <p v-else-if="!stockRows.length" class="px-6 py-12 text-center text-sm text-muted">No products match.</p>
          <div v-else class="overflow-x-auto">
            <table class="w-full text-sm">
              <thead>
                <tr class="text-left text-muted border-b border-default">
                  <th scope="col" class="font-medium px-5 sm:px-6 py-3">Product</th>
                  <th scope="col" class="font-medium px-3 py-3 hidden lg:table-cell">Category</th>
                  <th scope="col" class="font-medium px-3 py-3 text-right">On hand</th>
                  <th scope="col" class="font-medium px-3 py-3 text-right hidden md:table-cell">Reorder at</th>
                  <th scope="col" class="font-medium px-3 py-3 text-right">{{ stock?.showValue ? 'Value at cost' : 'Value at retail' }}</th>
                  <th scope="col" class="font-medium px-5 sm:px-6 py-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-default">
                <tr v-for="r in stockRows" :key="r.id">
                  <td class="px-5 sm:px-6 py-2.5"><NuxtLink :to="`/products/${r.id}`" class="font-medium text-highlighted hover:text-primary">{{ r.name }}</NuxtLink><span class="block text-xs text-muted font-mono">{{ r.sku }}</span></td>
                  <td class="px-3 py-2.5 text-muted hidden lg:table-cell">{{ r.category ?? '—' }}</td>
                  <td class="px-3 py-2.5 text-right tabular whitespace-nowrap">{{ formatNumber(r.quantity, 3) }} {{ r.unit }}</td>
                  <td class="px-3 py-2.5 text-right tabular text-muted hidden md:table-cell">{{ formatNumber(r.reorderLevel, 3) }}</td>
                  <td class="px-3 py-2.5 text-right tabular">{{ formatMoney(stock?.showValue ? r.value : r.retailValue) }}</td>
                  <td class="px-5 sm:px-6 py-2.5 text-right">
                    <UBadge :color="r.status === 'out' ? 'error' : r.status === 'low' ? 'warning' : 'success'" variant="subtle" :label="r.status === 'out' ? 'Out' : r.status === 'low' ? 'Low' : 'In stock'" />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </template>
    </template>
  </AppPage>
</template>
