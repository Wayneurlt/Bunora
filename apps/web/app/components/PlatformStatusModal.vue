<script setup lang="ts">
/** Suspend or reactivate a business account (platform administrators only). */
const props = defineProps<{ business: { id: string; name: string; status: 'ACTIVE' | 'SUSPENDED' } | null }>();
const emit = defineEmits<{ close: []; changed: [] }>();

const api = useApi();
const toast = useToast();
const reason = ref('');
const saving = ref(false);
watch(() => props.business, () => { reason.value = ''; });
const suspend = computed(() => props.business?.status === 'ACTIVE');

async function apply() {
  const b = props.business;
  if (!b || saving.value) return;
  saving.value = true;
  try {
    await api(`/platform/businesses/${b.id}/status`, { method: 'PUT', body: { status: suspend.value ? 'SUSPENDED' : 'ACTIVE', reason: reason.value || undefined } });
    toast.add({ title: suspend.value ? `${b.name} suspended` : `${b.name} reactivated`, color: 'success' });
    emit('changed');
    emit('close');
  } catch (e) {
    toast.add({ title: 'Could not change status', description: toApiError(e).message, color: 'error' });
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <UModal
    :open="!!business"
    :title="suspend ? `Suspend ${business?.name}?` : `Reactivate ${business?.name}?`"
    :description="suspend ? 'All of its employees are signed out immediately and cannot sign in. No data is deleted.' : 'Its employees will be able to sign in again.'"
    @update:open="(v) => { if (!v) emit('close') }"
  >
    <template #body>
      <UFormField label="Reason" hint="Optional" help="Visible to platform administrators and recorded in the audit log.">
        <UTextarea v-model="reason" :rows="2" class="w-full" maxlength="240" />
      </UFormField>
    </template>
    <template #footer>
      <div class="flex justify-end gap-2 w-full">
        <UButton color="neutral" variant="ghost" label="Cancel" @click="emit('close')" />
        <UButton :color="suspend ? 'error' : 'primary'" :loading="saving" :label="suspend ? 'Suspend business' : 'Reactivate business'" @click="apply" />
      </div>
    </template>
  </UModal>
</template>
