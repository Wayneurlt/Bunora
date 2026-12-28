<script setup lang="ts">
import type { AdjustmentDetail, ProductDetail, ProductRow } from '~/types/inventory';

definePageMeta({ permissions: ['inventory.adjust.approve'] });
useHead({ title: 'Opening stock · Bunora' });

const session = useSessionStore();
const route = useRoute();
const toast = useToast();
const { data: locations } = useStockLocations();

interface Line { key: number; product?: ProductRow; quantity: string; unitCost: string; batchNumber: string; expiryDate: string }
let seq = 0;
const newLine = (product?: ProductRow): Line => ({ key: ++seq, product, quantity: '', unitCost: product?.costPrice && Number(product.costPrice) > 0 ? product.costPrice : '', batchNumber: '', expiryDate: '' });

const locationId = ref('');
const date = ref(todayYmd());
const notes = ref('');
const lines = ref<Line[]>([newLine()]);
const errors = ref<Record<string, string>>({});
const saving = ref(false);

const usable = computed(() => locations.value.filter((l) => !session.branchId || l.branch.id === session.branchId));
watch(usable, (ls) => { if (!locationId.value && ls.length) locationId.value = (ls.find((l) => l.isDefault) ?? ls[0])!.id; }, { immediate: true });
const locationItems = computed(() => locationOptions(usable.value));
const chosenIds = computed(() => lines.value.map((l) => l.product?.id).filter((v): v is string => !!v));

// Fill the cost from the product's cost price when a product is picked.
watch(() => lines.value.map((l) => l.product?.id), () => {
  for (const l of lines.value) if (l.product && !l.unitCost && l.product.costPrice && Number(l.product.costPrice) > 0) l.unitCost = l.product.costPrice;
});

onMounted(async () => {
  const id = typeof route.query.productId === 'string' ? route.query.productId : '';
  if (!id) return;
  try {
    const p = await useApi()<ProductDetail>(`/products/${id}`);
    lines.value = [newLine({ ...p, onHand: '0', stockStatus: 'ok', baseUnit: { id: p.baseUnit.id, abbreviation: p.baseUnit.abbreviation } })];
  } catch { /* start empty */ }
});

const lineValue = (l: Line) => (Number(l.quantity) || 0) * (Number(l.unitCost) || 0);
const total = computed(() => lines.value.reduce((s, l) => s + lineValue(l), 0));
function lineError(i: number, field: string) { return errors.value[`items.${i}.${field}`]; }

