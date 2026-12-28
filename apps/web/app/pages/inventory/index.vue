<script setup lang="ts">
import type { Page } from '~/types/inventory';

definePageMeta({ permissions: ['inventory.view'] });
useHead({ title: 'Stock levels · Bunora' });

interface BalanceRow {
  productId: string; locationId: string; quantity: string; averageCost?: string; totalValue?: string;
  product: { id: string; name: string; sku: string; reorderLevel: string; status: string; baseUnit: { abbreviation: string } };
  location: { id: string; name: string; code: string; branch: { id: string; name: string } };
}

const session = useSessionStore();
const router = useRouter();
const canCost = computed(() => session.can('products.costs.view'));
const { data: locations } = useStockLocations();
const { data: categories } = useCategories();

const search = ref('');
const debounced = refDebounced(search, 300);
const locationId = ref('all');
const categoryId = ref('all');
const nonZero = ref(true);
const page = ref(1);
watch([debounced, locationId, categoryId, nonZero], () => { page.value = 1; });

const visibleLocations = computed(() => locations.value.filter((l) => !session.branchId || l.branch.id === session.branchId));
const locationItems = computed(() => [{ label: 'All locations', value: 'all' }, ...locationOptions(visibleLocations.value)]);
const categoryItems = computed(() => [{ label: 'All categories', value: 'all' }, ...categoryOptions(categories.value, { topLevelOnly: true })]);

const query = computed(() => ({
  page: page.value, pageSize: 50,
  search: debounced.value || undefined,
  locationId: locationId.value === 'all' ? undefined : locationId.value,
  categoryId: categoryId.value === 'all' ? undefined : categoryId.value,
  branchId: session.branchId ?? undefined,
  nonZero: nonZero.value ? 'true' : undefined,
}));
const { data, status, error, refresh } = useAsyncData('inventory-balances', () => useApi()<Page<BalanceRow> & { totalValue: string | null }>('/inventory/balances', { query: query.value }), { watch: [query] });

const money = (v?: string | null) => formatMoney(v, session.currency);
function level(b: BalanceRow) {
  const q = Number(b.quantity);
  if (q <= 0) return { label: 'Out of stock', color: 'error' as const };
  if (Number(b.product.reorderLevel) > 0 && q <= Number(b.product.reorderLevel)) return { label: 'Low', color: 'warning' as const };
  return { label: 'In stock', color: 'success' as const };
}
const showLocation = computed(() => locationId.value === 'all' && visibleLocations.value.length > 1);

