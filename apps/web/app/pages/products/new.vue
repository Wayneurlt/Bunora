<script setup lang="ts">
import type { ProductFormState } from '~/components/ProductForm.vue';

definePageMeta({ permissions: ['products.manage'] });
useHead({ title: 'Add product · Bunora' });

const toast = useToast();
const router = useRouter();
const { data: units } = useUnits();

const state = ref<ProductFormState>({
  name: '', sku: '', barcode: '', description: '', categoryId: undefined, brandId: undefined, taxRateId: undefined, baseUnitId: undefined,
  trackInventory: true, trackBatches: false, costPrice: '', retailPrice: '', wholesalePrice: '', distributorPrice: '', minimumPrice: '',
  reorderLevel: '0', reorderQuantity: '0', units: [], priceChangeReason: '',
});
watch(units, (list) => {
  if (!state.value.baseUnitId) state.value.baseUnitId = list.find((u) => u.name === 'Piece')?.id ?? list[0]?.id;
}, { immediate: true });

const formRef = useTemplateRef<{ setErrors: (e: { name: string; message: string }[]) => void; payload: () => Record<string, unknown> }>('productForm');
const saving = ref(false);
const next = ref<'view' | 'stock' | 'another'>('view');

async function save() {
  if (saving.value || !formRef.value) return;
  saving.value = true;
  try {
    const body = Object.fromEntries(Object.entries(formRef.value.payload()).filter(([, v]) => v !== '' && v !== undefined));
    const p = await useApi()<{ id: string; name: string; sku: string }>('/products', { method: 'POST', body });
    toast.add({ title: `${p.name} added`, description: `Product code ${p.sku}`, color: 'success', icon: 'i-lucide-check' });
    if (next.value === 'stock') return router.push(`/inventory/opening-stock?productId=${p.id}`);
    if (next.value === 'another') return router.go(0);
    return router.push(`/products/${p.id}`);
  } catch (e) {
    const err = toApiError(e);
    if (!applyFieldErrors(formRef.value, err)) toast.add({ title: 'Could not add product', description: err.message, color: 'error' });
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="Add product" description="Prices are per stock unit. You can record opening stock straight after saving.">
        <template #leading>
          <UBreadcrumb :items="[{ label: 'Products', to: '/products' }, { label: 'Add product' }]" class="mb-1" />
        </template>
        <template #right>
          <UButton color="neutral" variant="outline" label="Cancel" to="/products" class="bg-default" />
          <UButton type="submit" form="new-product" color="neutral" variant="outline" class="bg-default" label="Save & add another" :loading="saving && next === 'another'" @click="next = 'another'" />
          <UButton v-if="useSessionStore().can('inventory.adjust.approve')" type="submit" form="new-product" color="neutral" variant="outline" class="bg-default" label="Save & add stock" :loading="saving && next === 'stock'" @click="next = 'stock'" />
          <UButton type="submit" form="new-product" icon="i-lucide-check" label="Save product" :loading="saving && next === 'view'" @click="next = 'view'" />
        </template>
      </PageHeader>
    </template>
    <template #body>
      <ProductForm ref="productForm" v-model="state" mode="create" form-id="new-product" @submit="save" />
    </template>
  </AppPage>
</template>
