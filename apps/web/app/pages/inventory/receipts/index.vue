<script setup lang="ts">
import type { GoodsReceiptRow, Page } from '~/types/inventory';

definePageMeta({ permissions: ['purchasing.receive', 'suppliers.view'] });
useHead({ title: 'Stock received · Bunora' });

const session = useSessionStore();
const search = ref('');
const debounced = refDebounced(search, 300);
const range = ref('month');
const page = ref(1);
watch([debounced, range], () => { page.value = 1; });

const ranges = [
  { label: 'Today', value: 'today' },
  { label: 'Last 7 days', value: 'week' },
  { label: 'This month', value: 'month' },
  { label: 'Last 90 days', value: 'quarter' },
  { label: 'All time', value: 'all' },
];
const dates = computed(() => {
  const today = todayYmd();
  switch (range.value) {
    case 'today': return { from: today, to: today };
    case 'week': return { from: shiftYmd(today, -6), to: today };
    case 'month': return { from: `${today.slice(0, 8)}01`, to: today };
    case 'quarter': return { from: shiftYmd(today, -89), to: today };
    default: return {};
  }
});
const query = computed(() => ({ search: debounced.value || undefined, branchId: session.branchId ?? undefined, ...dates.value, page: page.value, pageSize: 25 }));
const { data, status, error, refresh } = useAsyncData('goods-receipts', () => useApi()<Page<GoodsReceiptRow>>('/goods-receipts', { query: query.value }), { watch: [query] });
const rangeLabel = computed(() => ranges.find((r) => r.value === range.value)?.label.toLowerCase() ?? '');
const canReceive = computed(() => session.can('purchasing.receive'));
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="Stock received" description="Deliveries from suppliers. Each one adds stock at its cost and records what you owe or paid.">
        <template #right>
          <UButton v-if="canReceive" to="/inventory/receipts/new" icon="i-lucide-plus" label="Receive stock" />
        </template>
      </PageHeader>
    </template>

    <template #body>
      <PageToolbar>
        <template #right>
          <UInput v-model="search" icon="i-lucide-search" placeholder="GRN, supplier or invoice no." class="w-full sm:w-64" aria-label="Search deliveries" />
          <USelect v-model="range" :items="ranges" value-key="value" class="w-40" icon="i-lucide-calendar" aria-label="Period" />
        </template>
      </PageToolbar>

      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" title="Deliveries could not be loaded" :description="toApiError(error).message" :actions="[{ label: 'Try again', onClick: () => refresh() }]" />
      <div v-else class="bunora-card overflow-hidden">
        <div v-if="status === 'pending' && !data" class="p-6 space-y-3"><USkeleton v-for="i in 6" :key="i" class="h-12 rounded-lg" /></div>
        <div v-else-if="!data?.items.length" class="px-6 py-16 text-center">
          <span class="mx-auto size-14 rounded-full bg-primary/10 text-primary grid place-items-center"><UIcon name="i-lucide-truck" class="size-7" /></span>
          <p class="mt-4 text-base font-semibold text-highlighted">No deliveries {{ range === 'all' ? 'yet' : `for ${rangeLabel}` }}</p>
          <p class="mt-1 text-sm text-muted">When stock arrives from a supplier, record it here to add it to your stock.</p>
          <UButton v-if="canReceive" to="/inventory/receipts/new" class="mt-5" icon="i-lucide-plus" label="Receive stock" />
        </div>
        <div v-else class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead>
              <tr class="text-left text-muted border-b border-default">
                <th scope="col" class="font-medium px-5 sm:px-6 py-3">Delivery</th>
                <th scope="col" class="font-medium px-3 py-3">Date</th>
                <th scope="col" class="font-medium px-3 py-3">Supplier</th>
                <th scope="col" class="font-medium px-3 py-3 hidden lg:table-cell">Location</th>
                <th scope="col" class="font-medium px-3 py-3 hidden lg:table-cell">Received by</th>
                <th scope="col" class="font-medium px-3 py-3 text-right">Total</th>
                <th scope="col" class="font-medium px-5 sm:px-6 py-3 text-right">Payment</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-default">
              <tr v-for="r in data.items" :key="r.id" class="hover:bg-elevated/50 cursor-pointer" @click="navigateTo(`/inventory/receipts/${r.id}`)">
                <td class="px-5 sm:px-6 py-3.5">
                  <NuxtLink :to="`/inventory/receipts/${r.id}`" class="font-mono font-medium text-highlighted hover:text-primary" @click.stop>{{ r.number }}</NuxtLink>
                  <span class="block text-xs text-muted">{{ r.itemCount }} product{{ r.itemCount === 1 ? '' : 's' }}<template v-if="r.supplierRef"> · Inv. {{ r.supplierRef }}</template></span>
                </td>
                <td class="px-3 py-3.5 whitespace-nowrap text-muted">{{ formatDate(r.receivedAt) }}</td>
                <td class="px-3 py-3.5 max-w-56 truncate text-highlighted">{{ r.supplier.name }}</td>
                <td class="px-3 py-3.5 hidden lg:table-cell text-muted">{{ r.location.name }}</td>
                <td class="px-3 py-3.5 hidden lg:table-cell text-muted">{{ r.receivedBy ?? '—' }}</td>
                <td class="px-3 py-3.5 text-right tabular font-medium text-highlighted">{{ formatMoney(r.total) }}</td>
                <td class="px-5 sm:px-6 py-3.5 text-right">
                  <UBadge :color="r.paid ? 'success' : 'warning'" variant="subtle" :label="r.paid ? 'Paid' : 'Not paid yet'" />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="data && data.pageCount > 1" class="flex items-center justify-between gap-3 px-6 py-4 border-t border-default">
          <span class="text-sm text-muted">Page {{ data.page }} of {{ data.pageCount }} · {{ formatNumber(data.total) }} deliveries</span>
          <UPagination v-model:page="page" :total="data.total" :items-per-page="data.pageSize" />
        </div>
      </div>
    </template>
  </AppPage>
</template>
