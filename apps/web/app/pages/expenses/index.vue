<script setup lang="ts">
import type { ExpenseContext, ExpensePage } from '~/types/expenses';

definePageMeta({ permissions: ['expenses.view', 'expenses.create'] });
useHead({ title: 'Expenses · Bunora' });

const session = useSessionStore();
const canView = computed(() => session.can('expenses.view'));
const canRecord = computed(() => session.can('expenses.create'));
const search = ref('');
const debounced = refDebounced(search, 300);
const range = ref('month');
const categoryId = ref<string>('all');
const showCancelled = ref(false);
const page = ref(1);
watch([debounced, range, categoryId, showCancelled], () => { page.value = 1; });

const ranges = [
  { label: 'Today', value: 'today' },
  { label: 'Last 7 days', value: 'week' },
  { label: 'This month', value: 'month' },
  { label: 'Last month', value: 'lastmonth' },
  { label: 'This year', value: 'year' },
  { label: 'All time', value: 'all' },
];
const dates = computed(() => {
  const today = todayYmd();
  const monthStart = `${today.slice(0, 8)}01`;
  const lastMonthEnd = shiftYmd(monthStart, -1);
  switch (range.value) {
    case 'today': return { from: today, to: today };
    case 'week': return { from: shiftYmd(today, -6), to: today };
    case 'month': return { from: monthStart, to: today };
    case 'lastmonth': return { from: `${lastMonthEnd.slice(0, 8)}01`, to: lastMonthEnd };
    case 'year': return { from: `${today.slice(0, 4)}-01-01`, to: today };
    default: return {};
  }
});

