<script setup lang="ts">
import type { GoodsReceiptDetail, ProductRow, ReceiveContext, SupplierOption } from '~/types/inventory';
import { MONEY_ACCOUNT_TYPE_LABELS } from '~/types/inventory';

definePageMeta({ permissions: ['purchasing.receive'] });
useHead({ title: 'Receive stock · Bunora' });

const session = useSessionStore();
const toast = useToast();
const toastError = useApiErrorToast();
const { data: locations } = useStockLocations();
const { data: ctx } = useAsyncData('receive-context', () => useApi()<ReceiveContext>('/goods-receipts/context'));

interface Line { key: number; product?: ProductRow; quantity: string; unitCost: string; batchNumber: string; expiryDate: string; showMore: boolean }
let seq = 0;
const newLine = (): Line => ({ key: ++seq, quantity: '', unitCost: '', batchNumber: '', expiryDate: '', showMore: false });

const locationId = ref('');
const date = ref(todayYmd());
const supplier = ref<SupplierOption | null>(null);
const supplierRef = ref('');
const notes = ref('');
const vatCharged = ref(true);
const paid = ref<'later' | 'now'>('later');
const paidFromAccountId = ref('');
const paymentRef = ref('');
const lines = ref<Line[]>([newLine()]);
const errors = ref<Record<string, string>>({});
const saving = ref(false);

const usable = computed(() => locations.value.filter((l) => !session.branchId || l.branch.id === session.branchId));
watch(usable, (ls) => { if (!locationId.value && ls.length) locationId.value = (ls.find((l) => l.isDefault) ?? ls[0])!.id; }, { immediate: true });
const locationItems = computed(() => locationOptions(usable.value));
const location = computed(() => usable.value.find((l) => l.id === locationId.value));
const chosenIds = computed(() => lines.value.map((l) => l.product?.id).filter((v): v is string => !!v));

// Start each new product at its last cost; staff change it to what the supplier charged.
watch(() => lines.value.map((l) => l.product?.id), () => {
  for (const l of lines.value) if (l.product && !l.unitCost && l.product.costPrice && Number(l.product.costPrice) > 0) l.unitCost = l.product.costPrice;
  if (lines.value.every((l) => l.product)) lines.value.push(newLine());
});

const claimVat = computed(() => !!ctx.value?.vatRegistered && vatCharged.value);
const rateOf = (l: Line) => (l.product?.taxRate && l.product.taxRate.isActive !== false ? Number(l.product.taxRate.rate) : Number(ctx.value?.defaultVatRate ?? 0));
const lineNet = (l: Line) => Math.round((Number(l.quantity) || 0) * (Number(l.unitCost) || 0) * 100) / 100;
const lineVat = (l: Line) => (claimVat.value ? Math.round(lineNet(l) * rateOf(l)) / 100 : 0);
const filled = computed(() => lines.value.filter((l) => l.product));
const net = computed(() => filled.value.reduce((s, l) => s + lineNet(l), 0));
const vat = computed(() => filled.value.reduce((s, l) => s + lineVat(l), 0));
const total = computed(() => net.value + vat.value);

// Accounts that can pay at this location: the business's own and the location's branch.
const payItems = computed(() => (ctx.value?.payAccounts ?? [])
  .filter((a) => !a.branchId || a.branchId === location.value?.branch.id)
  .map((a) => ({ label: `${a.name}`, value: a.id, description: MONEY_ACCOUNT_TYPE_LABELS[a.type] ?? a.type, accountType: a.type })));
watch(payItems, (items) => { if (!items.some((i) => i.value === paidFromAccountId.value)) paidFromAccountId.value = (items.find((i) => i.accountType === 'TILL') ?? items[0])?.value ?? ''; }, { immediate: true });
const payType = computed(() => payItems.value.find((i) => i.value === paidFromAccountId.value)?.accountType);

function lineError(i: number, field: string) { return errors.value[`items.${i}.${field}`]; }

