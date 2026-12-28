<script setup lang="ts">
import type { Page, ProductRow } from '~/types/inventory';
import { STOCK_STATUS } from '~/types/inventory';

definePageMeta({ permissions: ['products.view', 'inventory.view'] });
useHead({ title: 'Products · Bunora' });

const session = useSessionStore();
const route = useRoute();
const router = useRouter();
const { data: categories } = useCategories();
const canCost = computed(() => session.can('products.costs.view'));

const search = ref(typeof route.query.search === 'string' ? route.query.search : '');
const debounced = refDebounced(search, 300);
const stock = ref<string>(typeof route.query.stock === 'string' ? route.query.stock : 'all');
const categoryId = ref<string>('all');
const status = ref<string>('active');
const page = ref(1);
const sort = ref<{ field: string; order: 'asc' | 'desc' }>({ field: 'name', order: 'asc' });
watch([debounced, stock, categoryId, status], () => {
  page.value = 1;
  router.replace({ query: { ...(debounced.value ? { search: debounced.value } : {}), ...(stock.value !== 'all' ? { stock: stock.value } : {}) } });
});

const query = computed(() => ({
  page: page.value, pageSize: 25, sort: sort.value.field, order: sort.value.order,
  search: debounced.value || undefined,
  stock: stock.value === 'all' ? undefined : stock.value,
  categoryId: categoryId.value === 'all' ? undefined : categoryId.value,
  status: status.value === 'active' ? undefined : status.value,
  branchId: session.branchId ?? undefined,
}));
const { data, status: loadStatus, error, refresh } = useAsyncData('products', () => useApi()<Page<ProductRow>>('/products', { query: query.value }), { watch: [query] });

const stockTabs = [
  { label: 'All products', value: 'all' },
  { label: 'In stock', value: 'in' },
  { label: 'Low stock', value: 'low' },
  { label: 'Out of stock', value: 'out' },
];
const categoryItems = computed(() => [{ label: 'All categories', value: 'all' }, ...categoryOptions(categories.value, { topLevelOnly: true })]);
const statusItems = [{ label: 'Active & inactive', value: 'active' }, { label: 'Active only', value: 'ACTIVE' }, { label: 'Inactive', value: 'INACTIVE' }, { label: 'Archived', value: 'ARCHIVED' }, { label: 'Everything', value: 'ALL' }];

function sortBy(field: string) {
  sort.value = { field, order: sort.value.field === field && sort.value.order === 'asc' ? 'desc' : 'asc' };
}
const sortIcon = (field: string) => (sort.value.field !== field ? 'i-lucide-chevrons-up-down' : sort.value.order === 'asc' ? 'i-lucide-arrow-up' : 'i-lucide-arrow-down');
const money = (v?: string | null) => formatMoney(v, session.currency);
const tints = ['bg-sky-500/10 text-sky-600', 'bg-violet-500/10 text-violet-600', 'bg-amber-500/10 text-amber-600', 'bg-emerald-500/10 text-emerald-600', 'bg-rose-500/10 text-rose-600'];
const tint = (id: string) => tints[parseInt(id.slice(0, 2), 16) % tints.length];

