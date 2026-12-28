<script setup lang="ts">
/** Supplier search with a quick “new supplier” form. */
import type { Page, SupplierOption } from '~/types/inventory';

defineProps<{ canCreate?: boolean }>();
const model = defineModel<SupplierOption | null>({ default: null });
const toastError = useApiErrorToast();

const search = ref('');
const debounced = refDebounced(search, 250);
const { data, status, refresh } = useAsyncData(
  () => `suppliers-${debounced.value}`,
  () => useApi()<Page<SupplierOption>>('/suppliers', { query: { search: debounced.value || undefined, pageSize: 20 } }),
  { watch: [debounced] },
);
const items = computed(() => (data.value?.items ?? []).map((s) => ({ label: s.name, value: s.id, supplier: s })));
const selectedId = computed({
  get: () => model.value?.id,
  set: (id) => { model.value = items.value.find((i) => i.value === id)?.supplier ?? null; },
});

const creating = ref(false);
const saving = ref(false);
const form = reactive({ name: '', contactPerson: '', phone: '', kraPin: '' });
const formRef = useTemplateRef('formRef');
function startCreate() {
  Object.assign(form, { name: search.value, contactPerson: '', phone: '', kraPin: '' });
  creating.value = true;
}
async function create() {
  saving.value = true;
  try {
    model.value = await useApi()<SupplierOption>('/suppliers', {
      method: 'POST',
      body: { name: form.name, contactPerson: form.contactPerson || undefined, phone: form.phone || undefined, kraPin: form.kraPin || undefined },
    });
    creating.value = false;
    await refresh();
  } catch (e) {
    const err = toastError(e, 'Supplier not saved');
    applyFieldErrors(formRef.value, err);
  } finally {
    saving.value = false;
  }
}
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
      placeholder="Choose a supplier"
      icon="i-lucide-truck"
      class="flex-1 min-w-0"
      :ui="{ content: 'min-w-80' }"
      aria-label="Supplier"
    >
      <template v-if="model" #default>
        <span class="truncate">{{ model.name }}</span>
      </template>
      <template #item-label="{ item }">
        <span class="block truncate">{{ item.label }}</span>
        <span class="block text-xs text-muted">
          {{ item.supplier.code }}<template v-if="item.supplier.phone"> · {{ item.supplier.phone }}</template><template v-if="Number(item.supplier.balance) > 0"> · you owe {{ formatMoney(item.supplier.balance) }}</template>
        </span>
      </template>
      <template #empty>{{ search ? 'No matching suppliers' : 'Type a supplier name, code or phone' }}</template>
    </USelectMenu>
    <UButton v-if="canCreate" color="neutral" variant="outline" icon="i-lucide-plus" label="New" aria-label="New supplier" @click="startCreate" />

    <UModal v-model:open="creating" title="New supplier" description="Add the business you buy stock from.">
      <template #body>
        <UForm ref="formRef" :state="form" class="grid sm:grid-cols-2 gap-4" @submit="create">
          <UFormField label="Name" name="name" required class="sm:col-span-2"><UInput v-model="form.name" autofocus class="w-full" placeholder="e.g. Unga Millers Ltd" /></UFormField>
          <UFormField label="Contact person" name="contactPerson" hint="Optional"><UInput v-model="form.contactPerson" class="w-full" /></UFormField>
          <UFormField label="Phone" name="phone" hint="Optional"><UInput v-model="form.phone" placeholder="07XX XXX XXX" class="w-full" /></UFormField>
          <UFormField label="KRA PIN" name="kraPin" hint="Optional" class="sm:col-span-2"><UInput v-model="form.kraPin" placeholder="P051234567Q" class="w-full" /></UFormField>
          <button type="submit" class="hidden" />
        </UForm>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2 w-full">
          <UButton color="neutral" variant="ghost" label="Cancel" @click="creating = false" />
          <UButton label="Save supplier" :loading="saving" @click="create" />
        </div>
      </template>
    </UModal>
  </div>
</template>
