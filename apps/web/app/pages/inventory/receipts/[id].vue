<script setup lang="ts">
import type { GoodsReceiptDetail } from '~/types/inventory';
import { MONEY_ACCOUNT_TYPE_LABELS } from '~/types/inventory';

definePageMeta({ permissions: ['purchasing.receive', 'suppliers.view'] });

const route = useRoute();
const session = useSessionStore();
const id = computed(() => String(route.params.id));
const { data: r, status, error, refresh } = useAsyncData(() => `goods-receipt-${id.value}`, () => useApi()<GoodsReceiptDetail>(`/goods-receipts/${id.value}`), { watch: [id] });
useHead(() => ({ title: `${r.value?.number ?? 'Delivery'} · Bunora` }));

const METHOD_LABELS: Record<string, string> = { CASH: 'Cash', MPESA: 'M-Pesa', BANK_TRANSFER: 'Bank transfer', CHEQUE: 'Cheque', CARD: 'Card' };
const hasVat = computed(() => Number(r.value?.vat ?? 0) > 0);
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader :title="r?.number ?? 'Delivery'" :description="r ? `From ${r.supplier.name} · received ${formatDate(r.date)} at ${r.location.name}` : undefined">
        <template #leading>
          <UButton to="/inventory/receipts" color="neutral" variant="ghost" icon="i-lucide-arrow-left" aria-label="Back to stock received" class="bg-default" />
        </template>
        <template #right>
          <UButton v-if="session.can('purchasing.receive')" to="/inventory/receipts/new" icon="i-lucide-plus" label="Receive more stock" />
        </template>
      </PageHeader>
    </template>

    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" title="Delivery could not be loaded" :description="toApiError(error).message" :actions="[{ label: 'Try again', onClick: () => refresh() }]" />
      <div v-else-if="status === 'pending' && !r" class="grid xl:grid-cols-[minmax(0,1fr)_360px] gap-5"><USkeleton class="h-96 bunora-card" /><USkeleton class="h-96 bunora-card" /></div>
      <template v-else-if="r">
        <div class="grid grid-cols-2 xl:grid-cols-4 gap-4 lg:gap-5">
          <StatTile label="Total" :value="formatMoney(r.total)" icon="i-lucide-receipt" :hint="hasVat ? `Includes ${formatMoney(r.vat)} VAT` : 'No VAT charged'" />
          <StatTile label="Products" :value="formatNumber(r.items.length)" icon="i-lucide-package" :hint="`Added to ${r.location.name}`" />
          <StatTile label="Payment" :value="r.payment ? 'Paid' : 'Not paid yet'" icon="i-lucide-wallet" :tone="r.payment ? 'default' : 'warning'" :hint="r.payment ? `${r.payment.account?.name ?? METHOD_LABELS[r.payment.method]}` : 'Pay the supplier later'" />
          <StatTile label="You owe this supplier" :value="formatMoney(r.supplierBalance)" icon="i-lucide-truck" :tone="Number(r.supplierBalance) > 0 ? 'warning' : 'default'" hint="All their deliveries, less payments" />
        </div>

        <div class="grid gap-4 lg:gap-5 xl:grid-cols-[minmax(0,1fr)_360px] items-start">
          <section class="bunora-card overflow-hidden">
            <div class="px-5 sm:px-6 pt-5 pb-3">
              <h2 class="text-lg font-semibold text-highlighted">Products received</h2>
            </div>
            <div class="overflow-x-auto">
              <table class="w-full text-sm">
                <thead>
                  <tr class="text-left text-muted border-y border-default">
                    <th scope="col" class="font-medium px-5 sm:px-6 py-3">Product</th>
                    <th scope="col" class="font-medium px-3 py-3 text-right">Quantity</th>
                    <th scope="col" class="font-medium px-3 py-3 text-right">Unit cost</th>
                    <th scope="col" class="font-medium px-5 sm:px-6 py-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-default">
                  <tr v-for="it in r.items" :key="it.id">
                    <td class="px-5 sm:px-6 py-3.5">
                      <NuxtLink :to="`/products/${it.product.id}`" class="font-medium text-highlighted hover:text-primary">{{ it.product.name }}</NuxtLink>
                      <span class="block text-xs text-muted">{{ it.product.sku }}<template v-if="it.batchNumber"> · Batch {{ it.batchNumber }}</template><template v-if="it.expiryDate"> · Expires {{ formatDate(it.expiryDate) }}</template></span>
                    </td>
                    <td class="px-3 py-3.5 text-right tabular">{{ formatNumber(Number(it.quantity)) }} {{ it.product.baseUnit.abbreviation }}</td>
                    <td class="px-3 py-3.5 text-right tabular text-muted">{{ formatMoney(it.unitCost) }}</td>
                    <td class="px-5 sm:px-6 py-3.5 text-right tabular font-medium text-highlighted">{{ formatMoney(it.lineTotal) }}</td>
                  </tr>
                </tbody>
                <tfoot class="text-sm">
                  <tr v-if="hasVat" class="border-t border-default"><td colspan="3" class="px-5 sm:px-6 py-2 text-right text-muted">Cost before VAT</td><td class="px-5 sm:px-6 py-2 text-right tabular">{{ formatMoney(r.net) }}</td></tr>
                  <tr v-if="hasVat"><td colspan="3" class="px-5 sm:px-6 py-2 text-right text-muted">VAT</td><td class="px-5 sm:px-6 py-2 text-right tabular">{{ formatMoney(r.vat) }}</td></tr>
                  <tr class="border-t border-default"><td colspan="3" class="px-5 sm:px-6 py-3 text-right font-medium text-highlighted">Total</td><td class="px-5 sm:px-6 py-3 text-right tabular font-semibold text-highlighted">{{ formatMoney(r.total) }}</td></tr>
                </tfoot>
              </table>
            </div>
          </section>

          <aside class="space-y-4 lg:space-y-5">
            <section class="bunora-card p-5 sm:p-6">
              <h2 class="text-lg font-semibold text-highlighted">Details</h2>
              <dl class="mt-3 space-y-2.5 text-sm">
                <div class="flex justify-between gap-3"><dt class="text-muted">Supplier</dt><dd class="text-right text-highlighted">{{ r.supplier.name }}<span v-if="r.supplier.phone" class="block text-xs text-muted">{{ r.supplier.phone }}</span></dd></div>
                <div v-if="r.supplierRef" class="flex justify-between gap-3"><dt class="text-muted">Their invoice / delivery no.</dt><dd class="font-mono text-highlighted">{{ r.supplierRef }}</dd></div>
                <div class="flex justify-between gap-3"><dt class="text-muted">Received at</dt><dd class="text-right text-highlighted">{{ r.location.name }}<span class="block text-xs text-muted">{{ r.location.branch.name }}</span></dd></div>
                <div class="flex justify-between gap-3"><dt class="text-muted">Date</dt><dd class="text-highlighted">{{ formatDate(r.date) }}</dd></div>
                <div class="flex justify-between gap-3"><dt class="text-muted">Recorded by</dt><dd class="text-highlighted">{{ r.receivedBy ?? '—' }}</dd></div>
                <div v-if="r.notes" class="pt-1"><dt class="text-muted">Notes</dt><dd class="mt-1 text-highlighted">{{ r.notes }}</dd></div>
              </dl>
            </section>

            <section class="bunora-card p-5 sm:p-6">
              <h2 class="text-lg font-semibold text-highlighted">Payment</h2>
              <dl v-if="r.payment" class="mt-3 space-y-2.5 text-sm">
                <div class="flex justify-between gap-3"><dt class="text-muted">Payment</dt><dd class="font-mono text-highlighted">{{ r.payment.number }}</dd></div>
                <div class="flex justify-between gap-3"><dt class="text-muted">Amount</dt><dd class="tabular text-highlighted">{{ formatMoney(r.payment.amount) }}</dd></div>
                <div class="flex justify-between gap-3"><dt class="text-muted">Paid from</dt><dd class="text-right text-highlighted">{{ r.payment.account?.name ?? '—' }}<span v-if="r.payment.account" class="block text-xs text-muted">{{ MONEY_ACCOUNT_TYPE_LABELS[r.payment.account.type] }}</span></dd></div>
                <div v-if="r.payment.reference" class="flex justify-between gap-3"><dt class="text-muted">Reference</dt><dd class="font-mono text-highlighted">{{ r.payment.reference }}</dd></div>
              </dl>
              <p v-else class="mt-2 text-sm text-muted">Not paid yet. {{ r.supplier.name }} is owed {{ formatMoney(r.total) }} for this delivery.</p>
            </section>

            <section v-if="r.journals.length && session.can('accounting.view')" class="bunora-card p-5 sm:p-6">
              <h2 class="text-lg font-semibold text-highlighted">In the books</h2>
              <ul class="mt-3 space-y-2 text-sm">
                <li v-for="j in r.journals" :key="j.id" class="flex justify-between gap-3">
                  <span class="font-mono text-highlighted">{{ j.number }}</span>
                  <span class="text-muted text-right">{{ j.description }}</span>
                </li>
              </ul>
            </section>
          </aside>
        </div>
      </template>
    </template>
  </AppPage>
</template>
