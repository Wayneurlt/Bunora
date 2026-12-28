<script setup lang="ts">
import { PAYMENT_METHOD_LABELS, SALE_CHANNEL_LABELS } from '@bunora/shared';
import type { SaleDetail } from '~/types/sales';
import { METHOD_ICONS, PAYMENT_STATUS } from '~/types/sales';

definePageMeta({ permissions: ['sales.view', 'sales.view.all', 'pos.access'] });

const route = useRoute();
const toast = useToast();
const toastError = useApiErrorToast();
const id = computed(() => String(route.params.id));
const { data: sale, status, error, refresh } = useAsyncData(() => `sale-${id.value}`, () => useApi()<SaleDetail>(`/sales/${id.value}`), { watch: [id] });
useHead({ title: () => (sale.value ? `${sale.value.number} · Sales · Bunora` : 'Sale · Bunora') });

const fmt = (v: string | number) => formatMoney(v, sale.value?.business.currency ?? 'KES');
const receiptRef = useTemplateRef<{ print: () => void }>('receiptRef');

const voiding = ref(false);
const voidReason = ref('');
const savingVoid = ref(false);
async function confirmVoid() {
  savingVoid.value = true;
  try {
    sale.value = await useApi()<SaleDetail>(`/sales/${id.value}/void`, { method: 'POST', body: { reason: voidReason.value } });
    voiding.value = false;
    toast.add({ title: `${sale.value.number} voided`, description: 'Stock is back on the shelf and the journal has been reversed.', color: 'success', icon: 'i-lucide-circle-check' });
  } catch (e) {
    toastError(e, 'Sale not voided');
  } finally {
    savingVoid.value = false;
  }
}

