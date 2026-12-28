<script setup lang="ts">
/** Searchable product selector (by name, SKU or barcode). Emits the chosen product. */
import type { Page, ProductRow } from '~/types/inventory';

const props = defineProps<{ placeholder?: string; excludeIds?: string[]; locationId?: string }>();
const model = defineModel<ProductRow | undefined>();

const search = ref('');
const debounced = refDebounced(search, 250);
const { data, status } = useAsyncData(
  () => `product-picker-${debounced.value}-${props.locationId ?? ''}`,
  () => useApi()<Page<ProductRow>>('/products', { query: { search: debounced.value || undefined, pageSize: 20, status: 'ACTIVE', locationId: props.locationId } }),
  { watch: [debounced, () => props.locationId] },
);
const items = computed(() => (data.value?.items ?? []).filter((p) => p.trackInventory && !props.excludeIds?.includes(p.id)).map((p) => ({
  label: p.name, value: p.id, suffix: `${p.sku} · ${formatNumber(p.onHand)} ${p.baseUnit.abbreviation}`, product: p,
})));
const selectedId = computed({
  get: () => model.value?.id,
  set: (id) => { model.value = items.value.find((i) => i.value === id)?.product ?? model.value; },
});
</script>

<template>
  <USelectMenu
    v-model="selectedId"
    v-model:search-term="search"
    :items="items"
    value-key="value"
    :loading="status === 'pending'"
    ignore-filter
    :placeholder="placeholder ?? 'Search products…'"
    icon="i-lucide-search"
    class="w-full"
    :ui="{ content: 'min-w-80' }"
  >
    <template v-if="model" #default>
      <span class="truncate">{{ model.name }}</span>
    </template>
    <template #item-label="{ item }">
      <span class="block truncate">{{ item.label }}</span>
      <span class="block text-xs text-muted">{{ item.suffix }}</span>
    </template>
    <template #empty>{{ search ? 'No matching products' : 'Type to search' }}</template>
  </USelectMenu>
</template>
