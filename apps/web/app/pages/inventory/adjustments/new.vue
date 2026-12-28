<script setup lang="ts">
import { ADJUSTMENT_REASONS, ADJUSTMENT_REASON_LABELS } from '@bunora/shared';
import type { AdjustmentDetail, ProductDetail, ProductRow } from '~/types/inventory';

definePageMeta({ permissions: ['inventory.adjust'] });
useHead({ title: 'New stock adjustment · Bunora' });

const session = useSessionStore();
const route = useRoute();
const toast = useToast();
const canCost = computed(() => session.can('products.costs.view'));
const { data: locations } = useStockLocations();

interface Line { key: number; product?: ProductRow; direction: 'out' | 'in'; quantity: string; unitCost: string; batchNumber: string; note: string }
let seq = 0;
const newLine = (product?: ProductRow): Line => ({ key: ++seq, product, direction: 'out', quantity: '', unitCost: '', batchNumber: '', note: '' });

const reason = ref<(typeof ADJUSTMENT_REASONS)[number]>('DAMAGE');
const locationId = ref('');
const notes = ref('');
const lines = ref<Line[]>([newLine()]);
const errors = ref<Record<string, string>>({});
const saving = ref(false);

const usable = computed(() => locations.value.filter((l) => !session.branchId || l.branch.id === session.branchId));
watch(usable, (ls) => { if (!locationId.value && ls.length) locationId.value = (ls.find((l) => l.isDefault) ?? ls[0])!.id; }, { immediate: true });
const locationItems = computed(() => locationOptions(usable.value));

const reasonCards = [
  { value: 'DAMAGE', icon: 'i-lucide-package-x', tint: 'bg-rose-500/10 text-rose-600', hint: 'Broken or spoilt' },
  { value: 'EXPIRY', icon: 'i-lucide-calendar-x', tint: 'bg-amber-500/10 text-amber-600', hint: 'Past its date' },
  { value: 'LOSS', icon: 'i-lucide-search-x', tint: 'bg-violet-500/10 text-violet-600', hint: 'Missing or stolen' },
  { value: 'CORRECTION', icon: 'i-lucide-pencil-ruler', tint: 'bg-sky-500/10 text-sky-600', hint: 'Fix a miscount, add or remove' },
] as const;
watch(reason, (r) => { if (r !== 'CORRECTION') lines.value.forEach((l) => { l.direction = 'out'; }); });

// Prefill from ?productId= (the "Adjust stock" button on a product).
const prefillId = typeof route.query.productId === 'string' ? route.query.productId : '';
function asRow(p: ProductDetail): ProductRow {
  const here = p.stock.find((s) => s.location.id === locationId.value);
  return { ...p, onHand: here?.quantity ?? '0', stockStatus: 'ok', baseUnit: { id: p.baseUnit.id, abbreviation: p.baseUnit.abbreviation } };
}
// On-hand figures are per location, so re-read them when the location changes.
async function refreshOnHand() {
  const api = useApi();
  await Promise.all(lines.value.map(async (l) => {
    if (!l.product) return;
    l.product = { ...l.product, onHand: '' };
    try { l.product = asRow(await api<ProductDetail>(`/products/${l.product.id}`)); } catch { /* keep the line; the server re-checks stock */ }
  }));
}
onMounted(async () => {
  if (!prefillId) return;
  try {
    const p = await useApi()<ProductDetail>(`/products/${prefillId}`);
    if (!lines.value[0]!.product) lines.value[0]!.product = asRow(p);
  } catch { /* product not visible: start with an empty line */ }
});
watch(locationId, () => refreshOnHand());

const chosenIds = computed(() => lines.value.map((l) => l.product?.id).filter((v): v is string => !!v));
function signed(l: Line) { return l.direction === 'out' ? `-${l.quantity}` : l.quantity; }
function after(l: Line) {
  if (!l.product || l.product.onHand === '' || !l.quantity || Number.isNaN(Number(l.quantity))) return null;
  return Number(l.product.onHand) + Number(signed(l));
}
const estimate = computed(() => lines.value.reduce((s, l) => {
  const cost = l.direction === 'in' && l.unitCost ? Number(l.unitCost) : Number(l.product?.costPrice ?? 0);
  return s + (Number(l.quantity) || 0) * cost;
}, 0));

function lineError(i: number, field: string) { return errors.value[`items.${i}.${field}`]; }

