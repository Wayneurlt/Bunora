<script setup lang="ts">
import { PAYMENT_METHOD_LABELS } from '@bunora/shared';
import type { Page } from '~/types/inventory';
import type { CashCountRow, CashDay } from '~/types/sales';
import { METHOD_ICONS } from '~/types/sales';

definePageMeta({ permissions: ['shifts.manage', 'shifts.supervise'] });
useHead({ title: 'Cash count · Bunora' });

const session = useSessionStore();
const toast = useToast();
const toastError = useApiErrorToast();
const api = useApi();

const branches = computed(() => session.me?.branches ?? []);
const branchId = ref<string | undefined>(session.branchId ?? branches.value[0]?.id);
watch(() => session.branchId, (id) => { if (id) branchId.value = id; });
const date = ref(todayYmd());

const dayKey = computed(() => `cash-day-${branchId.value}-${date.value}`);
const { data: day, status: dayStatus, error: dayError, refresh: refreshDay } = useAsyncData(
  () => dayKey.value,
  () => (branchId.value ? api<CashDay>('/cash-counts/day', { query: { branchId: branchId.value, date: date.value } }) : Promise.resolve(null)),
  { watch: [dayKey] },
);

const page = ref(1);
const listQuery = computed(() => ({ page: page.value, pageSize: 20, branchId: session.branchId ?? undefined }));
const { data: history, status: historyStatus, refresh: refreshHistory } = useAsyncData('cash-counts', () => api<Page<CashCountRow>>('/cash-counts', { query: listQuery.value }), { watch: [listQuery] });

const counted = ref<number | undefined>();
const notes = ref('');
watch(dayKey, () => { counted.value = undefined; notes.value = ''; });
const variance = computed(() => (counted.value === undefined || !day.value ? null : Math.round((counted.value - Number(day.value.expectedCash)) * 100) / 100));
const saving = ref(false);

async function save() {
  if (!day.value || !branchId.value) return;
  if (counted.value === undefined) return void toast.add({ title: 'Enter the cash counted', color: 'warning', icon: 'i-lucide-circle-alert' });
  if (variance.value !== 0 && !notes.value.trim()) return void toast.add({ title: 'Explain the difference', description: 'Add a note about why the cash is over or short.', color: 'warning', icon: 'i-lucide-circle-alert' });
  saving.value = true;
  try {
    day.value = await api<CashDay>('/cash-counts', { method: 'POST', body: { branchId: branchId.value, date: date.value, countedCash: counted.value.toFixed(2), notes: notes.value || undefined } });
    const v = Number(day.value.count?.variance ?? 0);
    toast.add({ title: 'Cash count saved', description: v === 0 ? 'The cash balances.' : v > 0 ? `Over by ${formatMoney(v)}.` : `Short by ${formatMoney(-v)}.`, color: v === 0 ? 'success' : 'warning', icon: v === 0 ? 'i-lucide-circle-check' : 'i-lucide-triangle-alert' });
    refreshHistory();
  } catch (e) {
    toastError(e, 'Cash count not saved');
  } finally {
    saving.value = false;
  }
}

