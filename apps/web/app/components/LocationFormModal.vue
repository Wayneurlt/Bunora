<script setup lang="ts">
import { LOCATION_TYPES, LOCATION_TYPE_LABELS, locationSchema } from '@bunora/shared';

const props = defineProps<{ branchId: string; location?: { id: string; name: string; code: string; type: (typeof LOCATION_TYPES)[number]; isDefault: boolean; isActive: boolean } | null }>();
const open = defineModel<boolean>('open', { default: false });
const emit = defineEmits<{ saved: [] }>();

const toast = useToast();
const form = useTemplateRef('form');
const saving = ref(false);
const state = reactive({ name: '', code: '', type: 'STORE' as (typeof LOCATION_TYPES)[number], isDefault: false, isActive: true });
const typeItems = LOCATION_TYPES.map((t) => ({ label: LOCATION_TYPE_LABELS[t], value: t }));

watch(open, (v) => {
  if (!v) return;
  const l = props.location;
  Object.assign(state, { name: l?.name ?? '', code: l?.code ?? '', type: l?.type ?? 'STORE', isDefault: l?.isDefault ?? false, isActive: l?.isActive ?? true });
});

async function onSubmit() {
  if (saving.value) return;
  saving.value = true;
  try {
    const api = useApi();
    if (props.location) await api(`/branches/locations/${props.location.id}`, { method: 'PUT', body: state });
    else await api(`/branches/${props.branchId}/locations`, { method: 'POST', body: state });
    toast.add({ title: props.location ? 'Location updated' : 'Location added', color: 'success', icon: 'i-lucide-check' });
    open.value = false;
    emit('saved');
  } catch (err) {
    const apiErr = toApiError(err);
    if (!applyFieldErrors(form.value, apiErr)) toast.add({ title: 'Could not save location', description: apiErr.message, color: 'error' });
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <UModal v-model:open="open" :title="location ? `Edit ${location.name}` : 'New stock location'" description="Shop floors, store rooms and warehouses each hold their own stock.">
    <template #body>
      <UForm id="location-form" ref="form" :schema="locationSchema" :state="state" class="grid gap-4 sm:grid-cols-2" @submit="onSubmit">
        <UFormField label="Name" name="name" required class="sm:col-span-2"><UInput v-model="state.name" class="w-full" placeholder="e.g. Back store" autofocus /></UFormField>
        <UFormField label="Code" name="code" required><UInput v-model="state.code" class="w-full uppercase font-mono" maxlength="12" /></UFormField>
        <UFormField label="Type" name="type" required><USelect v-model="state.type" :items="typeItems" value-key="value" class="w-full" /></UFormField>
        <UFormField name="isDefault" class="sm:col-span-2">
          <USwitch v-model="state.isDefault" :disabled="location?.isDefault" label="Default selling location" description="POS sales in this branch deduct stock from here." />
        </UFormField>
        <UFormField v-if="location" name="isActive" class="sm:col-span-2">
          <USwitch v-model="state.isActive" :disabled="location.isDefault" label="Location is active" description="A location must be empty of stock before it can be deactivated." />
        </UFormField>
      </UForm>
    </template>
    <template #footer>
      <div class="flex justify-end gap-2 w-full">
        <UButton color="neutral" variant="ghost" label="Cancel" @click="open = false" />
        <UButton type="submit" form="location-form" :loading="saving" :label="location ? 'Save changes' : 'Add location'" />
      </div>
    </template>
  </UModal>
</template>
