<script setup lang="ts">
import { SALE_CHANNEL_LABELS } from '@bunora/shared';
import type { SalesPage } from '~/types/sales';
import { PAYMENT_STATUS } from '~/types/sales';

definePageMeta({ permissions: ['sales.view', 'sales.view.all'] });
useHead({ title: 'Sales · Bunora' });

const session = useSessionStore();
const route = useRoute();
const router = useRouter();
const toastError = useApiErrorToast();

const tab = ref(typeof route.query.tab === 'string' ? route.query.tab : 'all');
const search = ref('');
const debounced = refDebounced(search, 300);
const qFrom = typeof route.query.from === 'string' ? route.query.from : '';
const qTo = typeof route.query.to === 'string' ? route.query.to : qFrom;
const range = ref(qFrom ? 'custom' : typeof route.query.range === 'string' ? route.query.range : 'month');
const channel = ref('all');
const page = ref(1);
watch([tab, debounced, range, channel], () => {
  page.value = 1;
  router.replace({ query: { ...(tab.value !== 'all' ? { tab: tab.value } : {}), ...(range.value === 'custom' ? { from: qFrom, to: qTo } : range.value !== 'month' ? { range: range.value } : {}) } });
});

const tabs = [
  { label: 'All', value: 'all' },
  { label: 'Paid', value: 'PAID' },
  { label: 'On account', value: 'credit' },
  { label: 'Voided', value: 'VOIDED' },
];
const ranges = [
  { label: 'Today', value: 'today' },
  { label: 'Last 7 days', value: 'week' },
  { label: 'This month', value: 'month' },
  { label: 'Last 90 days', value: 'quarter' },
  { label: 'All time', value: 'all' },
  ...(qFrom ? [{ label: qFrom === qTo ? formatDate(qFrom) : `${formatDate(qFrom)} – ${formatDate(qTo)}`, value: 'custom' }] : []),
];
const channels = [{ label: 'All price levels', value: 'all' }, ...(['RETAIL', 'WHOLESALE', 'DISTRIBUTOR'] as const).map((c) => ({ label: SALE_CHANNEL_LABELS[c], value: c }))];

const dates = computed(() => {
  const today = todayYmd();
  switch (range.value) {
    case 'today': return { from: today, to: today };
    case 'week': return { from: shiftYmd(today, -6), to: today };
    case 'month': return { from: `${today.slice(0, 8)}01`, to: today };
    case 'quarter': return { from: shiftYmd(today, -89), to: today };
    case 'custom': return { from: qFrom, to: qTo };
    default: return {};
  }
});

const filters = computed(() => ({
  search: debounced.value || undefined,
  status: tab.value === 'VOIDED' ? 'VOIDED' : tab.value === 'all' ? undefined : 'COMPLETED',
  paymentStatus: tab.value === 'PAID' ? 'PAID' : undefined,
  outstanding: tab.value === 'credit' ? 'true' : undefined,
  channel: channel.value === 'all' ? undefined : channel.value,
  branchId: session.branchId ?? undefined,
  ...dates.value,
}));
const query = computed(() => ({ ...filters.value, page: page.value, pageSize: 25 }));
const api = useApi();
const { data, status, error, refresh } = useAsyncData('sales-list', () => api<SalesPage>('/sales', { query: query.value }), { watch: [query] });

const average = computed(() => (data.value?.summary.count ? (Number(data.value.summary.total) / data.value.summary.count).toFixed(2) : '0'));
const rangeLabel = computed(() => ranges.find((r) => r.value === range.value)?.label.toLowerCase() ?? '');

