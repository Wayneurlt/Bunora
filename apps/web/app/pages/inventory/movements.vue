<script setup lang="ts">
import type { MovementRow, Page, ProductDetail } from '~/types/inventory';
import { MOVEMENT_LABELS } from '~/types/inventory';

definePageMeta({ permissions: ['inventory.view'] });
useHead({ title: 'Stock movements · Bunora' });

const session = useSessionStore();
const route = useRoute();
const router = useRouter();
const canCost = computed(() => session.can('products.costs.view'));
const { data: locations } = useStockLocations();

const productId = ref(typeof route.query.productId === 'string' ? route.query.productId : '');
const search = ref('');
const debounced = refDebounced(search, 300);
const type = ref('all');
const locationId = ref('all');
const from = ref('');
const to = ref('');
const page = ref(1);
watch([debounced, type, locationId, from, to, productId], () => { page.value = 1; });

// Name of the product the ledger is narrowed to, for the filter chip.
const { data: product } = useAsyncData('movements-product', () => (productId.value ? useApi()<ProductDetail>(`/products/${productId.value}`) : Promise.resolve(null)), { watch: [productId] });
function clearProduct() {
  productId.value = '';
  router.replace({ query: {} });
}

const typeItems = [{ label: 'All movement types', value: 'all' }, ...Object.entries(MOVEMENT_LABELS).map(([value, label]) => ({ label, value }))];
const locationItems = computed(() => [{ label: 'All locations', value: 'all' }, ...locationOptions(locations.value.filter((l) => !session.branchId || l.branch.id === session.branchId))]);
const dateValid = computed(() => (!from.value && !to.value) || (!!from.value && !!to.value && from.value <= to.value));

const query = computed(() => ({
  page: page.value, pageSize: 50,
  search: debounced.value || undefined,
  productId: productId.value || undefined,
  type: type.value === 'all' ? undefined : type.value,
  locationId: locationId.value === 'all' ? undefined : locationId.value,
  branchId: session.branchId ?? undefined,
  ...(dateValid.value && from.value ? { from: from.value, to: to.value } : {}),
}));
const { data, status, error, refresh } = useAsyncData('inventory-movements', () => useApi()<Page<MovementRow>>('/inventory/movements', { query: query.value }), { watch: [query] });