const { data: ctx } = useAsyncData('expense-context', () => useApi()<ExpenseContext>('/expenses/context'));
const categoryItems = computed(() => [{ label: 'All categories', value: 'all' }, ...(ctx.value?.categories ?? []).map((c) => ({ label: c.name, value: c.id }))]);
const query = computed(() => ({
  search: debounced.value || undefined, branchId: session.branchId ?? undefined, ...dates.value,
  categoryId: categoryId.value === 'all' ? undefined : categoryId.value,
  status: showCancelled.value ? undefined : 'POSTED', page: page.value, pageSize: 25,
}));
const { data, status, error, refresh } = useAsyncData(
  'expenses',
  () => (canView.value ? useApi()<ExpensePage>('/expenses', { query: query.value }) : Promise.resolve(null)),
  { watch: [query] },
);
const rangeLabel = computed(() => ranges.find((r) => r.value === range.value)?.label.toLowerCase() ?? '');
const loading = computed(() => status.value === 'pending' && !data.value);
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="Expenses" description="Running costs such as rent, electricity, water and salaries. Each one is paid from an account and shows on the income statement.">
        <template #right>
          <UButton v-if="canRecord" to="/expenses/new" icon="i-lucide-plus" label="Record expense" />
        </template>
      </PageHeader>
    </template>

    <template #body>
      <UAlert v-if="!canView" color="neutral" variant="subtle" icon="i-lucide-eye-off" title="You can record expenses" description="Seeing the list of expenses needs the “View expenses” permission." />
      <template v-else>
        <div class="grid grid-cols-2 xl:grid-cols-4 gap-4 lg:gap-5">
          <StatTile label="Spent" :value="formatMoney(data?.summary.total ?? 0)" icon="i-lucide-wallet-cards" :hint="range === 'all' ? 'All time' : `For ${rangeLabel}`" :loading="loading" />
          <StatTile label="Expenses recorded" :value="formatNumber(data?.summary.count ?? 0)" icon="i-lucide-receipt-text" hint="Not counting cancelled ones" :loading="loading" />
          <StatTile label="Biggest category" :value="data?.summary.topCategory?.name ?? '—'" icon="i-lucide-chart-pie" :hint="data?.summary.topCategory ? formatMoney(data.summary.topCategory.total) : undefined" :loading="loading" />
          <StatTile v-if="ctx?.vatRegistered" label="VAT you can claim" :value="formatMoney(data?.summary.vat ?? 0)" icon="i-lucide-landmark" hint="From tax invoices" :loading="loading" />
          <StatTile v-else label="Average expense" :value="formatMoney(data?.summary.count ? Number(data.summary.total) / data.summary.count : 0)" icon="i-lucide-calculator" :loading="loading" />
        </div>

        <PageToolbar>
          <template #left>
            <USwitch v-model="showCancelled" label="Show cancelled" />
          </template>
          <template #right>
            <UInput v-model="search" icon="i-lucide-search" placeholder="Description, number or reference" class="w-full sm:w-64" aria-label="Search expenses" />
            <USelect v-model="categoryId" :items="categoryItems" value-key="value" class="w-44" aria-label="Category" />
            <USelect v-model="range" :items="ranges" value-key="value" class="w-40" icon="i-lucide-calendar" aria-label="Period" />
          </template>
        </PageToolbar>

        <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" title="Expenses could not be loaded" :description="toApiError(error).message" :actions="[{ label: 'Try again', onClick: () => refresh() }]" />
        <div v-else class="bunora-card overflow-hidden">
          <div v-if="loading" class="p-6 space-y-3"><USkeleton v-for="i in 6" :key="i" class="h-12 rounded-lg" /></div>
          <div v-else-if="!data?.items.length" class="px-6 py-16 text-center">
            <span class="mx-auto size-14 rounded-full bg-primary/10 text-primary grid place-items-center"><UIcon name="i-lucide-wallet-cards" class="size-7" /></span>
            <p class="mt-4 text-base font-semibold text-highlighted">No expenses {{ range === 'all' ? 'yet' : `for ${rangeLabel}` }}</p>
            <p class="mt-1 text-sm text-muted">Record rent, electricity, water, salaries and other costs as you pay them.</p>
            <UButton v-if="canRecord" to="/expenses/new" class="mt-5" icon="i-lucide-plus" label="Record expense" />
          </div>
          <div v-else class="overflow-x-auto">
            <table class="w-full text-sm">
              <thead>
                <tr class="text-left text-muted border-b border-default">
                  <th scope="col" class="font-medium px-5 sm:px-6 py-3">Expense</th>
                  <th scope="col" class="font-medium px-3 py-3">Date</th>
                  <th scope="col" class="font-medium px-3 py-3">Category</th>
                  <th scope="col" class="font-medium px-3 py-3 hidden lg:table-cell">Paid from</th>
                  <th scope="col" class="font-medium px-3 py-3 hidden xl:table-cell">Branch</th>
                  <th scope="col" class="font-medium px-5 sm:px-6 py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-default">
                <tr v-for="r in data.items" :key="r.id" class="hover:bg-elevated/50 cursor-pointer" :class="r.status === 'CANCELLED' ? 'text-dimmed' : ''" @click="navigateTo(`/expenses/${r.id}`)">
                  <td class="px-5 sm:px-6 py-3.5 max-w-80">
                    <NuxtLink :to="`/expenses/${r.id}`" class="font-medium hover:text-primary block truncate" :class="r.status === 'CANCELLED' ? 'line-through' : 'text-highlighted'" @click.stop>{{ r.description }}</NuxtLink>
                    <span class="block text-xs text-muted"><span class="font-mono">{{ r.number }}</span><template v-if="r.reference"> · Ref. {{ r.reference }}</template></span>
                  </td>
                  <td class="px-3 py-3.5 whitespace-nowrap text-muted">{{ formatDate(r.date) }}</td>
                  <td class="px-3 py-3.5">
                    <span class="inline-flex rounded-full bg-elevated px-2.5 py-0.5 text-xs font-medium">{{ r.category.name }}</span>
                    <UBadge v-if="r.status === 'CANCELLED'" color="neutral" variant="subtle" label="Cancelled" class="ml-1.5" />
                  </td>
                  <td class="px-3 py-3.5 hidden lg:table-cell text-muted">{{ r.paidFrom ?? '—' }}</td>
                  <td class="px-3 py-3.5 hidden xl:table-cell text-muted">{{ r.branch.name }}</td>
                  <td class="px-5 sm:px-6 py-3.5 text-right tabular font-medium" :class="r.status === 'CANCELLED' ? 'line-through' : 'text-highlighted'">{{ formatMoney(r.total) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-if="data && data.pageCount > 1" class="flex items-center justify-between gap-3 px-6 py-4 border-t border-default">
            <span class="text-sm text-muted">Page {{ data.page }} of {{ data.pageCount }} · {{ formatNumber(data.total) }} expenses</span>
            <UPagination v-model:page="page" :total="data.total" :items-per-page="data.pageSize" />
          </div>
        </div>
      </template>
    </template>
  </AppPage>
</template>