const exporting = ref(false);
async function exportCsv() {
  exporting.value = true;
  try {
    const rows: (string | number)[][] = [['Receipt', 'Date', 'Branch', 'Customer', 'Recorded by', 'Price level', 'Items', 'Total', 'Paid', 'Balance', 'Payment', 'Status']];
    for (let p = 1; p <= 50; p++) {
      const res = await api<SalesPage>('/sales', { query: { ...filters.value, page: p, pageSize: 200 } });
      for (const s of res.items) {
        rows.push([s.number, formatDate(s.saleDate), s.branch.name, s.customer?.name ?? 'Walk-in', s.cashier?.fullName ?? '', SALE_CHANNEL_LABELS[s.channel], s.itemCount, s.total, s.amountPaid, s.amountDue, PAYMENT_STATUS[s.paymentStatus]?.label ?? s.paymentStatus, s.status === 'VOIDED' ? 'Voided' : 'Completed']);
      }
      if (p >= res.pageCount) break;
    }
    downloadCsv(`sales-${todayYmd()}.csv`, rows);
  } catch (e) {
    toastError(e, 'Export failed');
  } finally {
    exporting.value = false;
  }
}
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="Sales" :description="session.can('sales.view.all') ? 'Every sale in your branches, by the day it happened. Open one to reprint the receipt or void it.' : 'Sales you have recorded.'">
        <template #right>
          <UButton color="neutral" variant="outline" class="bg-default" icon="i-lucide-download" label="Export CSV" :loading="exporting" :disabled="!data?.items.length" @click="exportCsv" />
          <UButton v-if="session.can('pos.access')" to="/pos" icon="i-lucide-plus" label="Record sales" />
        </template>
      </PageHeader>
    </template>

    <template #body>
      <div class="grid grid-cols-2 xl:grid-cols-4 gap-4 lg:gap-5">
        <StatTile label="Sales" :value="formatNumber(data?.summary.count ?? 0)" icon="i-lucide-receipt-text" :hint="rangeLabel" :loading="status === 'pending' && !data" />
        <StatTile label="Total sold" :value="formatMoney(data?.summary.total ?? 0)" icon="i-lucide-banknote" hint="Excludes voided sales" :loading="status === 'pending' && !data" />
        <StatTile label="Average sale" :value="formatMoney(average)" icon="i-lucide-calculator" :loading="status === 'pending' && !data" />
        <StatTile
          label="Owed on account" :value="formatMoney(data?.summary.outstanding ?? 0)" icon="i-lucide-notebook-pen" :loading="status === 'pending' && !data"
          :tone="Number(data?.summary.outstanding ?? 0) > 0 ? 'warning' : 'default'" :hint="Number(data?.summary.outstanding ?? 0) > 0 ? 'From these sales' : 'Nothing outstanding'"
        />
      </div>

      <PageToolbar>
        <template #left>
          <UTabs v-model="tab" :items="tabs" variant="pill" :content="false" :ui="{ list: 'bg-default p-1.5 w-auto', trigger: 'px-4 flex-none' }" />
        </template>
        <template #right>
          <UInput v-model="search" icon="i-lucide-search" placeholder="Receipt, customer or phone" class="w-full sm:w-64" aria-label="Search sales" />
          <USelect v-model="range" :items="ranges" value-key="value" class="w-40" icon="i-lucide-calendar" aria-label="Period" />
          <USelect v-model="channel" :items="channels" value-key="value" class="w-44" aria-label="Price level" />
        </template>
      </PageToolbar>

      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" title="Sales could not be loaded" :description="toApiError(error).message" :actions="[{ label: 'Try again', onClick: () => refresh() }]" />
      <div v-else class="bunora-card overflow-hidden">
        <div v-if="status === 'pending' && !data" class="p-6 space-y-3"><USkeleton v-for="i in 8" :key="i" class="h-12 rounded-lg" /></div>
        <div v-else-if="!data?.items.length" class="px-6 py-16 text-center">
          <span class="mx-auto size-14 rounded-full bg-primary/10 text-primary grid place-items-center"><UIcon name="i-lucide-receipt-text" class="size-7" /></span>
          <p class="mt-4 text-base font-semibold text-highlighted">No sales {{ range === 'all' ? 'yet' : `for ${rangeLabel}` }}</p>
          <p class="mt-1 text-sm text-muted">Sales you record appear here.</p>
          <UButton v-if="session.can('pos.access')" to="/pos" class="mt-5" icon="i-lucide-scan-barcode" label="Record sales" />
        </div>
        <div v-else class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead>
              <tr class="text-left text-muted border-b border-default">
                <th scope="col" class="font-medium px-5 sm:px-6 py-3">Receipt</th>
                <th scope="col" class="font-medium px-3 py-3">Date</th>
                <th scope="col" class="font-medium px-3 py-3">Customer</th>
                <th scope="col" class="font-medium px-3 py-3 hidden lg:table-cell">Recorded by</th>
                <th scope="col" class="font-medium px-3 py-3 hidden xl:table-cell">Branch</th>
                <th scope="col" class="font-medium px-3 py-3 text-right">Total</th>
                <th scope="col" class="font-medium px-3 py-3 text-right hidden md:table-cell">Balance</th>
                <th scope="col" class="font-medium px-5 sm:px-6 py-3 text-right">Status</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-default">
              <tr v-for="s in data.items" :key="s.id" class="hover:bg-elevated/50 cursor-pointer" @click="navigateTo(`/sales/${s.id}`)">
                <td class="px-5 sm:px-6 py-3.5">
                  <NuxtLink :to="`/sales/${s.id}`" class="font-mono font-medium text-highlighted hover:text-primary" @click.stop>{{ s.number }}</NuxtLink>
                  <span class="block text-xs text-muted">{{ s.itemCount }} line{{ s.itemCount === 1 ? '' : 's' }}<template v-if="s.channel !== 'RETAIL'"> · {{ SALE_CHANNEL_LABELS[s.channel] }}</template></span>
                </td>
                <td class="px-3 py-3.5 whitespace-nowrap text-muted">{{ formatDate(s.saleDate) }}</td>
                <td class="px-3 py-3.5 max-w-56 truncate" :class="s.customer && s.customer.type !== 'WALK_IN' ? 'text-highlighted' : 'text-muted'">{{ s.customer && s.customer.type !== 'WALK_IN' ? s.customer.name : 'Walk-in' }}</td>
                <td class="px-3 py-3.5 hidden lg:table-cell text-muted">{{ s.cashier?.fullName ?? '—' }}</td>
                <td class="px-3 py-3.5 hidden xl:table-cell text-muted">{{ s.branch.name }}</td>
                <td class="px-3 py-3.5 text-right tabular font-medium" :class="s.status === 'VOIDED' ? 'line-through text-dimmed' : 'text-highlighted'">{{ formatMoney(s.total) }}</td>
                <td class="px-3 py-3.5 text-right tabular hidden md:table-cell" :class="Number(s.amountDue) > 0 ? 'text-amber-600' : 'text-dimmed'">{{ Number(s.amountDue) > 0 ? formatMoney(s.amountDue) : '—' }}</td>
                <td class="px-5 sm:px-6 py-3.5 text-right">
                  <UBadge v-if="s.status === 'VOIDED'" color="neutral" variant="subtle" label="Voided" />
                  <UBadge v-else :color="PAYMENT_STATUS[s.paymentStatus]?.color ?? 'neutral'" variant="subtle" :label="PAYMENT_STATUS[s.paymentStatus]?.label ?? s.paymentStatus" />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="data && data.pageCount > 1" class="flex items-center justify-between gap-3 px-6 py-4 border-t border-default">
          <span class="text-sm text-muted">Page {{ data.page }} of {{ data.pageCount }} · {{ formatNumber(data.total) }} sales</span>
          <UPagination v-model:page="page" :total="data.total" :items-per-page="data.pageSize" />
        </div>
      </div>
    </template>
  </AppPage>
</template>
