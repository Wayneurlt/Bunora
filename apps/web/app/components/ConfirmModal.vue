<script setup lang="ts">
/** Generic confirmation dialog. Use through useConfirm(). */
const props = defineProps<{ title: string; description?: string; confirmLabel?: string; danger?: boolean }>();
const emit = defineEmits<{ close: [confirmed: boolean] }>();
</script>

<template>
  <UModal :title="props.title" :description="props.description" :close="false" :dismissible="false">
    <template #footer>
      <div class="flex justify-end gap-2 w-full">
        <UButton color="neutral" variant="ghost" label="Cancel" @click="emit('close', false)" />
        <UButton :color="danger ? 'error' : 'primary'" :label="confirmLabel ?? 'Confirm'" autofocus @click="emit('close', true)" />
      </div>
    </template>
  </UModal>
</template>