const isWalkIn = computed(() => !sale.value?.customer || sale.value.customer.type === 'WALK_IN');
const margin = computed(() => {
  if (!sale.value?.costTotal) return null;
  const net = Number(sale.value.netTotal);
  return net > 0 ? ((net - Number(sale.value.costTotal)) / net) * 100 : null;
});
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader :title="sale ? `Sale ${sale.number}` : 'Sale'" :description="sale ? `${formatDate(sale.saleDate, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })} · ${sale.branch.name} · ${sale.location.name}` : undefined">
        <template #leading>
          <UButton to="/sales" color="neutral" variant="link" icon="i-lucide-arrow-left" label="Sales" class="px-0 mb-1" />
        </template>
        <template v-if="sale" #right>
          <UButton color="neutral" variant="outline" class="bg-default" icon="i-lucide-printer" label="Print receipt" @click="receiptRef?.print()" />
          <UButton v-if="sale.canVoid" color="error" variant="soft" icon="i-lucide-ban" label="Void sale" @click="voidReason = ''; voiding = true" />
        </template>
      </PageHeader>
    </template>

    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" title="The sale could not be loaded" :description="toApiError(error).message" :actions="[{ label: 'Try again', onClick: () => refresh() }]" />
      <div v-else-if="status === 'pending' && !sale" class="grid xl:grid-cols-[minmax(0,1fr)_380px] gap-5"><USkeleton class="h-96 rounded-2xl" /><USkeleton class="h-96 rounded-2xl" /></div>
      <template v-else-if="sale">
        <UAlert
          v-if="sale.status === 'VOIDED'" color="neutral" variant="subtle" icon="i-lucide-ban" title="This sale was voided"
          :description="`${sale.voidedBy?.fullName ?? 'Someone'} voided it ${formatDateTime(sale.voidedAt)}: ${sale.voidReason}. Stock was returned and the journal reversed.`"
        />
        <div class="grid xl:grid-cols-[minmax(0,1fr)_380px] gap-5 items-start">
          <div class="flex flex-col gap-5 min-w-0">
            <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <StatTile label="Total" :value="fmt(sale.total)" icon="i-lucide-receipt-text" :hint="sale.business.vatRegistered ? `VAT ${fmt(sale.taxTotal)}` : undefined" />
              <StatTile label="Paid" :value="fmt(sale.amountPaid)" icon="i-lucide-wallet" :hint="sale.payments.length ? sale.payments.map((p) => PAYMENT_METHOD_LABELS[p.method]).join(' + ') : 'Nothing paid'" />
              <StatTile
                label="Balance" :value="fmt(sale.amountDue)" icon="i-lucide-notebook-pen"
                :tone="Number(sale.amountDue) > 0 ? 'warning' : 'good'" :hint="Number(sale.amountDue) > 0 ? (sale.dueDate ? `Due ${formatDate(sale.dueDate)}` : 'On account') : 'Settled'"
              />
              <StatTile v-if="sale.costTotal !== null" label="Gross margin" :value="margin === null ? '—' : `${margin.toFixed(1)}%`" icon="i-lucide-trending-up" :hint="`Cost ${fmt(sale.costTotal)}`" />
              <StatTile v-else label="Price level" :value="SALE_CHANNEL_LABELS[sale.channel]" icon="i-lucide-tag" />
            </div>

            <section class="bunora-card overflow-hidden">
              <div class="px-5 sm:px-6 py-4 flex items-center justify-between gap-3">
                <h2 class="font-semibold text-highlighted">Items</h2>
                <span class="text-sm text-muted">{{ SALE_CHANNEL_LABELS[sale.channel] }} prices · {{ sale.pricesIncludeTax ? 'VAT inclusive' : 'VAT added' }}</span>
              </div>
              <div class="overflow-x-auto">
                <table class="w-full text-sm">
                  <thead>
                    <tr class="text-left text-muted border-y border-default">
                      <th scope="col" class="font-medium px-5 sm:px-6 py-2.5">Product</th>
                      <th scope="col" class="font-medium px-3 py-2.5 text-right">Qty</th>
                      <th scope="col" class="font-medium px-3 py-2.5 text-right">Price</th>
                      <th scope="col" class="font-medium px-3 py-2.5 text-right hidden md:table-cell">Discount</th>
                      <th scope="col" v-if="sale.business.vatRegistered" class="font-medium px-3 py-2.5 text-right hidden lg:table-cell">VAT</th>
                      <th scope="col" class="font-medium px-5 sm:px-6 py-2.5 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-default">
                    <tr v-for="it in sale.items" :key="it.id">
                      <td class="px-5 sm:px-6 py-3">
                        <NuxtLink :to="`/products/${it.productId}`" class="font-medium text-highlighted hover:text-primary">{{ it.description }}</NuxtLink>
                        <span v-if="it.priceOverrideReason" class="block text-xs text-amber-600">Price changed from {{ fmt(it.listPrice) }}: {{ it.priceOverrideReason }}</span>
                      </td>
                      <td class="px-3 py-3 text-right tabular whitespace-nowrap">{{ formatNumber(it.quantity, 4) }} {{ it.unitLabel }}</td>
                      <td class="px-3 py-3 text-right tabular">{{ fmt(it.unitPrice) }}</td>
                      <td class="px-3 py-3 text-right tabular hidden md:table-cell" :class="Number(it.discount) > 0 ? 'text-emerald-600' : 'text-dimmed'">{{ Number(it.discount) > 0 ? `−${fmt(it.discount)}` : '—' }}</td>
                      <td v-if="sale.business.vatRegistered" class="px-3 py-3 text-right tabular text-muted hidden lg:table-cell">{{ fmt(it.tax) }} <span class="text-xs">({{ formatNumber(it.taxRate) }}%)</span></td>
                      <td class="px-5 sm:px-6 py-3 text-right tabular font-medium text-highlighted">{{ fmt(it.total) }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <dl class="border-t border-default px-5 sm:px-6 py-4 grid gap-1.5 text-sm sm:max-w-sm sm:ml-auto">
                <div class="flex justify-between"><dt class="text-muted">Subtotal</dt><dd class="tabular">{{ fmt(sale.subtotal) }}</dd></div>
                <div v-if="Number(sale.discountTotal) > 0" class="flex justify-between"><dt class="text-muted">Discounts</dt><dd class="tabular text-emerald-600">−{{ fmt(sale.discountTotal) }}</dd></div>
                <div v-if="sale.business.vatRegistered" class="flex justify-between"><dt class="text-muted">Net of VAT</dt><dd class="tabular">{{ fmt(sale.netTotal) }}</dd></div>
                <div v-if="sale.business.vatRegistered" class="flex justify-between"><dt class="text-muted">VAT</dt><dd class="tabular">{{ fmt(sale.taxTotal) }}</dd></div>
                <div class="flex justify-between border-t border-default pt-2 mt-1 text-base font-semibold text-highlighted"><dt>Total</dt><dd class="tabular">{{ fmt(sale.total) }}</dd></div>
              </dl>
            </section>

            <section class="bunora-card">
              <div class="px-5 sm:px-6 py-4"><h2 class="font-semibold text-highlighted">Payments</h2></div>
              <p v-if="!sale.payments.length" class="px-5 sm:px-6 pb-5 text-sm text-muted">No payment was taken: the full amount went on the customer’s account.</p>
              <ul v-else class="divide-y divide-default border-t border-default">
                <li v-for="p in sale.payments" :key="p.id" class="px-5 sm:px-6 py-3.5 flex items-center gap-4">
                  <span class="size-10 rounded-full bg-primary/10 text-primary grid place-items-center shrink-0"><UIcon :name="METHOD_ICONS[p.method] ?? 'i-lucide-wallet'" class="size-5" /></span>
                  <span class="flex-1 min-w-0">
                    <span class="block font-medium text-highlighted">{{ PAYMENT_METHOD_LABELS[p.method] }}<span v-if="p.reference" class="font-mono text-muted text-sm"> · {{ p.reference }}</span></span>
                    <span class="block text-xs text-muted">{{ p.number }}<template v-if="p.account"> · {{ p.account.name }}</template><template v-if="p.notes"> · {{ p.notes }}</template></span>
                  </span>
                  <span class="tabular font-medium text-highlighted">{{ fmt(p.amount) }}</span>
                </li>
              </ul>
            </section>
          </div>

          <aside class="flex flex-col gap-5">
            <section class="bunora-card p-5 sm:p-6">
              <div class="flex items-center justify-between gap-2">
                <h2 class="font-semibold text-highlighted">Details</h2>
                <UBadge v-if="sale.status === 'VOIDED'" color="neutral" variant="subtle" label="Voided" />
                <UBadge v-else :color="PAYMENT_STATUS[sale.paymentStatus]?.color ?? 'neutral'" variant="subtle" :label="PAYMENT_STATUS[sale.paymentStatus]?.label ?? sale.paymentStatus" />
              </div>
              <dl class="mt-4 grid gap-3 text-sm">
                <div class="flex justify-between gap-3"><dt class="text-muted">Customer</dt><dd class="text-right font-medium text-highlighted">{{ isWalkIn ? 'Walk-in' : sale.customer!.name }}</dd></div>
                <div v-if="!isWalkIn && sale.customer!.phone" class="flex justify-between gap-3"><dt class="text-muted">Phone</dt><dd>{{ sale.customer!.phone }}</dd></div>
                <div class="flex justify-between gap-3"><dt class="text-muted">Recorded by</dt><dd>{{ sale.cashier?.fullName ?? '—' }}</dd></div>
                <div class="flex justify-between gap-3"><dt class="text-muted">Sold from</dt><dd>{{ sale.location.name }}</dd></div>
                <div v-if="sale.notes" class="grid gap-1"><dt class="text-muted">Notes</dt><dd>{{ sale.notes }}</dd></div>
              </dl>
              <div v-if="sale.journals.length" class="mt-5 pt-4 border-t border-default">
                <h3 class="text-xs font-medium uppercase tracking-wide text-muted">In the books</h3>
                <ul class="mt-2 grid gap-1.5 text-sm">
                  <li v-for="j in sale.journals" :key="j.id" class="flex justify-between gap-3">
                    <span><span class="font-mono">{{ j.number }}</span> <span class="text-muted">· {{ j.source === 'SALE_VOID' ? 'reversal' : 'sale' }}</span></span>
                    <span class="tabular text-muted">{{ fmt(j.amount) }}</span>
                  </li>
                </ul>
              </div>
              <p v-if="sale.status === 'COMPLETED' && sale.cashCounted" class="mt-5 text-xs text-muted">The cash for this day has been counted, so this sale can no longer be voided. Record a customer return to undo it.</p>
            </section>

            <section class="bunora-card p-5 sm:p-6">
              <h2 class="font-semibold text-highlighted mb-4">Receipt</h2>
              <div class="rounded-xl bg-elevated/40 p-4 overflow-x-auto">
                <SaleReceipt ref="receiptRef" :sale="sale" />
              </div>
            </section>
          </aside>
        </div>
      </template>

      <UModal v-model:open="voiding" title="Void this sale?" :description="sale ? `${sale.number} · ${fmt(sale.total)}` : ''">
        <template #body>
          <div class="grid gap-4">
            <p class="text-sm text-muted">Voiding puts every item back on the shelf and reverses the sale in the books. Hand back any money the customer paid. This cannot be undone.</p>
            <UFormField label="Reason" required help="At least 5 characters. It is kept in the audit trail.">
              <UTextarea v-model="voidReason" :rows="3" autofocus class="w-full" placeholder="e.g. Rang up the wrong product" />
            </UFormField>
          </div>
        </template>
        <template #footer>
          <div class="flex justify-end gap-2 w-full">
            <UButton color="neutral" variant="ghost" label="Keep sale" @click="voiding = false" />
            <UButton color="error" icon="i-lucide-ban" label="Void sale" :loading="savingVoid" :disabled="voidReason.trim().length < 5" @click="confirmVoid" />
          </div>
        </template>
      </UModal>
    </template>
  </AppPage>
</template>
