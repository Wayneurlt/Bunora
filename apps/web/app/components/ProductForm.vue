<script setup lang="ts">
/**
 * Create / edit a product: details, pricing, packaging units and stock control.
 * Prices are per base (stock) unit; packaging units can carry their own prices.
 */
import { productSchema } from '@bunora/shared';
import type { Brand, Category } from '~/types/inventory';

export interface ProductFormUnit {
  unitId: string; conversionFactor: string; barcode: string; retailPrice: string; wholesalePrice: string; isDefaultSale: boolean; isDefaultPurchase: boolean;
}
export interface ProductFormState {
  name: string; sku: string; barcode: string; description: string; categoryId: string | undefined; brandId: string | undefined; taxRateId: string | undefined;
  baseUnitId: string | undefined; trackInventory: boolean; trackBatches: boolean; costPrice: string; retailPrice: string; wholesalePrice: string;
  distributorPrice: string; minimumPrice: string; reorderLevel: string; reorderQuantity: string; units: ProductFormUnit[]; priceChangeReason: string;
}

const props = defineProps<{ mode: 'create' | 'edit'; formId: string; baseUnitLocked?: boolean; pricesChanged?: boolean }>();
const state = defineModel<ProductFormState>({ required: true });
const emit = defineEmits<{ submit: [] }>();

const session = useSessionStore();
const toast = useToast();
const { data: units } = useUnits();
const { data: categories, refresh: refreshCategories } = useCategories();
const { data: brands, refresh: refreshBrands } = useBrands();
const { data: taxRates } = useTaxRates();
const canCost = computed(() => session.can('products.costs.view'));
const canPrice = computed(() => props.mode === 'create' || session.can('pricing.manage'));

const form = useTemplateRef('form');

const unitItems = computed(() => units.value.filter((u) => u.isActive).map((u) => ({ label: `${u.name} (${u.abbreviation})`, value: u.id })));
const baseUnit = computed(() => units.value.find((u) => u.id === state.value.baseUnitId));
const packUnitItems = computed(() => unitItems.value.filter((u) => u.value !== state.value.baseUnitId));
const categoryItems = computed(() => categoryOptions(categories.value.filter((c) => c.isActive || c.id === state.value.categoryId)));
const brandItems = computed(() => brands.value.filter((b) => b.isActive || b.id === state.value.brandId).map((b) => ({ label: b.name, value: b.id })));
const taxItems = computed(() => taxRates.value.filter((t) => t.isActive).map((t) => ({ label: `${t.name} (${formatNumber(t.rate)}%)`, value: t.id })));

async function createCategory(name: string) {
  try {
    const c = await useApi()<Category>('/catalogue/categories', { method: 'POST', body: { name } });
    await refreshCategories();
    state.value.categoryId = c.id;
  } catch (e) {
    toast.add({ title: 'Could not add category', description: toApiError(e).message, color: 'error' });
  }
}
async function createBrand(name: string) {
  try {
    const b = await useApi()<Brand>('/catalogue/brands', { method: 'POST', body: { name } });
    await refreshBrands();
    state.value.brandId = b.id;
  } catch (e) {
    toast.add({ title: 'Could not add brand', description: toApiError(e).message, color: 'error' });
  }
}

function addUnit() {
  state.value.units.push({ unitId: '', conversionFactor: '', barcode: '', retailPrice: '', wholesalePrice: '', isDefaultSale: false, isDefaultPurchase: state.value.units.length === 0 });
}
function setDefault(i: number, key: 'isDefaultSale' | 'isDefaultPurchase', on: boolean) {
  state.value.units.forEach((u, j) => { u[key] = j === i ? on : false; });
}
const unitLabel = (id: string) => units.value.find((u) => u.id === id)?.name.toLowerCase() ?? 'pack';

/** Margin on retail price vs cost, for guidance only. */
const margin = computed(() => {
  const cost = Number(state.value.costPrice);
  const price = Number(state.value.retailPrice);
  if (!cost || !price) return null;
  return ((price - cost) / price) * 100;
});

/** Strip blanks so optional fields are omitted. */
function payload() {
  const s = state.value;
  return {
    ...s,
    units: s.units.filter((u) => u.unitId).map((u) => ({ ...u, barcode: u.barcode || undefined, retailPrice: u.retailPrice || undefined, wholesalePrice: u.wholesalePrice || undefined })),
  };
}
const payloadState = computed(payload);
defineExpose({ setErrors: (e: { name: string; message: string }[]) => form.value?.setErrors(e), payload });
</script>