async function submit() {
  if (saving.value) return;
  errors.value = {};
  if (!supplier.value) { errors.value.supplierId = 'Choose the supplier, or add a new one.'; return; }
  if (!filled.value.length) { errors.value.items = 'Add at least one product.'; return; }
  if (paid.value === 'now' && !paidFromAccountId.value) { errors.value.paidFromAccountId = 'Choose the account you paid from.'; return; }
  saving.value = true;
  const sent = filled.value;
  try {
    const doc = await useApi()<GoodsReceiptDetail>('/goods-receipts', {
      method: 'POST',
      body: {
        locationId: locationId.value, supplierId: supplier.value.id, date: date.value,
        supplierRef: supplierRef.value || undefined, notes: notes.value || undefined, vatCharged: claimVat.value,
        items: sent.map((l) => ({ productId: l.product!.id, quantity: l.quantity, unitCost: l.unitCost || '0', batchNumber: l.batchNumber || undefined, expiryDate: l.expiryDate || undefined })),
        paidFromAccountId: paid.value === 'now' ? paidFromAccountId.value : undefined,
        paymentRef: paid.value === 'now' ? paymentRef.value || undefined : undefined,
      },
    });
    toast.add({
      title: `${doc.number} saved`,
      description: `${sent.length} ${sent.length === 1 ? 'product' : 'products'} added to stock at ${location.value?.name ?? 'the location'}.${doc.payment ? ` Paid ${formatMoney(doc.payment.amount)}.` : ` You owe ${supplier.value.name} ${formatMoney(doc.total)}.`}`,
      color: 'success', icon: 'i-lucide-check',
    });
    await navigateTo(`/inventory/receipts/${doc.id}`);
  } catch (e) {
    const a = toastError(e, 'Delivery not saved');
    if (a.fieldErrors) {
      const mapped: Record<string, string> = {};
      for (const [k, v] of Object.entries(a.fieldErrors)) {
        const m = /^items\.(\d+)\.(.+)$/.exec(k);
        if (m) mapped[`items.${lines.value.indexOf(sent[Number(m[1])]!)}.${m[2]}`] = v;
        else mapped[k] = v;
      }
      errors.value = mapped;
    }
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="Receive stock" description="Record a delivery from a supplier. The products are added to stock straight away.">
        <template #leading>
          <UButton to="/inventory/receipts" color="neutral" variant="ghost" icon="i-lucide-arrow-left" aria-label="Back to stock received" class="bg-default" />
        </template>
      </PageHeader>
    </template>

    <template #body>
      <form class="grid gap-4 lg:gap-5 xl:grid-cols-[1fr_22rem] items-start" @submit.prevent="submit">
        <div class="space-y-4 lg:space-y-5 min-w-0">
          <section class="bunora-card p-5 sm:p-6">
            <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <UFormField label="Supplier" :error="errors.supplierId" required class="sm:col-span-2">
                <SupplierPicker v-model="supplier" :can-create="ctx?.can.createSuppliers" />
              </UFormField>
              <UFormField label="Received at" :error="errors.locationId" required>
                <USelect v-model="locationId" :items="locationItems" value-key="value" class="w-full" placeholder="Choose a location" />
              </UFormField>
              <UFormField label="Date received" :error="errors.date" required>
                <UInput v-model="date" type="date" :max="todayYmd()" class="w-full" />
              </UFormField>
              <UFormField label="Supplier’s invoice or delivery no." hint="Optional" :error="errors.supplierRef" class="sm:col-span-2">
                <UInput v-model="supplierRef" class="w-full" placeholder="e.g. INV-7781" />
              </UFormField>
              <UFormField label="Notes" hint="Optional" :error="errors.notes" class="sm:col-span-2">
                <UInput v-model="notes" class="w-full" placeholder="e.g. 2 cartons short, follow up" />
              </UFormField>
            </div>
          </section>

          <section class="bunora-card p-5 sm:p-6">
            <div class="flex items-center justify-between gap-3">
              <div>
                <h2 class="text-lg font-semibold text-highlighted">Products received</h2>
                <p class="text-sm text-muted">Quantity in the stock unit, and cost per stock unit {{ ctx?.vatRegistered ? 'before VAT' : 'as you paid it' }}.</p>
              </div>
              <UButton icon="i-lucide-plus" label="Add line" color="neutral" variant="soft" @click="lines.push(newLine())" />
            </div>
            <p v-if="errors.items" class="mt-3 text-sm text-error">{{ errors.items }}</p>

            <ul class="mt-4 space-y-3">
              <li v-for="(l, i) in lines" :key="l.key" class="rounded-lg bg-elevated/50 p-4">
                <div class="grid gap-3 md:grid-cols-[minmax(0,1fr)_8rem_9rem_8rem_auto] items-start">
                  <UFormField :label="i === 0 ? 'Product' : undefined" :error="lineError(i, 'productId')">
                    <ProductPicker v-model="l.product" :exclude-ids="chosenIds.filter((id) => id !== l.product?.id)" />
                  </UFormField>
                  <UFormField :label="i === 0 ? 'Quantity' : undefined" :error="lineError(i, 'quantity')">
                    <UInput v-model="l.quantity" inputmode="decimal" placeholder="0" class="w-full" :aria-label="`Quantity for line ${i + 1}`">
                      <template #trailing><span class="text-xs text-muted">{{ l.product?.baseUnit.abbreviation }}</span></template>
                    </UInput>
                  </UFormField>
                  <UFormField :label="i === 0 ? 'Unit cost' : undefined" :error="lineError(i, 'unitCost')">
                    <UInput v-model="l.unitCost" inputmode="decimal" placeholder="0.00" class="w-full" :aria-label="`Unit cost for line ${i + 1}`" />
                  </UFormField>
                  <div :class="i === 0 ? 'md:pt-6' : ''" class="text-right">
                    <span class="block text-sm tabular font-medium text-highlighted leading-8">{{ formatMoney(lineNet(l), session.currency) }}</span>
                  </div>
                  <div :class="i === 0 ? 'md:pt-6' : ''" class="flex items-center gap-1 justify-end">
                    <UButton size="sm" color="neutral" variant="ghost" :icon="l.showMore ? 'i-lucide-chevron-up' : 'i-lucide-calendar-clock'" :aria-label="`Batch and expiry for line ${i + 1}`" @click="l.showMore = !l.showMore" />
                    <UButton v-if="lines.length > 1" size="sm" color="neutral" variant="ghost" icon="i-lucide-trash-2" :aria-label="`Remove line ${i + 1}`" @click="lines.splice(i, 1)" />
                  </div>
                </div>
                <div v-if="l.showMore || l.batchNumber || l.expiryDate || lineError(i, 'batchNumber') || lineError(i, 'expiryDate')" class="mt-3 grid gap-3 sm:grid-cols-2 md:max-w-xl">
                  <UFormField label="Batch" hint="Optional" :error="lineError(i, 'batchNumber')">
                    <UInput v-model="l.batchNumber" class="w-full" />
                  </UFormField>
                  <UFormField label="Expiry date" hint="Optional" :error="lineError(i, 'expiryDate')">
                    <UInput v-model="l.expiryDate" type="date" class="w-full" />
                  </UFormField>
                </div>
              </li>
            </ul>
          </section>
        </div>

        <aside class="bunora-card p-5 sm:p-6 xl:sticky xl:top-24 space-y-5">
          <div>
            <h2 class="text-lg font-semibold text-highlighted">Summary</h2>
            <dl class="mt-3 space-y-2 text-sm">
              <div class="flex justify-between"><dt class="text-muted">Products</dt><dd class="tabular text-highlighted">{{ chosenIds.length }}</dd></div>
              <div class="flex justify-between"><dt class="text-muted">{{ ctx?.vatRegistered ? 'Cost before VAT' : 'Cost' }}</dt><dd class="tabular text-highlighted">{{ formatMoney(net, session.currency) }}</dd></div>
              <div v-if="ctx?.vatRegistered" class="flex justify-between"><dt class="text-muted">VAT you can claim</dt><dd class="tabular text-highlighted">{{ formatMoney(vat, session.currency) }}</dd></div>
              <div class="flex justify-between border-t border-default pt-2"><dt class="font-medium text-highlighted">Total</dt><dd class="tabular text-lg font-semibold text-highlighted">{{ formatMoney(total, session.currency) }}</dd></div>
            </dl>
            <USwitch v-if="ctx?.vatRegistered" v-model="vatCharged" class="mt-3" label="Supplier charged VAT" description="Turn off if the supplier is not VAT-registered." />
          </div>

          <div class="space-y-3">
            <h3 class="text-sm font-semibold text-highlighted">Payment</h3>
            <URadioGroup
              v-model="paid"
              :items="[{ label: 'Not paid yet', value: 'later', description: 'Pay the supplier later' }, { label: 'Paid now', value: 'now', description: 'Paid when the stock arrived', disabled: !ctx?.can.pay || !payItems.length }]"
              variant="card"
              :ui="{ fieldset: 'gap-2' }"
            />
            <p v-if="ctx && !ctx.can.pay" class="text-xs text-muted">Paying suppliers is done by someone with the “Record supplier payments” permission.</p>
            <template v-if="paid === 'now'">
              <UFormField label="Paid from" :error="errors.paidFromAccountId" required>
                <USelect v-model="paidFromAccountId" :items="payItems" value-key="value" class="w-full" placeholder="Choose an account" />
              </UFormField>
              <UFormField :label="payType === 'MOBILE_MONEY' ? 'M-Pesa code' : payType === 'BANK' ? 'Bank or cheque reference' : 'Reference'" hint="Optional" :error="errors.paymentRef">
                <UInput v-model="paymentRef" class="w-full" :placeholder="payType === 'MOBILE_MONEY' ? 'e.g. SL7X2K9P4Q' : ''" />
              </UFormField>
              <p class="text-xs text-muted">Bunora only records the payment. It does not send money.</p>
            </template>
          </div>

          <UButton type="submit" block size="lg" :loading="saving" icon="i-lucide-package-check" label="Save and add to stock" />
          <UButton to="/inventory/receipts" block color="neutral" variant="ghost" label="Cancel" />
        </aside>
      </form>
    </template>
  </AppPage>
</template>
