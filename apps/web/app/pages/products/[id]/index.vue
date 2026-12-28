<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui';
import type { ProductDetail } from '~/types/inventory';
import { MOVEMENT_LABELS } from '~/types/inventory';

definePageMeta({ permissions: ['products.view', 'inventory.view', 'pos.access'] });

const route = useRoute();
const session = useSessionStore();
const toast = useToast();
const confirm = useConfirm();
const id = computed(() => String(route.params.id));
const { data: p, error, refresh } = useAsyncData(() => `product-${id.value}`, () => useApi()<ProductDetail>(`/products/${id.value}`), { watch: [id] });
useHead(() => ({ title: `${p.value?.name ?? 'Product'} · Bunora` }));

const money = (v?: string | null) => formatMoney(v, session.currency);
const canCost = computed(() => session.can('products.costs.view'));
const unit = computed(() => p.value?.baseUnit.abbreviation ?? '');
const onHand = computed(() => (p.value?.stock ?? []).reduce((s, b) => s + Number(b.quantity), 0));
const stockValue = computed(() => (p.value?.stock ?? []).reduce((s, b) => s + Number(b.totalValue ?? 0), 0));
const status = computed(() => {
  if (!p.value?.trackInventory) return { label: 'Not tracked', color: 'neutral' as const };
  if (onHand.value <= 0) return { label: 'Out of stock', color: 'error' as const };
  if (onHand.value <= Number(p.value.reorderLevel)) return { label: 'Low stock', color: 'warning' as const };
  return { label: 'In stock', color: 'success' as const };
});

async function setStatus(next: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED') {
  const labels = { ACTIVE: 'Reactivate', INACTIVE: 'Deactivate', ARCHIVED: 'Archive' };
  const ok = await confirm({
    title: `${labels[next]} ${p.value?.name}?`,
    description: next === 'ARCHIVED' ? 'Archived products are hidden everywhere. Only products with no stock can be archived.' : next === 'INACTIVE' ? 'Inactive products cannot be sold or received, but stay in reports.' : 'The product can be sold and received again.',
    confirmLabel: labels[next], danger: next !== 'ACTIVE',
  });
  if (!ok) return;
  try {
    await useApi()(`/products/${id.value}/status`, { method: 'PUT', body: { status: next } });
    toast.add({ title: 'Product updated', color: 'success' });
    await refresh();
  } catch (e) {
    toast.add({ title: 'Could not change status', description: toApiError(e).message, color: 'error' });
  }
}

