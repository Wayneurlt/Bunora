<script setup lang="ts">
import { channelPrice, discountPercent, priceLine, sumLines, SALE_CHANNEL_LABELS } from '@bunora/shared';
import type { Channel, PayMethod, PosContext, PosCustomer, PosProduct, SaleDetail } from '~/types/sales';

definePageMeta({ permissions: ['pos.access'] });
useHead({ title: 'Record sales · Bunora' });

const session = useSessionStore();
const toast = useToast();
const api = useApi();

const { data: ctx, status: ctxStatus, error: ctxError, refresh: refreshCtx } = useAsyncData('pos-context', () => api<PosContext>('/pos/context'));
const currency = computed(() => ctx.value?.business.currency ?? 'KES');
const fmt = (v: string | number) => formatMoney(v, currency.value);

// ------------------------------------------------------------------
// The day, the place and the price level
// ------------------------------------------------------------------
/** Sales are usually entered after the shift, so the date is chosen (today or earlier) and kept between entries. */
const date = ref(todayYmd());
const isToday = computed(() => date.value === (ctx.value?.today ?? todayYmd()));
const mode = ref<'receipt' | 'summary'>('receipt');
const modeItems = [
  { label: 'Receipt', value: 'receipt', icon: 'i-lucide-receipt-text' },
  { label: 'Day summary', value: 'summary', icon: 'i-lucide-list-checks' },
];

const locations = computed(() => (ctx.value?.locations ?? []).filter((l) => !session.branchId || l.branch.id === session.branchId));
const multiBranch = computed(() => new Set(locations.value.map((l) => l.branch.id)).size > 1);
const locationItems = computed(() => locations.value.map((l) => ({ label: multiBranch.value ? `${l.branch.name} · ${l.name}` : l.name, value: l.id })));
const locationId = ref<string>();
watch(locations, (ls) => {
  if (!ls.some((l) => l.id === locationId.value)) locationId.value = (ls.find((l) => l.isDefault) ?? ls[0])?.id;
}, { immediate: true });
const location = computed(() => locations.value.find((l) => l.id === locationId.value) ?? null);
const channel = ref<Channel>('RETAIL');
const channelItems = computed(() => (['RETAIL', 'WHOLESALE', 'DISTRIBUTOR'] as const).map((c) => ({ label: SALE_CHANNEL_LABELS[c], value: c })));

// ------------------------------------------------------------------
// Products
// ------------------------------------------------------------------
const search = ref('');
const debounced = refDebounced(search, 250);
const categoryId = ref<string | null>(null);
const searchInput = useTemplateRef<{ inputRef: HTMLInputElement }>('searchInput');
const productsKey = computed(() => `pos-products-${debounced.value}-${categoryId.value}-${locationId.value}-${mode.value}`);
const { data: products, status: productsStatus, refresh: refreshProducts } = useAsyncData(
  () => productsKey.value,
  () => (locationId.value ? api<PosProduct[]>('/pos/products', { query: { search: debounced.value || undefined, categoryId: categoryId.value ?? undefined, locationId: locationId.value, limit: mode.value === 'summary' ? 200 : 60 } }) : Promise.resolve([])),
  { watch: [productsKey] },
);

function defaultUnit(p: PosProduct) {
  return p.units.find((u) => u.isDefaultSale)?.id ?? null;
}
function unitOf(p: PosProduct, unitId: string | null) {
  return unitId ? p.units.find((u) => u.id === unitId) ?? null : null;
}
function listPrice(p: PosProduct, unitId: string | null) {
  return channelPrice(p, unitOf(p, unitId), channel.value);
}
function stockTone(p: PosProduct) {
  if (p.onHand === null) return null;
  const q = Number(p.onHand);
  return q <= 0 ? 'out' : q <= 5 ? 'low' : 'ok';
}

/** Scanners type the code and press Enter. */
async function onEnter() {
  const code = search.value.trim();
  if (!code) return;
  try {
    const r = await api<{ product: PosProduct; productUnitId: string | null }>('/pos/lookup', { query: { code, locationId: locationId.value } });
    addToCart(r.product, r.product.units.some((u) => u.id === r.productUnitId) ? r.productUnitId : defaultUnit(r.product));
    search.value = '';
  } catch {
    const only = products.value?.length === 1 ? products.value[0] : null;
    if (only && debounced.value === code) {
      addToCart(only);
      search.value = '';
    } else if (!products.value?.length || debounced.value !== code) {
      toast.add({ title: 'No product with that code', description: code, color: 'warning', icon: 'i-lucide-scan-barcode' });
    }
  }
}

