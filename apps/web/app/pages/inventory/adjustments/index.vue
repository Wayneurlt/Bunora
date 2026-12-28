<script setup lang="ts">
import type { AdjustmentRow, Page } from '~/types/inventory';
import { ADJ_STATUS, REASON_LABELS } from '~/types/inventory';

definePageMeta({ permissions: ['inventory.adjust', 'inventory.adjust.approve', 'inventory.view'] });
useHead({ title: 'Stock adjustments · Bunora' });

const session = useSessionStore();
const route = useRoute();
const router = useRouter();

const status = ref(typeof route.query.status === 'string' ? route.query.status : 'all');
const search = ref('');
const debounced = refDebounced(search, 300);
const reason = ref('all');
const page = ref(1);
watch([status, debounced, reason], () => {
  page.value = 1;
  router.replace({ query: status.value !== 'all' ? { status: status.value } : {} });
});

const statusTabs = [
  { label: 'All', value: 'all' },
  { label: 'Awaiting approval', value: 'PENDING_APPROVAL' },
  { label: 'Posted', value: 'POSTED' },
  { label: 'Rejected', value: 'REJECTED' },
];
const reasonItems = [{ label: 'All reasons', value: 'all' }, ...['DAMAGE', 'EXPIRY', 'LOSS', 'CORRECTION', 'OPENING'].map((v) => ({ label: REASON_LABELS[v]!, value: v }))];

const query = computed(() => ({
  page: page.value, pageSize: 25,
  search: debounced.value || undefined,
  status: status.value === 'all' ? undefined : status.value,
  reason: reason.value === 'all' ? undefined : reason.value,
  branchId: session.branchId ?? undefined,
}));
const { data, status: loadStatus, error, refresh } = useAsyncData('inventory-adjustments', () => useApi()<Page<AdjustmentRow>>('/inventory/adjustments', { query: query.value }), { watch: [query] });

const reasonIcon: Record<string, string> = { DAMAGE: 'i-lucide-package-x', EXPIRY: 'i-lucide-calendar-x', LOSS: 'i-lucide-search-x', CORRECTION: 'i-lucide-pencil-ruler', OPENING: 'i-lucide-package-plus', STOCK_COUNT: 'i-lucide-clipboard-check' };
const reasonTint: Record<string, string> = { DAMAGE: 'bg-rose-500/10 text-rose-600', EXPIRY: 'bg-amber-500/10 text-amber-600', LOSS: 'bg-violet-500/10 text-violet-600', CORRECTION: 'bg-sky-500/10 text-sky-600', OPENING: 'bg-emerald-500/10 text-emerald-600', STOCK_COUNT: 'bg-sky-500/10 text-sky-600' };
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="Stock adjustments" description="Write-offs and corrections. Large or unapproved changes wait for a manager before they touch stock.">
        <template #right>
          <UButton v-if="session.can('inventory.adjust') && session.can('inventory.adjust.approve')" to="/inventory/opening-stock" color="neutral" variant="outline" class="bg-default" icon="i-lucide-package-plus" label="Opening stock" />
          <UButton v-if="session.can('inventory.adjust')" to="/inventory/adjustments/new" icon="i-lucide-plus" label="New adjustment" />
        </template>
      </PageHeader>
      <PageToolbar>
        <template #left>
          <UTabs v-model="status" :items="statusTabs" variant="pill" :content="false" :ui="{ list: 'bg-default p-1.5 w-auto', trigger: 'px-4 flex-none' }" />
        </template>
        <template #right>
          <UInput v-model="search" icon="i-lucide-search" placeholder="Number or note" class="w-full sm:w-56" aria-label="Search adjustments" />
          <USelect v-model="reason" :items="reasonItems" value-key="value" class="w-44" aria-label="Reason" />
        </template>
      </PageToolbar>
    </template>

    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" title="Adjustments could not be loaded" :description="toApiError(error).message" :actions="[{ label: 'Try again', onClick: () => refresh() }]" />
      <div v-else class="bunora-card overflow-hidden">
        <div v-if="loadStatus === 'pending' && !data" class="p-6 space-y-3"><USkeleton v-for="i in 6" :key="i" class="h-14 rounded-lg" /></div>
        <div v-else-if="!data?.items.length" class="px-6 py-16 text-center">
          <span class="mx-auto size-14 rounded-full bg-primary/10 text-primary grid place-items-center"><UIcon name="i-lucide-sliders-horizontal" class="size-7" /></span>
          <p class="mt-4 text-base font-semibold text-highlighted">{{ status === 'PENDING_APPROVAL' ? 'Nothing is waiting for approval' : 'No adjustments found' }}</p>
          <p class="mt-1 text-sm text-muted">Record damaged, expired or missing stock with a new adjustment.</p>
        </div>
        <ul v-else class="divide-y divide-default">
          <li v-for="a in data.items" :key="a.id">
            <NuxtLink :to="`/inventory/adjustments/${a.id}`" class="flex items-center gap-4 px-5 sm:px-6 py-4 hover:bg-elevated/50">
              <span class="size-11 shrink-0 rounded-full grid place-items-center" :class="reasonTint[a.reason] ?? 'bg-elevated text-muted'">
                <UIcon :name="reasonIcon[a.reason] ?? 'i-lucide-sliders-horizontal'" class="size-5" />
              </span>
              <span class="flex-1 min-w-0">
                <span class="flex items-center gap-2">
                  <span class="font-medium text-highlighted">{{ REASON_LABELS[a.reason] ?? a.reason }}</span>
                  <span class="text-xs font-mono text-muted">{{ a.number }}</span>
                </span>
                <span class="block text-sm text-muted truncate">
                  {{ a.itemCount }} {{ a.itemCount === 1 ? 'product' : 'products' }} · {{ a.location.branch.name }} · {{ a.location.name }}<template v-if="a.requestedBy"> · by {{ a.requestedBy }}</template>
                </span>
              </span>
              <span class="hidden sm:block text-sm text-muted whitespace-nowrap">{{ formatDate(a.createdAt) }}</span>
              <UBadge :color="ADJ_STATUS[a.status]?.color ?? 'neutral'" variant="subtle" :label="ADJ_STATUS[a.status]?.label ?? a.status" />
              <UIcon name="i-lucide-chevron-right" class="size-4 text-dimmed hidden sm:block" />
            </NuxtLink>
          </li>
        </ul>
        <div v-if="data && data.pageCount > 1" class="flex items-center justify-between gap-3 px-6 py-4 border-t border-default">
          <span class="text-sm text-muted">Page {{ data.page }} of {{ data.pageCount }}</span>
          <UPagination v-model:page="page" :total="data.total" :items-per-page="data.pageSize" />
        </div>
      </div>
    </template>
  </AppPage>
</template>