<template>
  <UForm :id="formId" ref="form" :schema="productSchema" :state="payloadState" :validate-on="['blur']" class="grid gap-5 lg:gap-6 xl:grid-cols-3 items-start" @submit="emit('submit')">
    <div class="xl:col-span-2 space-y-5 lg:space-y-6 min-w-0">
      <!-- Details -->
      <section class="bunora-card p-5 sm:p-6 space-y-4">
        <h2 class="text-base font-semibold text-highlighted">Product details</h2>
        <UFormField label="Product name" name="name" required>
          <UInput v-model="state.name" class="w-full" placeholder="e.g. Ketepa Pride Tea 500g" autofocus />
        </UFormField>
        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField label="SKU / product code" name="sku" :hint="mode === 'create' ? 'Optional' : undefined" :help="mode === 'create' ? 'Leave blank and Bunora assigns the next code.' : undefined">
            <UInput v-model="state.sku" class="w-full font-mono uppercase" placeholder="Auto" />
          </UFormField>
          <UFormField label="Barcode" name="barcode" hint="Optional" help="Scan it with a barcode reader.">
            <UInput v-model="state.barcode" class="w-full font-mono" icon="i-lucide-scan-barcode" />
          </UFormField>
        </div>
        <UFormField label="Description" name="description" hint="Optional">
          <UTextarea v-model="state.description" :rows="3" class="w-full" />
        </UFormField>
      </section>

      <!-- Pricing -->
      <section class="bunora-card p-5 sm:p-6 space-y-4">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <h2 class="text-base font-semibold text-highlighted">Pricing <span class="text-sm font-normal text-muted">per {{ baseUnit?.name.toLowerCase() ?? 'unit' }}{{ session.me?.business?.settings?.pricesIncludeTax ? ', VAT inclusive' : ', excluding VAT' }}</span></h2>
          <span v-if="canCost && margin !== null" class="text-sm" :class="margin < 0 ? 'text-error' : 'text-muted'">Margin {{ margin.toFixed(1) }}%</span>
        </div>
        <UAlert v-if="!canPrice" color="neutral" variant="subtle" icon="i-lucide-lock" description="Changing selling prices needs the “Manage prices” permission." />
        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <UFormField v-if="canCost" label="Cost price" name="costPrice" help="Latest purchase cost. Stock is valued from actual receipts.">
            <UInput v-model="state.costPrice" inputmode="decimal" class="w-full"><template #leading><span class="text-xs text-muted">{{ session.currency }}</span></template></UInput>
          </UFormField>
          <UFormField label="Retail price" name="retailPrice" required>
            <UInput v-model="state.retailPrice" inputmode="decimal" class="w-full" :disabled="!canPrice"><template #leading><span class="text-xs text-muted">{{ session.currency }}</span></template></UInput>
          </UFormField>
          <UFormField label="Wholesale price" name="wholesalePrice" hint="Optional">
            <UInput v-model="state.wholesalePrice" inputmode="decimal" class="w-full" :disabled="!canPrice"><template #leading><span class="text-xs text-muted">{{ session.currency }}</span></template></UInput>
          </UFormField>
          <UFormField label="Distributor price" name="distributorPrice" hint="Optional">
            <UInput v-model="state.distributorPrice" inputmode="decimal" class="w-full" :disabled="!canPrice"><template #leading><span class="text-xs text-muted">{{ session.currency }}</span></template></UInput>
          </UFormField>
          <UFormField label="Minimum selling price" name="minimumPrice" hint="Optional" help="Cashiers cannot sell below this.">
            <UInput v-model="state.minimumPrice" inputmode="decimal" class="w-full" :disabled="!canPrice"><template #leading><span class="text-xs text-muted">{{ session.currency }}</span></template></UInput>
          </UFormField>
        </div>
        <UFormField v-if="mode === 'edit' && pricesChanged" label="Reason for the price change" name="priceChangeReason" hint="Recommended" help="Kept in the product's price history.">
          <UInput v-model="state.priceChangeReason" class="w-full" placeholder="e.g. Supplier price increase" />
        </UFormField>
      </section>

      <!-- Packaging -->
      <section class="bunora-card p-5 sm:p-6 space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-base font-semibold text-highlighted">Packaging units</h2>
            <p class="text-sm text-muted">Buy or sell in cartons, crates or bales while stock is counted in {{ baseUnit ? `${baseUnit.name.toLowerCase()}s` : 'the base unit' }}.</p>
          </div>
          <UButton color="neutral" variant="outline" icon="i-lucide-plus" label="Add unit" :disabled="!state.baseUnitId || state.units.length >= 10" @click="addUnit" />
        </div>
        <UFormField name="units" />
        <p v-if="!state.units.length" class="rounded-lg bg-elevated/50 px-4 py-6 text-center text-sm text-muted">Only the base unit is used. Add a unit like “Carton = 24 pieces” if you buy or sell in packs.</p>
        <div v-for="(u, i) in state.units" :key="i" class="rounded-lg bg-elevated/50 p-4 space-y-3">
          <div class="grid gap-3 sm:grid-cols-[1fr_10rem_auto] items-end">
            <UFormField label="Unit" :name="`units.${i}.unitId`">
              <USelect v-model="u.unitId" :items="packUnitItems" value-key="value" placeholder="Choose unit" class="w-full" />
            </UFormField>
            <UFormField :label="`${baseUnit?.name ?? 'Base unit'}s in one`" :name="`units.${i}.conversionFactor`">
              <UInput v-model="u.conversionFactor" inputmode="decimal" class="w-full" placeholder="e.g. 24" />
            </UFormField>
            <UButton color="error" variant="ghost" icon="i-lucide-trash-2" :aria-label="`Remove ${unitLabel(u.unitId)}`" @click="state.units.splice(i, 1)" />
          </div>
          <div class="grid gap-3 sm:grid-cols-3">
            <UFormField label="Barcode" :name="`units.${i}.barcode`" hint="Optional"><UInput v-model="u.barcode" class="w-full font-mono" /></UFormField>
            <UFormField label="Retail price" :name="`units.${i}.retailPrice`" hint="Optional"><UInput v-model="u.retailPrice" inputmode="decimal" class="w-full" :disabled="!canPrice" /></UFormField>
            <UFormField label="Wholesale price" :name="`units.${i}.wholesalePrice`" hint="Optional"><UInput v-model="u.wholesalePrice" inputmode="decimal" class="w-full" :disabled="!canPrice" /></UFormField>
          </div>
          <div class="flex flex-wrap gap-x-6 gap-y-2">
            <UCheckbox :model-value="u.isDefaultPurchase" label="Default when buying" @update:model-value="(v) => setDefault(i, 'isDefaultPurchase', v === true)" />
            <UCheckbox :model-value="u.isDefaultSale" label="Default when selling" @update:model-value="(v) => setDefault(i, 'isDefaultSale', v === true)" />
          </div>
        </div>
      </section>
    </div>

    <div class="space-y-5 lg:space-y-6 min-w-0">
      <!-- Organisation -->
      <section class="bunora-card p-5 sm:p-6 space-y-4">
        <h2 class="text-base font-semibold text-highlighted">Organisation</h2>
        <UFormField label="Stock unit" name="baseUnitId" required :help="baseUnitLocked ? 'Locked because stock has been recorded.' : 'Stock is counted in this unit.'">
          <USelectMenu v-model="state.baseUnitId" :items="unitItems" value-key="value" placeholder="Choose unit" class="w-full" :disabled="baseUnitLocked" />
        </UFormField>
        <UFormField label="Category" name="categoryId" hint="Optional">
          <USelectMenu v-model="state.categoryId" :items="categoryItems" value-key="value" placeholder="Choose or type to add" class="w-full" :create-item="session.can('products.manage') ? 'always' : false" @create="createCategory" />
        </UFormField>
        <UFormField label="Brand" name="brandId" hint="Optional">
          <USelectMenu v-model="state.brandId" :items="brandItems" value-key="value" placeholder="Choose or type to add" class="w-full" :create-item="session.can('products.manage') ? 'always' : false" @create="createBrand" />
        </UFormField>
        <UFormField v-if="taxItems.length" label="VAT treatment" name="taxRateId" hint="Optional">
          <USelect v-model="state.taxRateId" :items="taxItems" value-key="value" placeholder="Business default" class="w-full" />
        </UFormField>
      </section>

      <!-- Stock control -->
      <section class="bunora-card p-5 sm:p-6 space-y-4">
        <h2 class="text-base font-semibold text-highlighted">Stock control</h2>
        <USwitch v-model="state.trackInventory" label="Track stock for this product" description="Turn off for services and items you don't count." />
        <template v-if="state.trackInventory">
          <USwitch v-model="state.trackBatches" label="Track batches & expiry dates" />
          <div class="grid gap-4 grid-cols-2">
            <UFormField label="Reorder level" name="reorderLevel" help="Alert at or below this.">
              <UInput v-model="state.reorderLevel" inputmode="decimal" class="w-full"><template #trailing><span class="text-xs text-muted">{{ baseUnit?.abbreviation }}</span></template></UInput>
            </UFormField>
            <UFormField label="Reorder quantity" name="reorderQuantity" help="Suggested order size.">
              <UInput v-model="state.reorderQuantity" inputmode="decimal" class="w-full"><template #trailing><span class="text-xs text-muted">{{ baseUnit?.abbreviation }}</span></template></UInput>
            </UFormField>
          </div>
        </template>
      </section>
    </div>
  </UForm>
</template>