async function submit() {
  if (saving.value) return;
  errors.value = {};
  const filled = lines.value.filter((l) => l.product);
  if (!filled.length) { errors.value.items = 'Add at least one product.'; return; }
  saving.value = true;
  try {
    const doc = await useApi()<AdjustmentDetail>('/inventory/adjustments', {
      method: 'POST',
      body: {
        locationId: locationId.value, reason: reason.value, notes: notes.value || undefined,
        items: filled.map((l) => ({
          productId: l.product!.id, quantityChange: signed(l),
          unitCost: l.direction === 'in' && canCost.value ? l.unitCost || undefined : undefined,
          batchNumber: l.batchNumber || undefined, note: l.note || undefined,
        })),
      },
    });
    toast.add(doc.status === 'POSTED'
      ? { title: `Adjustment ${doc.number} posted`, description: 'Stock and the books are updated.', color: 'success', icon: 'i-lucide-check' }
      : { title: `Adjustment ${doc.number} sent for approval`, description: 'Stock changes once a manager approves it.', color: 'warning', icon: 'i-lucide-hourglass' });
    await navigateTo(`/inventory/adjustments/${doc.id}`);
  } catch (e) {
    const a = toApiError(e);
    if (a.fieldErrors) {
      // Field paths count only the filled lines; map them back onto the visible rows.
      const mapped: Record<string, string> = {};
      for (const [k, v] of Object.entries(a.fieldErrors)) {
        const m = /^items\.(\d+)\.(.+)$/.exec(k);
        if (m) mapped[`items.${lines.value.indexOf(filled[Number(m[1])]!)}.${m[2]}`] = v;
        else mapped[k] = v;
      }
      errors.value = mapped;
    }
    toast.add({ title: 'Adjustment not saved', description: a.message, color: 'error', icon: 'i-lucide-circle-alert' });
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="New stock adjustment" description="Remove damaged, expired or missing stock, or correct a miscount.">
        <template #leading>
          <UButton to="/inventory/adjustments" color="neutral" variant="ghost" icon="i-lucide-arrow-left" aria-label="Back to adjustments" class="bg-default" />
        </template>
      </PageHeader>
    </template>

    <template #body>
      <form class="grid gap-4 lg:gap-5 xl:grid-cols-[1fr_20rem] items-start" @submit.prevent="submit">
        <div class="space-y-4 lg:space-y-5 min-w-0">
          <section class="bunora-card p-5 sm:p-6">
            <h2 class="text-lg font-semibold text-highlighted">Why is stock changing?</h2>
            <div class="mt-4 grid gap-3 grid-cols-2 lg:grid-cols-4" role="radiogroup" aria-label="Reason">
              <button
                v-for="r in reasonCards" :key="r.value" type="button" role="radio" :aria-checked="reason === r.value"
                class="flex flex-col items-start gap-3 rounded-lg p-4 text-left ring-1 transition"
                :class="reason === r.value ? 'ring-2 ring-primary bg-primary/5' : 'ring-default hover:bg-elevated/50'"
                @click="reason = r.value"
              >
                <span class="size-10 rounded-full grid place-items-center" :class="r.tint"><UIcon :name="r.icon" class="size-5" /></span>
                <span>
                  <span class="block text-sm font-semibold text-highlighted">{{ ADJUSTMENT_REASON_LABELS[r.value] }}</span>
                  <span class="block text-xs text-muted">{{ r.hint }}</span>
                </span>
              </button>
            </div>
            <div class="mt-5 grid gap-4 sm:grid-cols-2">
              <UFormField label="Location" :error="errors.locationId" required>
                <USelect v-model="locationId" :items="locationItems" value-key="value" class="w-full" placeholder="Choose a location" />
              </UFormField>
              <UFormField label="Notes" :error="errors.notes" hint="Optional">
                <UInput v-model="notes" class="w-full" placeholder="e.g. Water damage in store room" />
              </UFormField>
            </div>
          </section>

          <section class="bunora-card p-5 sm:p-6">
            <div class="flex items-center justify-between gap-3">
              <div>
                <h2 class="text-lg font-semibold text-highlighted">Products</h2>
                <p class="text-sm text-muted">Quantities are in each product's stock unit.</p>
              </div>
              <UButton icon="i-lucide-plus" label="Add line" color="neutral" variant="soft" @click="lines.push(newLine())" />
            </div>
            <p v-if="errors.items" class="mt-3 text-sm text-error">{{ errors.items }}</p>

            <ul class="mt-4 space-y-3">
              <li v-for="(l, i) in lines" :key="l.key" class="rounded-lg bg-elevated/50 p-4">
                <div class="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto_9rem] items-start">
                  <UFormField :label="i === 0 ? 'Product' : undefined" :error="lineError(i, 'productId')">
                    <ProductPicker v-model="l.product" :location-id="locationId || undefined" :exclude-ids="chosenIds.filter((id) => id !== l.product?.id)" />
                  </UFormField>
                  <UFormField v-if="reason === 'CORRECTION'" :label="i === 0 ? 'Direction' : undefined">
                    <UTabs v-model="l.direction" :items="[{ label: 'Remove', value: 'out' }, { label: 'Add', value: 'in' }]" variant="pill" :content="false" size="sm" :ui="{ list: 'bg-default p-1 w-auto', trigger: 'px-3 flex-none' }" />
                  </UFormField>
                  <div v-else class="hidden md:block" />
                  <UFormField :label="i === 0 ? 'Quantity' : undefined" :error="lineError(i, 'quantityChange')">
                    <UInput v-model="l.quantity" inputmode="decimal" placeholder="0" class="w-full" :aria-label="`Quantity for line ${i + 1}`">
                      <template #trailing><span class="text-xs text-muted">{{ l.product?.baseUnit.abbreviation }}</span></template>
                    </UInput>
                  </UFormField>
                </div>
                <div v-if="l.direction === 'in' || l.product?.trackInventory" class="mt-3 grid gap-3 sm:grid-cols-3">
                  <UFormField v-if="l.direction === 'in' && canCost" label="Unit cost" hint="Blank = current average" :error="lineError(i, 'unitCost')">
                    <UInput v-model="l.unitCost" inputmode="decimal" placeholder="Average cost" class="w-full" />
                  </UFormField>
                  <UFormField label="Batch" hint="Optional" :error="lineError(i, 'batchNumber')">
                    <UInput v-model="l.batchNumber" class="w-full" />
                  </UFormField>
                  <UFormField label="Line note" hint="Optional" :error="lineError(i, 'note')" :class="l.direction === 'in' && canCost ? '' : 'sm:col-span-2'">
                    <UInput v-model="l.note" class="w-full" />
                  </UFormField>
                </div>
                <div class="mt-3 flex items-center justify-between gap-3 text-sm">
                  <span v-if="l.product" class="text-muted">
                    On hand here: <span class="tabular text-highlighted">{{ l.product.onHand === '' ? '…' : `${formatNumber(l.product.onHand, 3)} ${l.product.baseUnit.abbreviation}` }}</span>
                    <template v-if="after(l) !== null"> → after: <span class="tabular font-medium" :class="after(l)! < 0 ? 'text-error' : 'text-highlighted'">{{ formatNumber(after(l)!, 3) }}</span></template>
                  </span>
                  <span v-else />
                  <UButton v-if="lines.length > 1" size="xs" color="neutral" variant="ghost" icon="i-lucide-trash-2" label="Remove" @click="lines.splice(i, 1)" />
                </div>
              </li>
            </ul>
          </section>
        </div>

        <aside class="bunora-card p-5 sm:p-6 xl:sticky xl:top-24 space-y-4">
          <h2 class="text-lg font-semibold text-highlighted">Summary</h2>
          <dl class="space-y-2 text-sm">
            <div class="flex justify-between"><dt class="text-muted">Reason</dt><dd class="text-highlighted">{{ ADJUSTMENT_REASON_LABELS[reason] }}</dd></div>
            <div class="flex justify-between"><dt class="text-muted">Products</dt><dd class="tabular text-highlighted">{{ chosenIds.length }}</dd></div>
            <div v-if="canCost" class="flex justify-between"><dt class="text-muted">Estimated value</dt><dd class="tabular text-highlighted">{{ formatMoney(estimate, session.currency) }}</dd></div>
          </dl>
          <p class="rounded-lg bg-elevated/60 p-3 text-xs text-muted">
            <UIcon name="i-lucide-info" class="size-3.5 align-[-2px]" />
            {{ session.can('inventory.adjust.approve') ? 'You can approve adjustments, so this posts straight away unless your approval rules say otherwise.' : 'This will be sent to a manager for approval. Stock changes once it is approved.' }}
            Posted adjustments create a journal entry and cannot be edited.
          </p>
          <UButton type="submit" block size="lg" :loading="saving" :label="session.can('inventory.adjust.approve') ? 'Post adjustment' : 'Submit for approval'" />
          <UButton to="/inventory/adjustments" block color="neutral" variant="ghost" label="Cancel" />
        </aside>
      </form>
    </template>
  </AppPage>
</template>