// ------------------------------------------------------------------
// Cart (kept in this browser so a refresh does not lose the entry)
// ------------------------------------------------------------------
interface CartLine { key: string; product: PosProduct; unitId: string | null; quantity: number; unitPrice?: string; overrideReason: string; discount: number | undefined }
const lines = ref<CartLine[]>([]);
const customer = ref<PosCustomer | null>(null);
const notes = ref('');
const expanded = ref<string | null>(null);
const storageKey = computed(() => `bunora:pos:${session.me?.user.id ?? 'anon'}`);

onMounted(() => {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey.value) ?? 'null');
    if (saved?.lines) {
      lines.value = saved.lines;
      customer.value = saved.customer ?? null;
      channel.value = saved.channel ?? 'RETAIL';
      notes.value = saved.notes ?? '';
      mode.value = saved.mode ?? 'receipt';
      if (saved.date && saved.date <= todayYmd()) date.value = saved.date;
    }
  } catch { /* a damaged saved entry is simply dropped */ }
});
watch([lines, customer, channel, notes, mode, date], () => {
  localStorage.setItem(storageKey.value, JSON.stringify({ lines: lines.value, customer: customer.value, channel: channel.value, notes: notes.value, mode: mode.value, date: date.value }));
}, { deep: true });

function addToCart(p: PosProduct, unitId: string | null = defaultUnit(p)) {
  const existing = lines.value.find((l) => l.product.id === p.id && l.unitId === unitId && l.unitPrice === undefined && !l.discount);
  if (existing) {
    existing.quantity += 1;
    existing.product = p;
  } else {
    lines.value.push({ key: crypto.randomUUID(), product: p, unitId, quantity: 1, overrideReason: '', discount: undefined });
  }
  if (stockTone(p) === 'out' && !ctx.value?.settings.allowNegativeStock) toast.add({ title: `${p.name} shows no stock here`, description: 'The sale will be refused unless stock is recorded first.', color: 'warning', icon: 'i-lucide-package-x' });
}
function removeLine(l: CartLine) {
  lines.value = lines.value.filter((x) => x !== l);
}
function clearCart() {
  lines.value = [];
  customer.value = null;
  notes.value = '';
  expanded.value = null;
}

/** Day summary: one quantity per product (in its base unit), typed straight into the list. */
function summaryQty(p: PosProduct) {
  return lines.value.find((l) => l.product.id === p.id && l.unitId === null)?.quantity;
}
function setSummaryQty(p: PosProduct, q: number | null | undefined) {
  const line = lines.value.find((l) => l.product.id === p.id && l.unitId === null);
  if (!q || q <= 0) {
    if (line) removeLine(line);
  } else if (line) {
    line.quantity = q;
  } else {
    lines.value.push({ key: crypto.randomUUID(), product: p, unitId: null, quantity: q, overrideReason: '', discount: undefined });
  }
}

const vatRegistered = computed(() => !!ctx.value?.business.vatRegistered);
const priced = computed(() => lines.value.map((l) => {
  const list = listPrice(l.product, l.unitId);
  const price = l.unitPrice ?? list;
  const taxRate = vatRegistered.value ? l.product.taxRate ?? ctx.value?.business.defaultTaxRate ?? '0' : '0';
  const amounts = priceLine({ quantity: String(l.quantity || 0), unitPrice: price, discount: String(l.discount ?? 0), taxRate, pricesIncludeTax: ctx.value?.settings.pricesIncludeTax ?? true });
  const unit = unitOf(l.product, l.unitId);
  const pct = discountPercent(amounts.gross, amounts.discount);
  return { line: l, list, price, amounts, unit, unitLabel: unit?.abbreviation ?? l.product.baseUnit.abbreviation, allowsDecimal: unit ? unit.allowsDecimal : l.product.baseUnit.allowsDecimal, pct };
}));
const totals = computed(() => sumLines(priced.value.map((p) => p.amounts)));
const itemCount = computed(() => lines.value.reduce((s, l) => s + (l.quantity || 0), 0));
const maxDiscount = computed(() => Number(ctx.value?.settings.maxDiscountPercent ?? 0));
const lineProblem = (p: (typeof priced.value)[number]) => {
  if (!p.line.quantity || p.line.quantity <= 0) return 'Enter a quantity';
  if (!p.allowsDecimal && !Number.isInteger(p.line.quantity)) return `Sold in whole ${p.unitLabel}`;
  if (p.line.unitPrice !== undefined && p.line.unitPrice !== p.list && !p.line.overrideReason.trim()) return 'Give a reason for the price change';
  if (p.pct > maxDiscount.value + 1e-9 && !ctx.value?.can.discountOverride) return `Discount above ${maxDiscount.value}% needs a supervisor`;
  return null;
};
const problems = computed(() => priced.value.map(lineProblem).filter(Boolean));

