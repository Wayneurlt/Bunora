<script setup lang="ts">
/** Customer search for the till, with a quick “new customer” form. Empty means walk-in. */
import type { PosCustomer } from '~/types/sales';

defineProps<{ canCreate?: boolean }>();
const model = defineModel<PosCustomer | null>({ default: null });
const toastError = useApiErrorToast();

const search = ref('');
const debounced = refDebounced(search, 250);
const { data, status } = useAsyncData(
  () => `pos-customers-${debounced.value}`,
  () => useApi()<PosCustomer[]>('/customers', { query: { search: debounced.value || undefined, limit: 20 } }),
  { watch: [debounced] },
);
const items = computed(() => (data.value ?? []).map((c) => ({ label: c.name, value: c.id, customer: c })));
const selectedId = computed({
  get: () => model.value?.id,
  set: (id) => { model.value = items.value.find((i) => i.value === id)?.customer ?? null; },
});

const creating = ref(false);
const saving = ref(false);
const form = reactive({ name: '', type: 'RETAIL', phone: '', kraPin: '' });
const formRef = useTemplateRef('formRef');
function startCreate() {
  Object.assign(form, { name: search.value, type: 'RETAIL', phone: '', kraPin: '' });
  creating.value = true;
}
async function create() {
  saving.value = true;
  try {
    model.value = await useApi()<PosCustomer>('/customers', { method: 'POST', body: { ...form, phone: form.phone || undefined, kraPin: form.kraPin || undefined } });
    creating.value = false;
  } catch (e) {
    const err = toastError(e, 'Customer not saved');
    applyFieldErrors(formRef.value, err);
  } finally {
    saving.value = false;
  }
}
const typeItems = [{ label: 'Retail', value: 'RETAIL' }, { label: 'Wholesale', value: 'WHOLESALE' }, { label: 'Distributor', value: 'DISTRIBUTOR' }];
defineExpose({ startCreate });
</script>

<template>
  <div class="flex items-center gap-2 min-w-0">
    <USelectMenu
      v-model="selectedId"
      v-model:search-term="search"
      :items="items"
      value-key="value"
      :loading="status === 'pending'"
      ignore-filter
      placeholder="Walk-in customer"
      icon="i-lucide-user-round"
      class="flex-1 min-w-0"
      :ui="{ content: 'min-w-80' }"
      aria-label="Customer"
    >
      <template v-if="model" #default>
        <span class="truncate">{{ model.name }}</span>
      </template>
      <template #item-label="{ item }">
        <span class="block truncate">{{ item.label }}</span>
        <span class="block text-xs text-muted">
          {{ item.customer.code }}<template v-if="item.customer.phone"> · {{ item.customer.phone }}</template><template v-if="Number(item.customer.outstanding) > 0"> · owes {{ formatMoney(item.customer.outstanding) }}</template>
        </span>
      </template>
      <template #empty>{{ search ? 'No matching customers' : 'Type a name, code or phone' }}</template>
    </USelectMenu>
    <UButton v-if="model" color="neutral" variant="ghost" icon="i-lucide-x" aria-label="Back to walk-in customer" @click="model = null" />
    <UButton v-if="canCreate" color="neutral" variant="outline" icon="i-lucide-user-plus" aria-label="New customer" @click="startCreate" />

    <UModal v-model:open="creating" title="New customer" description="Register the customer to sell on account or keep their history.">
      <template #body>
        <UForm ref="formRef" :state="form" class="grid sm:grid-cols-2 gap-4" @submit="create">
          <UFormField label="Name" name="name" required class="sm:col-span-2"><UInput v-model="form.name" autofocus class="w-full" /></UFormField>
          <UFormField label="Type" name="type"><USelect v-model="form.type" :items="typeItems" value-key="value" class="w-full" /></UFormField>
          <UFormField label="Phone" name="phone"><UInput v-model="form.phone" placeholder="07XX XXX XXX" class="w-full" /></UFormField>
          <UFormField label="KRA PIN" name="kraPin" hint="Optional" class="sm:col-span-2"><UInput v-model="form.kraPin" placeholder="P051234567Q" class="w-full" /></UFormField>
          <button type="submit" class="hidden" />
        </UForm>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2 w-full">
          <UButton color="neutral" variant="ghost" label="Cancel" @click="creating = false" />
          <UButton label="Save customer" :loading="saving" @click="create" />
        </div>
      </template>
    </UModal>
  </div>
</template>
