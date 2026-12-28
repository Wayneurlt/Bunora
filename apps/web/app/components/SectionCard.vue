<script setup lang="ts">
defineProps<{ title: string; description?: string; icon?: string }>();
</script>

<template>
  <section class="bunora-card flex flex-col min-w-0">
    <header class="flex items-start justify-between gap-3 px-5 sm:px-6 pt-5 sm:pt-6 pb-4">
      <div class="min-w-0">
        <h2 class="text-base font-semibold text-highlighted flex items-center gap-2">
          <UIcon v-if="icon" :name="icon" class="size-4 text-primary" />
          {{ title }}
        </h2>
        <p v-if="description" class="text-sm text-muted mt-0.5">{{ description }}</p>
      </div>
      <slot name="actions" />
    </header>
    <div class="px-5 sm:px-6 pb-5 sm:pb-6 flex-1 min-w-0">
      <slot />
    </div>
  </section>
</template>