function setPrice(l: CartLine, v: number | undefined, list: string) {
  l.unitPrice = v === undefined || v.toFixed(2) === list ? undefined : v.toFixed(2);
}

// ------------------------------------------------------------------
// Payment and receipt
// ------------------------------------------------------------------
const paying = ref(false);
const submitting = ref(false);
const serverError = ref<string | null>(null);
const receipt = ref<SaleDetail | null>(null);
const showReceipt = ref(false);
const receiptRef = useTemplateRef<{ print: () => void }>('receiptRef');

/** One key per entry: resubmitting an unchanged entry can never record it twice. */
const idempotencyKey = ref(crypto.randomUUID());
watch([lines, customer, channel, locationId, date], () => { idempotencyKey.value = crypto.randomUUID(); }, { deep: true });

function charge() {
  if (!lines.value.length || problems.value.length) return;
  serverError.value = null;
  paying.value = true;
}

async function complete(payments: { method: PayMethod; amount: string; reference?: string; moneyAccountId?: string }[]) {
  submitting.value = true;
  serverError.value = null;
  try {
    const sale = await api<SaleDetail>('/sales', {
      method: 'POST',
      body: {
        idempotencyKey: idempotencyKey.value, date: date.value, locationId: locationId.value, customerId: customer.value?.id, channel: channel.value,
        notes: notes.value || (mode.value === 'summary' ? `Day summary for ${date.value}` : undefined),
        items: lines.value.map((l) => ({
          productId: l.product.id, productUnitId: l.unitId ?? undefined, quantity: String(l.quantity), discount: (l.discount ?? 0).toFixed(2),
          unitPrice: l.unitPrice, priceOverrideReason: l.unitPrice !== undefined ? l.overrideReason.trim() || undefined : undefined,
        })),
        payments,
      },
    });
    paying.value = false;
    receipt.value = sale;
    showReceipt.value = true;
    clearCart();
    refreshProducts();
  } catch (e) {
    serverError.value = toApiError(e).message;
  } finally {
    submitting.value = false;
  }
}
function nextSale() {
  showReceipt.value = false;
  nextTick(() => searchInput.value?.inputRef?.focus());
}