const moreMenu = computed<DropdownMenuItem[][]>(() => {
  if (!p.value || !session.can('products.manage')) return [];
  const s = p.value.status;
  return [[
    ...(s !== 'ACTIVE' ? [{ label: 'Reactivate', icon: 'i-lucide-circle-check', onSelect: () => setStatus('ACTIVE') }] : []),
    ...(s === 'ACTIVE' ? [{ label: 'Deactivate', icon: 'i-lucide-circle-pause', onSelect: () => setStatus('INACTIVE') }] : []),
    ...(s !== 'ARCHIVED' ? [{ label: 'Archive', icon: 'i-lucide-archive', color: 'error' as const, onSelect: () => setStatus('ARCHIVED') }] : []),
  ]];
});
const priceLabel: Record<string, string> = { RETAIL: 'Retail', WHOLESALE: 'Wholesale', DISTRIBUTOR: 'Distributor', MINIMUM: 'Minimum', COST: 'Cost' };
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader :title="p?.name ?? 'Product'">
        <template #leading>
          <UBreadcrumb :items="[{ label: 'Products', to: '/products' }, { label: p?.name ?? '…' }]" class="mb-1" />
        </template>
        <template #right>
          <template v-if="p">
            <UButton v-if="session.can('inventory.adjust') && p.trackInventory" :to="`/inventory/adjustments/new?productId=${p.id}`" color="neutral" variant="outline" class="bg-default" icon="i-lucide-clipboard-pen" label="Adjust stock" />
            <UButton v-if="session.can('inventory.adjust.approve') && p.trackInventory" :to="`/inventory/opening-stock?productId=${p.id}`" color="neutral" variant="outline" class="bg-default" icon="i-lucide-package-plus" label="Opening stock" />
            <UButton v-if="session.can('products.manage')" :to="`/products/${p.id}/edit`" icon="i-lucide-pencil" label="Edit product" />
            <UDropdownMenu v-if="moreMenu.length" :items="moreMenu" :content="{ align: 'end' }">
              <UButton icon="i-lucide-ellipsis-vertical" color="neutral" variant="outline" class="bg-default" aria-label="More actions" />
            </UDropdownMenu>
          </template>
        </template>
      </PageHeader>
    </template>

    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" title="Product not available" :description="toApiError(error).message" :actions="[{ label: 'Back to products', to: '/products' }]" />
      <USkeleton v-else-if="!p" class="h-96 rounded-xl" />
      <template v-else>
        <div class="flex flex-wrap items-center gap-2 px-1 -mt-2">
          <span class="font-mono text-sm text-muted">{{ p.sku }}</span>
          <span v-if="p.barcode" class="font-mono text-sm text-muted">· {{ p.barcode }}</span>
          <UBadge :color="status.color" variant="subtle" :label="status.label" />
          <UBadge v-if="p.status !== 'ACTIVE'" color="neutral" variant="outline" :label="p.status === 'ARCHIVED' ? 'Archived' : 'Inactive'" />
          <UBadge v-if="p.category" color="neutral" variant="soft" :label="p.category.name" />
          <UBadge v-if="p.brand" color="neutral" variant="soft" :label="p.brand.name" />
        </div>

        <section class="grid gap-4 lg:gap-5 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard label="On hand" icon="i-lucide-boxes" accent="azure" :value="p.trackInventory ? `${formatNumber(onHand)} ${unit}` : '—'" :note="p.trackInventory ? `Across ${p.stock.length} ${p.stock.length === 1 ? 'location' : 'locations'}` : 'Stock is not tracked'" />
          <KpiCard v-if="canCost" label="Stock value" icon="i-lucide-layers" accent="violet" :value="money(String(stockValue))" :note="`Cost price ${money(p.costPrice)} / ${unit}`" />
          <KpiCard label="Retail price" icon="i-lucide-tag" accent="cyan" :value="money(p.retailPrice)" :note="p.wholesalePrice ? `Wholesale ${money(p.wholesalePrice)}` : `Per ${p.baseUnit.name.toLowerCase()}`" />
          <KpiCard label="Reorder level" icon="i-lucide-bell-ring" accent="amber" :value="`${formatNumber(p.reorderLevel)} ${unit}`" :note="Number(p.reorderQuantity) ? `Reorder ${formatNumber(p.reorderQuantity)} ${unit} at a time` : 'Alert at or below this level'" />
        </section>

        <section class="grid gap-4 lg:gap-5 xl:grid-cols-3">
          <div class="bunora-card xl:col-span-2 p-5 sm:p-6 min-w-0">
            <h2 class="text-lg font-semibold text-highlighted mb-4">Stock by location</h2>
            <div v-if="!p.stock.length" class="rounded-lg bg-elevated/50 px-4 py-10 text-center">
              <UIcon name="i-lucide-warehouse" class="size-7 text-dimmed" />
              <p class="mt-2 text-sm text-muted">No stock recorded yet.</p>
              <UButton v-if="session.can('inventory.adjust.approve') && p.trackInventory" :to="`/inventory/opening-stock?productId=${p.id}`" icon="i-lucide-package-plus" label="Record opening stock" class="mt-4" size="sm" />
            </div>
            <ul v-else class="space-y-2">
              <li v-for="b in p.stock" :key="b.location.id" class="flex items-center gap-3 rounded-lg bg-elevated/50 px-4 py-3">
                <span class="size-10 shrink-0 rounded-full bg-primary/10 text-primary grid place-items-center"><UIcon :name="b.location.type === 'WAREHOUSE' ? 'i-lucide-warehouse' : b.location.type === 'STORE' ? 'i-lucide-archive' : 'i-lucide-store'" class="size-5" /></span>
                <span class="flex-1 min-w-0">
                  <span class="block text-sm font-medium text-highlighted">{{ b.location.name }}</span>
                  <span class="block text-xs text-muted">{{ b.location.branch.name }}</span>
                </span>
                <span class="text-right">
                  <span class="block text-sm font-semibold tabular" :class="Number(b.quantity) <= 0 ? 'text-error' : 'text-highlighted'">{{ formatNumber(b.quantity) }} {{ unit }}</span>
                  <span v-if="b.totalValue !== undefined" class="block text-xs text-muted tabular">{{ money(b.totalValue) }} · avg {{ money(b.averageCost) }}</span>
                </span>
              </li>
            </ul>
          </div>

          <div class="bunora-card p-5 sm:p-6 min-w-0">
            <h2 class="text-lg font-semibold text-highlighted mb-4">Units &amp; prices</h2>
            <ul class="space-y-2">
              <li v-for="u in p.units" :key="u.id" class="rounded-lg bg-elevated/50 px-4 py-3">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-sm font-medium text-highlighted">{{ u.unit.name }}</span>
                  <span class="text-sm tabular text-highlighted">{{ money(u.retailPrice ?? String(Number(p.retailPrice) * Number(u.conversionFactor))) }}</span>
                </div>
                <div class="flex items-center justify-between gap-2 text-xs text-muted">
                  <span>{{ u.unitId === p.baseUnit.id ? 'Stock unit' : `${formatNumber(u.conversionFactor)} ${unit}` }}<template v-if="u.isDefaultSale"> · sells by default</template><template v-if="u.isDefaultPurchase"> · buys by default</template></span>
                  <span v-if="!u.retailPrice && u.unitId !== p.baseUnit.id">from unit price</span>
                </div>
              </li>
            </ul>
            <dl class="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div v-if="p.taxRate"><dt class="text-muted text-xs">VAT</dt><dd>{{ p.taxRate.name }}</dd></div>
              <div v-if="p.minimumPrice"><dt class="text-muted text-xs">Minimum price</dt><dd class="tabular">{{ money(p.minimumPrice) }}</dd></div>
              <div v-if="p.distributorPrice"><dt class="text-muted text-xs">Distributor</dt><dd class="tabular">{{ money(p.distributorPrice) }}</dd></div>
            </dl>
          </div>
        </section>

        <section class="grid gap-4 lg:gap-5 xl:grid-cols-3">
          <div v-if="session.can('inventory.view')" class="bunora-card xl:col-span-2 p-5 sm:p-6 min-w-0">
            <div class="flex items-center justify-between gap-3 mb-4">
              <h2 class="text-lg font-semibold text-highlighted">Recent stock movements</h2>
              <UButton :to="`/inventory/movements?productId=${p.id}`" variant="link" label="View all" trailing-icon="i-lucide-arrow-right" />
            </div>
            <p v-if="!p.movements.length" class="rounded-lg bg-elevated/50 px-4 py-8 text-center text-sm text-muted">No stock movements yet.</p>
            <div v-else class="overflow-x-auto -mx-2">
              <table class="w-full text-sm">
                <caption class="sr-only">Recent stock movements</caption>
                <thead><tr class="text-left text-xs text-muted"><th class="px-2 py-2 font-medium">Date</th><th class="px-2 py-2 font-medium">Movement</th><th class="px-2 py-2 font-medium">Location</th><th class="px-2 py-2 font-medium text-right">Change</th><th class="px-2 py-2 font-medium text-right">Balance</th><th v-if="canCost" class="px-2 py-2 font-medium text-right">Value</th></tr></thead>
                <tbody class="divide-y divide-default">
                  <tr v-for="m in p.movements" :key="m.id">
                    <td class="px-2 py-2.5 text-muted whitespace-nowrap">{{ formatDateTime(m.occurredAt) }}</td>
                    <td class="px-2 py-2.5">{{ MOVEMENT_LABELS[m.type] ?? m.type }}</td>
                    <td class="px-2 py-2.5 text-muted">{{ m.location.name }}</td>
                    <td class="px-2 py-2.5 text-right tabular font-medium" :class="Number(m.quantity) < 0 ? 'text-error' : 'text-success'">{{ Number(m.quantity) > 0 ? '+' : '' }}{{ formatNumber(m.quantity) }}</td>
                    <td class="px-2 py-2.5 text-right tabular">{{ formatNumber(m.balanceAfter) }}</td>
                    <td v-if="canCost" class="px-2 py-2.5 text-right tabular text-muted">{{ money(m.totalCost) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div class="bunora-card p-5 sm:p-6 min-w-0" :class="!session.can('inventory.view') && 'xl:col-span-3'">
            <h2 class="text-lg font-semibold text-highlighted mb-4">Price history</h2>
            <p v-if="!p.priceHistory.length" class="rounded-lg bg-elevated/50 px-4 py-8 text-center text-sm text-muted">No price changes since the product was added.</p>
            <ul v-else class="space-y-2">
              <li v-for="h in p.priceHistory.slice(0, 6)" :key="h.id" class="rounded-lg bg-elevated/50 px-4 py-3">
                <div class="flex items-center justify-between gap-2 text-sm">
                  <span class="font-medium text-highlighted">{{ priceLabel[h.priceType] ?? h.priceType }}</span>
                  <span class="tabular"><span class="text-muted line-through">{{ money(h.oldPrice) }}</span> → <span class="text-highlighted font-medium">{{ money(h.newPrice) }}</span></span>
                </div>
                <p class="text-xs text-muted">{{ formatDate(h.createdAt) }}<template v-if="h.reason"> · {{ h.reason }}</template></p>
              </li>
            </ul>
          </div>
        </section>
      </template>
    </template>
  </AppPage>
</template>