function exportCsv() {
  downloadCsv('bunora-stock-levels.csv', [
    ['Product', 'SKU', 'Branch', 'Location', 'Quantity', 'Unit', ...(canCost.value ? ['Average cost', 'Value'] : [])],
    ...(data.value?.items ?? []).map((b) => [b.product.name, b.product.sku, b.location.branch.name, b.location.name, b.quantity, b.product.baseUnit.abbreviation, ...(canCost.value ? [b.averageCost ?? '', b.totalValue ?? ''] : [])]),
  ]);
}
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="Stock levels" description="What is on hand at each location, valued at cost.">
        <template #right>
          <UButton color="neutral" variant="outline" icon="i-lucide-download" label="Export" class="bg-default" :disabled="!data?.items.length" @click="exportCsv" />
          <UButton v-if="session.can('inventory.adjust')" to="/inventory/adjustments/new" color="neutral" variant="outline" class="bg-default" icon="i-lucide-sliders-horizontal" label="Adjust stock" />
          <UButton v-if="session.can('purchasing.receive')" to="/inventory/receipts/new" icon="i-lucide-truck" label="Receive stock" />
        </template>
      </PageHeader>
    </template>

    <template #body>
      <div class="grid gap-4 lg:gap-5 sm:grid-cols-3">
        <KpiCard label="Stock lines" :value="data ? formatNumber(data.total) : ''" icon="i-lucide-layers" accent="azure" :loading="!data" :change="null" note="Product × location" />
        <KpiCard v-if="canCost" label="Value of these lines" :value="data ? money(data.totalValue) : ''" icon="i-lucide-wallet" accent="violet" :loading="!data" :change="null" note="At average or FIFO cost" />
        <KpiCard label="Locations" :value="formatNumber(visibleLocations.length)" icon="i-lucide-warehouse" accent="cyan" :change="null" :note="session.currentBranch ? session.currentBranch.name : 'All branches'" />
      </div>

      <div class="bunora-card overflow-hidden">
        <div class="flex flex-wrap items-center gap-2 px-5 sm:px-6 py-4 border-b border-default">
          <UInput v-model="search" icon="i-lucide-search" placeholder="Product name, SKU or barcode" class="w-full sm:w-72" aria-label="Search stock" />
          <USelect v-model="locationId" :items="locationItems" value-key="value" class="w-full sm:w-56" aria-label="Location" />
          <USelect v-model="categoryId" :items="categoryItems" value-key="value" class="w-full sm:w-44" aria-label="Category" />
          <USwitch v-model="nonZero" label="Hide zero stock" class="sm:ml-auto" />
        </div>

        <UAlert v-if="error" class="m-5" color="error" variant="subtle" icon="i-lucide-circle-alert" title="Stock levels could not be loaded" :description="toApiError(error).message" :actions="[{ label: 'Try again', onClick: () => refresh() }]" />
        <div v-else-if="status === 'pending' && !data" class="p-6 space-y-3"><USkeleton v-for="i in 8" :key="i" class="h-12 rounded-lg" /></div>
        <div v-else-if="!data?.items.length" class="px-6 py-16 text-center">
          <span class="mx-auto size-14 rounded-full bg-primary/10 text-primary grid place-items-center"><UIcon name="i-lucide-boxes" class="size-7" /></span>
          <p class="mt-4 text-base font-semibold text-highlighted">{{ debounced || locationId !== 'all' || categoryId !== 'all' ? 'Nothing matches these filters' : 'No stock recorded yet' }}</p>
          <p class="mt-1 text-sm text-muted">Stock appears here once opening stock, purchases or adjustments are posted.</p>
          <UButton v-if="session.can('inventory.adjust.approve') && !debounced" to="/inventory/opening-stock" icon="i-lucide-package-plus" label="Record opening stock" class="mt-5" />
        </div>

        <template v-else>
          <div class="hidden md:block overflow-x-auto">
            <table class="w-full text-sm">
              <caption class="sr-only">Stock on hand</caption>
              <thead>
                <tr class="text-left text-muted border-b border-default">
                  <th class="px-6 py-4 font-medium">Product</th>
                  <th v-if="showLocation" class="px-4 py-4 font-medium">Location</th>
                  <th class="px-4 py-4 font-medium text-right">On hand</th>
                  <th v-if="canCost" class="px-4 py-4 font-medium text-right">Average cost</th>
                  <th v-if="canCost" class="px-4 py-4 font-medium text-right">Value</th>
                  <th class="px-6 py-4 font-medium">Level</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-default">
                <tr v-for="b in data.items" :key="`${b.productId}-${b.locationId}`" class="hover:bg-elevated/50 cursor-pointer" @click="router.push(`/products/${b.product.id}`)">
                  <td class="px-6 py-3">
                    <NuxtLink :to="`/products/${b.product.id}`" class="block min-w-0" @click.stop>
                      <span class="block font-medium text-highlighted truncate max-w-80">{{ b.product.name }}</span>
                      <span class="block text-xs text-muted font-mono">{{ b.product.sku }}</span>
                    </NuxtLink>
                  </td>
                  <td v-if="showLocation" class="px-4 py-3 text-muted">{{ b.location.branch.name }} · {{ b.location.name }}</td>
                  <td class="px-4 py-3 text-right tabular text-highlighted">{{ formatNumber(b.quantity, 3) }} {{ b.product.baseUnit.abbreviation }}</td>
                  <td v-if="canCost" class="px-4 py-3 text-right tabular text-muted">{{ money(b.averageCost) }}</td>
                  <td v-if="canCost" class="px-4 py-3 text-right tabular text-highlighted">{{ money(b.totalValue) }}</td>
                  <td class="px-6 py-3"><UBadge :color="level(b).color" variant="subtle" :label="level(b).label" /></td>
                </tr>
              </tbody>
            </table>
          </div>
          <ul class="md:hidden divide-y divide-default">
            <li v-for="b in data.items" :key="`${b.productId}-${b.locationId}`">
              <NuxtLink :to="`/products/${b.product.id}`" class="flex items-center gap-3 px-4 py-3">
                <span class="flex-1 min-w-0">
                  <span class="block text-sm font-medium text-highlighted truncate">{{ b.product.name }}</span>
                  <span class="block text-xs text-muted">{{ b.location.name }}<template v-if="canCost"> · {{ money(b.totalValue) }}</template></span>
                </span>
                <span class="text-sm tabular text-highlighted">{{ formatNumber(b.quantity, 3) }} {{ b.product.baseUnit.abbreviation }}</span>
              </NuxtLink>
            </li>
          </ul>
          <div v-if="data.pageCount > 1" class="flex items-center justify-between gap-3 px-6 py-4 border-t border-default">
            <span class="text-sm text-muted">Page {{ data.page }} of {{ data.pageCount }}</span>
            <UPagination v-model:page="page" :total="data.total" :items-per-page="data.pageSize" />
          </div>
        </template>
      </div>
    </template>
  </AppPage>
</template>