function exportCsv() {
  const rows = data.value?.items ?? [];
  downloadCsv('bunora-products.csv', [
    ['Name', 'SKU', 'Barcode', 'Category', 'Retail price', 'Wholesale price', ...(canCost.value ? ['Cost price'] : []), 'On hand', 'Unit', 'Status'],
    ...rows.map((p) => [p.name, p.sku, p.barcode ?? '', p.category?.name ?? '', p.retailPrice, p.wholesalePrice ?? '', ...(canCost.value ? [p.costPrice ?? ''] : []), p.onHand, p.baseUnit.abbreviation, p.status]),
  ]);
}
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="Products" :description="data ? `${formatNumber(data.total)} ${data.total === 1 ? 'product' : 'products'}${session.currentBranch ? ` · stock at ${session.currentBranch.name}` : ''}` : undefined">
        <template #right>
          <UButton color="neutral" variant="outline" icon="i-lucide-download" label="Export" class="bg-default" :disabled="!data?.items.length" @click="exportCsv" />
          <UButton v-if="session.can('products.manage')" to="/products/new" icon="i-lucide-plus" label="Add product" />
        </template>
      </PageHeader>
      <PageToolbar>
        <template #left>
          <UTabs v-model="stock" :items="stockTabs" variant="pill" :content="false" :ui="{ list: 'bg-default p-1.5 w-auto', trigger: 'px-4 flex-none' }" />
        </template>
        <template #right>
          <UInput v-model="search" icon="i-lucide-search" placeholder="Name, SKU or barcode" class="w-full sm:w-64" aria-label="Search products" />
          <USelect v-model="categoryId" :items="categoryItems" value-key="value" class="w-44" aria-label="Category" />
          <USelect v-model="status" :items="statusItems" value-key="value" class="w-44" aria-label="Status" />
        </template>
      </PageToolbar>
    </template>

    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" title="Products could not be loaded" :description="toApiError(error).message" :actions="[{ label: 'Try again', onClick: () => refresh() }]" />

      <div v-else class="bunora-card overflow-hidden">
        <div v-if="loadStatus === 'pending' && !data" class="p-6 space-y-3"><USkeleton v-for="i in 8" :key="i" class="h-14 rounded-lg" /></div>

        <div v-else-if="!data?.items.length" class="px-6 py-16 text-center">
          <span class="mx-auto size-14 rounded-full bg-primary/10 text-primary grid place-items-center"><UIcon name="i-lucide-package-search" class="size-7" /></span>
          <p class="mt-4 text-base font-semibold text-highlighted">{{ debounced || stock !== 'all' || categoryId !== 'all' ? 'No products match these filters' : 'No products yet' }}</p>
          <p class="mt-1 text-sm text-muted">{{ debounced || stock !== 'all' || categoryId !== 'all' ? 'Try a different search or filter.' : 'Add your first product, then record its opening stock.' }}</p>
          <UButton v-if="session.can('products.manage') && !debounced && stock === 'all'" to="/products/new" icon="i-lucide-plus" label="Add product" class="mt-5" />
        </div>

        <template v-else>
          <!-- Desktop table -->
          <div class="hidden md:block overflow-x-auto">
            <table class="w-full text-sm">
              <caption class="sr-only">Products</caption>
              <thead>
                <tr class="text-left text-muted border-b border-default">
                  <th class="px-6 py-4 font-medium"><button type="button" class="inline-flex items-center gap-1 hover:text-highlighted" @click="sortBy('name')">Product <UIcon :name="sortIcon('name')" class="size-3.5" /></button></th>
                  <th class="px-4 py-4 font-medium">Category</th>
                  <th class="px-4 py-4 font-medium text-right"><button type="button" class="inline-flex items-center gap-1 hover:text-highlighted" @click="sortBy('retailPrice')">Retail price <UIcon :name="sortIcon('retailPrice')" class="size-3.5" /></button></th>
                  <th class="px-4 py-4 font-medium text-right">On hand</th>
                  <th v-if="canCost" class="px-4 py-4 font-medium text-right">Stock value</th>
                  <th class="px-6 py-4 font-medium">Status</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-default">
                <tr v-for="p in data.items" :key="p.id" class="hover:bg-elevated/50 cursor-pointer" @click="router.push(`/products/${p.id}`)">
                  <td class="px-6 py-3">
                    <NuxtLink :to="`/products/${p.id}`" class="flex items-center gap-3 min-w-0" @click.stop>
                      <span class="size-11 shrink-0 rounded-lg grid place-items-center text-sm font-semibold" :class="tint(p.id)">{{ initials(p.name) }}</span>
                      <span class="min-w-0">
                        <span class="block font-medium text-highlighted truncate max-w-72">{{ p.name }}</span>
                        <span class="block text-xs text-muted font-mono">{{ p.sku }}<template v-if="p.barcode"> · {{ p.barcode }}</template></span>
                      </span>
                    </NuxtLink>
                  </td>
                  <td class="px-4 py-3 text-muted">{{ p.category?.name ?? '—' }}</td>
                  <td class="px-4 py-3 text-right tabular text-highlighted">{{ money(p.retailPrice) }}</td>
                  <td class="px-4 py-3 text-right">
                    <span class="tabular text-highlighted">{{ p.trackInventory ? `${formatNumber(p.onHand)} ${p.baseUnit.abbreviation}` : '—' }}</span>
                  </td>
                  <td v-if="canCost" class="px-4 py-3 text-right tabular text-muted">{{ p.trackInventory ? money(p.stockValue) : '—' }}</td>
                  <td class="px-6 py-3">
                    <div class="flex flex-wrap gap-1.5">
                      <UBadge :color="STOCK_STATUS[p.stockStatus].color" variant="subtle" :label="STOCK_STATUS[p.stockStatus].label" />
                      <UBadge v-if="p.status !== 'ACTIVE'" color="neutral" variant="outline" :label="p.status === 'ARCHIVED' ? 'Archived' : 'Inactive'" />
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <!-- Mobile cards -->
          <ul class="md:hidden divide-y divide-default">
            <li v-for="p in data.items" :key="p.id">
              <NuxtLink :to="`/products/${p.id}`" class="flex items-center gap-3 px-4 py-3">
                <span class="size-11 shrink-0 rounded-lg grid place-items-center text-sm font-semibold" :class="tint(p.id)">{{ initials(p.name) }}</span>
                <span class="flex-1 min-w-0">
                  <span class="block text-sm font-medium text-highlighted truncate">{{ p.name }}</span>
                  <span class="block text-xs text-muted">{{ money(p.retailPrice) }} · {{ p.trackInventory ? `${formatNumber(p.onHand)} ${p.baseUnit.abbreviation}` : 'not tracked' }}</span>
                </span>
                <UBadge :color="STOCK_STATUS[p.stockStatus].color" variant="subtle" :label="STOCK_STATUS[p.stockStatus].label" size="sm" />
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
