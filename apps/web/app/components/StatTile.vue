<script setup lang="ts">
defineProps<{
  label: string;
  value: string;
  icon?: string;
  hint?: string;
  tone?: 'default' | 'warning' | 'critical' | 'good';
  loading?: boolean;
}>();
</script>

<template>
  <div class="bunora-card p-5 flex flex-col gap-3 min-w-0">
    <div class="flex items-center justify-between gap-2">
      <span class="text-sm text-muted truncate">{{ label }}</span>
      <UIcon v-if="icon" :name="icon" class="size-4 shrink-0 text-dimmed" />
    </div>
    <USkeleton v-if="loading" class="h-7 w-32" />
    <span v-else class="text-xl sm:text-2xl font-semibold tracking-tight text-highlighted tabular truncate">{{ value }}</span>
    <span
      v-if="hint && !loading"
      class="text-xs flex items-center gap-1"
      :class="{ 'text-muted': !tone || tone === 'default', 'text-warning': tone === 'warning', 'text-error': tone === 'critical', 'text-success': tone === 'good' }"
    >
      <UIcon v-if="tone === 'warning' || tone === 'critical'" name="i-lucide-triangle-alert" class="size-3.5" />
      <UIcon v-else-if="tone === 'good'" name="i-lucide-circle-check" class="size-3.5" />
      {{ hint }}
    </span>
  </div>
</template>
