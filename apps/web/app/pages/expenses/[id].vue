<script setup lang="ts">
import type { ExpenseDetail } from '~/types/expenses';
import { MONEY_ACCOUNT_TYPE_LABELS } from '~/types/inventory';

definePageMeta({ permissions: ['expenses.view', 'expenses.create'] });

const route = useRoute();
const session = useSessionStore();
const toast = useToast();
const toastError = useApiErrorToast();
const id = computed(() => String(route.params.id));
const { data: e, status, error, refresh } = useAsyncData(() => `expense-${id.value}`, () => useApi()<ExpenseDetail>(`/expenses/${id.value}`), { watch: [id] });
useHead(() => ({ title: `${e.value?.number ?? 'Expense'} · Bunora` }));
const hasVat = computed(() => Number(e.value?.vat ?? 0) > 0);
const cancelled = computed(() => e.value?.status === 'CANCELLED');

const cancelling = ref(false);
const reason = ref('');
const cancelSaving = ref(false);
async function cancelExpense() {
  if (cancelSaving.value) return;
  cancelSaving.value = true;
  try {
    e.value = await useApi()<ExpenseDetail>(`/expenses/${id.value}/cancel`, { method: 'POST', body: { reason: reason.value } });
    cancelling.value = false;
    reason.value = '';
    toast.add({ title: `${e.value.number} cancelled`, description: 'A reversing entry was posted on the same date, so it no longer counts as an expense.', color: 'success', icon: 'i-lucide-check' });
  } catch (err) {
    toastError(err, 'Expense not cancelled');
  } finally {
    cancelSaving.value = false;
  }
}
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader :title="e?.description ?? 'Expense'" :description="e ? `${e.number} · ${e.category.name} · paid ${formatDate(e.date)}` : undefined">
        <template #leading>
          <UButton to="/expenses" color="neutral" variant="ghost" icon="i-lucide-arrow-left" aria-label="Back to expenses" class="bg-default" />
        </template>
        <template #right>
          <UButton v-if="e && !cancelled && session.can('expenses.approve')" color="error" variant="outline" class="bg-default" icon="i-lucide-undo-2" label="Cancel expense" @click="cancelling = true" />
          <UButton v-if="session.can('expenses.create')" to="/expenses/new" icon="i-lucide-plus" label="Record expense" />
        </template>
      </PageHeader>
    </template>

    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" title="Expense could not be loaded" :description="toApiError(error).message" :actions="[{ label: 'Try again', onClick: () => refresh() }]" />
      <div v-else-if="status === 'pending' && !e" class="grid xl:grid-cols-[minmax(0,1fr)_360px] gap-5"><USkeleton class="h-72 bunora-card" /><USkeleton class="h-72 bunora-card" /></div>
      <template v-else-if="e">
        <UAlert v-if="cancelled" color="neutral" variant="subtle" icon="i-lucide-undo-2" title="This expense was cancelled" :description="`${e.cancellation?.by ? `By ${e.cancellation.by}` : 'Cancelled'}${e.cancellation?.at ? ` on ${formatDate(e.cancellation.at)}` : ''}${e.cancellation?.reason ? `: ${e.cancellation.reason}` : ''}. It no longer counts towards expenses.`" />
        <div class="grid grid-cols-2 xl:grid-cols-4 gap-4 lg:gap-5">
          <StatTile label="Amount paid" :value="formatMoney(e.total)" icon="i-lucide-wallet-cards" :hint="hasVat ? `Includes ${formatMoney(e.vat)} VAT` : 'No VAT'" />
          <StatTile label="Category" :value="e.category.name" icon="i-lucide-tag" :hint="`Account ${e.category.account.code} · ${e.category.account.name}`" />
          <StatTile label="Paid from" :value="e.paidFrom?.name ?? '—'" icon="i-lucide-landmark" :hint="e.paidFrom ? MONEY_ACCOUNT_TYPE_LABELS[e.paidFrom.type] : undefined" />
          <StatTile label="Branch" :value="e.branch.name" icon="i-lucide-store" />
        </div>

        <div class="grid gap-4 lg:gap-5 xl:grid-cols-[minmax(0,1fr)_360px] items-start">
          <section class="bunora-card p-5 sm:p-6">
            <h2 class="text-lg font-semibold text-highlighted">Details</h2>
            <dl class="mt-3 grid sm:grid-cols-2 gap-x-8 gap-y-3 text-sm">
              <div><dt class="text-muted">What it was for</dt><dd class="mt-0.5 text-highlighted">{{ e.description }}</dd></div>
              <div><dt class="text-muted">Date paid</dt><dd class="mt-0.5 text-highlighted">{{ formatDate(e.date) }}</dd></div>
              <div v-if="e.reference"><dt class="text-muted">Reference</dt><dd class="mt-0.5 font-mono text-highlighted">{{ e.reference }}</dd></div>
              <div><dt class="text-muted">Recorded by</dt><dd class="mt-0.5 text-highlighted">{{ e.recordedBy ?? '—' }}<span class="text-muted"> · {{ formatDate(e.createdAt) }}</span></dd></div>
            </dl>
            <dl class="mt-6 border-t border-default pt-4 space-y-2 text-sm max-w-sm">
              <div v-if="hasVat" class="flex justify-between"><dt class="text-muted">Expense before VAT</dt><dd class="tabular">{{ formatMoney(e.net) }}</dd></div>
              <div v-if="hasVat" class="flex justify-between"><dt class="text-muted">VAT</dt><dd class="tabular">{{ formatMoney(e.vat) }}</dd></div>
              <div class="flex justify-between font-semibold text-highlighted"><dt>Total paid</dt><dd class="tabular" :class="cancelled ? 'line-through' : ''">{{ formatMoney(e.total) }}</dd></div>
            </dl>
          </section>

          <section v-if="e.journals.length && session.can('accounting.view')" class="bunora-card p-5 sm:p-6">
            <h2 class="text-lg font-semibold text-highlighted">In the books</h2>
            <ul class="mt-3 space-y-2 text-sm">
              <li v-for="j in e.journals" :key="j.id" class="flex justify-between gap-3">
                <span class="font-mono text-highlighted">{{ j.number }}</span>
                <span class="text-muted text-right">{{ j.description }}</span>
              </li>
            </ul>
          </section>
        </div>
      </template>

      <UModal v-model:open="cancelling" title="Cancel this expense?" description="A reversing entry is posted on the expense’s date, so it no longer counts. The original stays on record.">
        <template #body>
          <form @submit.prevent="cancelExpense">
            <UFormField label="Reason" required>
              <UInput v-model="reason" autofocus class="w-full" placeholder="e.g. Recorded twice" maxlength="240" />
            </UFormField>
          </form>
        </template>
        <template #footer>
          <div class="flex justify-end gap-2 w-full">
            <UButton color="neutral" variant="ghost" label="Keep it" @click="cancelling = false" />
            <UButton color="error" :loading="cancelSaving" :disabled="reason.trim().length < 5" label="Cancel expense" @click="cancelExpense" />
          </div>
        </template>
      </UModal>
    </template>
  </AppPage>
</template>
