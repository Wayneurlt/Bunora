<script setup lang="ts">
import type { ProductFormState } from '~/components/ProductForm.vue';
import type { ProductDetail } from '~/types/inventory';

definePageMeta({ permissions: ['products.manage'] });

const route = useRoute();
const router = useRouter();
const toast = useToast();
const id = computed(() => String(route.params.id));
const { data, error } = useAsyncData(() => `product-edit-${id.value}`, () => useApi()<ProductDetail>(`/products/${id.value}`));
useHead(() => ({ title: `Edit ${data.value?.name ?? 'product'} · Bunora` }));

const s = (v: string | null | undefined) => (v == null ? '' : String(Number(v)));
const state = ref<ProductFormState | null>(null);
watch(data, (p) => {
  if (!p) return;
  state.value = {
    name: p.name, sku: p.sku, barcode: p.barcode ?? '', description: p.description ?? '', categoryId: p.category?.id, brandId: p.brand?.id, taxRateId: p.taxRate?.id,
    baseUnitId: p.baseUnit.id, trackInventory: p.trackInventory, trackBatches: p.trackBatches, costPrice: s(p.costPrice), retailPrice: s(p.retailPrice),
    wholesalePrice: s(p.wholesalePrice), distributorPrice: s(p.distributorPrice), minimumPrice: s(p.minimumPrice), reorderLevel: s(p.reorderLevel),
    reorderQuantity: s(p.reorderQuantity), priceChangeReason: '',
    units: p.units.filter((u) => u.unitId !== p.baseUnit.id).map((u) => ({
      unitId: u.unitId, conversionFactor: s(u.conversionFactor), barcode: u.barcode ?? '', retailPrice: s(u.retailPrice), wholesalePrice: s(u.wholesalePrice),
      isDefaultSale: u.isDefaultSale, isDefaultPurchase: u.isDefaultPurchase,
    })),
  };
}, { immediate: true });

const pricesChanged = computed(() => {
  const p = data.value;
  const st = state.value;
  if (!p || !st) return false;
  return s(p.retailPrice) !== s(st.retailPrice) || s(p.wholesalePrice) !== s(st.wholesalePrice) || s(p.distributorPrice) !== s(st.distributorPrice)
    || s(p.minimumPrice) !== s(st.minimumPrice) || (p.costPrice !== undefined && s(p.costPrice) !== s(st.costPrice));
});
const baseUnitLocked = computed(() => (data.value?.movements.length ?? 0) > 0 || (data.value?.stock.length ?? 0) > 0);

const formRef = useTemplateRef<{ setErrors: (e: { name: string; message: string }[]) => void; payload: () => Record<string, unknown> }>('productForm');
const saving = ref(false);
async function save() {
  if (saving.value || !formRef.value) return;
  saving.value = true;
  try {
    const body = Object.fromEntries(Object.entries(formRef.value.payload()).filter(([, v]) => v !== '' && v !== undefined));
    await useApi()(`/products/${id.value}`, { method: 'PUT', body });
    toast.add({ title: 'Product saved', color: 'success', icon: 'i-lucide-check' });
    router.push(`/products/${id.value}`);
  } catch (e) {
    const err = toApiError(e);
    if (!applyFieldErrors(formRef.value, err)) toast.add({ title: 'Could not save', description: err.message, color: 'error' });
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader :title="data ? `Edit ${data.name}` : 'Edit product'">
        <template #leading>
          <UBreadcrumb :items="[{ label: 'Products', to: '/products' }, { label: data?.name ?? '…', to: `/products/${id}` }, { label: 'Edit' }]" class="mb-1" />
        </template>
        <template #right>
          <UButton color="neutral" variant="outline" label="Cancel" :to="`/products/${id}`" class="bg-default" />
          <UButton type="submit" form="edit-product" icon="i-lucide-check" label="Save changes" :loading="saving" :disabled="!state" />
        </template>
      </PageHeader>
    </template>
    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" title="Product not available" :description="toApiError(error).message" />
      <USkeleton v-else-if="!state" class="h-96 rounded-xl" />
      <ProductForm v-else ref="productForm" v-model="state" mode="edit" form-id="edit-product" :base-unit-locked="baseUnitLocked" :prices-changed="pricesChanged" @submit="save" />
    </template>
  </AppPage>
</template>