defineShortcuts({
  f2: () => searchInput.value?.inputRef?.focus(),
  f9: () => charge(),
});
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="Record sales" description="Enter sales after the shift: one receipt at a time, or the day’s totals per product.">
        <template #right>
          <UButton v-if="ctx?.can.countCash" to="/cash-count" color="neutral" variant="outline" class="bg-default" icon="i-lucide-hand-coins" label="Cash count" />
          <UButton v-if="session.canAny('sales.view', 'sales.view.all')" to="/sales" color="neutral" variant="outline" class="bg-default" icon="i-lucide-receipt-text" label="Sales" />
        </template>
      </PageHeader>
    </template>

    <template #body>
      <UAlert v-if="ctxError" color="error" variant="subtle" icon="i-lucide-circle-alert" title="Sales entry could not be loaded" :description="toApiError(ctxError).message" :actions="[{ label: 'Try again', onClick: () => refreshCtx() }]" />
      <div v-else-if="ctxStatus === 'pending' && !ctx" class="grid lg:grid-cols-[minmax(0,1fr)_420px] gap-5">
        <USkeleton class="h-[60vh] rounded-2xl" /><USkeleton class="h-[60vh] rounded-2xl" />
      </div>
      <UAlert v-else-if="ctx && !locations.length" color="warning" variant="subtle" icon="i-lucide-triangle-alert" title="No location to sell from" description="Ask an administrator to give you access to a branch with an active stock location." />

      <div v-else-if="ctx" class="grid lg:grid-cols-[minmax(0,1fr)_400px] 2xl:grid-cols-[minmax(0,1fr)_460px] gap-5 items-start">
        <section class="flex flex-col gap-4 min-w-0" aria-label="Products">
          <div class="bunora-card p-3 flex flex-wrap items-center gap-2">
            <UTabs v-model="mode" :items="modeItems" variant="pill" :content="false" size="md" :ui="{ list: 'w-auto p-1', trigger: 'px-3 flex-none' }" aria-label="Entry mode" />
            <UInput v-model="date" type="date" :max="ctx.today" size="lg" class="w-44" aria-label="Date of the sales" icon="i-lucide-calendar" />
            <USelect v-model="locationId" :items="locationItems" value-key="value" size="lg" icon="i-lucide-map-pin" class="w-56" aria-label="Sold from" />
            <UTabs v-if="ctx.can.wholesale" v-model="channel" :items="channelItems" variant="pill" :content="false" size="md" :ui="{ list: 'w-auto p-1', trigger: 'px-3 flex-none' }" aria-label="Price level" class="ml-auto" />
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <UInput
              ref="searchInput" v-model="search" size="lg" icon="i-lucide-scan-barcode" :placeholder="mode === 'receipt' ? 'Scan a barcode or search products (F2)' : 'Filter products'"
              class="flex-1 min-w-60" autofocus aria-label="Search products or scan a barcode" @keydown.enter.prevent="mode === 'receipt' && onEnter()"
            >
              <template v-if="search" #trailing><UButton color="neutral" variant="link" size="sm" icon="i-lucide-x" aria-label="Clear search" @click="search = ''" /></template>
            </UInput>
          </div>

          <div class="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1" role="tablist" aria-label="Categories">
            <UButton
              v-for="c in [{ id: null, name: 'All products' }, ...ctx.categories]" :key="c.id ?? 'all'"
              :label="c.name" size="sm" class="rounded-full shrink-0 px-4"
              :color="categoryId === c.id ? 'primary' : 'neutral'" :variant="categoryId === c.id ? 'solid' : 'outline'"
              :class="categoryId === c.id ? '' : 'bg-default'"
              role="tab" :aria-selected="categoryId === c.id"
              @click="categoryId = c.id"
            />
          </div>

          <div v-if="productsStatus === 'pending' && !products?.length" class="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3">
            <USkeleton v-for="i in 10" :key="i" class="h-40 rounded-2xl" />
          </div>
          <div v-else-if="!products?.length" class="bunora-card px-6 py-16 text-center">
            <span class="mx-auto size-14 rounded-full bg-primary/10 text-primary grid place-items-center"><UIcon name="i-lucide-search-x" class="size-7" /></span>
            <p class="mt-4 font-semibold text-highlighted">No products found</p>
            <p class="mt-1 text-sm text-muted">Try another name, SKU or barcode, or another category.</p>
          </div>

          <!-- Receipt: tap products -->
          <ul v-else-if="mode === 'receipt'" class="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3">
            <li v-for="p in products" :key="p.id">
              <button
                type="button"
                class="bunora-card w-full h-full p-3 text-left flex flex-col gap-2.5 transition hover:ring-2 hover:ring-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                :aria-label="`Add ${p.name}, ${fmt(listPrice(p, defaultUnit(p)))}`"
                @click="addToCart(p)"
              >
                <span class="relative h-20 rounded-xl bg-elevated grid place-items-center text-xl font-semibold text-muted bunora-stripes">
                  {{ initials(p.name) }}
                  <span
                    v-if="stockTone(p)"
                    class="absolute top-2 right-2 rounded-full px-2 py-0.5 text-[11px] font-medium"
                    :class="{ 'bg-rose-500/15 text-rose-700 dark:text-rose-300': stockTone(p) === 'out', 'bg-amber-500/15 text-amber-700 dark:text-amber-300': stockTone(p) === 'low', 'bg-default/90 text-muted': stockTone(p) === 'ok' }"
                  >{{ stockTone(p) === 'out' ? 'Out' : `${formatNumber(p.onHand)} ${p.baseUnit.abbreviation}` }}</span>
                </span>
                <span class="min-h-10 text-sm font-medium text-highlighted line-clamp-2">{{ p.name }}</span>
                <span class="mt-auto flex items-end justify-between gap-2">
                  <span class="text-xs text-muted font-mono truncate">{{ p.sku }}</span>
                  <span class="text-sm font-semibold text-highlighted tabular whitespace-nowrap">{{ fmt(listPrice(p, defaultUnit(p))) }}</span>
                </span>
              </button>
            </li>
          </ul>

          <!-- Day summary: type how many of each sold -->
          <div v-else class="bunora-card overflow-hidden">
            <div class="px-5 py-3 border-b border-default text-sm text-muted flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>Type how many of each product sold on {{ formatDate(date) }}. Leave the rest empty.</span>
              <span class="ml-auto">{{ lines.length }} of {{ products.length }} entered</span>
            </div>
            <table class="w-full text-sm">
              <thead>
                <tr class="text-left text-muted border-b border-default">
                  <th scope="col" class="font-medium px-5 py-2.5">Product</th>
                  <th scope="col" class="font-medium px-3 py-2.5 text-right hidden sm:table-cell">In stock</th>
                  <th scope="col" class="font-medium px-3 py-2.5 text-right">Price</th>
                  <th scope="col" class="font-medium px-3 py-2.5 w-40">Quantity sold</th>
                  <th scope="col" class="font-medium px-5 py-2.5 text-right hidden md:table-cell">Amount</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-default">
                <tr v-for="p in products" :key="p.id" :class="summaryQty(p) ? 'bg-primary/5' : ''">
                  <td class="px-5 py-2">
                    <span class="font-medium text-highlighted">{{ p.name }}</span>
                    <span class="block text-xs text-muted font-mono">{{ p.sku }}</span>
                  </td>
                  <td class="px-3 py-2 text-right tabular hidden sm:table-cell" :class="stockTone(p) === 'out' ? 'text-rose-600' : 'text-muted'">{{ p.onHand === null ? '—' : `${formatNumber(p.onHand)} ${p.baseUnit.abbreviation}` }}</td>
                  <td class="px-3 py-2 text-right tabular whitespace-nowrap">{{ fmt(listPrice(p, null)) }}<span class="text-xs text-muted"> / {{ p.baseUnit.abbreviation }}</span></td>
                  <td class="px-3 py-2">
                    <UInputNumber :step-snapping="false"
                      :model-value="summaryQty(p)" :min="0" size="sm" class="w-36" placeholder="0"
                      :format-options="{ maximumFractionDigits: p.baseUnit.allowsDecimal ? 3 : 0 }" :aria-label="`Quantity of ${p.name} sold`"
                      @update:model-value="setSummaryQty(p, $event)"
                    />
                  </td>
                  <td class="px-5 py-2 text-right tabular font-medium hidden md:table-cell">{{ summaryQty(p) ? fmt(priced.find((x) => x.line.product.id === p.id && x.line.unitId === null)?.amounts.total ?? 0) : '' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <!-- Entry -->
        <section class="bunora-card flex flex-col lg:sticky lg:top-5 lg:h-[calc(100dvh-8.5rem)] min-h-[28rem]" aria-label="Current entry">
          <div class="px-5 pt-5 pb-3 flex items-center justify-between gap-3">
            <div class="min-w-0">
              <h2 class="text-lg font-semibold text-highlighted">{{ mode === 'summary' ? 'Day summary' : 'Sale' }}</h2>
              <p class="text-xs text-muted truncate">
                {{ lines.length ? `${formatNumber(itemCount, 3)} item${itemCount === 1 ? '' : 's'}` : 'Empty' }} · {{ location?.branch.name }}<template v-if="channel !== 'RETAIL'"> · {{ SALE_CHANNEL_LABELS[channel] }} prices</template>
              </p>
            </div>
            <UButton v-if="lines.length" color="neutral" variant="ghost" size="sm" icon="i-lucide-trash-2" label="Clear" @click="clearCart" />
          </div>
          <div class="px-5 pb-3 flex flex-col gap-2">
            <div class="rounded-lg px-3 py-2 text-sm flex items-center gap-2" :class="isToday ? 'bg-elevated/60 text-muted' : 'bg-amber-500/10 text-amber-800 dark:text-amber-300'">
              <UIcon name="i-lucide-calendar" class="size-4 shrink-0" />
              <span>{{ isToday ? 'Recording for today' : `Recording for ${formatDate(date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}` }}</span>
            </div>
            <CustomerPicker v-if="mode === 'receipt'" v-model="customer" :can-create="ctx.can.createCustomers" />
            <p v-if="customer && Number(customer.outstanding) > 0" class="text-xs text-muted">Owes {{ fmt(customer.outstanding!) }}<template v-if="Number(customer.creditLimit) > 0"> of a {{ fmt(customer.creditLimit!) }} limit</template></p>
          </div>

          <div class="flex-1 min-h-0 overflow-y-auto border-y border-default">
            <div v-if="!lines.length" class="h-full grid place-items-center px-6 py-12 text-center">
              <div>
                <span class="mx-auto size-14 rounded-full bg-elevated text-muted grid place-items-center"><UIcon :name="mode === 'summary' ? 'i-lucide-list-checks' : 'i-lucide-shopping-basket'" class="size-7" /></span>
                <p class="mt-3 font-medium text-highlighted">{{ mode === 'summary' ? 'Type quantities in the list' : 'Scan or tap a product' }}</p>
                <p class="mt-1 text-sm text-muted">Items you add appear here.</p>
              </div>
            </div>
            <ul v-else class="divide-y divide-default">
              <li v-for="p in priced" :key="p.line.key" class="px-5 py-3">
                <div class="flex items-start gap-3">
                  <button type="button" class="flex-1 min-w-0 text-left" :aria-expanded="expanded === p.line.key" @click="expanded = expanded === p.line.key ? null : p.line.key">
                    <span class="block text-sm font-medium text-highlighted truncate">{{ p.line.product.name }}</span>
                    <span class="block text-xs text-muted">
                      {{ formatNumber(p.line.quantity, 3) }} × {{ fmt(p.price) }} / {{ p.unitLabel }}
                      <span v-if="p.line.unitPrice !== undefined" class="text-amber-600"> · price changed</span>
                      <span v-if="Number(p.amounts.discount) > 0" class="text-emerald-600"> · −{{ fmt(p.amounts.discount) }}</span>
                    </span>
                  </button>
                  <span class="text-sm font-semibold text-highlighted tabular whitespace-nowrap">{{ fmt(p.amounts.total) }}</span>
                </div>
                <div v-if="mode === 'receipt'" class="mt-2 flex items-center gap-2">
                  <UInputNumber :step-snapping="false"
                    v-model="p.line.quantity" :min="0" :step="1" size="sm" class="w-32"
                    :format-options="{ maximumFractionDigits: p.allowsDecimal ? 3 : 0 }" :aria-label="`Quantity of ${p.line.product.name}`"
                  />
                  <USelect
                    v-if="p.line.product.units.length"
                    v-model="p.line.unitId"
                    :items="[{ label: p.line.product.baseUnit.abbreviation, value: null }, ...p.line.product.units.map((u) => ({ label: `${u.abbreviation} (×${formatNumber(u.conversionFactor)})`, value: u.id }))]"
                    value-key="value" size="sm" class="w-32" :aria-label="`Unit for ${p.line.product.name}`"
                    @update:model-value="p.line.unitPrice = undefined"
                  />
                  <span v-else class="text-xs text-muted">{{ p.unitLabel }}</span>
                  <span class="flex-1" />
                  <UButton color="neutral" variant="ghost" size="sm" :icon="expanded === p.line.key ? 'i-lucide-chevron-up' : 'i-lucide-sliders-horizontal'" :aria-label="`Price and discount for ${p.line.product.name}`" @click="expanded = expanded === p.line.key ? null : p.line.key" />
                  <UButton color="neutral" variant="ghost" size="sm" icon="i-lucide-x" :aria-label="`Remove ${p.line.product.name}`" @click="removeLine(p.line)" />
                </div>
                <div v-if="expanded === p.line.key" class="mt-3 grid grid-cols-2 gap-3 rounded-xl bg-elevated/50 p-3">
                  <UFormField label="Price" :hint="p.line.unitPrice !== undefined ? `List ${formatNumber(p.list, 2)}` : undefined">
                    <UInputNumber :step-snapping="false"
                      :model-value="Number(p.price)" :min="0" :step="1" size="sm" class="w-full" :disabled="!ctx.can.priceOverride"
                      :format-options="{ minimumFractionDigits: 2, maximumFractionDigits: 2 }"
                      @update:model-value="setPrice(p.line, $event ?? undefined, p.list)"
                    />
                  </UFormField>
                  <UFormField label="Discount" :hint="p.pct ? `${p.pct.toFixed(1)}%` : `max ${maxDiscount}%`">
                    <UInputNumber :step-snapping="false" v-model="p.line.discount" :min="0" :step="10" size="sm" class="w-full" :disabled="!ctx.can.discount" :format-options="{ maximumFractionDigits: 2 }" />
                  </UFormField>
                  <UFormField v-if="p.line.unitPrice !== undefined" label="Reason for the price change" class="col-span-2" required>
                    <UInput v-model="p.line.overrideReason" size="sm" class="w-full" placeholder="e.g. Price match with supplier list" />
                  </UFormField>
                  <p v-if="!ctx.can.priceOverride && !ctx.can.discount" class="col-span-2 text-xs text-muted">You cannot change prices or give discounts.</p>
                </div>
                <p v-if="lineProblem(p)" class="mt-1.5 text-xs text-error flex items-center gap-1"><UIcon name="i-lucide-circle-alert" class="size-3.5" />{{ lineProblem(p) }}</p>
              </li>
            </ul>
          </div>

          <div class="px-5 pt-4 pb-5 flex flex-col gap-3">
            <dl class="text-sm space-y-1.5">
              <div class="flex justify-between"><dt class="text-muted">Subtotal</dt><dd class="tabular text-highlighted">{{ fmt(totals.subtotal) }}</dd></div>
              <div v-if="Number(totals.discount) > 0" class="flex justify-between"><dt class="text-muted">Discounts</dt><dd class="tabular text-emerald-600">−{{ fmt(totals.discount) }}</dd></div>
              <div v-if="vatRegistered" class="flex justify-between"><dt class="text-muted">VAT{{ ctx.settings.pricesIncludeTax ? ' (included)' : '' }}</dt><dd class="tabular text-highlighted">{{ fmt(totals.tax) }}</dd></div>
            </dl>
            <div class="flex items-end justify-between border-t border-default pt-3">
              <span class="text-sm font-medium text-muted">Total</span>
              <span class="text-3xl font-semibold tracking-tight text-highlighted tabular">{{ fmt(totals.total) }}</span>
            </div>
            <UButton size="xl" block icon="i-lucide-wallet" :label="mode === 'summary' ? `Enter takings for ${fmt(totals.total)}` : `Take payment ${fmt(totals.total)}`" :disabled="!lines.length || problems.length > 0" class="justify-center" @click="charge" />
            <p class="text-center text-xs text-dimmed">F9 to continue · Payments are recorded by hand</p>
          </div>
        </section>
      </div>

      <PosPayment
        v-if="ctx && location"
        v-model:open="paying" :total="totals.total" :currency="currency" :context="ctx" :branch-id="location.branch.id" :customer="customer"
        :submitting="submitting" :server-error="serverError" @confirm="complete"
      />

      <UModal v-model:open="showReceipt" title="Sale recorded" :description="receipt ? `${receipt.number} · ${fmt(receipt.total)} · ${formatDate(receipt.saleDate)}` : ''" :ui="{ content: 'sm:max-w-md' }">
        <template #body>
          <div v-if="receipt" class="flex flex-col gap-4">
            <div v-if="receipt.payments.some((p) => p.notes?.includes('change') && !p.notes.endsWith('change 0.00'))" class="rounded-xl bg-emerald-500/10 px-4 py-3 flex items-center justify-between">
              <span class="text-sm text-emerald-800 dark:text-emerald-300">Change</span>
              <span class="text-2xl font-semibold text-emerald-800 dark:text-emerald-300 tabular">{{ fmt(receipt.payments.map((p) => p.notes?.match(/change ([\d.]+)/)?.[1]).find(Boolean) ?? '0') }}</span>
            </div>
            <div class="rounded-xl ring-1 ring-default p-4 max-h-[50vh] overflow-y-auto bg-default">
              <SaleReceipt ref="receiptRef" :sale="receipt" />
            </div>
          </div>
        </template>
        <template #footer>
          <div class="flex justify-between gap-2 w-full">
            <UButton v-if="receipt" :to="`/sales/${receipt.id}`" color="neutral" variant="ghost" label="View sale" />
            <div class="flex gap-2">
              <UButton color="neutral" variant="outline" icon="i-lucide-printer" label="Print" @click="receiptRef?.print()" />
              <UButton icon="i-lucide-plus" label="Next sale" autofocus @click="nextSale" />
            </div>
          </div>
        </template>
      </UModal>
    </template>
  </AppPage>
</template>
