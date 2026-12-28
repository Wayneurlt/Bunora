<script setup lang="ts">
/** Page title row: large heading, optional description, actions on the right. */
defineProps<{ title: string; description?: string }>();
</script>

<template>
  <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-1">
    <div class="min-w-0">
      <slot name="leading" />
      <h1 class="text-2xl font-semibold tracking-tight text-highlighted truncate">{{ title }}</h1>
      <p v-if="description" class="text-sm text-muted mt-0.5">{{ description }}</p>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <slot name="right" />
    </div>
  </div>
</template>