const varianceTone = (v: string | number) => (Number(v) === 0 ? 'text-emerald-600' : Number(v) > 0 ? 'text-sky-600' : 'text-rose-600');
const varianceText = (v: string | number) => (Number(v) === 0 ? 'Balanced' : `${Number(v) > 0 ? 'Over' : 'Short'} ${formatMoney(Math.abs(Number(v)))}`);
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="Cash count" description="At the end of the day, count the cash from that day’s sales. Any shortage or excess is recorded in the books.">
        <template #right>
          <UButton v-if="session.can('pos.access')" to="/pos" color="neutral" variant="outline" class="bg-default" icon="i-lucide-scan-barcode" label="Record sales" />
        </template>
      </PageHeader>
      <PageToolbar>
        <template #left>
          <USelect v-if="branches.length > 1" v-model="branchId" :items="branches.map((b) => ({ label: b.name, value: b.id }))" value-key="value" icon="i-lucide-store" class="w-56" aria-label="Branch" />
          <UInput v-model="date" type="date" :max="todayYmd()" icon="i-lucide-calendar" class="w-44" aria-label="Day" />
        </template>
      </PageToolbar>
    </template>

    <template #body>
      <UAlert v-if="dayError" color="error" variant="subtle" icon="i-lucide-circle-alert" title="The day could not be loaded" :description="toApiError(dayError).message" :actions="[{ label: 'Try again', onClick: () => refreshDay() }]" />
      <USkeleton v-else-if="dayStatus === 'pending' && !day" class="h-72 rounded-2xl" />
      <div v-else-if="day" class="grid xl:grid-cols-[minmax(0,1fr)_420px] gap-5 items-start">
        <section class="bunora-card p-5 sm:p-6">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 class="text-lg font-semibold text-highlighted">{{ day.branch.name }}</h2>
              <p class="text-sm text-muted">{{ formatDate(day.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) }}</p>
            </div>
            <UButton :to="{ path: '/sales', query: { from: day.date, to: day.date } }" color="neutral" variant="ghost" size="sm" trailing-icon="i-lucide-arrow-right" label="See sales" />
          </div>
          <div class="mt-5 grid grid-cols-2 lg:grid-cols-3 gap-3">
            <div class="rounded-xl bg-elevated/60 px-4 py-3"><p class="text-xs text-muted">Sales recorded</p><p class="mt-1 font-semibold tabular text-highlighted">{{ day.salesCount }} · {{ formatMoney(day.salesTotal) }}</p></div>
            <div class="rounded-xl bg-elevated/60 px-4 py-3"><p class="text-xs text-muted">On customer accounts</p><p class="mt-1 font-semibold tabular text-highlighted">{{ formatMoney(day.onAccount) }}</p></div>
            <div v-if="Number(day.paidSuppliers) > 0" class="rounded-xl bg-elevated/60 px-4 py-3"><p class="text-xs text-muted">Paid to suppliers from the till</p><p class="mt-1 font-semibold tabular text-highlighted">− {{ formatMoney(day.paidSuppliers) }}</p></div>
            <div v-if="Number(day.paidExpenses) > 0" class="rounded-xl bg-elevated/60 px-4 py-3"><p class="text-xs text-muted">Expenses paid from the till</p><p class="mt-1 font-semibold tabular text-highlighted">− {{ formatMoney(day.paidExpenses) }}</p></div>
            <div class="rounded-xl bg-primary/10 px-4 py-3 col-span-2 lg:col-span-1"><p class="text-xs text-primary">Cash expected</p><p class="mt-1 text-lg font-semibold tabular text-highlighted">{{ formatMoney(day.expectedCash) }}</p></div>
          </div>
          <h3 class="mt-6 text-sm font-medium text-highlighted">Takings by method</h3>
          <p v-if="!day.takings.length" class="mt-2 text-sm text-muted">No payments recorded for this day yet.</p>
          <ul v-else class="mt-2 grid sm:grid-cols-2 gap-2">
            <li v-for="t in day.takings" :key="t.method" class="flex items-center gap-3 rounded-xl ring-1 ring-default px-3 py-2.5">
              <UIcon :name="METHOD_ICONS[t.method] ?? 'i-lucide-wallet'" class="size-4.5 text-muted" />
              <span class="flex-1 text-sm">{{ PAYMENT_METHOD_LABELS[t.method] ?? t.method }}</span>
              <span class="text-sm font-medium tabular">{{ formatMoney(t.amount) }}</span>
            </li>
          </ul>
        </section>

        <section class="bunora-card p-5 sm:p-6">
          <template v-if="day.count">
            <div class="flex items-center gap-3">
              <span class="size-10 rounded-full grid place-items-center" :class="Number(day.count.variance) === 0 ? 'bg-emerald-500/10 text-emerald-600' : 'bg-amber-500/10 text-amber-600'">
                <UIcon :name="Number(day.count.variance) === 0 ? 'i-lucide-circle-check' : 'i-lucide-triangle-alert'" class="size-5" />
              </span>
              <div>
                <h2 class="font-semibold text-highlighted">Counted</h2>
                <p class="text-xs text-muted">by {{ day.count.countedBy }} · {{ formatDateTime(day.count.createdAt) }}</p>
              </div>
            </div>
            <dl class="mt-5 grid gap-2 text-sm">
              <div class="flex justify-between"><dt class="text-muted">Expected</dt><dd class="tabular">{{ formatMoney(day.expectedCash) }}</dd></div>
              <div class="flex justify-between"><dt class="text-muted">Counted</dt><dd class="tabular">{{ formatMoney(day.count.countedCash) }}</dd></div>
              <div class="flex justify-between border-t border-default pt-2 font-medium"><dt>Result</dt><dd :class="varianceTone(day.count.variance)">{{ varianceText(day.count.variance) }}</dd></div>
            </dl>
            <p v-if="day.count.notes" class="mt-4 text-sm rounded-lg bg-elevated/60 px-3 py-2">{{ day.count.notes }}</p>
            <p class="mt-4 text-xs text-muted">This day is closed for cash: new cash sales cannot be entered for it, and its cash sales cannot be voided.</p>
          </template>
          <template v-else-if="session.can('shifts.manage')">
            <h2 class="font-semibold text-highlighted">Count the cash</h2>
            <p class="mt-1 text-sm text-muted">Enter the notes and coins on hand from this day’s sales. Record all the day’s sales first.</p>
            <div class="mt-5 grid gap-4">
              <UFormField label="Cash counted" required>
                <UInputNumber :step-snapping="false" v-model="counted" :min="0" :step="50" size="lg" class="w-full" />
              </UFormField>
              <div v-if="variance !== null" class="rounded-xl px-4 py-3 flex items-center justify-between" :class="variance === 0 ? 'bg-emerald-500/10' : variance > 0 ? 'bg-sky-500/10' : 'bg-rose-500/10'">
                <span class="text-sm">{{ variance === 0 ? 'The cash balances' : variance > 0 ? 'Cash over' : 'Cash short' }}</span>
                <span class="font-semibold tabular" :class="variance === 0 ? 'text-emerald-700' : variance > 0 ? 'text-sky-700' : 'text-rose-700'">{{ formatMoney(Math.abs(variance)) }}</span>
              </div>
              <UFormField label="Notes" hint="Explain any difference">
                <UTextarea v-model="notes" :rows="2" class="w-full" />
              </UFormField>
              <UButton size="lg" block icon="i-lucide-lock" label="Save cash count" :loading="saving" @click="save" />
            </div>
          </template>
          <p v-else class="text-sm text-muted">This day has not been counted yet.</p>
        </section>
      </div>

      <section class="bunora-card overflow-hidden">
        <div class="px-5 sm:px-6 py-4"><h2 class="font-semibold text-highlighted">Past counts</h2></div>
        <div v-if="historyStatus === 'pending' && !history" class="p-6 space-y-3"><USkeleton v-for="i in 4" :key="i" class="h-10 rounded-lg" /></div>
        <p v-else-if="!history?.items.length" class="px-6 pb-8 text-sm text-muted">No cash counts yet.</p>
        <div v-else class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead>
              <tr class="text-left text-muted border-y border-default">
                <th scope="col" class="font-medium px-5 sm:px-6 py-2.5">Day</th>
                <th scope="col" class="font-medium px-3 py-2.5">Branch</th>
                <th scope="col" class="font-medium px-3 py-2.5 text-right">Expected</th>
                <th scope="col" class="font-medium px-3 py-2.5 text-right">Counted</th>
                <th scope="col" class="font-medium px-3 py-2.5 hidden md:table-cell">Counted by</th>
                <th scope="col" class="font-medium px-5 sm:px-6 py-2.5 text-right">Result</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-default">
              <tr v-for="r in history.items" :key="r.id" class="hover:bg-elevated/50 cursor-pointer" @click="branchId = r.branch.id; date = r.date">
                <td class="px-5 sm:px-6 py-3 whitespace-nowrap">{{ formatDate(r.date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) }}</td>
                <td class="px-3 py-3">{{ r.branch.name }}</td>
                <td class="px-3 py-3 text-right tabular">{{ formatMoney(r.expectedCash) }}</td>
                <td class="px-3 py-3 text-right tabular">{{ formatMoney(r.countedCash) }}</td>
                <td class="px-3 py-3 text-muted hidden md:table-cell">{{ r.countedBy }}</td>
                <td class="px-5 sm:px-6 py-3 text-right font-medium whitespace-nowrap" :class="varianceTone(r.variance)">{{ varianceText(r.variance) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="history && history.pageCount > 1" class="flex items-center justify-between gap-3 px-6 py-4 border-t border-default">
          <span class="text-sm text-muted">Page {{ history.page }} of {{ history.pageCount }}</span>
          <UPagination v-model:page="page" :total="history.total" :items-per-page="history.pageSize" />
        </div>
      </section>
    </template>
  </AppPage>
</template>
