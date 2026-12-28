<script setup lang="ts">
const model = defineModel<string>({ default: '' });
defineProps<{ placeholder?: string; autocomplete?: string; autofocus?: boolean }>();
const show = ref(false);
</script>

<template>
  <UInput
    v-model="model"
    :type="show ? 'text' : 'password'"
    :placeholder="placeholder"
    :autocomplete="autocomplete"
    :autofocus="autofocus"
    icon="i-lucide-lock-keyhole"
    class="w-full"
    :ui="{ trailing: 'pe-1' }"
  >
    <template #trailing>
      <UButton
        color="neutral"
        variant="link"
        size="sm"
        :icon="show ? 'i-lucide-eye-off' : 'i-lucide-eye'"
        :aria-label="show ? 'Hide password' : 'Show password'"
        :aria-pressed="show"
        @click="show = !show"
      />
    </template>
  </UInput>
</template>