async function submit() {
  if (saving.value) return;
  errors.value = {};
  const filled = lines.value.filter((l) => l.product);
  if (!filled.length) { errors.value.items = 'Add at least one product.'; return; }
  saving.value = true;
  try {
    const doc = await useApi()<AdjustmentDetail>('/inventory/opening-stock', {
      method: 'POST',
      body: {
        locationId: locationId.value, date: date.value, notes: notes.value || undefined,
        items: filled.map((l) => ({ productId: l.product!.id, quantity: l.quantity, unitCost: l.unitCost, batchNumber: l.batchNumber || undefined, expiryDate: l.expiryDate || undefined })),
      },
    });
    toast.add({ title: `Opening stock ${doc.number} posted`, description: `${filled.length} ${filled.length === 1 ? 'product' : 'products'} added to stock and the books.`, color: 'success', icon: 'i-lucide-check' });
    await navigateTo(`/inventory/adjustments/${doc.id}`);
  } catch (e) {
    const a = toApiError(e);
    if (a.fieldErrors) {
      const mapped: Record<string, string> = {};
      for (const [k, v] of Object.entries(a.fieldErrors)) {
        const m = /^items\.(\d+)\.(.+)$/.exec(k);
        if (m) mapped[`items.${lines.value.indexOf(filled[Number(m[1])]!)}.${m[2]}`] = v;
        else mapped[k] = v;
      }
      errors.value = mapped;
    }
    toast.add({ title: 'Opening stock not saved', description: a.message, color: 'error', icon: 'i-lucide-circle-alert' });
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="Opening stock" description="Record what you already have on the shelf when you start using Bunora. Each product can have opening stock once per location.">
        <template #leading>
          <UButton to="/inventory" color="neutral" variant="ghost" icon="i-lucide-arrow-left" aria-label="Back to stock levels" class="bg-default" />
        </template>
      </PageHeader>
    </template>

    <template #body>
      <form class="grid gap-4 lg:gap-5 xl:grid-cols-[1fr_20rem] items-start" @submit.prevent="submit">
        <div class="space-y-4 lg:space-y-5 min-w-0">
          <section class="bunora-card p-5 sm:p-6">
            <div class="grid gap-4 sm:grid-cols-3">
              <UFormField label="Location" :error="errors.locationId" required>
                <USelect v-model="locationId" :items="locationItems" value-key="value" class="w-full" placeholder="Choose a location" />
              </UFormField>
              <UFormField label="Stock as at" :error="errors.date" required>
                <UInput v-model="date" type="date" :max="todayYmd()" class="w-full" />
              </UFormField>
              <UFormField label="Notes" hint="Optional" :error="errors.notes">
                <UInput v-model="notes" class="w-full" placeholder="e.g. Stock take 1 Jan" />
              </UFormField>
            </div>
          </section>

          <section class="bunora-card p-5 sm:p-6">
            <div class="flex items-center justify-between gap-3">
              <div>
                <h2 class="text-lg font-semibold text-highlighted">Products</h2>
                <p class="text-sm text-muted">Quantity in the stock unit, cost per stock unit excluding VAT.</p>
              </div>
              <UButton icon="i-lucide-plus" label="Add line" color="neutral" variant="soft" @click="lines.push(newLine())" />
            </div>
            <p v-if="errors.items" class="mt-3 text-sm text-error">{{ errors.items }}</p>

            <ul class="mt-4 space-y-3">
              <li v-for="(l, i) in lines" :key="l.key" class="rounded-lg bg-elevated/50 p-4">
                <div class="grid gap-3 md:grid-cols-[minmax(0,1fr)_8rem_9rem] items-start">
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
                </div>
                <div class="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto] items-end">
                  <UFormField label="Batch" hint="Optional" :error="lineError(i, 'batchNumber')">
                    <UInput v-model="l.batchNumber" class="w-full" />
                  </UFormField>
                  <UFormField label="Expiry date" hint="Optional" :error="lineError(i, 'expiryDate')">
                    <UInput v-model="l.expiryDate" type="date" class="w-full" />
                  </UFormField>
                  <div class="flex items-center gap-3 sm:justify-end pb-1.5">
                    <span class="text-sm tabular text-highlighted">{{ formatMoney(lineValue(l), session.currency) }}</span>
                    <UButton v-if="lines.length > 1" size="xs" color="neutral" variant="ghost" icon="i-lucide-trash-2" :aria-label="`Remove line ${i + 1}`" @click="lines.splice(i, 1)" />
                  </div>
                </div>
              </li>
            </ul>
          </section>
        </div>

        <aside class="bunora-card p-5 sm:p-6 xl:sticky xl:top-24 space-y-4">
          <h2 class="text-lg font-semibold text-highlighted">Summary</h2>
          <dl class="space-y-2 text-sm">
            <div class="flex justify-between"><dt class="text-muted">Products</dt><dd class="tabular text-highlighted">{{ chosenIds.length }}</dd></div>
            <div class="flex justify-between"><dt class="text-muted">Total value</dt><dd class="tabular font-semibold text-highlighted">{{ formatMoney(total, session.currency) }}</dd></div>
          </dl>
          <p class="rounded-lg bg-elevated/60 p-3 text-xs text-muted">
            <UIcon name="i-lucide-info" class="size-3.5 align-[-2px]" />
            Posts a journal entry: inventory is debited and opening balance equity credited. The date must fall in an open accounting period.
          </p>
          <UButton type="submit" block size="lg" :loading="saving" label="Post opening stock" />
          <UButton to="/inventory" block color="neutral" variant="ghost" label="Cancel" />
        </aside>
      </form>
    </template>
  </AppPage>
</template>
