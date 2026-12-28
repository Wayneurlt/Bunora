<script setup lang="ts">
import type { FormSubmitEvent } from '@nuxt/ui';
import { branchSchema } from '@bunora/shared';

const props = defineProps<{ branch?: { id: string; name: string; code: string; address: string | null; city: string | null; phone: string | null; email: string | null; isActive: boolean; isHeadOffice: boolean } | null }>();
const open = defineModel<boolean>('open', { default: false });
const emit = defineEmits<{ saved: [branch: { id: string }] }>();

const toast = useToast();
const form = useTemplateRef('form');
const saving = ref(false);
const state = reactive({ name: '', code: '', address: '', city: '', phone: '', email: '', isActive: true });

watch(open, (v) => {
  if (!v) return;
  const b = props.branch;
  Object.assign(state, { name: b?.name ?? '', code: b?.code ?? '', address: b?.address ?? '', city: b?.city ?? '', phone: b?.phone ?? '', email: b?.email ?? '', isActive: b?.isActive ?? true });
});

async function onSubmit(e: FormSubmitEvent<unknown>) {
  if (saving.value) return;
  saving.value = true;
  try {
    const api = useApi();
    const body = Object.fromEntries(Object.entries(state).filter(([, v]) => v !== ''));
    const saved = props.branch
      ? await api<{ id: string }>(`/branches/${props.branch.id}`, { method: 'PUT', body })
      : await api<{ id: string }>('/branches', { method: 'POST', body });
    toast.add({ title: props.branch ? 'Branch updated' : 'Branch created', description: props.branch ? undefined : 'A shop floor location and till were added automatically.', color: 'success', icon: 'i-lucide-check' });
    open.value = false;
    emit('saved', saved);
  } catch (err) {
    const apiErr = toApiError(err);
    if (!applyFieldErrors(form.value, apiErr)) toast.add({ title: 'Could not save branch', description: apiErr.message, color: 'error' });
  } finally {
    saving.value = false;
  }
  void e;
}
</script>

<template>
  <UModal v-model:open="open" :title="branch ? `Edit ${branch.name}` : 'New branch'" :description="branch ? undefined : 'Each branch keeps its own stock, cash and sales.'">
    <template #body>
      <UForm id="branch-form" ref="form" :schema="branchSchema" :state="state" class="grid gap-4 sm:grid-cols-2" @submit="onSubmit">
        <UFormField label="Branch name" name="name" required><UInput v-model="state.name" class="w-full" placeholder="e.g. Mombasa Road" autofocus /></UFormField>
        <UFormField label="Code" name="code" required help="Used on documents."><UInput v-model="state.code" class="w-full uppercase font-mono" maxlength="12" /></UFormField>
        <UFormField label="Address" name="address" class="sm:col-span-2"><UInput v-model="state.address" class="w-full" /></UFormField>
        <UFormField label="Town / city" name="city"><UInput v-model="state.city" class="w-full" /></UFormField>
        <UFormField label="Phone" name="phone"><UInput v-model="state.phone" type="tel" class="w-full" /></UFormField>
        <UFormField label="Email" name="email" class="sm:col-span-2"><UInput v-model="state.email" type="email" class="w-full" /></UFormField>
        <UFormField v-if="branch && !branch.isHeadOffice" name="isActive" class="sm:col-span-2">
          <USwitch v-model="state.isActive" label="Branch is active" description="Inactive branches are hidden from selection and cannot trade." />
        </UFormField>
      </UForm>
    </template>
    <template #footer>
      <div class="flex justify-end gap-2 w-full">
        <UButton color="neutral" variant="ghost" label="Cancel" @click="open = false" />
        <UButton type="submit" form="branch-form" :loading="saving" :label="branch ? 'Save changes' : 'Create branch'" />
      </div>
    </template>
  </UModal>
</template>