const money = (v?: string | null) => formatMoney(v, session.currency);
const isIn = (m: MovementRow) => Number(m.quantity) > 0;
function sourceLink(m: MovementRow) {
  if (m.referenceType === 'StockAdjustment') return `/inventory/adjustments/${m.referenceId}`;
  return null;
}
function exportCsv() {
  downloadCsv('bunora-stock-movements.csv', [
    ['Date', 'Product', 'SKU', 'Location', 'Type', 'Quantity', 'Balance after', ...(canCost.value ? ['Unit cost', 'Total cost'] : []), 'Batch', 'Note', 'By'],
    ...(data.value?.items ?? []).map((m) => [m.occurredAt, m.product?.name, m.product?.sku, m.location.name, MOVEMENT_LABELS[m.type] ?? m.type, m.quantity, m.balanceAfter, ...(canCost.value ? [m.unitCost ?? '', m.totalCost ?? ''] : []), m.batchNumber ?? '', m.note ?? '', m.createdBy ?? '']),
  ]);
}
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="Stock movements" description="Every change to stock, in the order it happened. Movements cannot be edited or deleted.">
        <template #right>
          <UButton color="neutral" variant="outline" icon="i-lucide-download" label="Export" class="bg-default" :disabled="!data?.items.length" @click="exportCsv" />
        </template>
      </PageHeader>
    </template>

    <template #body>
      <div class="bunora-card overflow-hidden">
        <div class="flex flex-wrap items-center gap-2 px-5 sm:px-6 py-4 border-b border-default">
          <UBadge v-if="productId" color="primary" variant="subtle" size="lg" class="rounded-full gap-1.5 pr-1">
            {{ product?.name ?? 'One product' }}
            <UButton size="xs" color="primary" variant="ghost" icon="i-lucide-x" aria-label="Show all products" class="rounded-full" @click="clearProduct" />
          </UBadge>
          <UInput v-else v-model="search" icon="i-lucide-search" placeholder="Product name or SKU" class="w-full sm:w-64" aria-label="Search movements" />
          <USelect v-model="type" :items="typeItems" value-key="value" class="w-full sm:w-48" aria-label="Movement type" />
          <USelect v-model="locationId" :items="locationItems" value-key="value" class="w-full sm:w-56" aria-label="Location" />
          <div class="flex items-center gap-2 sm:ml-auto">
            <UInput v-model="from" type="date" aria-label="From date" class="w-40" :color="dateValid ? undefined : 'error'" />
            <span class="text-muted text-sm">to</span>
            <UInput v-model="to" type="date" aria-label="To date" class="w-40" :color="dateValid ? undefined : 'error'" />
          </div>
        </div>

        <UAlert v-if="error" class="m-5" color="error" variant="subtle" icon="i-lucide-circle-alert" title="Movements could not be loaded" :description="toApiError(error).message" :actions="[{ label: 'Try again', onClick: () => refresh() }]" />
        <div v-else-if="status === 'pending' && !data" class="p-6 space-y-3"><USkeleton v-for="i in 8" :key="i" class="h-12 rounded-lg" /></div>
        <div v-else-if="!data?.items.length" class="px-6 py-16 text-center">
          <span class="mx-auto size-14 rounded-full bg-primary/10 text-primary grid place-items-center"><UIcon name="i-lucide-arrow-left-right" class="size-7" /></span>
          <p class="mt-4 text-base font-semibold text-highlighted">No movements found</p>
          <p class="mt-1 text-sm text-muted">Opening stock, sales, purchases and adjustments all appear here.</p>
        </div>

        <template v-else>
          <div class="hidden md:block overflow-x-auto">
            <table class="w-full text-sm">
              <caption class="sr-only">Stock movements</caption>
              <thead>
                <tr class="text-left text-muted border-b border-default">
                  <th class="px-6 py-4 font-medium">Date</th>
                  <th class="px-4 py-4 font-medium">Product</th>
                  <th class="px-4 py-4 font-medium">Movement</th>
                  <th class="px-4 py-4 font-medium text-right">Quantity</th>
                  <th class="px-4 py-4 font-medium text-right">Balance</th>
                  <th v-if="canCost" class="px-4 py-4 font-medium text-right">Value</th>
                  <th class="px-6 py-4 font-medium">By</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-default">
                <tr v-for="m in data.items" :key="m.id" class="hover:bg-elevated/50">
                  <td class="px-6 py-3 whitespace-nowrap text-muted">{{ formatDateTime(m.occurredAt) }}</td>
                  <td class="px-4 py-3">
                    <NuxtLink v-if="m.product" :to="`/products/${m.product.id}`" class="block hover:text-primary">
                      <span class="block font-medium text-highlighted truncate max-w-64">{{ m.product.name }}</span>
                      <span class="block text-xs text-muted">{{ m.location.name }}<template v-if="m.batchNumber"> · batch {{ m.batchNumber }}</template></span>
                    </NuxtLink>
                  </td>
                  <td class="px-4 py-3">
                    <span class="inline-flex items-center gap-2">
                      <span class="size-7 rounded-full grid place-items-center" :class="isIn(m) ? 'bg-emerald-500/10 text-emerald-600' : 'bg-rose-500/10 text-rose-600'">
                        <UIcon :name="isIn(m) ? 'i-lucide-arrow-down-left' : 'i-lucide-arrow-up-right'" class="size-3.5" />
                      </span>
                      <span>
                        <NuxtLink v-if="sourceLink(m)" :to="sourceLink(m)!" class="text-highlighted hover:text-primary">{{ MOVEMENT_LABELS[m.type] ?? m.type }}</NuxtLink>
                        <span v-else class="text-highlighted">{{ MOVEMENT_LABELS[m.type] ?? m.type }}</span>
                        <span v-if="m.note" class="block text-xs text-muted truncate max-w-56">{{ m.note }}</span>
                      </span>
                    </span>
                  </td>
                  <td class="px-4 py-3 text-right tabular font-medium" :class="isIn(m) ? 'text-emerald-600 dark:text-emerald-400' : 'text-highlighted'">
                    {{ isIn(m) ? '+' : '' }}{{ formatNumber(m.quantity, 3) }} {{ m.product?.baseUnit.abbreviation }}
                  </td>
                  <td class="px-4 py-3 text-right tabular text-muted">{{ formatNumber(m.balanceAfter, 3) }}</td>
                  <td v-if="canCost" class="px-4 py-3 text-right tabular text-muted">{{ money(m.totalCost) }}</td>
                  <td class="px-6 py-3 text-muted">{{ m.createdBy ?? 'System' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <ul class="md:hidden divide-y divide-default">
            <li v-for="m in data.items" :key="m.id" class="flex items-center gap-3 px-4 py-3">
              <span class="size-9 shrink-0 rounded-full grid place-items-center" :class="isIn(m) ? 'bg-emerald-500/10 text-emerald-600' : 'bg-rose-500/10 text-rose-600'">
                <UIcon :name="isIn(m) ? 'i-lucide-arrow-down-left' : 'i-lucide-arrow-up-right'" class="size-4" />
              </span>
              <span class="flex-1 min-w-0">
                <span class="block text-sm font-medium text-highlighted truncate">{{ m.product?.name }}</span>
                <span class="block text-xs text-muted">{{ MOVEMENT_LABELS[m.type] ?? m.type }} · {{ formatDate(m.occurredAt) }}</span>
              </span>
              <span class="text-sm tabular" :class="isIn(m) ? 'text-emerald-600' : 'text-highlighted'">{{ isIn(m) ? '+' : '' }}{{ formatNumber(m.quantity, 3) }}</span>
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
